-- Sổ điểm của các mô hình. Chỉ thêm một bảng mới, không đụng tới bảng cũ.
-- Hoàn tác, sau khi đã quay lại bản code cũ:
--   DROP TABLE "EvalRun";
--   DELETE FROM "ModelVersion" WHERE "name" IN ('bien-do', 'phien-my');
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261227110000_eval_runs';
CREATE TABLE "EvalRun" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "dataHash" TEXT NOT NULL,
    "dataTo" TIMESTAMP(3) NOT NULL,
    "print" TEXT NOT NULL,
    "opened" BOOLEAN NOT NULL,
    "verdict" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    "rows" JSONB NOT NULL,
    "times" INTEGER NOT NULL DEFAULT 1,
    "code" TEXT NOT NULL,
    "ms" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvalRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EvalRun_versionId_dataHash_print_key" ON "EvalRun"("versionId", "dataHash", "print");

ALTER TABLE "EvalRun" ADD CONSTRAINT "EvalRun_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ModelVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
