-- ============================================================================
-- StudentPulse — Step 9: Places & Reviews Migration (0010_places.sql)
-- Standard PostgreSQL + Supabase Auth/RLS.
--
-- Depends on: 0001_core_structure.sql .. 0008_audit_fixes.sql
--
-- Rules (StudentPulseDes.md Part 3, Step 9):
--   - Categories: Hostels, Food, Print, Laundry, Health, Hangouts.
--   - Location type: inside | around.
--   - Student-added until verified by an admin/moderator.
--   - Places photos stay visible to guests (confirmed by owner).
--   - Months without confirmation show "may be outdated" instead of hiding.
--   - Reviews: 1-5 stars + comment, one per student per place (editable).
--     A student CANNOT review a place they added.
--     Average shows ONLY with 3+ reviews, otherwise "few reviews".
--   - Hard DELETE is revoked for anon and authenticated (soft delete only).
--   - All SECURITY DEFINER functions pin `SET search_path = ''`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. places_places
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.places_places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id text NOT NULL DEFAULT 'ebsu',
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  normalized_name text NOT NULL,
  category text NOT NULL CHECK (
    category IN ('Hostels', 'Food', 'Print', 'Laundry', 'Health', 'Hangouts')
  ),
  campus_id text NOT NULL REFERENCES public.core_campuses(id) ON DELETE RESTRICT,
  location_type text NOT NULL CHECK (location_type IN ('inside', 'around')),
  spot text NOT NULL CHECK (char_length(trim(spot)) BETWEEN 2 AND 160),
  price_note text CHECK (price_note IS NULL OR char_length(trim(price_note)) <= 100),
  hours_note text CHECK (hours_note IS NULL OR char_length(trim(hours_note)) <= 120),
  phone_number text CHECK (phone_number IS NULL OR char_length(trim(phone_number)) <= 30),
  map_url text CHECK (
    map_url IS NULL
    OR map_url ~* '^https?://'
  ),
  is_verified boolean NOT NULL DEFAULT false,
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_confirmed_at timestamptz,
  changed_flag_count integer NOT NULL DEFAULT 0 CHECK (changed_flag_count >= 0),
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

CREATE INDEX IF NOT EXISTS idx_places_campus_category
  ON public.places_places (campus_id, category, location_type)
  WHERE removed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_places_norm_name
  ON public.places_places (campus_id, normalized_name)
  WHERE removed_at IS NULL;

-- ----------------------------------------------------------------------------
-- 2. places_photos (visible to guests, confirmed by owner)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.places_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES public.places_places(id) ON DELETE CASCADE,
  photo_url text NOT NULL CHECK (photo_url ~* '^https://'),
  caption text CHECK (caption IS NULL OR char_length(trim(caption)) <= 120),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_places_photos_place
  ON public.places_photos (place_id, created_at ASC)
  WHERE removed_at IS NULL;

