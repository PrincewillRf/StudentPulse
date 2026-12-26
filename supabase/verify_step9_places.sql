-- ============================================================================
-- StudentPulse — Read-only verification for 0010_places.sql
-- Safe to run repeatedly: SELECT queries only.
-- ============================================================================

SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename LIKE 'places_%'
ORDER BY tablename;

SELECT
  has_table_privilege('authenticated', 'public.places_places', 'DELETE') AS auth_delete_places_should_be_false,
  has_table_privilege('anon', 'public.places_photos', 'SELECT') AS guest_read_photos_should_be_true,
  has_table_privilege('authenticated', 'public.places_reviews', 'INSERT') AS auth_direct_insert_reviews_should_be_false;
