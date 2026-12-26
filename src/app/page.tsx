/**
 * Setup placeholder home screen.
 * Feature screens (Feed, Places, Transport, Complaints, Me) start in Step 1.
 */
export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col px-4 py-6">
      <header className="flex items-center gap-3 pb-4">
        {/* Placeholder emblem until university permission is granted for the real crest. */}
        <svg
          width="36"
          height="36"
          viewBox="0 0 36 36"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="36" height="36" rx="8" fill="#2A2F78" />
          <path
            d="M18 8L27 12V19C27 23.6 23.2 27.1 18 28.5C12.8 27.1 9 23.6 9 19V12L18 8Z"
            stroke="#5FB197"
            strokeWidth="2"
          />
          <circle cx="18" cy="18" r="3" fill="#FFFFFF" />
        </svg>
        <div>
          <h1 className="font-[family-name:var(--font-wordmark-serif)] text-[18px] font-bold leading-tight text-[var(--text)]">
            StudentPulse
          </h1>
          <p className="text-[12px] leading-snug text-[var(--text-soft)]">
            Excellence Through Hardwork
          </p>
        </div>
      </header>

      <section className="mt-6 rounded-[12px] bg-[var(--surface-info)] p-4">
        <p className="text-[16px] font-semibold text-[var(--text)]">
          Project setup is running
        </p>
        <p className="mt-2 text-[15px] text-[var(--text)]">
          Updates • Places • Fares • Voice
        </p>
        <p className="mt-2 text-[15px] text-[var(--text-soft)]">
          The app shell, design tokens, module folders, and test pipeline are
          ready. App features begin in Step 1 (login and guest access).
        </p>
      </section>

      <section className="mt-6" aria-labelledby="campuses-heading">
        <h2
          id="campuses-heading"
          className="text-[16px] font-semibold text-[var(--text)]"
        >
          Campuses
        </h2>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-[15px] text-[var(--text)]">
          <li className="flex items-center gap-2">
            <span
              className="inline-block h-2 w-2 rounded-full bg-[var(--campus-permsite)]"
              aria-hidden="true"
            />
            Permsite
          </li>
          <li className="flex items-center gap-2">
            <span
              className="inline-block h-2 w-2 rounded-full bg-[var(--campus-ishieke)]"
              aria-hidden="true"
            />
            Ishieke
          </li>
          <li className="flex items-center gap-2">
            <span
              className="inline-block h-2 w-2 rounded-full bg-[var(--campus-presco)]"
              aria-hidden="true"
            />
            Presco
          </li>
          <li className="flex items-center gap-2">
            <span
              className="inline-block h-2 w-2 rounded-full bg-[var(--campus-cas)]"
              aria-hidden="true"
            />
            CAS
          </li>
        </ul>
      </section>

      <footer className="mt-auto pt-8 text-[12px] text-[var(--text-soft)]">
        Unofficial student app for Ebonyi State University (EBSU).
      </footer>
    </main>
  );
}
