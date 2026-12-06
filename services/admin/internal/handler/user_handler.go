package handler

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"
)

// AdminUserDTO represents a user summary returned to the Admin Dashboard.
type AdminUserDTO struct {
	UserID          string  `json:"user_id"`
	Email           string  `json:"email"`
	Username        string  `json:"username"`
	Role            string  `json:"role"`
	Status          string  `json:"status"`
	LastLoginAt     *string `json:"last_login_at,omitempty"`
	EmailVerifiedAt *string `json:"email_verified_at,omitempty"`
	CreatedAt       string  `json:"created_at"`
}

// UserHandler serves read-only user listing and search endpoints for the Admin Dashboard.
type UserHandler struct {
	authPool *pgxpool.Pool
	log      *zap.Logger
}

// NewUserHandler constructs a UserHandler backed by a read-only auth DB pool.
func NewUserHandler(authPool *pgxpool.Pool, log *zap.Logger) *UserHandler {
	return &UserHandler{
		authPool: authPool,
		log:      log,
	}
}

// HandleListUsers handles GET /api/v1/admin/users with search, status, role, and pagination.
func (h *UserHandler) HandleListUsers(w http.ResponseWriter, r *http.Request) {
	if h.authPool == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse("user directory unavailable (AUTH_POSTGRES_DSN not configured)", "UNAVAILABLE"))
		return
	}

	q := r.URL.Query()
	search := strings.TrimSpace(q.Get("search"))
	status := strings.TrimSpace(q.Get("status"))
	role := strings.TrimSpace(q.Get("role"))

	limit := 25
	if v, err := strconv.Atoi(q.Get("limit")); err == nil && v > 0 && v <= 100 {
		limit = v
	}
	offset := 0
	if v, err := strconv.Atoi(q.Get("offset")); err == nil && v >= 0 {
		offset = v
	}

	const countQuery = `
		SELECT COUNT(*)
		FROM users
		WHERE ($1 = '' OR email ILIKE '%' || $1 || '%' OR username ILIKE '%' || $1 || '%' OR id::text = $1)
		  AND ($2 = '' OR status = $2)
		  AND ($3 = '' OR role = $3)
	`
	var total int
	if err := h.authPool.QueryRow(r.Context(), countQuery, search, status, role).Scan(&total); err != nil {
		h.log.Error("Failed to count users for admin list", zap.Error(err))
		writeJSON(w, http.StatusInternalServerError, errorResponse("failed to query users", "INTERNAL"))
		return
	}

	const listQuery = `
		SELECT id::text, email, username, role, status, last_login_at, email_verified_at, created_at
		FROM users
		WHERE ($1 = '' OR email ILIKE '%' || $1 || '%' OR username ILIKE '%' || $1 || '%' OR id::text = $1)
		  AND ($2 = '' OR status = $2)
		  AND ($3 = '' OR role = $3)
		ORDER BY created_at DESC
		LIMIT $4 OFFSET $5
	`
	rows, err := h.authPool.Query(r.Context(), listQuery, search, status, role, limit, offset)
	if err != nil {
		h.log.Error("Failed to list users for admin", zap.Error(err))
		writeJSON(w, http.StatusInternalServerError, errorResponse("failed to list users", "INTERNAL"))
		return
	}
	defer rows.Close()

	users := make([]AdminUserDTO, 0)
	for rows.Next() {
		var u AdminUserDTO
		var lastLogin, verifiedAt *time.Time
		var createdAt time.Time
		if err := rows.Scan(&u.UserID, &u.Email, &u.Username, &u.Role, &u.Status, &lastLogin, &verifiedAt, &createdAt); err != nil {
			h.log.Error("Failed to scan admin user row", zap.Error(err))
			writeJSON(w, http.StatusInternalServerError, errorResponse("failed to read users", "INTERNAL"))
			return
		}
		if lastLogin != nil {
			s := lastLogin.UTC().Format(time.RFC3339)
			u.LastLoginAt = &s
		}
		if verifiedAt != nil {
			s := verifiedAt.UTC().Format(time.RFC3339)
			u.EmailVerifiedAt = &s
		}
		u.CreatedAt = createdAt.UTC().Format(time.RFC3339)
		users = append(users, u)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"users":  users,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}
