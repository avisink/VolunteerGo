-- SRS v3.0 / A8 data model: replaces the prototype schema (D-API-010).
-- The prototype's data is dropped, not migrated: the scraped listings and the
-- throwaway test users don't fit the new required fields (project owner's
-- decision of 2026-12-13; CR-2026-19 retires assumption AS-6). Run
-- `npm run seed` afterwards.

-- DropPrototypeTables
DROP TABLE IF EXISTS "_UserOpportunities" CASCADE;
DROP TABLE IF EXISTS "_SavedOpportunities" CASCADE;
DROP TABLE IF EXISTS "_UserFriends" CASCADE;
DROP TABLE IF EXISTS "_UserBadges" CASCADE;
DROP TABLE IF EXISTS "FriendRequest" CASCADE;
DROP TABLE IF EXISTS "Opportunity" CASCADE;
DROP TABLE IF EXISTS "Organization" CASCADE;
DROP TABLE IF EXISTS "Badge" CASCADE;
DROP TABLE IF EXISTS "Chat" CASCADE;
DROP TABLE IF EXISTS "User" CASCADE;

-- CreateEnum
CREATE TYPE "org_status" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "opp_status" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "friend_status" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- CreateEnum
CREATE TYPE "app_status" AS ENUM ('SUBMITTED', 'ACCEPTED', 'DECLINED');

-- CreateEnum
CREATE TYPE "bg_status" AS ENUM ('NOT_REQUIRED', 'PENDING', 'CLEARED', 'NOT_CLEARED');

-- CreateEnum
CREATE TYPE "hr_status" AS ENUM ('DRAFT', 'SUBMITTED', 'NEEDS_RESEND', 'ANSWERED');

-- CreateEnum
CREATE TYPE "shift_status" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

