package service

import (
	"context"
	"errors"
	"time"

	"go.uber.org/zap"

	platformerrors "tradedrift/platform/errors"
	"tradedrift/services/auth/internal/otp"
)

// ForgotPassword generates password reset OTP (Silent anti-enumeration).
func (s *Service) ForgotPassword(ctx context.Context, email string) error {
	email = normalizeEmail(email)
	u, err := s.userRepo.GetByIdentifier(ctx, email)
	if err != nil {
		return err
	}

	// Silent safety: do not reveal that the email doesn't exist
	if u == nil || u.Status != "VERIFIED" {
		return nil
	}

	if s.rdb != nil {
		ok, err := s.rdb.SetNX(ctx, "otp:cooldown:reset:"+email, "1", 60*time.Second).Result()
		if err == nil && !ok {
			return platformerrors.New(platformerrors.CodeFailedPrecondition, "please wait 60 seconds before requesting another reset code")
		}
	}

	code, err := s.otpMgr.Generate(ctx, "reset:"+email)
	if err != nil {
		return err
	}

	if err := s.mailer.SendPasswordResetCode(ctx, email, code); err != nil {
		s.log.Error("Failed to send password reset email", zap.String("email", email), zap.Error(err))
		return platformerrors.New(platformerrors.CodeInternal, "failed to send password reset email, please try again")
	}
	return nil
}

// ResetPassword checks OTP and updates password, terminating all current sessions.
func (s *Service) ResetPassword(ctx context.Context, email, code, newPassword string) error {
	email = normalizeEmail(email)
	if len(newPassword) < 8 {
		return platformerrors.New(platformerrors.CodeInvalidArgument, "password must be at least 8 characters long")
	}

	// 1. Verify OTP in Redis
	valid, err := s.otpMgr.Verify(ctx, "reset:"+email, code)
	if err != nil {
		if errors.Is(err, otp.ErrMaxAttemptsExceeded) {
			return platformerrors.New(platformerrors.CodeInvalidArgument, "max verification attempts exceeded. Please request a new code.")
		}
		if errors.Is(err, otp.ErrOTPNotFound) {
			return platformerrors.New(platformerrors.CodeInvalidArgument, "invalid or expired reset code")
		}
		return err
	}
	if !valid {
		return platformerrors.New(platformerrors.CodeInvalidArgument, "invalid verification code")
	}

	u, err := s.userRepo.GetByIdentifier(ctx, email)
	if err != nil {
		return err
	}
	if u == nil {
		return platformerrors.New(platformerrors.CodeNotFound, "user not found")
	}

	// 2. Hash new password
	hashBytes, err := s.hashBcrypt(newPassword)
	if err != nil {
		return err
	}

	// 3. Update password, increment version, and revoke all active refresh tokens in Postgres
	err = s.userRepo.UpdatePassword(ctx, u.ID, string(hashBytes))
	if err != nil {
		return err
	}

	// 4. Revoke sessions, bump token version, and evict cache
	_ = s.tokenRepo.RevokeAll(ctx, u.ID)
	_ = s.userRepo.IncrementTokenVersion(ctx, u.ID)
	cacheKey := "auth:token_version:" + u.ID
	_ = s.rdb.Del(ctx, cacheKey).Err()

	return nil
}

// ChangePassword updates password for authenticated user, terminating all other sessions.
func (s *Service) ChangePassword(ctx context.Context, userID, oldPassword, newPassword string) error {
	if len(newPassword) < 8 {
		return platformerrors.New(platformerrors.CodeInvalidArgument, "password must be at least 8 characters long")
	}

	u, err := s.userRepo.GetByID(ctx, userID)
	if err != nil {
		return err
	}
	if u == nil {
		return platformerrors.New(platformerrors.CodeNotFound, "user not found")
	}

	if u.PasswordHash == "" {
		return platformerrors.New(platformerrors.CodeFailedPrecondition, "your account has no password set because you signed in with Google. Please use the password reset flow to set one.")
	}

	// Verify old password
	err = s.compareBcrypt(u.PasswordHash, oldPassword)
	if err != nil {
		return platformerrors.New(platformerrors.CodeInvalidCredentials, "incorrect current password")
	}

	// Hash new password
	hashBytes, err := s.hashBcrypt(newPassword)
	if err != nil {
		return err
	}

	// Postgres updates: update password hash, increment version, and revoke active sessions
	err = s.userRepo.UpdatePassword(ctx, userID, string(hashBytes))
	if err != nil {
		return err
	}
	_ = s.tokenRepo.RevokeAll(ctx, userID)

	// Evict Redis
	cacheKey := "auth:token_version:" + userID
	_ = s.rdb.Del(ctx, cacheKey).Err()

	return nil
}
