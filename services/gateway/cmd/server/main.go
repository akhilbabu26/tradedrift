package main

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"go.uber.org/zap"
	"golang.org/x/time/rate"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"

	authv1   "tradedrift/platform/api/gen/auth/v1"
	marketv1 "tradedrift/platform/api/gen/market/v1"
	orderv1  "tradedrift/platform/api/gen/order/v1"
	portfoliov1 "tradedrift/platform/api/gen/portfolio/v1"
	notificationv1 "tradedrift/platform/api/gen/notification/v1"
	tradev1  "tradedrift/platform/api/gen/trade/v1"
	walletv1 "tradedrift/platform/api/gen/wallet/v1"
	"tradedrift/platform/config"
	platformjwt "tradedrift/platform/jwt"
	"tradedrift/platform/logger"

	adminhandler  "tradedrift/services/gateway/internal/handler/admin"
	authhandler   "tradedrift/services/gateway/internal/handler/auth"
	markethandler "tradedrift/services/gateway/internal/handler/market"
	notificationhandler "tradedrift/services/gateway/internal/handler/notification"
	orderhandler  "tradedrift/services/gateway/internal/handler/order"
	tradehandler  "tradedrift/services/gateway/internal/handler/trade"
	portfoliohandler "tradedrift/services/gateway/internal/handler/portfolio"
	topuphandler "tradedrift/services/gateway/internal/handler/topup"
	wallethandler "tradedrift/services/gateway/internal/handler/wallet"
	"tradedrift/services/gateway/internal/middleware"
	"tradedrift/services/gateway/internal/ws"

	"github.com/redis/go-redis/v9"
)

func formatTarget(addr string) string {
	addr = strings.TrimSpace(addr)
	if strings.HasPrefix(addr, ":") {
		return "127.0.0.1" + addr
	}
	return addr
}

