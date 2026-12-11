import { useState } from "react";
import { api } from "../api.ts";
import { useApp } from "../App";

export function DemoToggle() {
  const { me, reloadBoot, authenticated, openWallet } = useApp();
  // Follow the server value. Boot arrives after first paint, so a local
  // override only covers the moment between click and reload.
  const [override, setOverride] = useState<boolean | null>(null);
  const [toggling, setToggling] = useState(false);
  const demoMode = override ?? me?.demoMode ?? true;

  if (!authenticated) {
    // Rendered but gated: clicking prompts wallet connect. Once signed in,
    // the same button becomes the demo/real switch.
    return (
      <button
        type="button"
        onClick={openWallet}
        className="btn sm pr bg-white/[0.05] text-muted hover:bg-white/[0.10]"
        title="Sign in to toggle demo / real mode"
        aria-label="Sign in to toggle demo or real mode"
      >
        Demo
      </button>
    );
  }

  const toggle = async () => {
    const next = !demoMode;
    setOverride(next);
    setToggling(true);
    try {
      await api.setDemoMode(next);
      await reloadBoot();
      // Every surface already fetched data for the previous mode (feed,
      // circles, packets, record). Reload so nothing stale stays on screen.
      window.location.reload();
    } catch {
      setOverride(null); // revert to whatever the server says
      setToggling(false);
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={toggling}
      className={`btn sm pr ${demoMode ? "bg-ink text-black hover:bg-white" : "bg-white/[0.05] text-muted hover:bg-white/[0.10]"}`}
      title={demoMode ? "Switch to real data (hide demo calls)" : "Switch to demo mode (show seeded calls)"}
      aria-label={demoMode ? "Switch to real mode" : "Switch to demo mode"}
    >
      {demoMode ? (
        <>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9" />
            <path d="M22 12h-3" />
          </svg>
          Demo
        </>
      ) : (
        <>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 4 8 8 8 8" />
          </svg>
          Real
        </>
      )}
    </button>
  );
}
