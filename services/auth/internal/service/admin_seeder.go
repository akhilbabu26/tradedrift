package service

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"go.uber.org/zap"

	"tradedrift/services/auth/internal/repository"
)

// EnsureAdminUser idempotently ensures an admin account exists for seedEmail.
// If the user already exists, only their role is promoted to "admin" (password and profile are preserved).
// If the user does not exist and seedPassword is provided, a VERIFIED admin account is created.
func (s *Service) EnsureAdminUser(ctx context.Context, seedEmail, seedUsername, seedPassword string) error {
	email := normalizeEmail(seedEmail)
	if email == "" {
		return nil
	}

	existing, err := s.userRepo.GetByIdentifier(ctx, email)
	if err != nil {
		return fmt.Errorf("admin seeder lookup failed: %w", err)
	}

	if existing != nil {
		if existing.Role != "admin" {
			if err := s.userRepo.SetRole(ctx, existing.ID, "admin"); err != nil {
				return fmt.Errorf("admin seeder failed to promote existing user: %w", err)
			}
			s.log.Info("Promoted existing user to admin role", zap.String("email", email), zap.String("userID", existing.ID))
		} else {
			s.log.Info("Admin user already provisioned", zap.String("email", email), zap.String("userID", existing.ID))
		}
		return nil
	}

	password := strings.TrimSpace(seedPassword)
	if password == "" {
		s.log.Info("ADMIN_SEED_EMAIL set without ADMIN_SEED_PASSWORD; waiting for user to register before promoting", zap.String("email", email))
		return nil
	}
	if len(password) < 8 {
		return fmt.Errorf("ADMIN_SEED_PASSWORD must be at least 8 characters")
	}

	username := strings.TrimSpace(seedUsername)
	if len(username) < 3 {
		username = "tradedrift_admin"
	}

	hashBytes, err := s.hashBcrypt(password)
	if err != nil {
		return fmt.Errorf("admin seeder failed to hash password: %w", err)
	}

	now := time.Now().UTC()
	userID := uuid.NewString()
	u := &repository.User{
		ID:           userID,
		Email:        email,
		Username:     username,
		PasswordHash: string(hashBytes),
		TokenVersion: 1,
		Role:         "admin",
		Status:       "PENDING_VERIFICATION",
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	if err := s.userRepo.Create(ctx, u); err != nil {
		return fmt.Errorf("admin seeder failed to create admin user: %w", err)
	}

	// Best-effort immediate wallet init; WalletReconciler will also reconcile via outbox if wallet is still starting.
	if s.walletCl != nil {
		wCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		if wErr := s.walletCl.InitializeWallet(wCtx, userID); wErr != nil {
			s.log.Warn("Admin seeder wallet init deferred to WalletReconciler", zap.String("userID", userID), zap.Error(wErr))
		}
		cancel()
	}

	payload, err := json.Marshal(map[string]string{
		"user_id":  userID,
		"email":    email,
		"username": username,
	})
	if err != nil {
		return fmt.Errorf("admin seeder failed to marshal outbox payload: %w", err)
	}

	if err := s.userRepo.VerifyEmail(ctx, email, now, uuid.NewString(), payload); err != nil {
		return fmt.Errorf("admin seeder failed to mark admin user verified: %w", err)
	}

	s.log.Info("Seeded new admin user", zap.String("email", email), zap.String("username", username), zap.String("userID", userID))
	return nil
}
