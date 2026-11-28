-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('Open', 'Done', 'Lapsed');

-- CreateEnum
CREATE TYPE "BlockStatus" AS ENUM ('Planned', 'Done');

-- CreateEnum
CREATE TYPE "HabitKind" AS ENUM ('Daily', 'Days', 'Hours');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT,
    "display_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_settings" (
    "user_id" TEXT NOT NULL,
    "zone" TEXT NOT NULL DEFAULT 'America/Los_Angeles',
    "grace_min" INTEGER NOT NULL DEFAULT 15,
    "horizon_days" INTEGER NOT NULL DEFAULT 14,
    "buffer_min" INTEGER NOT NULL DEFAULT 0,
    "reminder_min" INTEGER DEFAULT 0,
    "busy_calendars" TEXT[] DEFAULT ARRAY['primary']::TEXT[],
    "deadline_cushion_hours" INTEGER NOT NULL DEFAULT 24,
    "hours" JSONB NOT NULL,
    "plan" JSONB,

    CONSTRAINT "user_settings_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "google_accounts" (
    "user_id" TEXT NOT NULL,
    "tokens" JSONB NOT NULL,
    "calendar_id" TEXT,

    CONSTRAINT "google_accounts_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 2,
    "duration_min" INTEGER NOT NULL,
    "done_min" INTEGER NOT NULL DEFAULT 0,
    "min_chunk_min" INTEGER NOT NULL,
    "max_chunk_min" INTEGER,
    "max_per_day_min" INTEGER,
    "allowed_blocks" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT NOT NULL DEFAULT '',
    "status" "TaskStatus" NOT NULL DEFAULT 'Open',
    "missed_count" INTEGER NOT NULL DEFAULT 0,
    "due_date" TEXT,
    "start_date" TEXT,
    "not_before" TIMESTAMP(3),
    "habit_id" TEXT,
    "period_start" TIMESTAMP(3),
    "period_end" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blocks" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3) NOT NULL,
    "status" "BlockStatus" NOT NULL DEFAULT 'Planned',
    "event_id" TEXT,
    "synced" BOOLEAN NOT NULL DEFAULT false,
    "credit_min" INTEGER,

    CONSTRAINT "blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "habits" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" "HabitKind" NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 2,
    "session_min" INTEGER NOT NULL DEFAULT 30,
    "days_per_week" INTEGER NOT NULL DEFAULT 3,
    "weekly_min" INTEGER NOT NULL DEFAULT 300,
    "min_chunk_min" INTEGER NOT NULL DEFAULT 30,
    "max_per_day_min" INTEGER,
    "allowed_blocks" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "days" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "time_from" TEXT,
    "time_to" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "habits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pending_event_deletes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,

    CONSTRAINT "pending_event_deletes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "tasks_user_id_status_idx" ON "tasks"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_habit_id_period_start_key" ON "tasks"("habit_id", "period_start");

-- CreateIndex
CREATE INDEX "blocks_user_id_start_idx" ON "blocks"("user_id", "start");

-- CreateIndex
CREATE INDEX "blocks_task_id_idx" ON "blocks"("task_id");

-- CreateIndex
CREATE INDEX "habits_user_id_idx" ON "habits"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "pending_event_deletes_user_id_event_id_key" ON "pending_event_deletes"("user_id", "event_id");

-- AddForeignKey
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "google_accounts" ADD CONSTRAINT "google_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_habit_id_fkey" FOREIGN KEY ("habit_id") REFERENCES "habits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "habits" ADD CONSTRAINT "habits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_event_deletes" ADD CONSTRAINT "pending_event_deletes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
