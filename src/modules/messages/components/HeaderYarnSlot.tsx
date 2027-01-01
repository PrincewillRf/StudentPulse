import { fetchIsYarnEnabled } from "../messages-service";
import { YarnHeaderIcon } from "./YarnEntryPoints";

/**
 * Server Component gate for the top-header Yarn icon.
 * Renders nothing when core_modules.messages.is_enabled is false (default in v1).
 */
export async function HeaderYarnSlot() {
  const isEnabled = await fetchIsYarnEnabled();
  if (!isEnabled) return null;
  return <YarnHeaderIcon />;
}
