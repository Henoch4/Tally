import { createContext, useContext, useEffect, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api, useAsync, type Bootstrap, type Profile } from "./api.ts";
import { WalletProvider } from "./components/WalletProvider";
import { Splash, TallyLogo, WalletModal } from "./components/TallyUI.tsx";
import { DemoBanner } from "./components/DemoBanner.tsx";
import { DemoToggle } from "./components/DemoToggle.tsx";
import { Spinner } from "./components/ui.tsx";
import Landing from "./pages/Landing.tsx";
import Feed from "./pages/Feed.tsx";
import CallDetail from "./pages/CallDetail.tsx";
import Circles from "./pages/Circles.tsx";
import CircleDetail from "./pages/CircleDetail.tsx";
import Packets from "./pages/Packets.tsx";
import NewCall from "./pages/NewCall.tsx";
import ProfilePage from "./pages/Profile.tsx";
import NotificationBell from "./components/NotificationBell.tsx";

interface AppCtx {
  me: Profile | null;
  boot: Bootstrap | null;
  authenticated: boolean;
  openWallet: () => void;
  logout: () => Promise<void>;
  reloadBoot: () => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp outside provider");
  return ctx;
}

const NAV = [
  {
    to: "/feed",
    label: "Feed",
    icon: <path d="M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" />,
  },
  {
    to: "/circles",
    label: "Circles",
    icon: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6z" />
        <path d="M16 4.6a3.5 3.5 0 010 6.8M18.5 14.3c2 .8 3.2 2.7 3.2 5.7" />
      </>
    ),
  },
  {
    to: "/packets",
    label: "Packets",
    icon: (
      <>
        <rect x="3" y="8" width="18" height="13" rx="2" />
        <path d="M12 8v13M3 13h18M12 8c-2-4-6-3-5 0M12 8c2-4 6-3 5 0" />
      </>
    ),
  },
  {
    to: "/record",
    label: "Record",
    icon: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z" />
      </>
    ),
  },
];

function NotFound() {
  return (
    <div className="empty st">
      <p>Nothing lives at that address.</p>
      <Link className="btn pu" style={{ marginTop: 14 }} to="/feed">
        Back to feed
      </Link>
    </div>
  );
}

