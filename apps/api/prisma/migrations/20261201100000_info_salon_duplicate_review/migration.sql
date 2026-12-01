-- AlterTable
ALTER TABLE "Salon" ADD COLUMN     "duplicateReviewedAt" TIMESTAMP(3),
ADD COLUMN     "possibleDuplicateOfId" TEXT;

