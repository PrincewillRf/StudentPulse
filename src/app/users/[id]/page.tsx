import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { AppShell } from "@/modules/core/components/AppShell";
import { LoadingState } from "@/modules/core/components/StateViews";
import { CAMPUSES } from "@/modules/core/config";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { fetchPublicStudentProfile } from "@/modules/profiles/profiles-service";
import { fetchPublicPostsByAuthor } from "@/modules/feed/feed-service";
import { formatPostAge, getPostTypeLabel } from "@/modules/feed/feed-utils";
import { fetchMyFollowLookupSets } from "@/modules/follow/follow-service";
import { FollowButton } from "@/modules/follow/components/FollowButton";
import { fetchIsYarnEnabled } from "@/modules/messages/messages-service";
import { YarnInlineButton } from "@/modules/messages/components/YarnEntryPoints";

export const metadata: Metadata = { title: "Student profile" };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const initials = parts.map((p) => p[0]?.toUpperCase() ?? "").join("");
  return initials || "?";
}

async function ProfileContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await io();

  if (!UUID_RE.test(id)) notFound();

  const supabase = await createSupabaseServerClient();
  const authResult = supabase ? await supabase.auth.getUser() : null;
  const currentUserId = authResult?.data.user?.id ?? null;

  const [profile, posts, yarnEnabled, followSets] = await Promise.all([
    fetchPublicStudentProfile(id),
    fetchPublicPostsByAuthor(id),
    fetchIsYarnEnabled(),
    fetchMyFollowLookupSets(),
  ]);

  if (!profile) notFound();

  const isDeleted = profile.displayName === "Deleted student";
  const isSelf = currentUserId === id;
  const campus = profile.homeCampusId
    ? (CAMPUSES.find((c) => c.id === profile.homeCampusId) ?? null)
    : null;
  const followsCampus = profile.homeCampusId
    ? followSets.campuses.includes(profile.homeCampusId)
    : false;

  return (
    <div className="pb-10">
      <div className="border-b border-[var(--line)] px-4 py-3 md:px-6">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center text-[13px] font-medium text-[var(--brand-primary)] underline"
        >
          ← Back to Feed
        </Link>
      </div>

      <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-5 md:px-6">
        {/* Mini-profile card — public fields only (no email / matric). */}
        <section className="rounded-[12px] border border-[var(--line)] bg-[var(--bg)] p-5">
          <div className="flex items-start gap-4">
            <div
              aria-hidden="true"
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary)] text-[22px] font-bold text-white"
            >
              {initialsOf(profile.displayName)}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="min-w-0 break-words text-[20px] font-semibold text-[var(--text)]">
                  {profile.displayName}
                </h1>
                {profile.hasEbsuBadge && !isDeleted ? (
                  <span
                    title="Verified EBSU student"
                    className="inline-flex shrink-0 items-center rounded-[4px] bg-[var(--brand-accent-tint)] px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-[var(--brand-accent-text)]"
                  >
                    EBSU
                  </span>
                ) : null}
              </div>

              {isDeleted ? (
                <p className="mt-1 text-[13px] text-[var(--text-soft)]">
                  This account was deleted. Their posts below remain anonymised.
                </p>
              ) : (
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[var(--text-soft)]">
                  {campus ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: campus.dotColorVar }}
                      />
                      {campus.label} campus
                    </span>
                  ) : null}
                  {profile.level ? <span>· {profile.level}L</span> : null}
                </p>
              )}

              {!isDeleted ? (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {isSelf ? (
                    <Link
                      href="/me"
                      className="inline-flex min-h-[44px] items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
                    >
                      Edit profile
                    </Link>
                  ) : (
                    <>
                      {campus ? (
                        <FollowButton
                          targetType="campus"
                          targetId={profile.homeCampusId as string}
                          label={`${campus.label} campus`}
                          initialFollowing={followsCampus}
                          compact
                        />
                      ) : null}
                      <YarnInlineButton
                        targetUserId={id}
                        targetDisplayName={profile.displayName}
                        yarnEnabled={yarnEnabled}
                      />
                    </>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {/* Their public posts */}
        <section aria-label={`Public posts by ${profile.displayName}`}>
          <h2 className="px-1 text-[15px] font-semibold text-[var(--text)]">
            Posts{posts.length > 0 ? ` (${posts.length})` : ""}
          </h2>

          {posts.length === 0 ? (
            <p className="mt-2 rounded-[10px] border border-[var(--line)] px-4 py-8 text-center text-[14px] text-[var(--text-soft)]">
              No public posts yet.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-[var(--line)] overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--bg)]">
              {posts.map((post) => (
                <li key={post.id} className="px-4 py-4">
                  <Link
                    href={`/posts/${post.id}`}
                    className="block space-y-1.5 hover:opacity-85"
                  >
                    <div className="text-[12px] text-[var(--text-soft)]">
                      <strong className="text-[var(--text)]">
                        {getPostTypeLabel(post.type)}
                      </strong>{" "}
                      · {formatPostAge(post.createdAt)}
                    </div>
                    <p className="line-clamp-2 text-[15px] text-[var(--text)]">
                      {post.body}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default function UserProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState label="Loading student profile..." />}>
        <ProfileContent params={params} />
      </Suspense>
    </AppShell>
  );
}
