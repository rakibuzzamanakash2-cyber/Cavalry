-- Email verification becomes required (ADR 0020). Accounts created before
-- this change could not verify, so they are treated as verified.
UPDATE "user" SET "email_verified" = TRUE WHERE "email_verified" = FALSE;

-- CreateTable
CREATE TABLE "session_history" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "browser" TEXT,
    "os" TEXT,
    "device" TEXT,
    "ip_address" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(6),

    CONSTRAINT "session_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "session_history_session_id_key" ON "session_history"("session_id");

-- CreateIndex
CREATE INDEX "session_history_user_id_created_at_idx" ON "session_history"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "session_history" ADD CONSTRAINT "session_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
