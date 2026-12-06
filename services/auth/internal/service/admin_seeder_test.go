package service

import (
	"context"
	"testing"

	"go.uber.org/zap"

	"tradedrift/services/auth/internal/repository"
)

func TestEnsureAdminUser_CreatesAndIsIdempotent(t *testing.T) {
	userRepo := newMockUserRepo()
	walletCl := &mockWalletClient{}
	svc := NewService(
		userRepo,
		newMockIdentityRepo(userRepo),
		nil,
		nil,
		nil,
		walletCl,
		nil,
		nil,
		[]byte("test-secret-32-bytes-minimum-len"),
		0,
		0,
		zap.NewNop(),
	)

	ctx := context.Background()

	// 1. Fresh DB: creates verified admin user
	if err := svc.EnsureAdminUser(ctx, "TradeDrift.Admin@gmail.com", "td_admin", "StrongAdminPass123!"); err != nil {
		t.Fatalf("EnsureAdminUser create failed: %v", err)
	}

	u, err := userRepo.GetByIdentifier(ctx, "tradedrift.admin@gmail.com")
	if err != nil || u == nil {
		t.Fatalf("expected seeded admin user to exist, err=%v", err)
	}
	if u.Role != "admin" {
		t.Fatalf("expected role admin, got %s", u.Role)
	}
	if u.Status != "VERIFIED" {
		t.Fatalf("expected status VERIFIED, got %s", u.Status)
	}
	origHash := u.PasswordHash

	// 2. Restart: idempotent, does not overwrite password
	if err := svc.EnsureAdminUser(ctx, "tradedrift.admin@gmail.com", "td_admin", "DifferentPasswordShouldBeIgnored!"); err != nil {
		t.Fatalf("EnsureAdminUser restart failed: %v", err)
	}
	if u.PasswordHash != origHash {
		t.Fatalf("expected existing admin password hash to remain unchanged on restart")
	}

	// 3. Existing regular user: promotes role only
	existingUser := &repository.User{
		ID:           "existing-user-1",
		Email:        "existing@gmail.com",
		Username:     "existing_user",
		PasswordHash: "existing-hash",
		Role:         "user",
		Status:       "VERIFIED",
	}
	userRepo.users[existingUser.ID] = existingUser

	if err := svc.EnsureAdminUser(ctx, "existing@gmail.com", "", ""); err != nil {
		t.Fatalf("EnsureAdminUser promote failed: %v", err)
	}
	if existingUser.Role != "admin" || existingUser.PasswordHash != "existing-hash" {
		t.Fatalf("expected existing user promoted to admin without altering password, got role=%s", existingUser.Role)
	}
}
