-- AlterTable
ALTER TABLE "Salon" ADD COLUMN     "infoOnly" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Salon_infoOnly_idx" ON "Salon"("infoOnly");

