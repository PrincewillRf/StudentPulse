-- ============================================================================
-- StudentPulse — 0022: Safe full auth.users identity erasure
-- File: supabase/migrations/0022_account_identity_erasure.sql
-- (Renumbered from 0020 to avoid a collision with the parallel
--  0020_messages_yarn.sql change.)
-- Standard PostgreSQL + Supabase Auth/RLS. Idempotent (safe to re-run).
--
-- Status: PROPOSED — apply to studentpulse-dev and verify BEFORE any use in
-- production. studentpulse-live remains untouched.
--
-- WHY THIS EXISTS
-- ---------------
-- Content tables reference auth.users(id) with ON DELETE CASCADE:
--   feed_posts.author_id, comments_comments.author_id,
--   reports_reports.reporter_id, complaints_complaints.author_id,
--   transport_fare_complaints.author_id, places_reviews.author_id, ...
-- A direct call to auth.admin.deleteUser() would therefore DELETE the user's
-- posts/comments/reports/complaints/reviews. The product instead requires that
-- content be RETAINED and attributed to "Deleted student" (see StudentPulseDes
-- Part 5 and the profiles_public_directory fallback).
--
-- This migration adds an opt-in preparation RPC that reassigns ownership of the
-- retained content to a dedicated retention SENTINEL auth user. The Server
-- Action then calls the Supabase Admin API to delete the real auth.users row:
--   * retained content now references the sentinel -> survives the delete;
--   * personal rows (votes, follows, saved, notifications, roles) CASCADE away;
--   * core_audit_log.actor_id and other moderation attribution are ON DELETE
--     SET NULL, so the audit trail itself survives.
--
-- OPERATOR SETUP (dev first; production only after NDPA 2023 legal review)
-- ------------------------------------------------------------------------
-- 1. Supabase Dashboard -> Authentication -> Add user:
--      email: deleted-student@studentpulse.local (or any non-routable address)
--      generate a long random password; auto-confirm.
--    This account is never used to log in.
-- 2. Copy that user's UUID and set, in the Vercel project (and .env.local):
--      ACCOUNT_ERASURE_SENTINEL_USER_ID=<that uuid>
--      ACCOUNT_ERASURE_ENABLED=true
--      SUPABASE_SERVICE_ROLE_KEY=<secret service-role key>
-- 3. Set the sentinel's profile display name to "Deleted student" (or leave the
--    profile missing — profiles_public_directory falls back to that label).
--
-- Without those three values the app keeps using profiles_anonymize_own_account
-- (anonymise-only) and never calls the Admin API.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.profiles_prepare_identity_erasure(
  p_sentinel_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_sentinel_id IS NULL THEN
    RAISE EXCEPTION 'A retention sentinel user id is required.'
      USING ERRCODE = '22023';
  END IF;

  IF p_sentinel_id = v_uid THEN
    RAISE EXCEPTION 'The retention sentinel cannot be the deleting user.'
      USING ERRCODE = '22023';
  END IF;

  -- Reassign retained content. If p_sentinel_id is not a real auth.users id,
  -- the first foreign-key update raises 23503 and the whole function rolls back,
  -- so there is no possibility of a partial reassignment.
  --
  -- Author-only updates do not trip feed_enforce_edit_window (it compares
  -- body/audience fields, never author_id), and this definer function runs as
  -- the owning role, so RLS and the authenticated-only trigger branch do not
  -- block the change.

  UPDATE public.feed_posts
     SET author_id = p_sentinel_id
   WHERE author_id = v_uid;

  UPDATE public.comments_comments
     SET author_id = p_sentinel_id
   WHERE author_id = v_uid;

  UPDATE public.reports_reports
     SET reporter_id = p_sentinel_id
   WHERE reporter_id = v_uid;

  UPDATE public.complaints_complaints
     SET author_id = p_sentinel_id
   WHERE author_id = v_uid;

  UPDATE public.transport_fare_complaints
     SET author_id = p_sentinel_id
   WHERE author_id = v_uid;

  UPDATE public.places_reviews
     SET author_id = p_sentinel_id
   WHERE author_id = v_uid;

  -- Clear profile PII (mirrors profiles_anonymize_own_account) and saved items.
  UPDATE public.profiles_profiles
     SET display_name = 'Deleted student',
         home_campus_id = NULL,
         faculty_id = NULL,
         department_id = NULL,
         level = NULL,
         matric_number = NULL,
         is_deleted = true,
         deleted_at = now(),
         updated_at = now()
   WHERE user_id = v_uid;

  DELETE FROM public.profiles_saved
   WHERE user_id = v_uid;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.profiles_prepare_identity_erasure(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.profiles_prepare_identity_erasure(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.profiles_prepare_identity_erasure(uuid) TO authenticated;
