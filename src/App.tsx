import { createContext, useContext, useEffect, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { api, useAsync, type Bootstrap, type Profile } from "./api.ts";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletProvider } from "./components/WalletProvider";
import Feed from "./pages/Feed.tsx";
import CallDetail from "./pages/CallDetail.tsx";
import Circles from "./pages/Circles.tsx";
import CircleDetail from "./pages/CircleDetail.tsx";
import Packets from "./pages/Packets.tsx";
import NewCall from "./pages/NewCall.tsx";
import ProfilePage from "./pages/Profile.tsx";
import { Spinner } from "./components/ui.tsx";
import { useTelegram } from "./hooks/useTelegram";

interface AppCtx {
  me: Profile | null;
  boot: Bootstrap | null;
  authenticated: boolean;
  connecting: boolean;
  connectWallet: (address: string, signature: string) => Promise<void>;
  logout: () => Promise<void>;
  reloadBoot: () => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp outside provider");
  return ctx;
}

function NavIcon({ d, circle }: { d: string; circle?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {circle && <circle cx="12" cy="8" r="4" />}
      <path d={d} />
    </svg>
  );
}

const NAV = [
  {
    to: "/",
    label: "Feed",
    exact: true,
    icon: <NavIcon d="M22 12h-4l-3 9L9 3l-3 9H2" />,
  },
  {
    to: "/circles",
    label: "Circles",
    icon: <NavIcon d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" circle />,
  },
  {
    to: "/packets",
    label: "Packets",
    icon: <NavIcon d="M21 8l-9-5-9 5v8l9 5 9-5V8z M3 8l9 5 9-5 M12 13v8" />,
  },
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
  const { connect: connectWalletFn, disconnect, publicKey, connected, wallet } =
    useWallet();
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const { twa, initData, user: tgUser, isTelegram } = useTelegram();
  const location = useLocation();

  // Route changes start at the top; carrying scroll position across pages makes
  // a profile look like it begins mid-feed.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const connectWallet = async (address: string, signature: string) => {
    setConnecting(true);
    setConnectError(null);
    try {
      const res = await api.walletLink(address, signature);
      if (res.linked) {
        reload();
      } else {
        setConnectError("wallet link was not accepted by the server");
      }
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : "wallet connect failed");
    } finally {
      setConnecting(false);
    }
  };

  const logout = async () => {
    try {
      await api.authLogout();
    } catch {
      /* ignore logout errors */
    }
    reload();
  };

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

  const me = boot.me;
  const authenticated = !!me;
  const myCircles = boot.circles.filter((circle) => boot.myCircleIds?.includes(circle.id));

  const ctxValue: AppCtx = {
    me: me ?? null,
    boot,
    authenticated,
    connecting,
    connectWallet,
    logout,
    reloadBoot: reload,
  };

  function handleConnect(): void {
    setConnecting(true);
    setConnectError(null);
    connectWalletFn()
      .then(async () => {
        const address = publicKey?.toString();
        if (!address) {
          setConnectError("Could not get wallet address.");
          setConnecting(false);
          return;
        }
        const nonceRes = await api.walletNonce(address);
        const signed = await (wallet as unknown as { signMessage: (message: Uint8Array) => Promise<Uint8Array> })!.signMessage(
          new TextEncoder().encode(nonceRes.message),
        );
        const signature = Array.from(new Uint8Array(signed))
          .map((b: number) => String.fromCharCode(b))
          .join("");
        const b64 = btoa(signature);
        await api.walletLink(address, b64);
        setConnecting(false);
        reload();
      })
      .catch((err: Error) => {
        setConnectError(err.message);
        setConnecting(false);
      });
  };

  function handleDevConnect(): void {
    const addressInput = document.getElementById("dev-address") as HTMLInputElement | null;
    const sigInput = document.getElementById("dev-signature") as HTMLInputElement | null;
    if (!addressInput || !sigInput) return;
    const address = addressInput.value.trim();
    const signature = sigInput.value.trim();
    if (!address || !signature) {
      setConnectError("Address and signature are required.");
      return;
    }
    setConnecting(true);
    setConnectError(null);
    api.walletLink(address, signature)
      .then(() => {
        setConnecting(false);
        reload();
      })
      .catch((err: Error) => {
        setConnectError(err.message);
        setConnecting(false);
      });
  }

  // When not authenticated, show only the connect screen.
  if (!authenticated) {
    return (
      <WalletProvider>
        <Ctx.Provider value={ctxValue}>
        <div className="grain min-h-screen bg-bg">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-[12px] focus:font-medium focus:text-black"
        >
          Skip to content
        </a>
          <div className="mx-auto max-w-[1220px] px-4">
            <aside className="sticky top-0 hidden h-screen w-[216px] shrink-0 flex-col border-r border-line px-4 py-5 md:flex">
              <Wordmark />
              <p className="mt-6 text-[12px] leading-relaxed text-muted">
                Tally is non-custodial — your wallet is your identity. We never hold keys
                and never sign transactions for you.
              </p>
            </aside>

            <main id="main" className="min-w-0 flex-1 px-4 pb-24 pt-4 sm:px-6 md:px-8 md:pb-16 md:pt-6">
              <div className="max-w-md mx-auto py-20">
                <Wordmark />
                <h1 className="mt-6 text-[22px] font-semibold tracking-[-0.015em] text-ink">
                  Connect your Solana wallet
                </h1>
                <p className="mt-2 max-w-xl text-[12.5px] leading-relaxed text-muted">
                  Your wallet becomes your Tally identity. Calls, circles, packets and your track
                  record are all bound to it — not to a throwaway username.
                </p>

                <div className="mt-8 space-y-3">
                  {connected ? (
                    <button
                      onClick={() => {
                        disconnect();
                        setConnecting(false);
                        setConnectError(null);
                        reload();
                      }}
                      disabled={connecting}
                      className={`w-full rounded-lg px-4 py-2.5 text-[13px] font-medium transition-colors focus-ring ${
                        connecting
                          ? "bg-white/[0.05] text-muted cursor-not-allowed"
                          : "bg-white/[0.05] text-muted hover:bg-white/[0.10]"
                      }`}
                    >
                      {connecting ? "Disconnecting…" : "Disconnect wallet"}
                    </button>
                  ) : (
                    <button
                      onClick={handleConnect}
                      disabled={connecting}
                      className={`w-full rounded-lg px-4 py-2.5 text-[13px] font-medium transition-colors focus-ring ${
                        connecting
                          ? "bg-white/[0.05] text-muted cursor-not-allowed"
                          : "bg-accent text-black hover:bg-accent/90"
                      }`}
                    >
                      {connecting ? "Connecting…" : "Connect wallet"}
                    </button>
                  )}

                  {connectError && (
                    <p className="text-[11.5px] text-danger">{connectError}</p>
                  )}

                  <p className="mt-4 text-[11px] leading-relaxed text-muted">
                    Install Phantom or Solflare to connect. Developing locally? You can paste a
                    base58 Solana address and a base64 signature directly below.
                  </p>

                  {/* Dev-mode fallback: manual address + signature input */}
                  <div className="mt-6 border border-line bg-surface rounded-xl p-4">
                    <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint mb-3">
                      Dev mode: manual signature
                    </div>
                    <div className="space-y-2">
                      <input
                        id="dev-address"
                        placeholder="Base58 Solana address"
                        className="w-full rounded-md border border-line bg-raised px-2.5 py-1.5 text-[12px] text-ink placeholder:text-faint focus-ring"
                      />
                      <input
                        id="dev-signature"
                        placeholder="Base64 signature of the nonce"
                        className="w-full rounded-md border border-line bg-raised px-2.5 py-1.5 text-[12px] text-ink placeholder:text-faint focus-ring"
                      />
                      <button
                        onClick={handleDevConnect}
                        disabled={connecting}
                        className="mt-2 w-full rounded-md border border-line bg-raised px-2.5 py-1.5 text-[12px] text-ink focus-ring disabled:opacity-50"
                      >
                        Link wallet (dev)
                      </button>
                    </div>
                    <p className="mt-2 text-[10.5px] text-faint">
                      Get a nonce first: POST /api/wallets/nonce with your address, sign it, then
                      paste the signature here.
                    </p>
                  </div>
                </div>
              </div>
            </main>
          </div>
        </div>
      </Ctx.Provider>
      </WalletProvider>
    );
  }

  return (
    <WalletProvider>
        <Ctx.Provider value={ctxValue}>
      <div className="grain min-h-screen bg-bg">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-[12px] focus:font-medium focus:text-black"
        >
          Skip to content
        </a>
        <div className="relative z-10 mx-auto flex w-full max-w-[1220px]">
          <aside className="sticky top-0 hidden h-screen w-[216px] shrink-0 flex-col border-r border-line px-4 py-5 md:flex">
            <Wordmark />
            {isTelegram && (
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/[0.10] px-3 py-2">
                <span className="text-[11px] font-medium text-accent">Telegram</span>
              </div>
            )}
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
                to={`/u/${me.handle}`}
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
              <div className="flex items-center gap-2 rounded-lg border border-line bg-surface p-2.5">
                <span className="num truncate text-[11px] text-ink">
                  {me.handle}
                  {me.verified && <span className="ml-0.5 text-accent" aria-label="verified">VERIFIED</span>}
                </span>
                <button
                  onClick={logout}
                  className="ml-auto text-[10px] text-danger hover:text-danger/80"
                >
                  Logout
                </button>
              </div>
              <p className="px-1 text-[10.5px] leading-relaxed text-muted">
                Non-custodial. Tally never holds keys and never signs a transaction.
              </p>
            </div>
          </aside>

          <main id="main" className="min-w-0 flex-1 px-4 pb-24 pt-4 sm:px-6 md:px-8 md:pb-16 md:pt-6">
            <div className="mb-5 flex items-center justify-between md:hidden">
              <Wordmark />
              <button onClick={logout} className="text-[10px] text-danger hover:text-danger/80">
                Logout
              </button>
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

        <nav
          className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-bg/95 backdrop-blur md:hidden"
          aria-label="Bottom navigation"
        >
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={(item as any).exact}
              className={({ isActive }) =>
                `flex flex-1 flex-col items-center gap-1 py-2.5 text-[10.5px] ${isActive ? "text-accent" : "text-faint"}`
              }
            >
              {item.icon}
              {item.label}
            </NavLink>
          ))}
          <NavLink
            to={`/u/${me.handle}`}
            className={({ isActive }) =>
              `flex flex-1 flex-col items-center gap-1 py-2.5 text-[10.5px] ${isActive ? "text-accent" : "text-faint"}`
            }
          >
            <NavIcon d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" circle />
            Record
          </NavLink>
        </nav>
      </div>
    </Ctx.Provider>
    </WalletProvider>
  );
}
