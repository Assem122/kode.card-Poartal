-- Phase A: keep both photo versions at print quality, and make the outbox safe to retry.

-- CreateEnum
CREATE TYPE "PhotoKind" AS ENUM ('ORIGINAL', 'EDITED');

-- CreateTable
CREATE TABLE "PhotoAsset" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "kind" "PhotoKind" NOT NULL,
    "storageKey" VARCHAR(500) NOT NULL,
    "mime" VARCHAR(40) NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "uploadedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PhotoAsset_requestId_kind_createdAt_idx" ON "PhotoAsset"("requestId", "kind", "createdAt");

-- AddForeignKey
ALTER TABLE "PhotoAsset" ADD CONSTRAINT "PhotoAsset_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "CardRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Carry any photo stored by the previous single-column design over as an ORIGINAL asset.
-- The old pipeline always wrote a 470x500 JPEG, so those dimensions are recorded here.
INSERT INTO "PhotoAsset" ("requestId", "kind", "storageKey", "mime", "width", "height", "bytes", "sha256", "createdAt")
SELECT "id", 'ORIGINAL', "photoPath", 'image/jpeg', 470, 500, 0, COALESCE(NULLIF(split_part(split_part("photoPath", '-', 2), '.', 1), ''), ''), "createdAt"
FROM "CardRequest"
WHERE "photoPath" IS NOT NULL;

-- DropColumn: the request no longer points at one photo file.
ALTER TABLE "CardRequest" DROP COLUMN "photoPath";

-- Only one open request per employee. Printed requests stay in the archive, so a later
-- card for the same employee is allowed once the previous one is printed.
CREATE UNIQUE INDEX "CardRequest_employeeId_open_key" ON "CardRequest"("employeeId") WHERE "status" <> 'PRINTED';
