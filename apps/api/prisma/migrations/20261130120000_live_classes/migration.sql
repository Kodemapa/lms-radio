-- CreateEnum
CREATE TYPE "LiveClassStatus" AS ENUM ('SCHEDULED', 'LIVE', 'ENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LiveProvider" AS ENUM ('ZOOM', 'MOCK');

-- CreateEnum
CREATE TYPE "LiveAttendanceSource" AS ENUM ('ZOOM', 'HEARTBEAT');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationKind" ADD VALUE 'LIVE_CLASS_SCHEDULED';
ALTER TYPE "NotificationKind" ADD VALUE 'LIVE_CLASS_RESCHEDULED';
ALTER TYPE "NotificationKind" ADD VALUE 'LIVE_CLASS_CANCELLED';
ALTER TYPE "NotificationKind" ADD VALUE 'LIVE_CLASS_STARTED';

-- AlterTable
ALTER TABLE "QuizAttempt" ADD COLUMN     "liveQuizLaunchId" UUID;

-- CreateTable
CREATE TABLE "LiveClass" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "lessonId" UUID,
    "hostId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "durationMin" INTEGER NOT NULL,
    "status" "LiveClassStatus" NOT NULL DEFAULT 'SCHEDULED',
    "provider" "LiveProvider" NOT NULL,
    "zoomMeetingId" TEXT,
    "zoomPassword" TEXT,
    "completionPercent" INTEGER NOT NULL DEFAULT 75,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveClass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveQuestion" (
    "id" UUID NOT NULL,
    "liveClassId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "answer" TEXT,
    "answeredById" UUID,
    "answeredAt" TIMESTAMP(3),
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveAttendanceSegment" (
    "id" UUID NOT NULL,
    "liveClassId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "source" "LiveAttendanceSource" NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL,
    "leftAt" TIMESTAMP(3),
    "participantId" TEXT,

    CONSTRAINT "LiveAttendanceSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveAttendance" (
    "liveClassId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "firstJoinAt" TIMESTAMP(3) NOT NULL,
    "lastLeaveAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "percent" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveAttendance_pkey" PRIMARY KEY ("liveClassId","userId")
);

-- CreateTable
CREATE TABLE "LiveQuizLaunch" (
    "id" UUID NOT NULL,
    "liveClassId" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "launchedById" UUID,
    "launchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closesAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "LiveQuizLaunch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LiveClass_zoomMeetingId_key" ON "LiveClass"("zoomMeetingId");

-- CreateIndex
CREATE INDEX "LiveClass_courseId_startsAt_idx" ON "LiveClass"("courseId", "startsAt");

-- CreateIndex
CREATE INDEX "LiveClass_status_startsAt_idx" ON "LiveClass"("status", "startsAt");

-- CreateIndex
CREATE INDEX "LiveClass_lessonId_idx" ON "LiveClass"("lessonId");

-- CreateIndex
CREATE INDEX "LiveQuestion_liveClassId_createdAt_idx" ON "LiveQuestion"("liveClassId", "createdAt");

-- CreateIndex
CREATE INDEX "LiveAttendanceSegment_liveClassId_userId_source_idx" ON "LiveAttendanceSegment"("liveClassId", "userId", "source");

-- CreateIndex
CREATE INDEX "LiveQuizLaunch_liveClassId_launchedAt_idx" ON "LiveQuizLaunch"("liveClassId", "launchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "QuizAttempt_liveQuizLaunchId_userId_key" ON "QuizAttempt"("liveQuizLaunchId", "userId");

-- AddForeignKey
ALTER TABLE "QuizAttempt" ADD CONSTRAINT "QuizAttempt_liveQuizLaunchId_fkey" FOREIGN KEY ("liveQuizLaunchId") REFERENCES "LiveQuizLaunch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveClass" ADD CONSTRAINT "LiveClass_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveClass" ADD CONSTRAINT "LiveClass_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveClass" ADD CONSTRAINT "LiveClass_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_liveClassId_fkey" FOREIGN KEY ("liveClassId") REFERENCES "LiveClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_answeredById_fkey" FOREIGN KEY ("answeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveAttendanceSegment" ADD CONSTRAINT "LiveAttendanceSegment_liveClassId_fkey" FOREIGN KEY ("liveClassId") REFERENCES "LiveClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveAttendanceSegment" ADD CONSTRAINT "LiveAttendanceSegment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveAttendance" ADD CONSTRAINT "LiveAttendance_liveClassId_fkey" FOREIGN KEY ("liveClassId") REFERENCES "LiveClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveAttendance" ADD CONSTRAINT "LiveAttendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveQuizLaunch" ADD CONSTRAINT "LiveQuizLaunch_liveClassId_fkey" FOREIGN KEY ("liveClassId") REFERENCES "LiveClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveQuizLaunch" ADD CONSTRAINT "LiveQuizLaunch_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveQuizLaunch" ADD CONSTRAINT "LiveQuizLaunch_launchedById_fkey" FOREIGN KEY ("launchedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

