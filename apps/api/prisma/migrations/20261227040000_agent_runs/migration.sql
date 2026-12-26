-- Nhật ký các agent phân tích. Chỉ thêm hai bảng mới, không đụng tới bảng cũ.
-- Hoàn tác, sau khi đã quay lại bản code cũ:
--   DROP TABLE "AgentStep", "AgentRun";
--   DELETE FROM "AppSetting" WHERE key LIKE 'agents:%';
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261227040000_agent_runs';
CREATE TABLE "AgentRun" (
    "id" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "slot" TEXT,
    "status" TEXT NOT NULL,
    "asOf" TIMESTAMP(3),
    "verdict" TEXT,
    "lean" INTEGER,
    "level" TEXT,
    "price" DOUBLE PRECISION,
    "text" TEXT,
    "error" TEXT,
    "ms" INTEGER,
    "version" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "AgentRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AgentStep" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "n" INTEGER NOT NULL,
    "agent" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "ms" INTEGER NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "tokens" INTEGER NOT NULL DEFAULT 0,
    "input" JSONB,
    "output" JSONB,
    "issues" JSONB NOT NULL,
    "error" TEXT,

    CONSTRAINT "AgentStep_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AgentRun_slot_key" ON "AgentRun"("slot");

CREATE INDEX "AgentRun_startedAt_idx" ON "AgentRun"("startedAt");

CREATE UNIQUE INDEX "AgentStep_runId_n_key" ON "AgentStep"("runId", "n");

ALTER TABLE "AgentStep" ADD CONSTRAINT "AgentStep_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
