-- ============================================================================
-- StudentPulse — Step 5: Comments & Reports Migration (0004_comments_reports.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql, 0002_profiles.sql, 0003_feed.sql
--
-- Security rules:
--   - RLS enabled on comments_comments and reports_reports (deny by default).
--   - Poster can HIDE comments on their own post (hidden_by_poster = true),
--     NEVER delete them.
--   - Comment author can soft-delete ONLY their own comment.
--   - Guests and students can read active comments AND reveal poster-hidden
--     comments via "show hidden (n)".
--   - Reports are unique per (reporter_id, target_type, target_id).
--   - 3+ reports from 3 distinct accounts automatically hide the post or
--     comment (is_hidden_by_reports = true) until an admin reviews it.
--   - Hard DELETE is revoked for anon and authenticated.
--   - All SECURITY DEFINER functions pin `SET search_path = ''`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. comments_comments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.comments_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.feed_posts(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.comments_comments(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 500),

  -- Poster can hide comments on their post (never delete).
  hidden_by_poster boolean NOT NULL DEFAULT false,
  hidden_by_poster_at timestamptz,

  -- Reports & auto-hide (3 distinct reporters hides until admin review).
  report_count integer NOT NULL DEFAULT 0 CHECK (report_count >= 0),
  is_hidden_by_reports boolean NOT NULL DEFAULT false,

  -- Soft-delete metadata
  removed_at timestamptz,
  removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_reason text,
  removal_source text CHECK (
    removal_source IS NULL
    OR removal_source IN ('author_delete', 'admin_hide', 'moderator_hide')
  ),

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_comments_post_created
  ON public.comments_comments (post_id, created_at ASC)
  WHERE removed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_comments_parent
  ON public.comments_comments (parent_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 2. reports_reports (cross-module abuse report intake)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reports_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (
    target_type IN ('post', 'comment', 'place', 'review', 'complaint')
  ),
  target_id text NOT NULL CHECK (char_length(trim(target_id)) BETWEEN 1 AND 120),
  campus_id text REFERENCES public.core_campuses(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (
    reason IN ('Spam', 'False information', 'Abusive', 'Names a person', 'Other')
  ),
  note text CHECK (note IS NULL OR char_length(trim(note)) <= 300),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'kept', 'hidden')),
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON public.reports_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reports_target
  ON public.reports_reports (target_type, target_id);

-- ----------------------------------------------------------------------------
-- 3. Parameterized RPCs for comment hide (by poster) and delete (by author)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.comments_toggle_hide_by_poster(
  p_comment_id uuid,
  p_hidden boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_post_author uuid;
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required.' USING ERRCODE = '42501';
  END IF;

  SELECT p.author_id INTO v_post_author
    FROM public.comments_comments c
    JOIN public.feed_posts p ON p.id = c.post_id
   WHERE c.id = p_comment_id
     AND c.removed_at IS NULL;

  IF v_post_author IS NULL OR v_post_author <> v_uid THEN
    RAISE EXCEPTION 'Only the post author can hide or unhide comments on their post.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.comments_comments
     SET hidden_by_poster = p_hidden,
         hidden_by_poster_at = CASE WHEN p_hidden THEN now() ELSE NULL END,
         updated_at = now()
   WHERE id = p_comment_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.comments_delete_own(p_comment_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.comments_comments
     SET removed_at = now(),
         removed_by = v_uid,
         removed_reason = 'Author deleted',
         removal_source = 'author_delete',
         updated_at = now()
   WHERE id = p_comment_id
     AND author_id = v_uid
     AND removed_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Parameterized RPC: submit report + auto-hide at 3 distinct accounts
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reports_submit(
  p_target_type text,
  p_target_id text,
  p_reason text,
  p_campus_id text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_count integer := 0;
  v_auto_hidden boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to report content.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.reports_reports (
    reporter_id,
    target_type,
    target_id,
    campus_id,
    reason,
    note
  )
  VALUES (
    v_uid,
    p_target_type,
    trim(p_target_id),
    NULLIF(trim(COALESCE(p_campus_id, '')), ''),
    p_reason,
    NULLIF(trim(COALESCE(p_note, '')), '')
  )
  ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING;

  SELECT count(DISTINCT reporter_id) INTO v_count
    FROM public.reports_reports
   WHERE target_type = p_target_type
     AND target_id = trim(p_target_id)
     AND status = 'open';

  IF p_target_type = 'post' THEN
    UPDATE public.feed_posts
       SET report_count = v_count,
           is_hidden_by_reports = (v_count >= 3)
     WHERE id::text = trim(p_target_id);
    v_auto_hidden := (v_count >= 3);
  ELSIF p_target_type = 'comment' THEN
    UPDATE public.comments_comments
       SET report_count = v_count,
           is_hidden_by_reports = (v_count >= 3)
     WHERE id::text = trim(p_target_id);
    v_auto_hidden := (v_count >= 3);
  END IF;

  RETURN jsonb_build_object(
    'report_count', v_count,
    'auto_hidden', v_auto_hidden
  );
END;
$$;

REVOKE ALL ON FUNCTION public.comments_toggle_hide_by_poster(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.comments_delete_own(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reports_submit(text, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.comments_toggle_hide_by_poster(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.comments_delete_own(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reports_submit(text, text, text, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.comments_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports_reports ENABLE ROW LEVEL SECURITY;

-- comments_comments: everyone reads non-removed, non-report-hidden comments
-- (poster-hidden comments remain readable so "show hidden (n)" works for guests).
CREATE POLICY "comments_read_policy"
  ON public.comments_comments FOR SELECT
  TO anon, authenticated
  USING (
    (removed_at IS NULL AND is_hidden_by_reports = false)
    OR author_id = public.core_current_user_id()
    OR public.core_is_moderator()
    OR public.core_is_active_admin(NULL, 'comments')
  );

CREATE POLICY "comments_insert_own"
  ON public.comments_comments FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = public.core_current_user_id()
    AND hidden_by_poster = false
    AND removed_at IS NULL
    AND is_hidden_by_reports = false
  );

-- reports_reports: students can read ONLY their own submitted reports;
-- admins/moderators read in scope via Step 6 Admin module.
CREATE POLICY "reports_read_own_or_admin"
  ON public.reports_reports FOR SELECT
  TO authenticated
  USING (
    reporter_id = public.core_current_user_id()
    OR public.core_is_moderator()
    OR (
      campus_id IS NOT NULL
      AND public.core_is_active_admin(campus_id, 'reports')
    )
    OR (
      campus_id IS NULL
      AND public.core_is_active_admin(NULL, 'reports')
    )
  );

CREATE POLICY "reports_insert_own"
  ON public.reports_reports FOR INSERT
  TO authenticated
  WITH CHECK (
    reporter_id = public.core_current_user_id()
    AND status = 'open'
  );

CREATE POLICY "reports_admin_update"
  ON public.reports_reports FOR UPDATE
  TO authenticated
  USING (
    public.core_is_moderator()
    OR (
      campus_id IS NOT NULL
      AND public.core_is_active_admin(campus_id, 'reports')
    )
    OR (
      campus_id IS NULL
      AND public.core_is_active_admin(NULL, 'reports')
    )
  )
  WITH CHECK (
    public.core_is_moderator()
    OR (
      campus_id IS NOT NULL
      AND public.core_is_active_admin(campus_id, 'reports')
    )
    OR (
      campus_id IS NULL
      AND public.core_is_active_admin(NULL, 'reports')
    )
  );

-- Block hard DELETE for anon and authenticated.
REVOKE DELETE ON public.comments_comments, public.reports_reports
  FROM anon, authenticated;
