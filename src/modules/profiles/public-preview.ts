/**
 * Named public interface for profiles preview-mode data helpers.
 * Other modules should import from here (not from internal preview-store.ts).
 * Used ONLY when .env.local (Supabase) is not connected.
 */
export {
  loadPreviewDepartments,
  loadPreviewFaculties,
  loadPreviewProfile,
  savePreviewDepartments,
  savePreviewFaculties,
} from "./preview-store";
