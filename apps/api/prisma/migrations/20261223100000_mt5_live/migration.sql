-- CreateTable
CREATE TABLE "Mt5Link" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "lossPct" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "offlineAlert" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Mt5Link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mt5Snapshot" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "login" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "history" JSONB,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "alertDay" TEXT,

    CONSTRAINT "Mt5Snapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Mt5Link_userId_key" ON "Mt5Link"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Mt5Link_keyHash_key" ON "Mt5Link"("keyHash");

-- CreateIndex
CREATE UNIQUE INDEX "Mt5Snapshot_userId_login_key" ON "Mt5Snapshot"("userId", "login");

-- AddForeignKey
ALTER TABLE "Mt5Link" ADD CONSTRAINT "Mt5Link_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mt5Snapshot" ADD CONSTRAINT "Mt5Snapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
