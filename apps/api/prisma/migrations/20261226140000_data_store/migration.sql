-- Kho nến và sổ sự cố dữ liệu. Chỉ thêm hai bảng mới, không đụng tới bảng cũ.
-- Hoàn tác, sau khi đã quay lại bản code cũ:
--   DROP TABLE "CandleBlock", "HealthEvent";
--   DELETE FROM "AppSetting" WHERE key LIKE 'data:%';
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261226140000_data_store';
CREATE TABLE "CandleBlock" (
    "symbol" TEXT NOT NULL,
    "tf" TEXT NOT NULL,
    "start" INTEGER NOT NULL,
    "n" INTEGER NOT NULL,
    "first" INTEGER NOT NULL,
    "last" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CandleBlock_pkey" PRIMARY KEY ("symbol", "tf", "start")
);

CREATE TABLE "HealthEvent" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "firstAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "HealthEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HealthEvent_key_idx" ON "HealthEvent"("key");

CREATE INDEX "HealthEvent_lastAt_idx" ON "HealthEvent"("lastAt");
