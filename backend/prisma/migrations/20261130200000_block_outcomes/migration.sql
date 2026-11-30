-- CreateEnum
CREATE TYPE "OutcomeKind" AS ENUM ('Missed', 'Skipped');

-- CreateTable
CREATE TABLE "block_outcomes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "task_id" TEXT,
    "habit_id" TEXT,
    "title" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "kind" "OutcomeKind" NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3) NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "block_outcomes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "block_outcomes_user_id_start_idx" ON "block_outcomes"("user_id", "start");

-- AddForeignKey
ALTER TABLE "block_outcomes" ADD CONSTRAINT "block_outcomes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "block_outcomes" ADD CONSTRAINT "block_outcomes_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "block_outcomes" ADD CONSTRAINT "block_outcomes_habit_id_fkey" FOREIGN KEY ("habit_id") REFERENCES "habits"("id") ON DELETE SET NULL ON UPDATE CASCADE;
