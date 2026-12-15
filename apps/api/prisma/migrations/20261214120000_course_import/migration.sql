-- Bulk course import from Excel (docs/02-ARCHITECTURE.md, "Decisions log: bulk course import").
-- All columns are nullable or defaulted: existing rows are untouched and keep working.

-- Course: the workbook's course_key, unique per instructor (NULLs never collide).
ALTER TABLE "Course" ADD COLUMN "importKey" TEXT;
CREATE UNIQUE INDEX "Course_instructorId_importKey_key" ON "Course"("instructorId", "importKey");

-- Chapter: the workbook's chapter_key (or lower-cased title), only on chapters the import created.
ALTER TABLE "Chapter" ADD COLUMN "importKey" TEXT;
CREATE UNIQUE INDEX "Chapter_courseId_importKey_key" ON "Chapter"("courseId", "importKey");

-- Lesson: the workbook's lesson_key, unique within the course.
ALTER TABLE "Lesson" ADD COLUMN "importKey" TEXT;
CREATE UNIQUE INDEX "Lesson_courseId_importKey_key" ON "Lesson"("courseId", "importKey");

-- Questions from the Questions sheet, so a re-upload replaces only those.
ALTER TABLE "BankQuestion" ADD COLUMN "imported" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "QuizQuestion" ADD COLUMN "imported" BOOLEAN NOT NULL DEFAULT false;
