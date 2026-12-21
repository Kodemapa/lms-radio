-- Live classes use Zoom meetings/webinars the instructor created in Zoom and pasted as a link.
-- The same meeting (e.g. a recurring one) may serve several classes, so its number is no longer unique.
DROP INDEX "LiveClass_zoomMeetingId_key";
CREATE INDEX "LiveClass_zoomMeetingId_idx" ON "LiveClass"("zoomMeetingId");

-- The pasted link (shown to staff only) and the configured Zoom account that owns the meeting.
ALTER TABLE "LiveClass" ADD COLUMN "zoomLink" TEXT,
ADD COLUMN "zoomAccountId" TEXT;
