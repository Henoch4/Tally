import { useState } from "react";
import { api } from "../api.ts";
import { useApp } from "../App";

export function DemoToggle() {
  const { me, reloadBoot } = useApp();
  const [demoMode, setDemoModeState] = useState(me?.demoMode ?? true);
  const [toggling, setToggling] = useState(false);

  const toggle = async () => {
    const next = !demoMode;
    setDemoModeState(next);
    setToggling(true);
    try {
      await api.setDemoMode(next);
      await reloadBoot();
    } catch {
      setDemoModeState(demoMode); // revert on failure
    } finally {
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
