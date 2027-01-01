import { fetchIsYarnEnabled, fetchYarnUnreadTotal } from "../messages-service";
import { YarnHeaderIcon } from "./YarnEntryPoints";

/**
 * Server Component gate for the top-header Yarn icon.
 * Renders nothing when core_modules.messages.is_enabled is false (default in v1).
 * Passes the SSR unread total so the badge is correct on first paint; the
 * client icon then polls for live changes.
 */
export async function HeaderYarnSlot() {
  const isEnabled = await fetchIsYarnEnabled();
  if (!isEnabled) return null;
  const initialUnreadCount = await fetchYarnUnreadTotal();
  return <YarnHeaderIcon initialUnreadCount={initialUnreadCount} />;
}
