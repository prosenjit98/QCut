-- QCut is open across India: a salon no longer needs a reference-data area or a PIN code.
ALTER TABLE "Salon" ALTER COLUMN "areaId" DROP NOT NULL;
ALTER TABLE "Salon" ALTER COLUMN "pinCode" DROP NOT NULL;

-- Optional relation: Prisma's default referential action becomes SET NULL.
ALTER TABLE "Salon" DROP CONSTRAINT "Salon_areaId_fkey";
ALTER TABLE "Salon" ADD CONSTRAINT "Salon_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "Area"("id") ON DELETE SET NULL ON UPDATE CASCADE;
