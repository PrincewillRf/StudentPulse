# Module: `transport`

> **Status:** Implemented — not fully live-verified (`0007_transport.sql` and `0008_audit_fixes.sql` applied on `studentpulse-dev`). Fare complaint hide/restore moderation is wired via `setFareComplaintVisibilityAction` in `RouteDetailScreen.tsx`. Pending live voting/complaint testing.

## What it does
- Six inter-campus routes: `Permsite–Ishieke`, `Permsite–Presco`, `Permsite–CAS`, `Ishieke–Presco`, `Ishieke–CAS`, `Presco–CAS`.
- Fare board (`/transport`) showing each route's current 7-day fare, vote count, and weekly change with **arrow + words** (e.g., `▲ +₦50 up this week`) so colour is never the only signal.
- Route detail screen (`/transport/[slug]`): current fare, vote count, horizontal spread bars (with ignored outliers marked), vote buttons + custom amount (optimistic update with rollback if refused), and fare complaints.
- Poll rules:
  - Only votes from the **last 7 days** count for the displayed fare.
  - **1 vote per student per route per day** (enforced in Postgres by `Africa/Lagos` calendar day).
  - Most-voted value (mode) with extreme outliers ignored (IQR fence + ratio fence when IQR=0).
  - Fewer than **5 votes** displays `"not enough votes yet"`.
  - Login required to vote or submit a fare complaint.
- Fare complaints record the **amount charged** and note (owned here; Step 10 Complaints reads them through `fetchFareComplaints()`).
- Feeds live fare range summary into the Feed **Today** bar via `fetchFareRangeSummary()`.

## Files in this module
- `types.ts` — route, vote, spread bucket, summary, and complaint types + `DEFAULT_TRANSPORT_ROUTES`.
- `fare-utils.ts` — outlier removal, representative mode fare, weekly delta formatter, Today fare range formatter, Lagos date helper, and validation.
- `transport-service.ts` — parameterized server-side reads (`transport_public_votes`, `transport_routes`, `transport_fare_complaints`).
- `transport-actions.ts` — Server Actions calling `transport_cast_fare_vote`, `transport_submit_fare_complaint`, and `transport_set_fare_complaint_visibility` RPCs.
- `preview-store.ts` — browser-only sample data used solely when `.env.local` is absent.
- `components/` — `TransportBoard`, `RouteDetailScreen`.
- `step7.test.ts` — Vitest unit tests.

## Data it owns
- `transport_routes`
- `transport_votes` (unique per `route_id`, `user_id`, `vote_date`)
- `transport_fare_complaints`
- Safe view: `transport_public_votes` (last 14 days, omits `user_id` so voters remain private).

## Contract
- **Offers other modules:** `fetchFareRangeSummary()` (Feed Today bar), `fetchFareBoardSummaries()`, `fetchFareComplaints(routeId?)` (Step 10 Complaints Fares list), `TransportBoard`, `RouteDetailScreen`.
- **Needs from core / other modules:** `core` (`core_current_user_id()`, `core_is_moderator()`, `core_is_active_admin()`, `core_campuses`, `useAuth()`), `profiles` (`fetchPublicDisplayNames()`).
- **Tables owned:** `transport_routes`, `transport_votes`, `transport_fare_complaints`.

*(Changing this contract requires the owner's explicit approval.)*

## Security & isolation notes
- RLS enabled on all 3 `transport_*` tables; hard `DELETE` revoked.
- Direct `INSERT`/`UPDATE`/`DELETE` on `transport_votes` are revoked — all votes pass through `transport_cast_fare_vote` (`SET search_path = ''`).
- `transport_public_votes` omits `user_id` so individual voting history stays private.
- After `0008_audit_fixes.sql`: direct `UPDATE` on `transport_fare_complaints` is revoked; hiding/restoring complaints goes through the audited `transport_set_fare_complaint_visibility()` RPC (writes before/after state to `core_audit_log` so moderators can undo changes in Step 8).
