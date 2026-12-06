package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"go.uber.org/zap"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	platformconfig "tradedrift/platform/config"
	platformjwt "tradedrift/platform/jwt"
	platformlogger "tradedrift/platform/logger"
	platformpg "tradedrift/platform/postgres"
	"tradedrift/services/admin/internal/client"
	"tradedrift/services/admin/internal/config"
	"tradedrift/services/admin/internal/handler"
	postgresRepo "tradedrift/services/admin/internal/repository/postgres"
	"tradedrift/services/admin/internal/service"
)

func main() {
	// 1. Load environment: Process Env > services/admin/.env > .env
	platformconfig.LoadEnv("services/admin/.env", ".env")

	// 2. Config (Fail-fast validation on critical secrets and bounded intervals)
	cfg, err := config.Load()
	if err != nil {
		fmt.Printf("Fatal configuration error: %v\n", err)
		os.Exit(1)
	}

	// 3. Logger (Platform-standard structured JSON with dynamic log level)
	log := platformlogger.New(cfg.LogLevel)
	defer log.Sync()
	log.Info("Starting TradeDrift Admin Service...", zap.String("log_level", cfg.LogLevel))

	// 4. Root shutdown context
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// 5. Database Migrations (Fail-fast: do not continue if migrations fail)
	migrationDir := "migrations"
	if _, err := os.Stat(migrationDir); os.IsNotExist(err) {
		migrationDir = "services/admin/migrations"
	}
	log.Info("Running admin database migrations...", zap.String("dir", migrationDir))
	if err := platformpg.RunMigrations(cfg.PostgresDSN, migrationDir); err != nil {
		log.Fatal("Could not apply database migrations; halting startup", zap.Error(err))
	}

	// 6. Database Connection Pool (Pooled with verified startup reachability via ping)
	dbPool, err := platformpg.NewPool(ctx, cfg.PostgresDSN, platformpg.PoolConfig{
		MaxConns: 25,
		MinConns: 5,
	})
	if err != nil {
		log.Fatal("Failed to connect to PostgreSQL", zap.Error(err))
	}

	// 6. Repositories
	txMgr := postgresRepo.NewTxManager(dbPool)
	opsRepo := postgresRepo.NewOperationsRepo(dbPool)
	outboxRepo := postgresRepo.NewOutboxRepo(dbPool)
	sagaRepo := postgresRepo.NewSagaRepo(dbPool)
	incidentRepo := postgresRepo.NewIncidentRepo(dbPool)
	auditRepo := postgresRepo.NewAuditRepo(dbPool)

	// 7. gRPC Clients (Fail-fast: verify client creation succeeds)
	authCli, err := client.NewAuthClient(cfg.AuthGRPCAddr)
	if err != nil {
		log.Fatal("Failed to initialize Auth gRPC client", zap.String("addr", cfg.AuthGRPCAddr), zap.Error(err))
	}

	walletCli, err := client.NewWalletClient(cfg.WalletGRPCAddr)
	if err != nil {
		log.Fatal("Failed to initialize Wallet gRPC client", zap.String("addr", cfg.WalletGRPCAddr), zap.Error(err))
	}

	// 7b. Redis Client (Circuit Breaker Cache & Enforcement State)
	redisClient := redis.NewClient(&redis.Options{
		Addr: cfg.RedisAddr,
	})
	pingCtx, pingCancel := context.WithTimeout(ctx, 5*time.Second)
	if err := redisClient.Ping(pingCtx).Err(); err != nil {
		pingCancel()
		log.Fatal("Failed to connect to Redis", zap.String("addr", cfg.RedisAddr), zap.Error(err))
	}
	pingCancel()
	log.Info("Connected to Redis successfully", zap.String("addr", cfg.RedisAddr))

	// 8. Services
	adminSvc := service.NewAdminService(txMgr, opsRepo, authCli, walletCli, redisClient, log)
	if err := adminSvc.ReconstructMarketState(ctx); err != nil {
		log.Fatal("Could not reconstruct market halt state from persistent operations; halting startup", zap.Error(err))
	}

	// 8b. Anti-Drift State Reconciler (SCAN-based, bi-directional self-healing)
	reconciler := service.NewStateReconciler(opsRepo, authCli, redisClient, cfg.ReconciliationInterval, log)
	reconcileCtx, reconcileCancel := context.WithTimeout(ctx, 15*time.Second)
	if err := reconciler.ReconcileOnce(reconcileCtx); err != nil {
		log.Warn("Admin Service: startup anti-drift reconciliation warning (will self-heal in background)", zap.Error(err))
	} else {
		log.Info("Admin Service: startup anti-drift reconciliation completed successfully")
	}
	reconcileCancel()

	topologyEng := service.NewTopologyEngine()
	incidentSvc := service.NewIncidentService(incidentRepo, auditRepo, topologyEng, log)
	analyticsSvc := service.NewAnalyticsService(opsRepo, auditRepo, log)

	// 9. Background Workers
	outboxPub := service.NewOutboxPublisher(outboxRepo, cfg.KafkaBrokers, log, cfg.OutboxInterval)
	outboxPub.Start(ctx)

	sagaWorker := service.NewSagaWorker(txMgr, sagaRepo, opsRepo, authCli, log, cfg.SagaInterval)
	sagaWorker.Start(ctx)

	reconciler.Start(ctx)

	healthWorkerCfg := service.HealthWorkerConfig{
		AuthGRPCAddr:   cfg.AuthGRPCAddr,
		WalletGRPCAddr: cfg.WalletGRPCAddr,
		TradeHealthURL: cfg.TradeHealthURL,
		PortHealthURL:  cfg.PortHealthURL,
		LiqHealthURL:   cfg.LiqHealthURL,
		NotifHealthURL: cfg.NotifHealthURL,
		KafkaBrokers:   cfg.SplitKafkaBrokers(),
	}
	healthWorker := service.NewHealthWorker(dbPool, authCli, walletCli, outboxRepo, sagaRepo, healthWorkerCfg, log, cfg.HealthInterval)
	healthWorker.SetIncidentRepo(incidentRepo)
	healthWorker.SetRedisClient(redisClient)
	topologyEng.SetHealthWorker(healthWorker)
	healthWorker.Start(ctx)

	// 10. HTTP Layer
	healthCfg := handler.HealthConfig{
		AuthGRPCAddr:   cfg.AuthGRPCAddr,
		WalletGRPCAddr: cfg.WalletGRPCAddr,
		TradeHealthURL: cfg.TradeHealthURL,
		PortHealthURL:  cfg.PortHealthURL,
		LiqHealthURL:   cfg.LiqHealthURL,
		NotifHealthURL: cfg.NotifHealthURL,
		KafkaBrokers:   cfg.SplitKafkaBrokers(),
	}
	healthHdr := handler.NewHealthHandler(dbPool, authCli, walletCli, outboxRepo, sagaRepo, healthCfg, log)
	healthHdr.SetHealthWorker(healthWorker)
	adminHdr := handler.NewAdminHandler(adminSvc, log)
	incidentHdr := handler.NewIncidentHandler(incidentSvc, log)
	analyticsHdr := handler.NewAnalyticsHandler(analyticsSvc, log)
	topologyHdr := handler.NewTopologyHandler(topologyEng, log)

	var authPool *pgxpool.Pool
	if cfg.AuthPostgresDSN != "" {
		pool, poolErr := platformpg.NewPool(ctx, cfg.AuthPostgresDSN, platformpg.PoolConfig{
			MaxConns: 5,
			MinConns: 1,
		})
		if poolErr != nil {
			log.Warn("Admin Service: AUTH_POSTGRES_DSN pool unavailable; GET /api/v1/admin/users disabled", zap.Error(poolErr))
		} else {
			authPool = pool
			defer authPool.Close()
			adminHdr.SetAuthPool(authPool)
		}
	}
	userHdr := handler.NewUserHandler(authPool, log)

	jwtValidator := platformjwt.NewHMACValidator([]byte(cfg.JWTSecret))

	router := handler.NewRouter(
		adminHdr,
		healthHdr,
		jwtValidator,
		log,
		handler.WithIncidentHandler(incidentHdr),
		handler.WithAnalyticsHandler(analyticsHdr),
		handler.WithTopologyHandler(topologyHdr),
		handler.WithUserHandler(userHdr),
	)

	srv := &http.Server{
		Addr:         fmt.Sprintf(":%s", cfg.Port),
		Handler:      router,
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 10 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		log.Info("Admin Service listening for requests", zap.String("addr", srv.Addr))
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal("HTTP server failed", zap.Error(err))
		}
	}()

	// 11. Coordinated Graceful Shutdown
	<-ctx.Done()
	log.Info("Shutdown signal received: initiating graceful drainage...")

	// Step A: Immediately mark readiness as 503 so load balancers stop sending traffic
	healthHdr.SetShuttingDown()
	log.Info("Readiness probe set to 503 (shutting down)")

	// Step B: Drain in-flight HTTP requests
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Error("HTTP server shutdown error", zap.Error(err))
	}
	log.Info("HTTP server drained")

	// Step C: Stop background workers and wait for active batches to finish
	log.Info("Stopping background workers...")
	reconciler.Stop()
	log.Info("State reconciler stopped cleanly")
	healthWorker.Stop()
	log.Info("Health worker stopped cleanly")
	sagaWorker.Stop()
	log.Info("Saga worker stopped cleanly")
	outboxPub.Stop()
	log.Info("Outbox publisher stopped and flushed")

	// Step D: Close downstream gRPC clients and Redis
	_ = authCli.Close()
	_ = walletCli.Close()
	_ = redisClient.Close()

	// Step E: Close PostgreSQL connection pool
	dbPool.Close()

	log.Info("Admin Service terminated cleanly")
}
