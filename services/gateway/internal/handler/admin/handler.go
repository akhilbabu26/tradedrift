package admin

import (
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"

	"go.uber.org/zap"

	platformjwt "tradedrift/platform/jwt"
	"tradedrift/services/gateway/internal/response"
)

// Handler implements an admin-only reverse proxy to the internal admin service
// and the matching-engine reconciliation approval endpoint.
type Handler struct {
	adminProxy          *httputil.ReverseProxy
	matchingReconProxy  *httputil.ReverseProxy
	reconciliationToken string
}

// NewHandler constructs a new admin reverse proxy handler.
func NewHandler(adminURL, matchingEngineURL *url.URL, reconciliationSecret string, log *zap.Logger) *Handler {
	h := &Handler{
		reconciliationToken: strings.TrimSpace(reconciliationSecret),
	}

	if adminURL != nil {
		proxy := httputil.NewSingleHostReverseProxy(adminURL)
		origDirector := proxy.Director
		proxy.Director = func(req *http.Request) {
			origDirector(req)
			req.Host = adminURL.Host
		}
		proxy.ModifyResponse = stripUpstreamCORS
		proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
			if log != nil {
				log.Error("Admin reverse proxy error", zap.Error(err), zap.String("path", r.URL.Path))
			}
			response.WriteError(w, http.StatusBadGateway, "ADMIN_SERVICE_UNAVAILABLE", "admin service is currently unavailable")
		}
		h.adminProxy = proxy
	}

	if matchingEngineURL != nil {
		reconProxy := httputil.NewSingleHostReverseProxy(matchingEngineURL)
		origDirector := reconProxy.Director
		reconProxy.Director = func(req *http.Request) {
			origDirector(req)
			req.Host = matchingEngineURL.Host
			// Rewrite /api/v1/admin/markets/{id}/approve-reconciliation -> /admin/markets/{id}/approve-reconciliation
			req.URL.Path = strings.TrimPrefix(req.URL.Path, "/api/v1")
			req.URL.RawPath = ""
			if h.reconciliationToken != "" {
				req.Header.Set("Authorization", "Bearer "+h.reconciliationToken)
			}
		}
		reconProxy.ModifyResponse = stripUpstreamCORS
		reconProxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
			if log != nil {
				log.Error("Matching engine reconciliation proxy error", zap.Error(err), zap.String("path", r.URL.Path))
			}
			response.WriteError(w, http.StatusBadGateway, "MATCHING_ENGINE_UNAVAILABLE", "matching engine service is currently unavailable")
		}
		h.matchingReconProxy = reconProxy
	}

	return h
}

func stripUpstreamCORS(resp *http.Response) error {
	for k := range resp.Header {
		if strings.HasPrefix(strings.ToLower(k), "access-control-") {
			resp.Header.Del(k)
		}
	}
	return nil
}

func requireAdminRole(w http.ResponseWriter, r *http.Request) bool {
	claims, ok := platformjwt.FromContext(r.Context())
	if !ok || claims == nil {
		response.WriteError(w, http.StatusUnauthorized, "UNAUTHENTICATED", "missing authentication context")
		return false
	}
	if claims.Role != "admin" {
		response.WriteError(w, http.StatusForbidden, "PERMISSION_DENIED", "admin role required")
		return false
	}
	return true
}

// Proxy forwards admin REST requests to the internal admin service after asserting admin role.
func (h *Handler) Proxy(w http.ResponseWriter, r *http.Request) {
	if !requireAdminRole(w, r) {
		return
	}
	if h.adminProxy == nil {
		response.WriteError(w, http.StatusServiceUnavailable, "ADMIN_SERVICE_UNAVAILABLE", "admin service is not configured")
		return
	}
	h.adminProxy.ServeHTTP(w, r)
}

// ApproveReconciliation forwards reconciliation approval to matching-engine with server-side secret.
func (h *Handler) ApproveReconciliation(w http.ResponseWriter, r *http.Request) {
	if !requireAdminRole(w, r) {
		return
	}
	if h.matchingReconProxy == nil {
		response.WriteError(w, http.StatusServiceUnavailable, "MATCHING_ENGINE_UNAVAILABLE", "matching engine address is not configured")
		return
	}
	h.matchingReconProxy.ServeHTTP(w, r)
}