-- ----------------------------------------------------------------------------
-- 3. places_reviews (1-5 stars, one editable review per student per place)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.places_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES public.places_places(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL CHECK (char_length(trim(comment)) BETWEEN 2 AND 500),
  removed_at timestamptz,
  removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_reason text,
  removal_source text CHECK (
    removal_source IS NULL
    OR removal_source IN ('author_delete', 'admin_hide', 'moderator_hide')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (place_id, author_id)
);

CREATE INDEX IF NOT EXISTS idx_places_reviews_place
  ON public.places_reviews (place_id, updated_at DESC)
  WHERE removed_at IS NULL;

-- ----------------------------------------------------------------------------
-- 4. places_checks ("Still accurate?" / "Changed", once per day per user)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.places_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES public.places_places(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  check_kind text NOT NULL CHECK (check_kind IN ('accurate', 'changed')),
  note text CHECK (note IS NULL OR char_length(trim(note)) <= 200),
  check_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Africa/Lagos')::date),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (place_id, user_id, check_date)
);

CREATE INDEX IF NOT EXISTS idx_places_checks_place
  ON public.places_checks (place_id, created_at DESC);

-- Helper trigger to keep normalized_name consistent
CREATE OR REPLACE FUNCTION public.places_normalize_name(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT trim(regexp_replace(lower(regexp_replace(COALESCE(p_name, ''), '[^a-zA-Z0-9\s]', ' ', 'g')), '\s+', ' ', 'g'));
$$;

CREATE OR REPLACE FUNCTION public.places_sync_normalized_name()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.name := trim(regexp_replace(NEW.name, '\s+', ' ', 'g'));
  NEW.normalized_name := public.places_normalize_name(NEW.name);
  IF char_length(NEW.normalized_name) < 2 THEN
    RAISE EXCEPTION 'Place name must contain at least 2 letters or numbers.'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_places_norm_name ON public.places_places;
CREATE TRIGGER trg_places_norm_name
  BEFORE INSERT OR UPDATE OF name ON public.places_places
  FOR EACH ROW EXECUTE FUNCTION public.places_sync_normalized_name();

-- ----------------------------------------------------------------------------
-- 5. Parameterized RPCs (strict search_path, module switch, audit log)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.places_create_place(
  p_name text,
  p_category text,
  p_campus_id text,
  p_location_type text,
  p_spot text,
  p_price_note text DEFAULT NULL,
  p_hours_note text DEFAULT NULL,
  p_phone_number text DEFAULT NULL,
  p_map_url text DEFAULT NULL,
  p_photo_urls text[] DEFAULT '{}'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_place_id uuid;
  v_clean_map text := NULLIF(trim(COALESCE(p_map_url, '')), '');
  v_photo text;
  v_photo_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to add a place.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('places') THEN
    RAISE EXCEPTION 'The places module is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  IF v_clean_map IS NOT NULL AND v_clean_map !~* '^https?://' THEN
    RAISE EXCEPTION 'Map link must start with https:// or http://.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.places_places (
    name,
    normalized_name,
    category,
    campus_id,
    location_type,
    spot,
    price_note,
    hours_note,
    phone_number,
    map_url,
    added_by,
    last_confirmed_at
  )
  VALUES (
    trim(p_name),
    public.places_normalize_name(p_name),
    p_category,
    p_campus_id,
    p_location_type,
    trim(p_spot),
    NULLIF(trim(COALESCE(p_price_note, '')), ''),
    NULLIF(trim(COALESCE(p_hours_note, '')), ''),
    NULLIF(trim(COALESCE(p_phone_number, '')), ''),
    v_clean_map,
    v_uid,
    NULL
  )
  RETURNING id INTO v_place_id;

  IF p_photo_urls IS NOT NULL THEN
    FOREACH v_photo IN ARRAY p_photo_urls LOOP
      v_photo := trim(COALESCE(v_photo, ''));
      IF v_photo <> '' AND v_photo ~* '^https://' AND v_photo_count < 5 THEN
        INSERT INTO public.places_photos (place_id, photo_url, uploaded_by)
        VALUES (v_place_id, v_photo, v_uid);
        v_photo_count := v_photo_count + 1;
      END IF;
    END LOOP;
  END IF;

  RETURN v_place_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.places_upsert_review(
  p_place_id uuid,
  p_rating integer,
  p_comment text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_place public.places_places%ROWTYPE;
  v_clean_comment text := trim(COALESCE(p_comment, ''));
  v_review_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to review a place.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('places') THEN
    RAISE EXCEPTION 'The places module is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'Pick a rating between 1 and 5 stars.' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_clean_comment) < 2 OR char_length(v_clean_comment) > 500 THEN
    RAISE EXCEPTION 'Write a short review (2 to 500 characters).' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_place
    FROM public.places_places
   WHERE id = p_place_id
     AND removed_at IS NULL;

  IF v_place.id IS NULL THEN
    RAISE EXCEPTION 'Place not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_place.added_by = v_uid THEN
    RAISE EXCEPTION 'You cannot review a place you added.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.places_reviews (place_id, author_id, rating, comment, updated_at)
  VALUES (p_place_id, v_uid, p_rating, v_clean_comment, now())
  ON CONFLICT (place_id, author_id) DO UPDATE
    SET rating = EXCLUDED.rating,
        comment = EXCLUDED.comment,
        removed_at = NULL,
        updated_at = now()
  RETURNING id INTO v_review_id;

  RETURN v_review_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.places_submit_check(
  p_place_id uuid,
  p_check_kind text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
  v_place public.places_places%ROWTYPE;
  v_clean_note text := NULLIF(trim(COALESCE(p_note, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Log in required to confirm place details.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.core_is_module_enabled('places') THEN
    RAISE EXCEPTION 'The places module is currently switched off.' USING ERRCODE = 'P0001';
  END IF;

  IF p_check_kind NOT IN ('accurate', 'changed') THEN
    RAISE EXCEPTION 'Check must be accurate or changed.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_place
    FROM public.places_places
   WHERE id = p_place_id
     AND removed_at IS NULL;

  IF v_place.id IS NULL THEN
    RAISE EXCEPTION 'Place not found.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.places_checks (place_id, user_id, check_kind, note, check_date)
  VALUES (p_place_id, v_uid, p_check_kind, v_clean_note, v_today)
  ON CONFLICT (place_id, user_id, check_date) DO UPDATE
    SET check_kind = EXCLUDED.check_kind,
        note = EXCLUDED.note;

  IF p_check_kind = 'accurate' THEN
    UPDATE public.places_places
       SET last_confirmed_at = now(),
           updated_at = now()
     WHERE id = p_place_id;
  ELSE
    UPDATE public.places_places
       SET changed_flag_count = changed_flag_count + 1,
           updated_at = now()
     WHERE id = p_place_id;
  END IF;

  RETURN jsonb_build_object(
    'place_id', p_place_id,
    'check_kind', p_check_kind,
    'check_date', v_today
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.places_admin_set_verified(
  p_place_id uuid,
  p_verified boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public.core_current_user_id();
  v_place public.places_places%ROWTYPE;
BEGIN
  SELECT * INTO v_place FROM public.places_places WHERE id = p_place_id;
  IF v_place.id IS NULL THEN
    RAISE EXCEPTION 'Place not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.core_is_active_admin(v_place.campus_id, 'places') THEN
    RAISE EXCEPTION 'Not authorized for this campus.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.places_places
     SET is_verified = p_verified,
         verified_by = CASE WHEN p_verified THEN v_uid ELSE NULL END,
         verified_at = CASE WHEN p_verified THEN now() ELSE NULL END,
         last_confirmed_at = CASE WHEN p_verified THEN now() ELSE last_confirmed_at END,
         updated_at = now()
   WHERE id = p_place_id;

  PERFORM public.core_write_audit_log(
    CASE WHEN p_verified THEN 'verify_place' ELSE 'unverify_place' END,
    'places',
    'places_places',
    p_place_id::text,
    v_place.campus_id,
    jsonb_build_object('is_verified', v_place.is_verified),
    jsonb_build_object('is_verified', p_verified),
    true,
    NULL
  );

  RETURN true;
END;
$$;

-- Least-privilege execution grants
REVOKE ALL ON FUNCTION public.places_create_place(text, text, text, text, text, text, text, text, text, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.places_upsert_review(uuid, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.places_submit_check(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.places_admin_set_verified(uuid, boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.places_create_place(text, text, text, text, text, text, text, text, text, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.places_upsert_review(uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.places_submit_check(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.places_admin_set_verified(uuid, boolean) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.places_places ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.places_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.places_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.places_checks ENABLE ROW LEVEL SECURITY;

-- places_places: everyone reads non-removed places; writes go through RPCs.
DROP POLICY IF EXISTS "places_read_active" ON public.places_places;
CREATE POLICY "places_read_active"
  ON public.places_places FOR SELECT
  TO anon, authenticated
  USING (
    removed_at IS NULL
    OR public.core_is_moderator()
    OR public.core_is_active_admin(campus_id, 'places')
  );

-- places_photos: visible to guests (confirmed by owner).
DROP POLICY IF EXISTS "places_photos_read_active" ON public.places_photos;
CREATE POLICY "places_photos_read_active"
  ON public.places_photos FOR SELECT
  TO anon, authenticated
  USING (removed_at IS NULL OR public.core_is_moderator());

-- places_reviews: everyone reads non-removed reviews; writes go through RPC.
DROP POLICY IF EXISTS "places_reviews_read_active" ON public.places_reviews;
CREATE POLICY "places_reviews_read_active"
  ON public.places_reviews FOR SELECT
  TO anon, authenticated
  USING (
    removed_at IS NULL
    OR author_id = public.core_current_user_id()
    OR public.core_is_moderator()
    OR public.core_is_active_admin(NULL, 'places')
  );

-- places_checks: users read own checks; moderators read all.
DROP POLICY IF EXISTS "places_checks_read_own_or_mod" ON public.places_checks;
CREATE POLICY "places_checks_read_own_or_mod"
  ON public.places_checks FOR SELECT
  TO authenticated
  USING (
    user_id = public.core_current_user_id()
    OR public.core_is_moderator()
  );

-- All writes must use the parameterized SECURITY DEFINER RPCs above.
REVOKE INSERT, UPDATE, DELETE ON public.places_places, public.places_photos,
  public.places_reviews, public.places_checks
  FROM anon, authenticated;
