-- CreateEnum
CREATE TYPE "ReelProvider" AS ENUM ('YOUTUBE', 'INSTAGRAM', 'FACEBOOK');

-- CreateTable
CREATE TABLE "Reel" (
    "id" TEXT NOT NULL,
    "salonId" TEXT,
    "provider" "ReelProvider" NOT NULL,
    "videoId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Reel_salonId_active_idx" ON "Reel"("salonId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "Reel_salonId_provider_videoId_key" ON "Reel"("salonId", "provider", "videoId");

-- AddForeignKey
ALTER TABLE "Reel" ADD CONSTRAINT "Reel_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "Salon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

