-- A course that switches from free to paid stops giving access to learners who joined it
-- free: each enrolment records how it was obtained. Existing enrolments backed by a completed
-- payment become PAID; all others FREE. Nothing is deleted (progress stays).

-- CreateEnum
CREATE TYPE "EnrollmentSource" AS ENUM ('FREE', 'PAID');

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'COURSE_NOW_PAID';

-- AlterTable
ALTER TABLE "Enrollment" ADD COLUMN     "source" "EnrollmentSource" NOT NULL DEFAULT 'FREE';


-- Backfill: enrolments paid through the gateway.
UPDATE "Enrollment" e SET "source" = 'PAID'
FROM "Payment" p
WHERE p."userId" = e."userId" AND p."courseId" = e."courseId" AND p."status" = 'PAID';
