-- Zoom ownership: the host user id and creation time Zoom returned when the LMS created a class's
-- meeting or webinar. The API checks both against Zoom before it updates, deletes or ends one.

-- AlterTable
ALTER TABLE "LiveClass" ADD COLUMN "zoomHostId" TEXT,
ADD COLUMN "zoomCreatedAt" TIMESTAMP(3);
