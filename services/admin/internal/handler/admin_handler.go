package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"

	"tradedrift/services/admin/internal/domain"
	"tradedrift/services/admin/internal/service"
)

// AdminHandler handles administrative REST endpoints for user, wallet, and market mutations.
type AdminHandler struct {
	adminSvc *service.AdminService
	authPool *pgxpool.Pool
	log      *zap.Logger
}

// NewAdminHandler constructs the admin handler.
func NewAdminHandler(adminSvc *service.AdminService, log *zap.Logger) *AdminHandler {
	return &AdminHandler{adminSvc: adminSvc, log: log}
}

// SetAuthPool attaches an optional read-only auth DB pool for resolving admin emails in audit views.
func (h *AdminHandler) SetAuthPool(pool *pgxpool.Pool) {
	h.authPool = pool
}

// HandleSuspendUser handles POST /api/v1/admin/users/{user_id}/suspend
func (h *AdminHandler) HandleSuspendUser(w http.ResponseWriter, r *http.Request) {
	adminID := AdminIDFromContext(r.Context())
	requestID := RequestIDFromContext(r.Context())
	idempotencyKey := IdempotencyKeyFromContext(r.Context())

	userID := r.PathValue("user_id")
	if err := ValidateUserID(userID); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	var body SuspendUserRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse("invalid request body"))
		return
	}
	reason, err := ValidateReason(body.Reason)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	op, err := h.adminSvc.SuspendUser(r.Context(), service.SuspendUserRequest{
		AdminID:        adminID,
		IdempotencyKey: idempotencyKey,
		RequestID:      requestID,
		TargetUserID:   userID,
		Reason:         reason,
		IPAddress:      r.RemoteAddr,
		UserAgent:      r.UserAgent(),
	})
	if err != nil {
		h.handleServiceError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, ToOperationDTO(op))
}

// HandleUnsuspendUser handles POST /api/v1/admin/users/{user_id}/unsuspend
func (h *AdminHandler) HandleUnsuspendUser(w http.ResponseWriter, r *http.Request) {
	adminID := AdminIDFromContext(r.Context())
	requestID := RequestIDFromContext(r.Context())
	idempotencyKey := IdempotencyKeyFromContext(r.Context())

	userID := r.PathValue("user_id")
	if err := ValidateUserID(userID); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	var body UnsuspendUserRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse("invalid request body"))
		return
	}
	reason, err := ValidateReason(body.Reason)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	op, err := h.adminSvc.UnsuspendUser(r.Context(), service.UnsuspendUserRequest{
		AdminID:        adminID,
		IdempotencyKey: idempotencyKey,
		RequestID:      requestID,
		TargetUserID:   userID,
		Reason:         reason,
		IPAddress:      r.RemoteAddr,
		UserAgent:      r.UserAgent(),
	})
	if err != nil {
		h.handleServiceError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, ToOperationDTO(op))
}

// HandleFreezeWallet handles POST /api/v1/admin/users/{user_id}/wallets/{asset}/freeze
func (h *AdminHandler) HandleFreezeWallet(w http.ResponseWriter, r *http.Request) {
	adminID := AdminIDFromContext(r.Context())
	requestID := RequestIDFromContext(r.Context())
	idempotencyKey := IdempotencyKeyFromContext(r.Context())

	userID := r.PathValue("user_id")
	if err := ValidateUserID(userID); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}
	asset := r.PathValue("asset")
	if err := ValidateAsset(asset); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	var body FreezeWalletRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse("invalid request body"))
		return
	}
	reason, err := ValidateReason(body.Reason)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	op, err := h.adminSvc.FreezeWallet(r.Context(), service.FreezeWalletRequest{
		AdminID:        adminID,
		IdempotencyKey: idempotencyKey,
		RequestID:      requestID,
		TargetUserID:   userID,
		Asset:          asset,
		Reason:         reason,
		IPAddress:      r.RemoteAddr,
		UserAgent:      r.UserAgent(),
	})
	if err != nil {
		h.handleServiceError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, ToOperationDTO(op))
}

// HandleUnfreezeWallet handles POST /api/v1/admin/users/{user_id}/wallets/{asset}/unfreeze
func (h *AdminHandler) HandleUnfreezeWallet(w http.ResponseWriter, r *http.Request) {
	adminID := AdminIDFromContext(r.Context())
	requestID := RequestIDFromContext(r.Context())
	idempotencyKey := IdempotencyKeyFromContext(r.Context())

	userID := r.PathValue("user_id")
	if err := ValidateUserID(userID); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}
	asset := r.PathValue("asset")
	if err := ValidateAsset(asset); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	var body UnfreezeWalletRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse("invalid request body"))
		return
	}
	reason, err := ValidateReason(body.Reason)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	op, err := h.adminSvc.UnfreezeWallet(r.Context(), service.UnfreezeWalletRequest{
		AdminID:        adminID,
		IdempotencyKey: idempotencyKey,
		RequestID:      requestID,
		TargetUserID:   userID,
		Asset:          asset,
		Reason:         reason,
		IPAddress:      r.RemoteAddr,
		UserAgent:      r.UserAgent(),
	})
	if err != nil {
		h.handleServiceError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, ToOperationDTO(op))
}