func main() {
	// 0. Load .env if present
	config.LoadEnv()

	// 1. Logger
	logLevel := config.GetEnv("LOG_LEVEL", "info")
	appLogger := logger.New(logLevel)
	defer appLogger.Sync()

	appLogger.Info("Starting API Gateway...")

	// 2. Config
	httpPort := config.GetEnv("GATEWAY_PORT", ":8080")

	rawAuthAddr, err := config.GetAddress("AUTH_ADDR", "127.0.0.1:50051")
	if err != nil {
		appLogger.Fatal("Configuration validation failed for AUTH_ADDR", zap.Error(err))
	}
	authAddr := formatTarget(rawAuthAddr)

	rawWalletAddr, err := config.GetAddress("WALLET_ADDR", "127.0.0.1:50052")
	if err != nil {
		appLogger.Fatal("Configuration validation failed for WALLET_ADDR", zap.Error(err))
	}
	walletAddr := formatTarget(rawWalletAddr)

	rawOrderAddr, err := config.GetAddress("ORDER_ADDR", "127.0.0.1:50053")
	if err != nil {
		appLogger.Fatal("Configuration validation failed for ORDER_ADDR", zap.Error(err))
	}
	orderAddr := formatTarget(rawOrderAddr)

	rawMarketAddr, err := config.GetAddress("MARKET_ADDR", "127.0.0.1:50054")
	if err != nil {
		appLogger.Fatal("Configuration validation failed for MARKET_ADDR", zap.Error(err))
	}
	marketAddr := formatTarget(rawMarketAddr)

	rawTradeAddr, err := config.GetAddress("TRADE_ADDR", "127.0.0.1:50057")
	if err != nil {
		appLogger.Fatal("Configuration validation failed for TRADE_ADDR", zap.Error(err))
	}
	tradeAddr := formatTarget(rawTradeAddr)

	rawPortfolioAddr, err := config.GetAddress("PORTFOLIO_ADDR", "127.0.0.1:50058")
	if err != nil {
		appLogger.Fatal("Configuration validation failed for PORTFOLIO_ADDR", zap.Error(err))
	}
	portfolioAddr := formatTarget(rawPortfolioAddr)

	rawNotificationAddr, err := config.GetAddress("NOTIFICATION_ADDR", "127.0.0.1:50059")
	if err != nil {
		appLogger.Fatal("Configuration validation failed for NOTIFICATION_ADDR", zap.Error(err))
	}
	notificationAddr := formatTarget(rawNotificationAddr)

	topupAddr, err := config.GetAddress("TOPUP_ADDR", "http://127.0.0.1:8084")
	if err != nil {
		appLogger.Fatal("Configuration validation failed for TOPUP_ADDR", zap.Error(err))
	}
	if !strings.HasPrefix(topupAddr, "http://") && !strings.HasPrefix(topupAddr, "https://") {
		topupAddr = "http://" + topupAddr
	}
	topupURL, err := url.Parse(topupAddr)
	if err != nil {
		appLogger.Fatal("Failed to parse TOPUP_ADDR", zap.String("addr", topupAddr), zap.Error(err))
	}

	adminAddr := config.GetEnv("ADMIN_ADDR", "http://127.0.0.1:8085")
	if !strings.HasPrefix(adminAddr, "http://") && !strings.HasPrefix(adminAddr, "https://") {
		adminAddr = "http://" + adminAddr
	}
	adminURL, err := url.Parse(adminAddr)
	if err != nil {
		appLogger.Fatal("Failed to parse ADMIN_ADDR", zap.String("addr", adminAddr), zap.Error(err))
	}

	matchingHTTPAddr := config.GetEnv("MATCHING_ENGINE_HTTP_ADDR", "http://127.0.0.1:8082")
	if !strings.HasPrefix(matchingHTTPAddr, "http://") && !strings.HasPrefix(matchingHTTPAddr, "https://") {
		matchingHTTPAddr = "http://" + matchingHTTPAddr
	}
	matchingHTTPURL, err := url.Parse(matchingHTTPAddr)
	if err != nil {
		appLogger.Fatal("Failed to parse MATCHING_ENGINE_HTTP_ADDR", zap.String("addr", matchingHTTPAddr), zap.Error(err))
	}
	reconSecret := config.GetEnv("RECONCILIATION_ADMIN_SECRET", "")
	allowedOrigins := []string{
		config.GetEnv("CORS_ORIGIN", "http://localhost:5173"),
	}

	jwtSecretStr, err := config.GetEnvOrError("JWT_SECRET")
	if err != nil {
		appLogger.Fatal("JWT_SECRET is required", zap.Error(err))
	}
	if err := config.ValidateProductionSecret("JWT_SECRET", jwtSecretStr, "super-secret-jwt-key-tradedrift-dev-32bytes"); err != nil {
		appLogger.Fatal("JWT_SECRET validation failed for production", zap.Error(err))
	}

	// 3. Connect to gRPC Microservices
	authConn, err := grpc.NewClient(authAddr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		appLogger.Fatal("Failed to connect to Auth service", zap.String("addr", authAddr), zap.Error(err))
	}
	defer authConn.Close()

	walletConn, err := grpc.NewClient(walletAddr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		appLogger.Fatal("Failed to connect to Wallet service", zap.String("addr", walletAddr), zap.Error(err))
	}
	defer walletConn.Close()

	orderConn, err := grpc.NewClient(orderAddr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		appLogger.Fatal("Failed to connect to Order service", zap.String("addr", orderAddr), zap.Error(err))
	}
	defer orderConn.Close()

	marketConn, err := grpc.NewClient(marketAddr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		appLogger.Fatal("Failed to connect to Market service", zap.String("addr", marketAddr), zap.Error(err))
	}
	defer marketConn.Close()

	tradeConn, err := grpc.NewClient(tradeAddr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		appLogger.Fatal("Failed to connect to Trade service", zap.String("addr", tradeAddr), zap.Error(err))
	}
	defer tradeConn.Close()

	portfolioConn, err := grpc.NewClient(portfolioAddr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		appLogger.Fatal("Failed to connect to Portfolio service", zap.String("addr", portfolioAddr), zap.Error(err))
	}
	defer portfolioConn.Close()

	notificationConn, err := grpc.NewClient(notificationAddr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		appLogger.Fatal("Failed to connect to Notification service", zap.String("addr", notificationAddr), zap.Error(err))
	}
	defer notificationConn.Close()

	// 4. Instantiate Handlers
	authH   := authhandler.NewHandler(authv1.NewAuthServiceClient(authConn))
	walletH := wallethandler.NewHandler(walletv1.NewWalletServiceClient(walletConn))
	orderH  := orderhandler.NewHandler(orderv1.NewOrderServiceClient(orderConn))
	marketH := markethandler.NewHandler(marketv1.NewMarketServiceClient(marketConn))
	tradeH  := tradehandler.NewHandler(tradev1.NewTradeServiceClient(tradeConn))
	portfolioH := portfoliohandler.NewHandler(portfoliov1.NewPortfolioServiceClient(portfolioConn))
	notificationH := notificationhandler.NewHandler(notificationv1.NewNotificationServiceClient(notificationConn))
	topupH := topuphandler.NewHandler(topupURL, appLogger)
	adminH := adminhandler.NewHandler(adminURL, matchingHTTPURL, reconSecret, appLogger)

	// 5. Redis and WebSocket Subsystem Setup
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	redisAddr := config.GetEnv("REDIS_ADDR", "localhost:6379")
	redisClient := redis.NewClient(&redis.Options{
		Addr: redisAddr,
	})
	defer redisClient.Close()

	pingCtx, pingCancel := context.WithTimeout(ctx, 5*time.Second)
	if err := redisClient.Ping(pingCtx).Err(); err != nil {
		pingCancel()
		appLogger.Fatal("Failed to connect to Redis", zap.String("addr", redisAddr), zap.Error(err))
	}
	pingCancel()
	appLogger.Info("Connected to Redis successfully", zap.String("addr", redisAddr))

	kafkaBrokersStr := config.GetEnv("KAFKA_BROKERS", "localhost:9092")
	var kafkaBrokers []string
	for _, b := range strings.Split(kafkaBrokersStr, ",") {
		if trimmed := strings.TrimSpace(b); trimmed != "" {
			kafkaBrokers = append(kafkaBrokers, trimmed)
		}
	}

	// Horizontal Scaling Fanout: Each Gateway replica requires a stable instance-unique
	// consumer group ID (e.g. POD_NAME or HOSTNAME) so Kafka broadcasts all trades to all Gateway replicas.
	gatewayInstanceID := config.GetEnv("GATEWAY_INSTANCE_ID", config.GetEnv("HOSTNAME", "gateway-01"))
	kafkaGroupID := config.GetEnv("KAFKA_GROUP_ID", fmt.Sprintf("gateway-websocket-%s", gatewayInstanceID))
	appLogger.Info("Configured WebSocket Kafka trade consumer group", zap.String("group_id", kafkaGroupID))

	wsStreamer := ws.NewStreamer(nil, redisClient, kafkaBrokers, "trades.executed", kafkaGroupID, appLogger)
	wsHub := ws.NewHub(appLogger, wsStreamer)
	wsStreamer.SetHub(wsHub)
	wsStreamer.Start(ctx)

	corsOrigin := config.GetEnv("CORS_ORIGIN", "http://localhost:5173")
	wsH := ws.NewHandler(wsHub, jwtSecretStr, corsOrigin, appLogger)

	rateLimitRPS := 50.0
	if rpsStr := config.GetEnv("GATEWAY_RATE_LIMIT_RPS", "50"); rpsStr != "" {
		if parsed, err := strconv.ParseFloat(rpsStr, 64); err == nil && parsed > 0 {
			rateLimitRPS = parsed
		}
	}
	rateLimitBurst := 100
	if burstStr := config.GetEnv("GATEWAY_RATE_LIMIT_BURST", "100"); burstStr != "" {
		if parsed, err := strconv.Atoi(burstStr); err == nil && parsed > 0 {
			rateLimitBurst = parsed
		}
	}
	appLogger.Info("Configured Gateway rate limiter",
		zap.Float64("rps", rateLimitRPS),
		zap.Int("burst", rateLimitBurst),
	)

	jwtValidator := platformjwt.NewHMACValidator([]byte(jwtSecretStr))
	rateLimiter  := middleware.NewRateLimiter(ctx, rate.Limit(rateLimitRPS), rateLimitBurst)
	authMW       := middleware.Auth(jwtValidator, redisClient, appLogger)

	protected := func(h http.Handler) http.Handler {
		return authMW(h)
	}

	global := func(h http.Handler) http.Handler {
		h = rateLimiter.Middleware(h)
		h = middleware.CORS(allowedOrigins)(h)
		h = middleware.Recovery(appLogger)(h)
		h = middleware.Logger(appLogger)(h)
		h = middleware.RequestID(h)
		return h
	}

	// 6. Router
	mux := http.NewServeMux()

	// Ingress Health & Readiness Probes (AWS ALB / ECS / Kubernetes)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"alive"}`))
	})
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"alive"}`))
	})
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		pingCtx, pingCancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer pingCancel()
		if err := redisClient.Ping(pingCtx).Err(); err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(`{"status":"not_ready","error":"redis unavailable"}`))
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ready"}`))
	})

	// WebSocket Gateway — RFC 6455
	mux.HandleFunc("GET /ws", wsH.ServeWS)

	// Auth — public
	mux.HandleFunc("POST /api/v1/auth/register",        authH.Register)
	mux.HandleFunc("POST /api/v1/auth/verify",          authH.VerifyEmail)
	mux.HandleFunc("POST /api/v1/auth/resend",          authH.ResendVerification)
	mux.HandleFunc("POST /api/v1/auth/login",           authH.Login)
	mux.HandleFunc("POST /api/v1/auth/google",          authH.GoogleLogin)
	mux.HandleFunc("POST /api/v1/auth/google/link",     authH.LinkGoogleAccount)
	mux.HandleFunc("POST /api/v1/auth/refresh",         authH.RefreshToken)
	mux.HandleFunc("POST /api/v1/auth/forgot-password", authH.ForgotPassword)
	mux.HandleFunc("POST /api/v1/auth/reset-password",  authH.ResetPassword)

	// Auth — protected
	mux.Handle("POST /api/v1/auth/google/connect",  protected(http.HandlerFunc(authH.ConnectGoogleAccount)))
	mux.Handle("POST /api/v1/auth/logout",          protected(http.HandlerFunc(authH.Logout)))
	mux.Handle("POST /api/v1/auth/logout-all",      protected(http.HandlerFunc(authH.LogoutAll)))
	mux.Handle("POST /api/v1/auth/change-password", protected(http.HandlerFunc(authH.ChangePassword)))

	// Wallet — public
	mux.HandleFunc("GET /api/v1/wallet/assets", walletH.GetSupportedAssets)

	// Wallet — protected
	mux.Handle("GET /api/v1/wallet/balances",         protected(http.HandlerFunc(walletH.GetBalances)))
	mux.Handle("GET /api/v1/wallet/balances/{asset}", protected(http.HandlerFunc(walletH.GetBalance)))

	// TopUp — protected (JWT validated, X-User-ID injected)
	mux.Handle("POST /api/v1/topups",            protected(http.HandlerFunc(topupH.Proxy)))
	mux.Handle("POST /api/v1/topups/verify",     protected(http.HandlerFunc(topupH.Proxy)))
	mux.Handle("GET /api/v1/topups",             protected(http.HandlerFunc(topupH.Proxy)))
	mux.Handle("GET /api/v1/topups/daily-usage", protected(http.HandlerFunc(topupH.Proxy)))
	mux.Handle("GET /api/v1/topups/{id}",        protected(http.HandlerFunc(topupH.Proxy)))

	// TopUp Webhooks — public (cryptographically verified by topup service via HMAC)
	mux.HandleFunc("POST /api/v1/webhooks/payment/{provider}", topupH.Proxy)

	// Order — protected
	mux.Handle("POST /api/v1/orders",               protected(http.HandlerFunc(orderH.CreateOrder)))
	mux.Handle("GET /api/v1/orders",                protected(http.HandlerFunc(orderH.ListOrders)))
	mux.Handle("GET /api/v1/orders/{id}",           protected(http.HandlerFunc(orderH.GetOrder)))
	mux.Handle("POST /api/v1/orders/{id}/cancel",   protected(http.HandlerFunc(orderH.CancelOrder)))

	// Market — public
	mux.HandleFunc("GET /api/v1/markets/overview",     marketH.GetMarketsOverview)
	mux.HandleFunc("GET /api/v1/markets",              marketH.ListMarkets)
	mux.HandleFunc("GET /api/v1/markets/{id}",         marketH.GetMarket)
	mux.HandleFunc("GET /api/v1/markets/{id}/ticker",  marketH.GetTicker)
	mux.HandleFunc("GET /api/v1/markets/{id}/candles", marketH.GetCandles)
	// Market trade tape — public (TI-7: no buyer_id/seller_id in response)
	mux.HandleFunc("GET /api/v1/markets/{id}/trades",  tradeH.ListMarketTrades)

	// Trades — protected
	mux.Handle("GET /api/v1/trades",     protected(http.HandlerFunc(tradeH.ListUserTrades)))
	mux.Handle("GET /api/v1/trades/{id}", protected(http.HandlerFunc(tradeH.GetTrade)))

	// Portfolio — protected
	mux.Handle("GET /api/v1/portfolio/summary",  protected(http.HandlerFunc(portfolioH.GetPortfolioSummary)))
	mux.Handle("GET /api/v1/portfolio/holdings", protected(http.HandlerFunc(portfolioH.GetPortfolioHoldings)))
	mux.Handle("GET /api/v1/portfolio/history",  protected(http.HandlerFunc(portfolioH.GetPortfolioHistory)))


	// Notifications — protected
	mux.Handle("GET /api/v1/notifications",              protected(http.HandlerFunc(notificationH.ListNotifications)))
	mux.Handle("POST /api/v1/notifications/{id}/read",   protected(http.HandlerFunc(notificationH.MarkAsRead)))
	mux.Handle("POST /api/v1/notifications/read-all",    protected(http.HandlerFunc(notificationH.MarkAllAsRead)))
	mux.Handle("GET /api/v1/notifications/unread-count", protected(http.HandlerFunc(notificationH.GetUnreadCount)))

	// Admin — protected (JWT validated + role == "admin" enforced)
	mux.Handle("POST /api/v1/admin/markets/{id}/approve-reconciliation", protected(http.HandlerFunc(adminH.ApproveReconciliation)))
	mux.Handle("/api/v1/admin/", protected(http.HandlerFunc(adminH.Proxy)))

	// 7. HTTP Server
	srv := &http.Server{
		Addr:         httpPort,
		Handler:      global(mux),
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 15 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	// 8. Start + Graceful Shutdown
	go func() {
		appLogger.Info("API Gateway listening", zap.String("port", httpPort))
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			appLogger.Fatal("HTTP server error", zap.Error(err))
		}
	}()

	<-ctx.Done()
	appLogger.Info("Shutdown signal received")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		appLogger.Error("Graceful shutdown failed", zap.Error(err))
	}
	appLogger.Info("API Gateway stopped cleanly")
}