-- CreateEnum
CREATE TYPE "link_status" AS ENUM ('ACTIVE', 'USED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "audit_type" AS ENUM ('LINK_SENT', 'LINK_RESENT', 'LINK_REVOKED', 'REMINDER_SENT', 'EMAIL_BOUNCED', 'SHIFT_CONFIRMED', 'SHIFT_REJECTED');

-- CreateEnum
CREATE TYPE "audit_channel" AS ENUM ('SIGNED_EMAIL_LINK', 'WEB_APP', 'SYSTEM');

-- CreateEnum
CREATE TYPE "badge_type" AS ENUM ('CONSISTENCY', 'VARIETY', 'MILESTONE');

-- CreateTable
CREATE TABLE "user_account" (
    "user_id" SERIAL NOT NULL,
    "firebase_uid" VARCHAR(128) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "username" VARCHAR(30) NOT NULL,
    "display_name" VARCHAR(100) NOT NULL,
    "avatar_url" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_account_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "volunteer" (
    "volunteer_id" INTEGER NOT NULL,
    "age_confirmed" BOOLEAN NOT NULL,
    "age_confirmed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "home_location" VARCHAR(60),
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hour_goal" DECIMAL(5,2) NOT NULL DEFAULT 30.00,
    "points" INTEGER NOT NULL DEFAULT 0,
    "leaderboard_opt_out" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "volunteer_pkey" PRIMARY KEY ("volunteer_id")
);

-- CreateTable
CREATE TABLE "coordinator" (
    "coordinator_id" INTEGER NOT NULL,
    "organization_id" INTEGER NOT NULL,
    "phone" VARCHAR(20),

    CONSTRAINT "coordinator_pkey" PRIMARY KEY ("coordinator_id")
);

-- CreateTable
CREATE TABLE "organization" (
    "organization_id" SERIAL NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "contact_person" VARCHAR(100) NOT NULL,
    "contact_email" VARCHAR(254) NOT NULL,
    "contact_phone" VARCHAR(20) NOT NULL,
    "website" VARCHAR(500),
    "status" "org_status" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" VARCHAR(500),
    "reviewed_by_uid" VARCHAR(128),
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "supervisor" (
    "supervisor_id" SERIAL NOT NULL,
    "organization_id" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(254) NOT NULL,

    CONSTRAINT "supervisor_pkey" PRIMARY KEY ("supervisor_id")
);

-- CreateTable
CREATE TABLE "opportunity" (
    "opportunity_id" SERIAL NOT NULL,
    "organization_id" INTEGER NOT NULL,
    "supervisor_id" INTEGER NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT NOT NULL,
    "location" VARCHAR(200) NOT NULL,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "image_url" VARCHAR(500),
    "is_ongoing" BOOLEAN NOT NULL DEFAULT false,
    "time_commitment" VARCHAR(100) NOT NULL,
    "orientation_length" VARCHAR(50) NOT NULL,
    "roles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "volunteers_needed" INTEGER,
    "requires_background_check" BOOLEAN NOT NULL DEFAULT false,
    "requires_orientation" BOOLEAN NOT NULL DEFAULT false,
    "requires_training" BOOLEAN NOT NULL DEFAULT false,
    "status" "opp_status" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),

    CONSTRAINT "opportunity_pkey" PRIMARY KEY ("opportunity_id")
);

-- CreateTable
CREATE TABLE "scheduled_shift" (
    "scheduled_shift_id" SERIAL NOT NULL,
    "opportunity_id" INTEGER NOT NULL,
    "shift_date" DATE NOT NULL,
    "start_time" TIME(6) NOT NULL,
    "end_time" TIME(6) NOT NULL,

    CONSTRAINT "scheduled_shift_pkey" PRIMARY KEY ("scheduled_shift_id")
);

-- CreateTable
CREATE TABLE "interest_category" (
    "interest_category_id" SERIAL NOT NULL,
    "name" VARCHAR(50) NOT NULL,

    CONSTRAINT "interest_category_pkey" PRIMARY KEY ("interest_category_id")
);

-- CreateTable
CREATE TABLE "volunteer_interest" (
    "volunteer_id" INTEGER NOT NULL,
    "interest_category_id" INTEGER NOT NULL,

    CONSTRAINT "volunteer_interest_pkey" PRIMARY KEY ("volunteer_id","interest_category_id")
);

-- CreateTable
CREATE TABLE "opportunity_interest" (
    "opportunity_id" INTEGER NOT NULL,
    "interest_category_id" INTEGER NOT NULL,

    CONSTRAINT "opportunity_interest_pkey" PRIMARY KEY ("opportunity_id","interest_category_id")
);

-- CreateTable
CREATE TABLE "saved_opportunity" (
    "volunteer_id" INTEGER NOT NULL,
    "opportunity_id" INTEGER NOT NULL,
    "saved_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_opportunity_pkey" PRIMARY KEY ("volunteer_id","opportunity_id")
);

-- CreateTable
CREATE TABLE "friend_request" (
    "friend_request_id" SERIAL NOT NULL,
    "sender_id" INTEGER NOT NULL,
    "receiver_id" INTEGER NOT NULL,
    "status" "friend_status" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMPTZ(6),

    CONSTRAINT "friend_request_pkey" PRIMARY KEY ("friend_request_id")
);

-- CreateTable
CREATE TABLE "application" (
    "application_id" SERIAL NOT NULL,
    "volunteer_id" INTEGER NOT NULL,
    "opportunity_id" INTEGER NOT NULL,
    "status" "app_status" NOT NULL DEFAULT 'SUBMITTED',
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),
    "bg_acknowledged" BOOLEAN NOT NULL DEFAULT false,
    "bg_check_status" "bg_status" NOT NULL,
    "bg_status_set_by" INTEGER,
    "bg_status_set_at" TIMESTAMPTZ(6),

    CONSTRAINT "application_pkey" PRIMARY KEY ("application_id")
);

-- CreateTable
CREATE TABLE "hour_request" (
    "hour_request_id" SERIAL NOT NULL,
    "application_id" INTEGER NOT NULL,
    "status" "hr_status" NOT NULL DEFAULT 'DRAFT',
    "volunteer_certified_unpaid" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(6),
    "answered_at" TIMESTAMPTZ(6),

    CONSTRAINT "hour_request_pkey" PRIMARY KEY ("hour_request_id")
);

-- CreateTable
CREATE TABLE "shift" (
    "shift_id" SERIAL NOT NULL,
    "hour_request_id" INTEGER NOT NULL,
    "shift_date" DATE NOT NULL,
    "time_in" TIME(6) NOT NULL,
    "time_out" TIME(6) NOT NULL,
    "hours" DECIMAL(4,2) NOT NULL,
    "status" "shift_status" NOT NULL DEFAULT 'PENDING',
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "shift_pkey" PRIMARY KEY ("shift_id")
);

-- CreateTable
CREATE TABLE "signed_link" (
    "signed_link_id" SERIAL NOT NULL,
    "hour_request_id" INTEGER NOT NULL,
    "supervisor_id" INTEGER NOT NULL,
    "token_hash" CHAR(64),
    "sent_to_email" VARCHAR(254) NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "link_status" NOT NULL DEFAULT 'ACTIVE',
    "used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "signed_link_pkey" PRIMARY KEY ("signed_link_id")
);

-- CreateTable
CREATE TABLE "audit_event" (
    "audit_event_id" BIGSERIAL NOT NULL,
    "hour_request_id" INTEGER NOT NULL,
    "shift_id" INTEGER,
    "event_type" "audit_type" NOT NULL,
    "actor_name" VARCHAR(100) NOT NULL,
    "actor_email" VARCHAR(254),
    "channel" "audit_channel" NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("audit_event_id")
);

-- CreateTable
CREATE TABLE "badge" (
    "badge_id" SERIAL NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "badge_type" "badge_type" NOT NULL,
    "threshold" INTEGER NOT NULL,
    "description" VARCHAR(200),
    "image_url" VARCHAR(500),

    CONSTRAINT "badge_pkey" PRIMARY KEY ("badge_id")
);

-- CreateTable
CREATE TABLE "badge_award" (
    "volunteer_id" INTEGER NOT NULL,
    "badge_id" INTEGER NOT NULL,
    "awarded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "badge_award_pkey" PRIMARY KEY ("volunteer_id","badge_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_account_firebase_uid_key" ON "user_account"("firebase_uid");

-- CreateIndex
CREATE UNIQUE INDEX "user_account_email_key" ON "user_account"("email");

-- CreateIndex
CREATE UNIQUE INDEX "user_account_username_key" ON "user_account"("username");

-- CreateIndex
CREATE UNIQUE INDEX "organization_website_key" ON "organization"("website");

-- CreateIndex
CREATE UNIQUE INDEX "supervisor_organization_id_email_key" ON "supervisor"("organization_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "scheduled_shift_opportunity_id_shift_date_start_time_key" ON "scheduled_shift"("opportunity_id", "shift_date", "start_time");

-- CreateIndex
CREATE UNIQUE INDEX "interest_category_name_key" ON "interest_category"("name");

-- CreateIndex
CREATE UNIQUE INDEX "friend_request_sender_id_receiver_id_key" ON "friend_request"("sender_id", "receiver_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_volunteer_id_opportunity_id_key" ON "application"("volunteer_id", "opportunity_id");

-- CreateIndex
CREATE UNIQUE INDEX "shift_hour_request_id_shift_date_time_in_key" ON "shift"("hour_request_id", "shift_date", "time_in");

-- CreateIndex
CREATE UNIQUE INDEX "signed_link_token_hash_key" ON "signed_link"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "badge_name_key" ON "badge"("name");

-- CreateIndex
CREATE UNIQUE INDEX "badge_badge_type_threshold_key" ON "badge"("badge_type", "threshold");

-- AddForeignKey
ALTER TABLE "volunteer" ADD CONSTRAINT "volunteer_volunteer_id_fkey" FOREIGN KEY ("volunteer_id") REFERENCES "user_account"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coordinator" ADD CONSTRAINT "coordinator_coordinator_id_fkey" FOREIGN KEY ("coordinator_id") REFERENCES "user_account"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coordinator" ADD CONSTRAINT "coordinator_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supervisor" ADD CONSTRAINT "supervisor_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_supervisor_id_fkey" FOREIGN KEY ("supervisor_id") REFERENCES "supervisor"("supervisor_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_shift" ADD CONSTRAINT "scheduled_shift_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunity"("opportunity_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "volunteer_interest" ADD CONSTRAINT "volunteer_interest_volunteer_id_fkey" FOREIGN KEY ("volunteer_id") REFERENCES "volunteer"("volunteer_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "volunteer_interest" ADD CONSTRAINT "volunteer_interest_interest_category_id_fkey" FOREIGN KEY ("interest_category_id") REFERENCES "interest_category"("interest_category_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_interest" ADD CONSTRAINT "opportunity_interest_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunity"("opportunity_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_interest" ADD CONSTRAINT "opportunity_interest_interest_category_id_fkey" FOREIGN KEY ("interest_category_id") REFERENCES "interest_category"("interest_category_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_opportunity" ADD CONSTRAINT "saved_opportunity_volunteer_id_fkey" FOREIGN KEY ("volunteer_id") REFERENCES "volunteer"("volunteer_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_opportunity" ADD CONSTRAINT "saved_opportunity_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunity"("opportunity_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_request" ADD CONSTRAINT "friend_request_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "volunteer"("volunteer_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_request" ADD CONSTRAINT "friend_request_receiver_id_fkey" FOREIGN KEY ("receiver_id") REFERENCES "volunteer"("volunteer_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application" ADD CONSTRAINT "application_volunteer_id_fkey" FOREIGN KEY ("volunteer_id") REFERENCES "volunteer"("volunteer_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application" ADD CONSTRAINT "application_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunity"("opportunity_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application" ADD CONSTRAINT "application_bg_status_set_by_fkey" FOREIGN KEY ("bg_status_set_by") REFERENCES "coordinator"("coordinator_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hour_request" ADD CONSTRAINT "hour_request_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "application"("application_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift" ADD CONSTRAINT "shift_hour_request_id_fkey" FOREIGN KEY ("hour_request_id") REFERENCES "hour_request"("hour_request_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signed_link" ADD CONSTRAINT "signed_link_hour_request_id_fkey" FOREIGN KEY ("hour_request_id") REFERENCES "hour_request"("hour_request_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signed_link" ADD CONSTRAINT "signed_link_supervisor_id_fkey" FOREIGN KEY ("supervisor_id") REFERENCES "supervisor"("supervisor_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_hour_request_id_fkey" FOREIGN KEY ("hour_request_id") REFERENCES "hour_request"("hour_request_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shift"("shift_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_award" ADD CONSTRAINT "badge_award_volunteer_id_fkey" FOREIGN KEY ("volunteer_id") REFERENCES "volunteer"("volunteer_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_award" ADD CONSTRAINT "badge_award_badge_id_fkey" FOREIGN KEY ("badge_id") REFERENCES "badge"("badge_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Hand-written part. Prisma can't express these, and `prisma migrate diff`
-- ignores them, so they don't count as drift. Source: A8 Section 8 and
-- Appendix C. Listed in VolunteerAPI/README.md ("Database rules outside
-- schema.prisma"). Keep them in sync when a column changes.
-- =====================================================================

-- DR-02, FR-1.2: a volunteer row can only exist with the 18+ confirmation.
ALTER TABLE "volunteer" ADD CONSTRAINT "volunteer_age_confirmed_check" CHECK ("age_confirmed" = TRUE);
ALTER TABLE "volunteer" ADD CONSTRAINT "volunteer_hour_goal_check" CHECK ("hour_goal" > 0 AND "hour_goal" <= 500);
ALTER TABLE "volunteer" ADD CONSTRAINT "volunteer_points_check" CHECK ("points" >= 0);
-- DR-07, NFR-PRIV-02: city name or 5-digit ZIP, never a street address.
ALTER TABLE "volunteer" ADD CONSTRAINT "volunteer_home_location_check"
  CHECK ("home_location" IS NULL OR "home_location" ~ '^[0-9]{5}$' OR "home_location" ~ '^[A-Za-z .''-]{2,60}$');

-- DR-07, DM-10: emails and websites are stored lowercase, which makes the
-- plain unique keys case-insensitive (instead of lower() expression indexes,
-- which Prisma would report as drift).
ALTER TABLE "user_account" ADD CONSTRAINT "user_account_email_lower_check" CHECK ("email" = lower("email"));
ALTER TABLE "user_account" ADD CONSTRAINT "user_account_username_check" CHECK ("username" ~ '^[a-z0-9_]{3,30}$');
ALTER TABLE "organization" ADD CONSTRAINT "organization_contact_email_lower_check" CHECK ("contact_email" = lower("contact_email"));
ALTER TABLE "organization" ADD CONSTRAINT "organization_website_lower_check" CHECK ("website" IS NULL OR "website" = lower("website"));
ALTER TABLE "supervisor" ADD CONSTRAINT "supervisor_email_lower_check" CHECK ("email" = lower("email"));
ALTER TABLE "signed_link" ADD CONSTRAINT "signed_link_sent_to_email_lower_check" CHECK ("sent_to_email" = lower("sent_to_email"));

-- DR-10, FR-2.2: a rejection needs a reason; any decision needs a reviewer and a time.
ALTER TABLE "organization" ADD CONSTRAINT "organization_rejection_reason_check"
  CHECK ("status" <> 'REJECTED' OR "rejection_reason" IS NOT NULL);
ALTER TABLE "organization" ADD CONSTRAINT "organization_reviewed_check"
  CHECK ("status" = 'PENDING' OR ("reviewed_by_uid" IS NOT NULL AND "reviewed_at" IS NOT NULL));

-- FR-4.2, FR-5.4: listing rules.
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_volunteers_needed_check"
  CHECK ("volunteers_needed" IS NULL OR "volunteers_needed" > 0);
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_closed_at_check"
  CHECK ("status" = 'OPEN' OR "closed_at" IS NOT NULL);
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_latitude_check" CHECK ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90);
ALTER TABLE "opportunity" ADD CONSTRAINT "opportunity_longitude_check" CHECK ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180);

-- DR-09: shift times.
ALTER TABLE "scheduled_shift" ADD CONSTRAINT "scheduled_shift_times_check" CHECK ("end_time" > "start_time");
ALTER TABLE "shift" ADD CONSTRAINT "shift_times_check" CHECK ("time_out" > "time_in");
-- DR-14, FR-7.2: whole quarter hours only.
ALTER TABLE "shift" ADD CONSTRAINT "shift_hours_check" CHECK ("hours" > 0 AND "hours" * 4 = floor("hours" * 4));
ALTER TABLE "shift" ADD CONSTRAINT "shift_decided_at_check" CHECK ("status" = 'PENDING' OR "decided_at" IS NOT NULL);

ALTER TABLE "friend_request" ADD CONSTRAINT "friend_request_not_self_check" CHECK ("sender_id" <> "receiver_id");
ALTER TABLE "friend_request" ADD CONSTRAINT "friend_request_responded_at_check" CHECK ("status" = 'PENDING' OR "responded_at" IS NOT NULL);

ALTER TABLE "application" ADD CONSTRAINT "application_decided_at_check" CHECK ("status" = 'SUBMITTED' OR "decided_at" IS NOT NULL);
ALTER TABLE "application" ADD CONSTRAINT "application_bg_set_at_check" CHECK ("bg_status_set_by" IS NULL OR "bg_status_set_at" IS NOT NULL);

-- DR-18, FR-7.3: a request leaves DRAFT only after the unpaid certification.
ALTER TABLE "hour_request" ADD CONSTRAINT "hour_request_submitted_check"
  CHECK ("status" = 'DRAFT' OR ("volunteer_certified_unpaid" AND "submitted_at" IS NOT NULL));
ALTER TABLE "hour_request" ADD CONSTRAINT "hour_request_answered_check"
  CHECK ("status" <> 'ANSWERED' OR ("answered_at" IS NOT NULL AND "answered_at" >= "submitted_at"));

-- DR-11, FR-7.4: links last exactly 14 days (CR-2026-01 may change this to 7);
-- an ACTIVE link always has its hash; USED and REVOKED links record when.
ALTER TABLE "signed_link" ADD CONSTRAINT "signed_link_expiry_check" CHECK ("expires_at" = "sent_at" + interval '14 days');
ALTER TABLE "signed_link" ADD CONSTRAINT "signed_link_active_hash_check" CHECK ("status" <> 'ACTIVE' OR "token_hash" IS NOT NULL);
ALTER TABLE "signed_link" ADD CONSTRAINT "signed_link_used_at_check" CHECK ("status" <> 'USED' OR "used_at" IS NOT NULL);
ALTER TABLE "signed_link" ADD CONSTRAINT "signed_link_revoked_at_check" CHECK ("status" <> 'REVOKED' OR "revoked_at" IS NOT NULL);

-- FR-7.6: decisions and link events name who acted and with which email.
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_shift_check"
  CHECK ("event_type" NOT IN ('SHIFT_CONFIRMED', 'SHIFT_REJECTED') OR "shift_id" IS NOT NULL);
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_actor_email_check"
  CHECK ("event_type" NOT IN ('SHIFT_CONFIRMED', 'SHIFT_REJECTED', 'LINK_SENT', 'LINK_RESENT', 'LINK_REVOKED') OR "actor_email" IS NOT NULL);

-- FR-9.5: milestone thresholds.
ALTER TABLE "badge" ADD CONSTRAINT "badge_threshold_check" CHECK ("threshold" > 0);
ALTER TABLE "badge" ADD CONSTRAINT "badge_milestone_check" CHECK ("badge_type" <> 'MILESTONE' OR "threshold" IN (5, 10, 15, 20, 25, 30));

-- DR-05, FR-7.6: the audit trail is append-only. On Supabase the API connects
-- as the table owner, so a role grant can't stop it; a trigger can.
CREATE FUNCTION "audit_event_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_event is append-only (DR-05)' USING ERRCODE = 'P0001';
END;
$$;
CREATE TRIGGER "audit_event_no_update_delete"
  BEFORE UPDATE OR DELETE ON "audit_event"
  FOR EACH ROW EXECUTE FUNCTION "audit_event_append_only"();

-- DM-07, NFR-SEC-01: row level security on every table, with no policies, so
-- Supabase's anon and authenticated roles (its public Data API) can read and
-- write nothing. The API connects as the owner and isn't affected.
ALTER TABLE "user_account" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "volunteer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coordinator" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "supervisor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "opportunity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "scheduled_shift" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "interest_category" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "volunteer_interest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "opportunity_interest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "saved_opportunity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "friend_request" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "application" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hour_request" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shift" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "signed_link" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_event" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "badge" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "badge_award" ENABLE ROW LEVEL SECURITY;