// HandleHaltMarket handles POST /api/v1/admin/markets/{market_id}/halt
func (h *AdminHandler) HandleHaltMarket(w http.ResponseWriter, r *http.Request) {
	adminID := AdminIDFromContext(r.Context())
	requestID := RequestIDFromContext(r.Context())
	idempotencyKey := IdempotencyKeyFromContext(r.Context())

	marketID := r.PathValue("market_id")
	if err := ValidateMarketID(marketID); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	var body HaltMarketRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse("invalid request body"))
		return
	}
	reason, err := ValidateReason(body.Reason)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	op, err := h.adminSvc.HaltMarket(r.Context(), service.HaltMarketRequest{
		AdminID:        adminID,
		IdempotencyKey: idempotencyKey,
		RequestID:      requestID,
		MarketID:       marketID,
		Reason:         reason,
		IPAddress:      r.RemoteAddr,
		UserAgent:      r.UserAgent(),
	})
	if err != nil {
		h.handleServiceError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, ToOperationDTO(op))
}

// HandleResumeMarket handles POST /api/v1/admin/markets/{market_id}/resume
func (h *AdminHandler) HandleResumeMarket(w http.ResponseWriter, r *http.Request) {
	adminID := AdminIDFromContext(r.Context())
	requestID := RequestIDFromContext(r.Context())
	idempotencyKey := IdempotencyKeyFromContext(r.Context())

	marketID := r.PathValue("market_id")
	if err := ValidateMarketID(marketID); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	var body ResumeMarketRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse("invalid request body"))
		return
	}
	reason, err := ValidateReason(body.Reason)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse(err.Error()))
		return
	}

	op, err := h.adminSvc.ResumeMarket(r.Context(), service.ResumeMarketRequest{
		AdminID:        adminID,
		IdempotencyKey: idempotencyKey,
		RequestID:      requestID,
		MarketID:       marketID,
		Reason:         reason,
		IPAddress:      r.RemoteAddr,
		UserAgent:      r.UserAgent(),
	})
	if err != nil {
		h.handleServiceError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, ToOperationDTO(op))
}

// HandleListOperations handles GET /api/v1/admin/operations
func (h *AdminHandler) HandleListOperations(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	opType := q.Get("operation_type")
	status := q.Get("status")
	targetID := q.Get("target_id")

	limit := 25
	if v, err := strconv.Atoi(q.Get("limit")); err == nil && v > 0 && v <= 100 {
		limit = v
	}
	offset := 0
	if v, err := strconv.Atoi(q.Get("offset")); err == nil && v >= 0 {
		offset = v
	}

	ops, total, err := h.adminSvc.ListOperations(r.Context(), opType, status, targetID, limit, offset)
	if err != nil {
		h.handleServiceError(w, err)
		return
	}

	emailMap := h.resolveAdminEmails(r.Context(), ops)

	items := make([]*OperationResponseDTO, 0, len(ops))
	for _, op := range ops {
		dto := ToOperationDTO(op)
		if email, ok := emailMap[op.AdminID]; ok {
			dto.AdminEmail = email
		}
		items = append(items, dto)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"operations": items,
		"total":      total,
		"limit":      limit,
		"offset":     offset,
	})
}

// handleServiceError maps domain errors to appropriate HTTP status codes.
func (h *AdminHandler) handleServiceError(w http.ResponseWriter, err error) {
	HandleServiceError(w, err, h.log)
}

func (h *AdminHandler) resolveAdminEmails(ctx context.Context, ops []*domain.AdminOperation) map[string]string {
	out := make(map[string]string)
	if h.authPool == nil || len(ops) == 0 {
		return out
	}
	seen := make(map[string]struct{}, len(ops))
	ids := make([]string, 0, len(ops))
	for _, op := range ops {
		if op.AdminID == "" {
			continue
		}
		if _, ok := seen[op.AdminID]; !ok {
			seen[op.AdminID] = struct{}{}
			ids = append(ids, op.AdminID)
		}
	}
	if len(ids) == 0 {
		return out
	}
	rows, err := h.authPool.Query(ctx, `SELECT id::text, email FROM users WHERE id::text = ANY($1)`, ids)
	if err != nil {
		if h.log != nil {
			h.log.Warn("admin handler: failed to resolve admin emails", zap.Error(err))
		}
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id, email string
		if scanErr := rows.Scan(&id, &email); scanErr == nil && email != "" {
			out[id] = email
		}
	}
	return out
}
