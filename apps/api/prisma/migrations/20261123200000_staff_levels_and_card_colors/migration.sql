-- Phase B: staff levels drive the card colours (architecture addendum v2, section 1).

-- CreateEnum
CREATE TYPE "StaffLevel" AS ENUM ('BLUE_COLLAR', 'WHITE_COLLAR', 'SUPERVISOR_SENIOR', 'MANAGER');
CREATE TYPE "FrontTemplate" AS ENUM ('ORANGE', 'BLUE', 'BLACK');
CREATE TYPE "BackColor" AS ENUM ('NAVY', 'TEAL', 'MAROON', 'WHITE');

-- The old column was free text ("Staff", "Supervisor", "Manager", "Director"). Map what is there
-- onto the four agreed levels; anything unrecognised becomes White Collar, which the Admin can
-- correct on the request.
ALTER TABLE "CardRequest" ALTER COLUMN "staffLevel" TYPE "StaffLevel" USING (
  CASE
    WHEN upper("staffLevel") LIKE '%MANAGER%' OR upper("staffLevel") LIKE '%DIRECTOR%' THEN 'MANAGER'
    WHEN upper("staffLevel") LIKE '%SUPERVISOR%' OR upper("staffLevel") LIKE '%SENIOR%' THEN 'SUPERVISOR_SENIOR'
    WHEN upper("staffLevel") LIKE '%BLUE%' THEN 'BLUE_COLLAR'
    ELSE 'WHITE_COLLAR'
  END
)::"StaffLevel";

-- AlterTable: the colours resolved at submit time.
ALTER TABLE "CardRequest" ADD COLUMN "frontTemplate" "FrontTemplate";
ALTER TABLE "CardRequest" ADD COLUMN "backColor" "BackColor";

-- CreateTable
CREATE TABLE "LevelColorRule" (
    "level" "StaffLevel" NOT NULL,
    "frontTemplate" "FrontTemplate" NOT NULL,
    "backColor" "BackColor" NOT NULL,
    "updatedById" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LevelColorRule_pkey" PRIMARY KEY ("level")
);

-- The defaults agreed with the owner on 23 November 2026.
INSERT INTO "LevelColorRule" ("level", "frontTemplate", "backColor", "updatedAt") VALUES
  ('MANAGER', 'BLUE', 'NAVY', CURRENT_TIMESTAMP),
  ('SUPERVISOR_SENIOR', 'BLACK', 'WHITE', CURRENT_TIMESTAMP),
  ('WHITE_COLLAR', 'ORANGE', 'TEAL', CURRENT_TIMESTAMP),
  ('BLUE_COLLAR', 'ORANGE', 'MAROON', CURRENT_TIMESTAMP);

-- The job-title colour rules are replaced by the level rules above.
UPDATE "PortalSetting" SET "value" = "value"::jsonb - 'jobTitleColors' WHERE "key" = 'portal';
