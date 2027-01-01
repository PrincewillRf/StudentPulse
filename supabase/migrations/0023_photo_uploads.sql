-- ============================================================================
-- StudentPulse — Section 3.7 Stage 2: Photo Uploads Migration (0023_photo_uploads.sql)
-- Standard PostgreSQL + Supabase Storage/Auth/RLS.
--
-- Depends on: 0001_core_structure.sql, 0003_feed.sql, 0010_places.sql
--
-- Privacy rules (owner-confirmed):
--   - `feed-photos` bucket is PRIVATE (signed URLs for authenticated users only).
--     Guests NEVER read Feed or Lost/Found photos.
--   - `places-photos` bucket is PUBLIC READ (Places photos remain visible to guests).
--   - Both buckets allow ONLY JPEG, PNG, and WebP (no SVG) up to 1.5 MB each.
--   - Clients compress camera photos before upload (~80-250 KB target for mobile data).
--   - Storage paths are strictly `<auth_user_id>/<uuid>.<ext>` so RLS enforces
--     owner-only uploads and deletes inside a user's own folder.
--   - All SECURITY DEFINER functions pin `SET search_path = ''`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Storage buckets (idempotent)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'feed-photos',
  'feed-photos',
  false,
  1572864,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'places-photos',
  'places-photos',
  true,
  1572864,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ----------------------------------------------------------------------------
-- 2. feed_post_photos metadata table (private to authenticated users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.feed_post_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.feed_posts(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE CHECK (
    storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
  ),
  uploaded_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_feed_post_photos_post
  ON public.feed_post_photos (post_id, created_at ASC)
  WHERE removed_at IS NULL;

ALTER TABLE public.feed_post_photos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "feed_post_photos_select_auth" ON public.feed_post_photos;
CREATE POLICY "feed_post_photos_select_auth"
  ON public.feed_post_photos FOR SELECT
  TO authenticated
  USING (
    (removed_at IS NULL AND public.feed_can_view_post(post_id))
    OR public.core_is_moderator()
  );

-- Direct client writes blocked; all writes go through feed_attach_post_photos().
REVOKE INSERT, UPDATE, DELETE ON public.feed_post_photos FROM anon, authenticated;
REVOKE SELECT ON public.feed_post_photos FROM anon;

-- ----------------------------------------------------------------------------
-- 3. Storage object RLS policies
-- ----------------------------------------------------------------------------
-- feed-photos: authenticated users only, and only for visible posts, own uploads, or moderators.
DROP POLICY IF EXISTS "feed_photos_storage_read_auth" ON storage.objects;
CREATE POLICY "feed_photos_storage_read_auth"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'feed-photos'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.core_is_moderator()
      OR EXISTS (
        SELECT 1
          FROM public.feed_post_photos fp
         WHERE fp.storage_path = name
           AND fp.removed_at IS NULL
           AND public.feed_can_view_post(fp.post_id)
      )
    )
  );

DROP POLICY IF EXISTS "feed_photos_storage_insert_own" ON storage.objects;
CREATE POLICY "feed_photos_storage_insert_own"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'feed-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "feed_photos_storage_delete_own_or_mod" ON storage.objects;
CREATE POLICY "feed_photos_storage_delete_own_or_mod"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'feed-photos'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.core_is_moderator()
    )
  );

-- places-photos: public read for guests; authenticated owner-folder upload.
DROP POLICY IF EXISTS "places_photos_storage_read_public" ON storage.objects;
CREATE POLICY "places_photos_storage_read_public"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'places-photos');

DROP POLICY IF EXISTS "places_photos_storage_insert_own" ON storage.objects;
CREATE POLICY "places_photos_storage_insert_own"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'places-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "places_photos_storage_delete_own_or_mod" ON storage.objects;
CREATE POLICY "places_photos_storage_delete_own_or_mod"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'places-photos'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.core_is_moderator()
    )
  );

-- ----------------------------------------------------------------------------
-- 4. Parameterized RPC: attach uploaded photo paths to caller's own post
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.feed_attach_post_photos(
  p_post_id uuid,
  p_storage_paths text[]
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_post public.feed_posts%ROWTYPE;
  v_existing_count integer := 0;
  v_path text;
  v_inserted integer := 0;
  v_safe_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to attach photos.'
      USING ERRCODE = '42501';
  END IF;

  IF p_storage_paths IS NULL OR COALESCE(array_length(p_storage_paths, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  SELECT * INTO v_post
    FROM public.feed_posts
   WHERE id = p_post_id
     AND removed_at IS NULL
   FOR UPDATE;

  IF v_post.id IS NULL THEN
    RAISE EXCEPTION 'Post not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_post.author_id <> v_uid THEN
    RAISE EXCEPTION 'You can only attach photos to your own post.'
      USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::integer INTO v_existing_count
    FROM public.feed_post_photos
   WHERE post_id = p_post_id
     AND removed_at IS NULL;

  IF v_existing_count + array_length(p_storage_paths, 1) > 3 THEN
    RAISE EXCEPTION 'Maximum of 3 photos per post.'
      USING ERRCODE = '22023';
  END IF;

  FOREACH v_path IN ARRAY p_storage_paths LOOP
    v_path := trim(COALESCE(v_path, ''));
    IF v_path !~ v_safe_re THEN
      RAISE EXCEPTION 'Invalid photo storage path.'
        USING ERRCODE = '22023';
    END IF;
    IF split_part(v_path, '/', 1) <> v_uid::text THEN
      RAISE EXCEPTION 'You can only attach photos you uploaded.'
        USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.feed_post_photos (post_id, storage_path, uploaded_by)
    VALUES (p_post_id, v_path, v_uid)
    ON CONFLICT (storage_path) DO NOTHING;

    IF FOUND THEN
      v_inserted := v_inserted + 1;
    END IF;
  END LOOP;

  IF v_inserted > 0 THEN
    UPDATE public.feed_posts
       SET has_photo = true,
           updated_at = now()
     WHERE id = p_post_id;
  END IF;

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.feed_attach_post_photos(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.feed_attach_post_photos(uuid, text[]) TO authenticated;
