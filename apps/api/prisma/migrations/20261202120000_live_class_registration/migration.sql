-- LMS-13: registration forms for live classes. Additive only: existing classes get
-- registrationMode OFF, which keeps today's behaviour (every enrolled learner may join).

-- CreateEnum
CREATE TYPE "LiveRegistrationMode" AS ENUM ('OFF', 'ENROLLED', 'OPEN');

-- AlterTable
ALTER TABLE "LiveClass" ADD COLUMN     "registrationCapacity" INTEGER,
ADD COLUMN     "registrationClosesAt" TIMESTAMP(3),
ADD COLUMN     "registrationFields" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "registrationMode" "LiveRegistrationMode" NOT NULL DEFAULT 'OFF';

-- CreateTable
CREATE TABLE "LiveRegistration" (
    "id" UUID NOT NULL,
    "liveClassId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LiveRegistration_userId_idx" ON "LiveRegistration"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "LiveRegistration_liveClassId_userId_key" ON "LiveRegistration"("liveClassId", "userId");

-- AddForeignKey
ALTER TABLE "LiveRegistration" ADD CONSTRAINT "LiveRegistration_liveClassId_fkey" FOREIGN KEY ("liveClassId") REFERENCES "LiveClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveRegistration" ADD CONSTRAINT "LiveRegistration_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

