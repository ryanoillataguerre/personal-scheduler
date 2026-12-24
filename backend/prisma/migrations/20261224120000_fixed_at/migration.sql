-- A task with a set date and time is an event: it stays put, and other work is
-- planned around it.
ALTER TABLE "tasks" ADD COLUMN "fixed_at" TEXT;
