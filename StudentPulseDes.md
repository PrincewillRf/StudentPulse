4. The brief
This is the full specification. Save the text of this section as StudentPulseDes.md in the project folder so AI coding assistants read it at the start of every session.

> ## Reconciliation addendum (current as of 1 Jan 2027)
>
> The body below is the original brief. Where implementation deliberately changed a rule, this addendum wins:
>
> 1. **Feed ordering (supersedes “shuffled among recent posts”, Part 2):** the client-side shuffle was removed. The feed is newest-first (`created_at DESC, id DESC`) with keyset-cursor pagination (“Load more”) and server-side campus/faculty/department/search filters (see `REDESIGN.md` Phase 2).
> 2. **Report auto-hide (supersedes “3 or more reports hide a post”, Part 2):** automatic hiding at 3 reports was removed in migration `0016`. Every report now enters the Admin and Moderator queues immediately and content is hidden only by an explicit moderator/admin action.
> 3. **Visual tokens (refines Part 7):** the Dec 2026 redesign uses primary `#262c6b`, accent `#2d7f66`, 16px body text, a centred ~680px feed column, a ~56px mobile header and a desktop sidebar. `REDESIGN.md` carries the full token table; the Part 7 values remain the original reference.
> 4. **Messages / “Yarn”:** a dormant 24-hour direct-messaging module was added (migration `0020_messages_yarn.sql`, `src/modules/messages/`) but `core_modules.messages.is_enabled` stays **false** and it is absent from the v1 bottom navigation, matching “not built in v1”. It must stay off until Terms/Privacy are updated.
> 5. **Account deletion:** the self-serve action anonymises the profile and content attribution but keeps the `auth.users` login row by default (content FKs are `ON DELETE CASCADE`, so a direct auth delete would erase posts/comments). Full identity erasure is an explicit opt-in: migration `0022_account_identity_erasure.sql` reassigns retained content to a “Deleted student” sentinel, then the service-role Admin API deletes the auth user, gated by `SUPABASE_SERVICE_ROLE_KEY` + `ACCOUNT_ERASURE_ENABLED` + `ACCOUNT_ERASURE_SENTINEL_USER_ID`. Privacy copy reflects both modes.
> 6. **Abuse rate limits:** in addition to the voting caps in migration `0017`, migration `0021_abuse_rate_limits.sql` enforces rolling-window insert limits on posts, comments, reports, complaints, fare complaints and place reviews via database triggers.
> 7. **Migrations:** numbered files now run through `0022`. `0019_complaints_moderation_queue.sql` and `0020_messages_yarn.sql` came from the parallel audit/UI changeset; `0021`/`0022` are the security additions above. Apply `0019 → 0022` in order to **dev only**; never to `studentpulse-live` without the production runbook.
>
> End addendum.

