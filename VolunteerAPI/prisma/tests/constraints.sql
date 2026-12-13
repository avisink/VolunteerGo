-- Database rule tests for the A8 data model (D-API-010). Run against a database
-- that has every migration applied, with no data in it:
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/tests/constraints.sql
-- CI runs it in the "VolunteerAPI migrations" job. Everything runs inside one
-- transaction that is rolled back, so it leaves no rows behind.
--
-- Each `expect_fail` must raise the named SQLSTATE; each plain INSERT must succeed. Results
-- are sent to /dev/null; the ok/FAIL lines are NOTICEs. A blocked ON DELETE RESTRICT
-- reports 23503 (foreign_key_violation), not 23001.
-- These extend the 19 statements A8 Section 8 ran in PGlite (10 valid, 9 rejected).

\o /dev/null
BEGIN;

CREATE FUNCTION pg_temp.expect_fail(stmt text, label text, want text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL (%): statement was accepted', label;
EXCEPTION
  WHEN check_violation OR unique_violation OR foreign_key_violation OR not_null_violation
       OR restrict_violation OR raise_exception THEN
    IF SQLSTATE <> want THEN
      RAISE EXCEPTION 'FAIL (%): expected SQLSTATE %, got % (%)', label, want, SQLSTATE, SQLERRM;
    END IF;
    RAISE NOTICE 'ok   rejected: %', label;
END;
$$;

-- ---------- Valid rows ----------
INSERT INTO user_account (user_id, firebase_uid, email, username, display_name)
  VALUES
  (1, 'uid-vol', 'ayo@example.edu', 'ayo', 'Ayo Volunteer'),
  (2, 'uid-coord', 'coord@example.org', 'coord', 'Casey Coordinator'),
  (3, 'uid-vol2', 'sam@example.edu', 'sam_1', 'Sam Volunteer');
INSERT INTO volunteer (volunteer_id, age_confirmed, home_location) VALUES (1, TRUE, '78702'), (3, TRUE, 'Austin');
INSERT INTO organization (organization_id, name, contact_person, contact_email, contact_phone, website, status, reviewed_by_uid, reviewed_at)
  VALUES (1, 'Austin Food Bank', 'Casey', 'casey@example.org', '+15125550100', 'https://food.example.org', 'VERIFIED', 'uid-admin', now());
INSERT INTO coordinator (coordinator_id, organization_id) VALUES (2, 1);
INSERT INTO supervisor (supervisor_id, organization_id, name, email) VALUES (1, 1, 'Pat Supervisor', 'pat@example.org');
INSERT INTO opportunity (opportunity_id, organization_id, supervisor_id, title, description, location, time_commitment, orientation_length, volunteers_needed, requires_background_check)
  VALUES (1, 1, 1, 'Sort donations', 'Sort and pack food', 'East Austin', '3 hours per shift', '30 minutes', 2, TRUE);
INSERT INTO scheduled_shift (opportunity_id, shift_date, start_time, end_time) VALUES (1, '2027-02-06', '09:00', '12:00');
INSERT INTO application (application_id, volunteer_id, opportunity_id, status, decided_at, bg_acknowledged, bg_check_status)
  VALUES (1, 1, 1, 'ACCEPTED', now(), TRUE, 'PENDING');
INSERT INTO hour_request (hour_request_id, application_id) VALUES (1, 1);
INSERT INTO shift (shift_id, hour_request_id, shift_date, time_in, time_out, hours)
  VALUES (1, 1, '2027-02-06', '09:00', '11:45', 2.75);
UPDATE hour_request SET status = 'SUBMITTED', volunteer_certified_unpaid = TRUE, submitted_at = now() WHERE hour_request_id = 1;
INSERT INTO signed_link (hour_request_id, supervisor_id, token_hash, sent_to_email, sent_at, expires_at)
  VALUES (1, 1, repeat('a', 64), 'pat@example.org', '2027-02-07 10:00-06', '2027-02-21 10:00-06');
INSERT INTO audit_event (hour_request_id, event_type, actor_name, actor_email, channel)
  VALUES (1, 'LINK_SENT', 'Ayo Volunteer', 'ayo@example.edu', 'WEB_APP');
INSERT INTO badge (name, badge_type, threshold) VALUES ('10-Hour Milestone', 'MILESTONE', 10);
INSERT INTO friend_request (sender_id, receiver_id) VALUES (1, 3);
-- The fixture rows above set their ids by hand; move each sequence past them.
SELECT setval(pg_get_serial_sequence(t, c), (SELECT max(v) FROM (SELECT 1 AS v) x) + 10)
  FROM (VALUES ('user_account', 'user_id'), ('organization', 'organization_id'), ('supervisor', 'supervisor_id'),
               ('opportunity', 'opportunity_id'), ('application', 'application_id'), ('hour_request', 'hour_request_id'),
               ('shift', 'shift_id')) AS s(t, c);
DO $$ BEGIN RAISE NOTICE 'ok   valid rows accepted'; END $$;

-- ---------- Rejected rows (A8's nine first) ----------
SELECT pg_temp.expect_fail($s$INSERT INTO user_account (firebase_uid, email, username, display_name) VALUES ('uid-x', 'x@example.edu', 'xuser', 'X');
  INSERT INTO volunteer (volunteer_id, age_confirmed) VALUES (currval('user_account_user_id_seq'), FALSE)$s$,
  'volunteer without 18+ confirmation (DR-02, FR-1.2)', '23514');
SELECT pg_temp.expect_fail($s$INSERT INTO organization (name, contact_person, contact_email, contact_phone, status, reviewed_by_uid, reviewed_at)
  VALUES ('Bad Org', 'A', 'a@example.org', '+15125550101', 'REJECTED', 'uid-admin', now())$s$,
  'REJECTED organization with no reason (DR-10)', '23514');
SELECT pg_temp.expect_fail($s$INSERT INTO supervisor (organization_id, name, email) VALUES (1, 'Dup', 'PAT@example.org')$s$,
  'supervisor email not lowercase (DR-07, DR-08)', '23514');
SELECT pg_temp.expect_fail($s$INSERT INTO supervisor (organization_id, name, email) VALUES (1, 'Dup', 'pat@example.org')$s$,
  'duplicate supervisor email in one organization (DR-08)', '23505');
SELECT pg_temp.expect_fail($s$INSERT INTO application (volunteer_id, opportunity_id, bg_check_status) VALUES (1, 1, 'PENDING')$s$,
  'duplicate application (DR-08, BR-08)', '23505');
SELECT pg_temp.expect_fail($s$INSERT INTO shift (hour_request_id, shift_date, time_in, time_out, hours) VALUES (1, '2027-02-07', '09:00', '09:00', 0.25)$s$,
  'zero-length shift (DR-09)', '23514');
SELECT pg_temp.expect_fail($s$INSERT INTO shift (hour_request_id, shift_date, time_in, time_out, hours) VALUES (1, '2027-02-08', '09:00', '10:10', 1.10)$s$,
  'hours not a quarter hour (DR-14)', '23514');
SELECT pg_temp.expect_fail($s$INSERT INTO signed_link (hour_request_id, supervisor_id, token_hash, sent_to_email, sent_at, expires_at)
  VALUES (1, 1, repeat('b', 64), 'pat@example.org', '2027-02-07 10:00-06', '2027-02-22 10:00-06')$s$,
  'link expiring after 15 days (DR-11)', '23514');
SELECT pg_temp.expect_fail($s$DELETE FROM organization WHERE organization_id = 1$s$,
  'delete organization that still has coordinators and listings (RESTRICT)', '23503');
SELECT pg_temp.expect_fail($s$DELETE FROM application WHERE application_id = 1$s$,
  'delete application with hour requests (RESTRICT, DR-04)', '23503');

-- ---------- Rules added after A8 ----------
SELECT pg_temp.expect_fail($s$UPDATE audit_event SET actor_name = 'Someone else'$s$,
  'audit event edited (DR-05 append-only)', 'P0001');
SELECT pg_temp.expect_fail($s$DELETE FROM audit_event$s$,
  'audit event deleted (DR-05 append-only)', 'P0001');
SELECT pg_temp.expect_fail($s$INSERT INTO audit_event (hour_request_id, event_type, actor_name, actor_email, channel)
  VALUES (1, 'SHIFT_CONFIRMED', 'Pat', 'pat@example.org', 'SIGNED_EMAIL_LINK')$s$,
  'shift decision with no shift (FR-7.6)', '23514');
SELECT pg_temp.expect_fail($s$INSERT INTO hour_request (application_id, status) VALUES (1, 'SUBMITTED')$s$,
  'hour request submitted without unpaid certification (DR-18)', '23514');
SELECT pg_temp.expect_fail($s$INSERT INTO signed_link (hour_request_id, supervisor_id, sent_to_email, expires_at)
  VALUES (1, 1, 'pat@example.org', now() + interval '14 days')$s$,
  'ACTIVE link with no token hash (DR-11)', '23514');
SELECT pg_temp.expect_fail($s$UPDATE volunteer SET home_location = '123 Main St' WHERE volunteer_id = 1$s$,
  'street address as home location (DR-07, NFR-PRIV-02)', '23514');
SELECT pg_temp.expect_fail($s$UPDATE user_account SET email = 'Ayo@Example.edu' WHERE user_id = 1$s$,
  'email not lowercase (DR-07)', '23514');
SELECT pg_temp.expect_fail($s$INSERT INTO friend_request (sender_id, receiver_id) VALUES (1, 1)$s$,
  'friend request to self', '23514');
SELECT pg_temp.expect_fail($s$INSERT INTO badge (name, badge_type, threshold) VALUES ('7-Hour Milestone', 'MILESTONE', 7)$s$,
  'milestone threshold not in 5..30 by 5 (FR-9.5)', '23514');
SELECT pg_temp.expect_fail($s$UPDATE opportunity SET status = 'CLOSED' WHERE opportunity_id = 1$s$,
  'closed opportunity with no closed_at', '23514');

-- Cascade: deleting an account removes its volunteer row (DR-02).
DELETE FROM friend_request WHERE sender_id = 3;
DELETE FROM user_account WHERE user_id = 3;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM volunteer WHERE volunteer_id = 3) THEN RAISE EXCEPTION 'FAIL: volunteer row outlived its account'; END IF;
  RAISE NOTICE 'ok   account delete cascades to volunteer';
END $$;

-- Row level security is on for every table (DM-07).
DO $$ DECLARE missing text; BEGIN
  SELECT string_agg(relname, ', ') INTO missing FROM pg_class
   WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname <> '_prisma_migrations' AND NOT relrowsecurity;
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'FAIL: RLS off on %', missing; END IF;
  RAISE NOTICE 'ok   row level security on every table';
END $$;

ROLLBACK;
