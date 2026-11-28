-- Job titles belong to a department (addendum v2, section 3).
CREATE TABLE "JobTitle" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "departmentId" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "JobTitle_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "JobTitle_departmentId_name_key" ON "JobTitle"("departmentId", "name");
CREATE INDEX "JobTitle_departmentId_active_idx" ON "JobTitle"("departmentId", "active");

ALTER TABLE "JobTitle" ADD CONSTRAINT "JobTitle_departmentId_fkey"
    FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CardRequest" ADD COLUMN "jobTitleId" INTEGER;

-- Every job title already used in a request becomes a row, so existing data keeps working and the
-- Admin console starts with the titles the club actually uses.
INSERT INTO "JobTitle" ("name", "departmentId", "updatedAt")
SELECT DISTINCT "jobTitle", "departmentId", CURRENT_TIMESTAMP FROM "CardRequest"
ON CONFLICT DO NOTHING;

UPDATE "CardRequest" AS r
SET "jobTitleId" = t."id"
FROM "JobTitle" AS t
WHERE t."departmentId" = r."departmentId" AND t."name" = r."jobTitle";

ALTER TABLE "CardRequest" ADD CONSTRAINT "CardRequest_jobTitleId_fkey"
    FOREIGN KEY ("jobTitleId") REFERENCES "JobTitle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