Part 1. Overview, roles and global rules
Campuses and names
Campuses: Permsite, Ishieke, Presco, CAS.
Faculty and department names are NOT preset. Students type them in their profiles, with suggestions from existing entries to avoid duplicates.
Profiles link to a name record, not copied text. Admins (for their campuses) and the moderator can rename or merge names, and everyone linked updates automatically.
Roles
Guest: reads posts, comments, places and fares. Cannot comment, share, post, save, vote, follow or report, and cannot see post or Lost and Found photos (a “Log in to view photo” placeholder shows instead). Any interaction tap shows a login prompt, then returns to the same screen.
Student: email-only login. Terms and Privacy Policy accepted at sign-up. Matric number is optional and added later in the profile. Can set a home campus, which adds a “My campus” filter.
Admin: set by the moderator, scoped to one or several campuses and to specific modules. Cannot permanently delete anything. Cannot see the identity of anonymous posters.
Moderator: everything an admin can do, plus managing admins, switching modules on or off, granting time-limited privileges, reading the audit log, undoing admin actions, freezing admins, and seeing the identity behind anonymous complaints.
Global rules
Admins only hide or soft-delete. Permanent removal is for the moderator only, after a waiting period (30 days for hidden/removed content; author-deleted posts remain visible to admins for 14 days and moderators for 21 days).
Every admin and moderator action is written to an audit log with before and after state, so it can be undone.
Permissions are enforced in the database, not only in the screens.
The app is built in separate modules. Each has an on/off switch, settings and a permission slot. New modules appear on the moderator screen automatically.
Temporary privileges expire on their own. An admin never sets another user’s password; the privilege is to send that user a reset link.
Temporary privileges never include managing other admins or granting permanent roles. Each admin may make at most 3 requests per day and 20 per week (denied requests count); the moderator is notified at the limit and may raise it.
Freezing an admin and rolling back actions are moderator-only. Admins never see them.
Sensitive actions ask for confirmation, record who did them, and each role receives only the data it needs.
Part 2. Feed, posting, comments, follow
Bottom navigation: Feed | Places | Transport | Complaints | Me.
Feed
Default: posts from all campuses, shuffled among recent posts.
Campus tabs: All, My campus (logged in), For you (matches campus, department and level), Permsite, Ishieke, Presco, CAS. The app always opens on All and does not remember the last tab. Faculty and department search sits behind a filter icon.
Cards are compact: a small campus colour dot and name, the post type as plain text (Notice in red), and the time. If the post is narrowed, one line such as “Computer Science · 200L”. No filled pills. Events also show date, time and venue; Lost posts show where and when.
A one-line “Today” bar sits under the header: notices, events and the fare range.
Post types: Notice (exams, fees, registration), Event, Deal, Lost, Other.
Event posts: date (required), time (optional), venue, optional end date.
Lost posts: Lost or Found, where, date, and an optional contact shown only to logged-in students. Finders should leave out one identifying detail and ask claimants to describe it. Photos come later. Lost and Found stays a post type for now and can become its own module if demand grows.
Images (later): posts and Lost and Found use the same size and compression limits. Guests cannot see post or Lost and Found photos; they see a “Log in to view photo” placeholder so the layout does not jump. Places photos stay visible to guests (confirmed by owner).
Notice posts show one small line: “Unverified · confirm with your department”. Other types show no label until verification starts; then a “Verified” badge appears.
Confirm and Dispute (Notice posts only, for now): two quiet buttons with counts, for example “Confirm 3” and “Dispute 4”. Voting needs login and a home campus that is one of the campuses in the post’s audience; a student without a home campus sees a one-tap “Set your home campus to vote”. One vote per account (changeable), and a poster cannot vote on their own post. The line becomes “Disputed · check with your department” in amber as soon as there are at least 5 total votes, at least 3 disputes, and disputes at least equal to confirms. There is no delay. The post then goes to the admin queue, separate from abuse reports. A rep’s verification later overrides the crowd signal. Votes are a signal, not proof, so the wording always says to check with the department.
Report moves into the post’s More menu so the action row stays light.
No auto-expire. Always show post age.
Authors can edit or delete their own posts. Author-deleted posts are soft-deleted and remain visible to admins for 14 days and moderators for 21 days.
3 or more reports hide a post until an admin reviews it.
Posting (logged in only)
Flow: choose the type, write the text (500-character counter), event fields if it is an Event, an optional “Where” row (campus and spot) for Event, Deal and Lost, then one “For:” row for the audience. “Where” is where it happens; “For” is who it is for, so an event at Ishieke can be open to all campuses. “For” defaults to the poster’s home campus, or All campuses if none is set.
Tapping “For:” opens a sheet: All campuses, My campus, or pick campuses, plus an optional “Narrow it down” section for faculty, department and levels 100 to 500.
No source field.
An optional “Preview” link shows the card before posting. After posting, a success screen says where it is visible (or that it is waiting for a rep once verification exists) with View post and Done. If a post is hidden after reports, the poster is told.
Comments
Nested replies, two levels deep: top-level comments and one level of replies. Anything deeper opens through “Continue thread” on its own screen.
The poster can hide comments on their post but never delete them. A small “show hidden (n)” link in a corner reveals them for any viewer, guests included.
A comment’s own author can delete it. Anyone logged in can report a comment.
Follow
Logged-in students can follow or unfollow departments, levels, campuses, places and posts. Not individual students. Follows feed “For you” and notifications.
Messages is a module slot, switched off and not built in version one. If built later: moderator access only to reported conversations, every opening logged, terms updated.
Verification (later)
At 500 or more active students on a campus, reps for that campus verify posts and a “Verified” badge switches on for that campus only. Other campuses stay open until they reach it.
“Active” means opened the app in the last 30 days. Store a last_active_at timestamp, updated on session start at most once a day, and count logged-in students only.
Part 3. Transport, complaints, places
Transport
Fare board with six routes: Permsite-Ishieke, Permsite-Presco, Permsite-CAS, Ishieke-Presco, Ishieke-CAS, Presco-CAS. One fare each, with an arrow and the change in words (for example ▲ +N50) if it rose or fell this week, so colour is never the only signal.
Route page: current fare, vote count, bars showing the spread of votes, vote buttons, fare complaints.
Poll rules: only votes from the last 7 days count; one vote per student per route per day; the shown price is the most-voted value with extreme outliers ignored; fewer than 5 votes shows “not enough votes yet”; login required to vote.
A fare complaint records the amount charged.
Complaints
Two lists: Fares and General (Transport, Hostel, Facilities, Other), each with a campus tag.
“+1” support. The most +1 rises to the top.
Form: category, campus (defaults to home campus), text, and “Post as: My name / Anonymous”. No explanatory note on the toggle; the terms and policies cover it.
Anonymous hides the name from students and admins. The moderator can see the identity. An admin taps “Ask moderator to act” for abusive anonymous authors. Every identity view is written to the audit log.
Complaints should describe problems, not name individuals; admins may hide posts that name individuals.
Admins can mark a complaint “being looked at” or “resolved”.
Anonymous posting exists only in Complaints, for now.
Places
Categories: Hostels, Food, Print, Laundry, Health, Hangouts. Filters: campus chips, one “Inside campus / Around campus” toggle, category chips.
List card: name; category, location type and campus; price and “confirmed 2 weeks ago” or “STUDENT-ADDED”.
Place page: photos, spot (for example near the main gate), price, hours, map and call buttons, “Still accurate?” and “Changed” buttons, reviews.
Add place: required name, category, campus, inside or around, spot. Optional and collapsed: price, hours, photos. Suggest matching existing places to avoid duplicates.
Student-added until verified. Months without confirmation show “may be outdated” instead of hiding the place.
Reviews: 1 to 5 stars plus a comment. One per student per place, editable. A student cannot review a place they added. The average shows only with 3 or more reviews, otherwise “few reviews”. Reviews can be reported and hidden by admins.
Seed 15 to 20 places per campus before launch.
Part 4. Admin and moderator screens
Admin screen
A scope banner at the top shows exactly which campuses and modules the admin may act on. A countdown banner shows any active temporary access and when it ends.
Reports queue for posts, comments, places, reviews and complaints, with a one-line preview; tapping opens the detail. Actions are labelled Hide and Keep on every queue (soft delete only). When hiding, the admin picks a reason (Spam, False information, Abusive, Names a person, Other) and the poster is notified.
Disputed notices appear in the same queue, marked separately from abuse reports.
Places: verify, edit. Names: rename or merge on their own campuses. Complaints: set status, hide, “Ask moderator to act”.
“Request temporary privilege”: pick the privilege, give a reason, send it to the moderator.
Moderator screen
Modules: on/off switch and Settings for each. Messages is listed, switched off.
Admins: add or remove; set campuses, modules and an optional expiry for the role.
Temporary access: review requests; approve with an expiry (1 hour, 24 hours or 7 days); view active grants.
Request limits: 3 per admin per day and 20 per week, denied requests included. The moderator is notified when an admin reaches a limit and may raise it. Temporary access never includes managing other admins or granting permanent roles.
Audit log: all actions, including privilege requests and grants, with before and after state, filterable by admin, campus and date, loaded 15 at a time with a “Load 15 more” button. Moderator actions cannot be edited or erased.
On each admin’s detail page (moderator only): “Roll back actions since...”, which first lists how many posts, comments and edits it will affect; and “Freeze admin”, one tap plus one confirm, which ends their sessions at once. Undo for a single action lives in the audit log. Actions that cannot be fully undone, such as emails already sent, are marked.
View anonymous complaint authors (each view logged). Reports overview across all campuses.
Account security
Admin and moderator accounts need two-step login.
At least two moderator accounts exist, so one lost login cannot lock everyone out.
Part 5. Engineering rules
Each module lives in its own folder with its own data, screens, tests and a short README covering what it does, what data it owns, who can use it, and how to extend it.
Modules never reach into each other’s internals. They use small, named interfaces only.
The shared core (login, roles, audit log, module list) changes rarely. Never edit the core or another module unless explicitly told to.
Code is plain and commented so a new developer can follow it. Clear over clever.
Every change is a small saved step with a clear name.
Build the core structure early: roles, module list, audit log, soft-delete convention.
Secrets such as keys and passwords never go in the code or in GitHub. Use an environment file that Git ignores.
Parameterize all database queries (use the Supabase query builder or parameterized RPCs; never concatenate or interpolate user input into SQL strings) to prevent injection attacks. Guard against other exploits including XSS (avoid raw HTML rendering), CSRF, clickjacking, broken access control/IDOR, exposed server-only secrets, and abuse via strict RLS, server-side input validation, security headers, and rate limits.
Retention and account rules (confirmed by owner): hidden or removed content is kept 30 days before the moderator can purge it; deleting an account removes the profile and email and anonymises the person’s posts and comments (subject to legal review); moderators can view a user’s email and matric number when needed, with each view logged in the audit log.
Keep it light: system fonts only, no heavy libraries, images lazy-loaded and compressed, and test on a slow connection.
Votes and +1 taps update instantly and roll back if the server refuses them.
Every list has empty, loading, offline and error states.
Each module has a short contract in its README: what it offers other modules, what it needs from the core, and which tables it owns. Changing a contract needs the owner’s explicit say-so.
Each module’s database tables carry the module’s name as a prefix and are touched only by that module. Other modules ask through the module’s interface.
Each module has its own tests, its own on/off switch and its own settings, so a change can be tested alone and switched off if it misbehaves.
Cross-module features, such as disputed notices appearing in the admin queue, connect through a named interface and never by one module reading another’s tables.
Part 6. How to work
Build order: Setup, Steps 1 to 7 (with Step 5b right after Step 5), pilot on one campus, then Steps 8 to 11.
The moderator screen (Step 8) must be done before anyone besides the owner becomes an admin.
For every step: one module only, read the brief first, show a short plan and wait for the owner’s OK, build it, write the module README, and explain exactly how to test it.
Part 7. Design system
Colours: deep blue #2A2F78 for primary buttons; sea green #5FB197 for the active tab mark and selected states (tint #E3F3EC, text #1F6B55); blue tint #E8E9F5 for info bars; white background. Sampled from the EBSU crest.
Text: main #1A1A1A, soft #5C5C5C (never lighter). Notice red #B4261E.
Status colours (same everywhere): Verified green, Pending or being looked at amber, Resolved blue, Urgent or hidden red.
Campus dots: Permsite violet #7F55C9, Ishieke coral #D85A30, Presco gold #C98A12, CAS pink #D4537E; small dots with plain text, not filled tags.
Type: system sans for everything; the “StudentPulse” wordmark alone is serif. Sizes: 18 title, 16 heading, 15 body, 12 meta; nothing smaller than 12.
Spacing and controls: 4-point scale (4, 8, 12, 16, 24). Buttons at least 44px tall with 8px corners, plus disabled and loading states. Cards are flat rows with hairline dividers; sheets have 12px corners.
Icons: one outline family with one stroke weight.
Header: emblem placeholder, the serif wordmark “StudentPulse”, and the motto “Excellence Through Hardwork” in small text underneath. The tagline “Updates • Places • Fares • Voice” appears on the sign-in and About screens, and the About screen says “Unofficial student app”.
Navigation: text tabs for campuses with a green underline on the active one; bottom bar with a green mark on the active item.
Sunlight and low-end phones: strong contrast, 44px tap areas, state conveyed by words as well as colour.
Secondary design reference: unvibe.md is committed alongside this repo as a secondary UI checklist; whenever unvibe.md and StudentPulseDes.md disagree, StudentPulseDes.md wins.
