-- Sign-in with Microsoft. Calendar access is no longer Google's alone, so its
-- table is renamed, not dropped and made again: every row, and the calendar
-- connection it holds, is kept. The names below are the ones Prisma gives a
-- table called calendar_accounts, so the schema and the database agree.

-- AlterTable
ALTER TABLE "google_accounts" RENAME TO "calendar_accounts";
ALTER TABLE "calendar_accounts" RENAME CONSTRAINT "google_accounts_pkey" TO "calendar_accounts_pkey";
ALTER TABLE "calendar_accounts" RENAME CONSTRAINT "google_accounts_user_id_fkey" TO "calendar_accounts_user_id_fkey";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "microsoft_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "users_microsoft_id_key" ON "users"("microsoft_id");
