import { createContext, useContext, useEffect, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { api, useAsync, type Bootstrap, type Profile } from "./api.ts";
import Feed from "./pages/Feed.tsx";
import CallDetail from "./pages/CallDetail.tsx";
import Circles from "./pages/Circles.tsx";
import CircleDetail from "./pages/CircleDetail.tsx";
import Packets from "./pages/Packets.tsx";
import NewCall from "./pages/NewCall.tsx";
import ProfilePage from "./pages/Profile.tsx";
import { Spinner } from "./components/ui.tsx";

interface AppCtx {
  me: Profile;
  boot: Bootstrap;
  reloadBoot: () => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp outside provider");
  return ctx;
}

const NAV = [
  { to: "/", label: "Feed", exact: true },
  { to: "/circles", label: "Circles" },
  { to: "/packets", label: "Packets" },
];

function NotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="text-[15px] font-medium text-ink">This page does not exist</div>
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
        Nothing lives at that address. The feed does.
      </p>
      <Link to="/" className="mt-4 inline-block text-[12.5px] text-accent hover:underline focus-ring">
        Back to the feed →
      </Link>
    </div>
  );
}

function Wordmark() {
  return (
    <Link to="/" className="group flex items-center gap-2.5 focus-ring rounded">
      <span className="relative flex h-6 w-6 items-center justify-center rounded-[7px] border border-accent/40 bg-accent/10">
        <span className="h-2 w-2 rounded-[2px] bg-accent" />
      </span>
      <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
        Tally
      </span>
    </Link>
  );
}