export default function App() {
  const { data: boot, loading, error, reload } = useAsync<Bootstrap>(() => api.bootstrap(), []);
  const [showSplash, setShowSplash] = useState(true);
  const [walletOpen, setWalletOpen] = useState(false);
  const [fabMini, setFabMini] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<{
    id: string;
    type: string;
    title: string;
    body: string;
    data: { callId?: string; tokenSymbol?: string; tokenMint?: string; priceUsd?: number; status?: string } | null;
    read: boolean;
    createdAt: number;
  }[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setFabMini(y > lastY && y > 120);
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const me = boot?.me ?? null;
  const authenticated = !!me;

  const refreshNotifications = async () => {
    if (!authenticated) return;
    try {
      const { items, unreadCount } = await api.notifications(false);
      setNotifications(items);
      setUnreadCount(unreadCount);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (!authenticated) return;
    refreshNotifications();
  }, [authenticated]);

  const logout = async () => {
    try {
      await api.authLogout();
    } catch {
      /* ignore */
    }
    reload();
  };

  const isLanding = location.pathname === "/" || location.pathname === "/welcome";
  const hideFab = isLanding || location.pathname === "/new" || location.pathname.startsWith("/call/");

  const activeNavIdx = location.pathname.startsWith("/circles") || location.pathname.startsWith("/c/")
    ? 1
    : location.pathname.startsWith("/packets")
      ? 2
      : location.pathname.startsWith("/record") || location.pathname.startsWith("/u/")
        ? 3
        : 0;

  const ctxValue: AppCtx = {
    me,
    boot: boot ?? null,
    authenticated,
    openWallet: () => setWalletOpen(true),
    logout,
    reloadBoot: reload,
  };

  const primaryWallet = me?.wallets?.[0]?.address;
  const walletLabel = primaryWallet
    ? `● ${primaryWallet.slice(0, 4)}…${primaryWallet.slice(-4)}`
    : me
      ? `● @${me.handle}`
      : null;

  return (
    <WalletProvider>
      <Ctx.Provider value={ctxValue}>
        <a className="skip" href="#main">
          Skip to content
        </a>

        {(import.meta.env.VITE_DEMO_MODE === "1" || boot?.instanceDemo === true) && <DemoBanner />}

        {showSplash && <Splash onDone={() => setShowSplash(false)} />}

        {isLanding ? (
          <Landing
            onOpenWallet={() => setWalletOpen(true)}
            onReplaySplash={() => setShowSplash(true)}
          />
        ) : (
          <div className="app">
            <header className="top">
              <Link to="/feed" aria-label="Tally home">
                <TallyLogo size={38} />
              </Link>
              <div className="flex items-center gap-2">
                {authenticated ? (
                  <>
                    <button
                      type="button"
                      className="pill ok pr"
                      style={{ border: 0, cursor: "pointer", minHeight: 44 }}
                      onClick={logout}
                      title="Disconnect wallet"
                    >
                      {walletLabel}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn pu sm pr"
                    onClick={() => setWalletOpen(true)}
                  >
                    Connect
                  </button>
                )}
                <DemoToggle />
                {authenticated && (
                  <NotificationBell
                    unreadCount={unreadCount}
                    open={notifOpen}
                    onOpenChange={async (open) => {
                      setNotifOpen(open);
                      if (open) await refreshNotifications();
                    }}
                    onReadAll={() => {
                      api.markAllNotificationsRead().then(() => {
                        setUnreadCount(0);
                        setNotifications([]);
                      });
                    }}
                    notifications={notifications}
                    onRead={(id) => {
                      api.markNotificationRead(id);
                      setNotifications((cur) => cur.map((n) => (n.id === id ? { ...n, read: true } : n)));
                      setUnreadCount((c) => Math.max(0, c - 1));
                    }}
                    onOpenNotification={(id) => {
                      setNotifOpen(false);
                      api.markNotificationRead(id);
                      setNotifications((cur) => cur.map((n) => (n.id === id ? { ...n, read: true } : n)));
                      setUnreadCount((c) => Math.max(0, c - 1));
                      const n = notifications.find((x) => x.id === id);
                      if (n?.data?.callId) {
                        navigate(`/call/${n.data.callId}`);
                      }
                    }}
                  />
                )}
              </div>
            </header>

            <main id="main" tabIndex={-1}>
              {loading && !boot ? (
                <Spinner label="Loading Tally" />
              ) : error && !boot ? (
                <div className="alert" role="alert">
                  <b>API unreachable</b>
                  {error}. Start the API with <code>bun run dev</code>.
                </div>
              ) : (
                <div key={location.pathname} className="view">
                  <Routes>
                    <Route path="/feed" element={<Feed />} />
                    <Route path="/call/:id" element={<CallDetail />} />
                    <Route path="/new" element={<NewCall />} />
                    <Route path="/circles" element={<Circles />} />
                    <Route path="/c/:slug" element={<CircleDetail />} />
                    <Route path="/packets" element={<Packets />} />
                    <Route path="/record" element={<ProfilePage />} />
                    <Route path="/u/:handle" element={<ProfilePage />} />
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </div>
              )}
            </main>

            {!hideFab && (
              <Link className={`fab pr${fabMini ? " mini" : ""}`} to="/new">
                <b style={{ fontSize: 20, lineHeight: 1 }}>＋</b>
                <span>New call</span>
              </Link>
            )}

            <nav className="bn" aria-label="Primary">
              {NAV.map((item, idx) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  aria-current={activeNavIdx === idx ? "page" : undefined}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    {item.icon}
                  </svg>
                  {item.label}
                </NavLink>
              ))}
              <i
                className="nd"
                style={{ transform: `translateX(${activeNavIdx * 100}%)` }}
              />
            </nav>
          </div>
        )}

        <WalletModal
          open={walletOpen}
          onClose={() => setWalletOpen(false)}
          onSuccess={reload}
          demoHandles={
            boot?.demo?.identitySwitch ? boot.identities.map((identity) => identity.handle) : undefined
          }
        />
      </Ctx.Provider>
    </WalletProvider>
  );
}
