-- CreateTable
CREATE TABLE "ThesisLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "tradeDate" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "price" DOUBLE PRECISION NOT NULL,
    "dir" TEXT,
    "score" DOUBLE PRECISION NOT NULL,
    "grade" TEXT NOT NULL,
    "standAside" BOOLEAN NOT NULL,
    "invalidation" DOUBLE PRECISION,
    "target" DOUBLE PRECISION,
    "factors" JSONB NOT NULL,
    "ret1" DOUBLE PRECISION,
    "ret3" DOUBLE PRECISION,
    "ret5" DOUBLE PRECISION,
    "outcome" TEXT,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "ThesisLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ThesisLog_userId_symbol_tradeDate_key" ON "ThesisLog"("userId", "symbol", "tradeDate");

-- CreateIndex
CREATE INDEX "ThesisLog_userId_createdAt_idx" ON "ThesisLog"("userId", "createdAt");