export default function App() {
  const { data: boot, loading, error, reload } = useAsync<Bootstrap>(() => api.bootstrap(), []);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const location = useLocation();

  // Route changes start at the top; carrying scroll position across pages makes
  // a profile look like it begins mid-feed.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-bg">
        <Spinner label="Loading desk" />
      </div>
    );
  }

  if (error || !boot) {
    return (
      <div className="grid min-h-screen place-items-center bg-bg px-6">
        <div className="max-w-md rounded-xl border border-danger/30 bg-danger/5 p-5">
          <div className="text-[13px] font-semibold text-danger">API unreachable</div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
            {error ?? "no bootstrap response"}. The API runs on :3001 — start both with{" "}
            <code className="num rounded bg-black/40 px-1">bun run dev</code>.
          </p>
        </div>
      </div>
    );
  }

  const myCircles = boot.circles.filter((circle) => boot.myCircleIds?.includes(circle.id));

  const switchTo = async (handle: string) => {
    if (handle === boot.me.handle) return;
    setSwitching(true);
    setSwitchError(null);
    try {
      await api.switchUser(handle);
      reload();
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : "could not switch identity");
    } finally {
      setSwitching(false);
    }
  };

  return (
    <Ctx.Provider value={{ me: boot.me, boot, reloadBoot: reload }}>
      <div className="grain min-h-screen bg-bg">
        <div className="relative z-10 mx-auto flex w-full max-w-[1220px]">
          <aside className="sticky top-0 hidden h-screen w-[216px] shrink-0 flex-col border-r border-line px-4 py-5 md:flex">
            <Wordmark />

            <Link
              to="/new"
              className="mt-6 block rounded-lg bg-accent px-2.5 py-2 text-center text-[12.5px] font-medium text-black transition-colors hover:bg-accent/90 focus-ring"
            >
              Post a call
            </Link>

            <nav className="mt-3 space-y-0.5">
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={(item as any).exact}
                  className={({ isActive }) =>
                    `block rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                      isActive ? "bg-white/[0.05] font-medium text-ink" : "text-muted hover:bg-white/[0.025] hover:text-ink"
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              <NavLink
                to={`/u/${boot.me.handle}`}
                className={({ isActive }) =>
                  `block rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                    isActive ? "bg-white/[0.05] font-medium text-ink" : "text-muted hover:bg-white/[0.025] hover:text-ink"
                  }`
                }
              >
                My record
              </NavLink>
            </nav>

            <div className="mt-6 border-t border-line-soft pt-4">
              <div className="px-2.5 text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Your circles</div>
              <div className="mt-1.5 space-y-0.5">
                {myCircles.length === 0 && (
                  <p className="px-2.5 py-1 text-[11.5px] leading-snug text-muted">
                    Not in a circle yet.
                  </p>
                )}
                {myCircles.slice(0, 4).map((circle) => (
                  <Link
                    key={circle.id}
                    to={`/c/${circle.slug}`}
                    className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[12.5px] text-muted hover:bg-white/[0.025] hover:text-ink"
                  >
                    <span className="truncate">{circle.name}</span>
                    <span className="num text-[11px] text-faint">{circle.memberCount}</span>
                  </Link>
                ))}
                <Link
                  to="/circles"
                  className="block rounded-lg px-2.5 py-1 text-[11.5px] text-muted hover:bg-white/[0.025] hover:text-ink"
                >
                  All {boot.circles.length} circles →
                </Link>
              </div>
            </div>

            <div className="mt-auto space-y-3 pt-6">
              <div className="rounded-lg border border-line bg-surface p-2.5">
                <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Acting as</div>
                <select
                  value={boot.me.handle}
                  disabled={switching}
                  onChange={(e) => switchTo(e.target.value)}
                  className="mt-1.5 w-full cursor-pointer rounded-md border border-line bg-raised px-2 py-1.5 text-[12.5px] text-ink focus-ring"
                >
                  {boot.identities.map((i) => (
                    <option key={i.id} value={i.handle}>
                      @{i.handle}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-[10.5px] leading-snug text-muted">
                  Demo identity switch — needed to test claim limits and follows as different people.
                </p>
                {boot.sessionReset && (
                  <p className="mt-1.5 text-[10.5px] leading-snug text-warn">
                    Your previous identity no longer exists (the demo data was reset). You are browsing as
                    @{boot.me.handle}.
                  </p>
                )}
                {switchError && (
                  <p aria-live="polite" className="mt-1.5 text-[10.5px] leading-snug text-danger">
                    {switchError}
                  </p>
                )}
              </div>
              <p className="px-1 text-[11.5px] leading-relaxed text-muted">
                Non-custodial. Tally never holds keys and never signs a transaction.
              </p>
            </div>
          </aside>

          <main className="min-w-0 flex-1 px-4 pb-24 pt-4 sm:px-6 md:px-8 md:pb-16 md:pt-6">
            <div className="mb-5 flex items-center justify-between md:hidden">
              <Wordmark />
              <select
                value={boot.me.handle}
                disabled={switching}
                aria-label="Acting as"
                onChange={(e) => switchTo(e.target.value)}
                className="rounded-md border border-line bg-raised px-2 py-1 text-[12px] text-ink focus-ring"
              >
                {boot.identities.map((i) => (
                  <option key={i.id} value={i.handle}>
                    @{i.handle}
                  </option>
                ))}
              </select>
            </div>

            <Routes>
              <Route path="/" element={<Feed />} />
              <Route path="/call/:id" element={<CallDetail />} />
              <Route path="/new" element={<NewCall />} />
              <Route path="/circles" element={<Circles />} />
              <Route path="/c/:slug" element={<CircleDetail />} />
              <Route path="/packets" element={<Packets />} />
              <Route path="/u/:handle" element={<ProfilePage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </main>
        </div>

        <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-bg/95 backdrop-blur md:hidden">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={(item as any).exact}
              className={({ isActive }) =>
                `flex-1 py-3 text-center text-[11.5px] ${isActive ? "text-accent" : "text-faint"}`
              }
            >
              {item.label}
            </NavLink>
          ))}
          <NavLink
            to={`/u/${boot.me.handle}`}
            className={({ isActive }) =>
              `flex-1 py-3 text-center text-[11.5px] ${isActive ? "text-accent" : "text-faint"}`
            }
          >
            Record
          </NavLink>
        </nav>
      </div>
    </Ctx.Provider>
  );
}
