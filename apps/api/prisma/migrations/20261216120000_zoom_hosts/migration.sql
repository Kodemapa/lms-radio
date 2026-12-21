-- Zoom hosts: meetings and webinars, and each class's booking of a licensed Zoom host.

-- CreateEnum
CREATE TYPE "LiveFormat" AS ENUM ('MEETING', 'WEBINAR');

-- AlterTable
ALTER TABLE "LiveClass" ADD COLUMN "format" "LiveFormat" NOT NULL DEFAULT 'MEETING';

-- CreateTable
CREATE TABLE "ZoomHostBooking" (
    "id" UUID NOT NULL,
    "liveClassId" UUID NOT NULL,
    "hostKey" TEXT NOT NULL,
    "zoomUser" TEXT NOT NULL,
    "zoomAccountId" TEXT NOT NULL,
    "format" "LiveFormat" NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ZoomHostBooking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ZoomHostBooking_liveClassId_key" ON "ZoomHostBooking"("liveClassId");

-- CreateIndex
CREATE INDEX "ZoomHostBooking_hostKey_endsAt_idx" ON "ZoomHostBooking"("hostKey", "endsAt");

-- AddForeignKey
ALTER TABLE "ZoomHostBooking" ADD CONSTRAINT "ZoomHostBooking_liveClassId_fkey" FOREIGN KEY ("liveClassId") REFERENCES "LiveClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
