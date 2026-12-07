-- Experience can be a fraction of a year (e.g. 0.2), and an admin can hide the question.
ALTER TABLE "InstructorApplication"
  ALTER COLUMN "experienceYears" TYPE DOUBLE PRECISION USING "experienceYears"::double precision,
  ALTER COLUMN "experienceYears" DROP NOT NULL;
ges