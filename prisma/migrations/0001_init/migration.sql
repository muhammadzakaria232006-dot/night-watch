-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "night_start" TIMESTAMPTZ(3) NOT NULL,
    "night_end" TIMESTAMPTZ(3) NOT NULL,
    "hold_capacity_per_hour" INTEGER NOT NULL,
    "gap_timeout_ms" INTEGER NOT NULL,
    "next_seq" INTEGER NOT NULL DEFAULT 1,
    "ended" BOOLEAN NOT NULL DEFAULT false,
    "active_ruleset_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "balance" BIGINT NOT NULL,
    "opening_balance" BIGINT NOT NULL,
    "frozen" BOOLEAN NOT NULL DEFAULT false,
    "frozen_at_seq" INTEGER,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rulesets" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "version" TEXT NOT NULL,
    "default_decision" TEXT NOT NULL,
    "default_reason" TEXT NOT NULL,
    "raw_json" TEXT NOT NULL,
    "compiled_json" TEXT NOT NULL,
    "referenced_facts" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rulesets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "ts" TIMESTAMPTZ(3) NOT NULL,
    "ts_ms" BIGINT NOT NULL,
    "account_id" TEXT,
    "customer_id" TEXT,
    "card_id" TEXT,
    "device_id" TEXT,
    "counterparty_account_id" TEXT,
    "beneficiary_account_id" TEXT,
    "agent_id" TEXT,
    "amount" BIGINT,
    "success" BOOLEAN,
    "memo" TEXT,
    "method" TEXT,
    "new_device_id" TEXT,
    "counterparty_first_seen" TEXT,
    "decision" TEXT NOT NULL,
    "payload" TEXT NOT NULL,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_responses" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "canonical_payload" TEXT NOT NULL,
    "status_code" INTEGER NOT NULL,
    "response_body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skipped_seqs" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "skipped_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skipped_seqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gap_waiters" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "arrived" BOOLEAN NOT NULL DEFAULT false,
    "deadline_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "gap_waiters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holds" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "event_seq" INTEGER NOT NULL,
    "account_id" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "counterparty_account_id" TEXT,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolved_at_seq" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "freezes" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "triggered_at_seq" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "freezes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "confirmed_fraud_payees" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "counterparty_account_id" TEXT NOT NULL,
    "verdict_seq" INTEGER NOT NULL,
    "transfer_seq" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "confirmed_fraud_payees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hourly_hold_usages" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "dhaka_hour_key" TEXT NOT NULL,
    "holds_used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "hourly_hold_usages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "accounts_session_id_customer_id_idx" ON "accounts"("session_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_session_id_account_id_key" ON "accounts"("session_id", "account_id");

-- CreateIndex
CREATE INDEX "rulesets_session_id_seq_idx" ON "rulesets"("session_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "rulesets_session_id_seq_key" ON "rulesets"("session_id", "seq");

-- CreateIndex
CREATE INDEX "events_session_id_ts_ms_idx" ON "events"("session_id", "ts_ms");

-- CreateIndex
CREATE INDEX "events_session_id_account_id_ts_ms_idx" ON "events"("session_id", "account_id", "ts_ms");

-- CreateIndex
CREATE INDEX "events_session_id_customer_id_ts_ms_idx" ON "events"("session_id", "customer_id", "ts_ms");

-- CreateIndex
CREATE INDEX "events_session_id_card_id_ts_ms_idx" ON "events"("session_id", "card_id", "ts_ms");

-- CreateIndex
CREATE INDEX "events_session_id_device_id_ts_ms_idx" ON "events"("session_id", "device_id", "ts_ms");

-- CreateIndex
CREATE INDEX "events_session_id_counterparty_account_id_ts_ms_idx" ON "events"("session_id", "counterparty_account_id", "ts_ms");

-- CreateIndex
CREATE UNIQUE INDEX "events_session_id_seq_key" ON "events"("session_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "event_responses_session_id_seq_key" ON "event_responses"("session_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "skipped_seqs_session_id_seq_key" ON "skipped_seqs"("session_id", "seq");

-- CreateIndex
CREATE INDEX "gap_waiters_session_id_deadline_at_idx" ON "gap_waiters"("session_id", "deadline_at");

-- CreateIndex
CREATE UNIQUE INDEX "gap_waiters_session_id_seq_key" ON "gap_waiters"("session_id", "seq");

-- CreateIndex
CREATE INDEX "holds_session_id_status_idx" ON "holds"("session_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "holds_session_id_event_seq_key" ON "holds"("session_id", "event_seq");

-- CreateIndex
CREATE UNIQUE INDEX "freezes_session_id_account_id_key" ON "freezes"("session_id", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "confirmed_fraud_payees_session_id_counterparty_account_id_key" ON "confirmed_fraud_payees"("session_id", "counterparty_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "hourly_hold_usages_session_id_dhaka_hour_key_key" ON "hourly_hold_usages"("session_id", "dhaka_hour_key");

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rulesets" ADD CONSTRAINT "rulesets_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_responses" ADD CONSTRAINT "event_responses_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skipped_seqs" ADD CONSTRAINT "skipped_seqs_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gap_waiters" ADD CONSTRAINT "gap_waiters_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holds" ADD CONSTRAINT "holds_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freezes" ADD CONSTRAINT "freezes_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "confirmed_fraud_payees" ADD CONSTRAINT "confirmed_fraud_payees_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hourly_hold_usages" ADD CONSTRAINT "hourly_hold_usages_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

