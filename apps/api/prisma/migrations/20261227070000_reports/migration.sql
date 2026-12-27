-- Báo cáo hằng ngày và phiên bản của thứ đã viết ra nó. Chỉ thêm hai bảng mới, không đụng tới bảng cũ.
-- Hoàn tác, sau khi đã quay lại bản code cũ:
--   DROP TABLE "AnalysisReport", "ModelVersion";
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261227070000_reports';
CREATE TABLE "ModelVersion" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "params" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModelVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AnalysisReport" (
    "id" TEXT NOT NULL,
    "runId" TEXT,
    "versionId" TEXT NOT NULL,
    "by" TEXT NOT NULL,
    "asOf" TIMESTAMP(3) NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "lean" INTEGER NOT NULL,
    "level" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "tokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ret1" DOUBLE PRECISION,
    "ret3" DOUBLE PRECISION,
    "ret5" DOUBLE PRECISION,
    "outcome" TEXT,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "AnalysisReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ModelVersion_name_version_model_hash_key" ON "ModelVersion"("name", "version", "model", "hash");

CREATE UNIQUE INDEX "AnalysisReport_runId_key" ON "AnalysisReport"("runId");

CREATE INDEX "AnalysisReport_createdAt_idx" ON "AnalysisReport"("createdAt");

ALTER TABLE "AnalysisReport" ADD CONSTRAINT "AnalysisReport_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AnalysisReport" ADD CONSTRAINT "AnalysisReport_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ModelVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
