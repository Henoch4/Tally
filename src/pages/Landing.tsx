import { Link } from "react-router-dom";
import { TallyLogo } from "../components/TallyUI.tsx";
import { DemoToggle } from "../components/DemoToggle.tsx";

const NAV_LINKS = [
  { to: "/feed", label: "Feed" },
  { to: "/circles", label: "Circles" },
  { to: "/packets", label: "Packets" },
  { to: "/record", label: "Record" },
];

const FEATURES = [
  {
    title: "Trade from anywhere.",
    subtitle: "never lose a beat.",
    body: "Open a trade on your phone, close it on your desktop — all in one app.",
  },
  {
    title: "Never miss out again.",
    subtitle: "the only social-first trading app",
    body: "Discover traders, follow calls, and copy trades in real time.",
  },
  {
    title: "Easy onboarding.",
    subtitle: "create an account in an instant",
    body: "Link your wallet in seconds. No complex setup, no seed phrases to manage.",
  },
  {
    title: "Zero complexity.",
    subtitle: "multichain, gas covered on solana",
    body: "Trade across chains from one balance. Gas is covered — you just trade.",
  },
  {
    title: "One click to buy.",
    subtitle: "fund with apple pay",
    body: "Apple Pay integration means you're trading in taps, not minutes.",
  },
];

export default function Landing({
  onOpenWallet,
  onReplaySplash,
}: {
  onOpenWallet: () => void;
  onReplaySplash: () => void;
}) {
  return (
    <div id="land">
      {/* Navigation */}
      <nav className="lnav">
        <div className="nav-left">
          <Link to="/" aria-label="Tally home">
            <TallyLogo size={36} />
          </Link>
          <ul className="nav-list">
            {NAV_LINKS.map((n) => (
              <li key={n.to}>
                <Link to={n.to} className="nav-link">
                  {n.label}
                </Link>
              </li>
            ))}
            <li>
              <a href="/help" className="nav-link nav-link-help">
                Help Center
              </a>
            </li>
          </ul>
        </div>
        <div className="nav-right">
          <a
            href="https://apps.apple.com/us/app/fomo-never-miss-out/id6741115427"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-outline"
          >
            Download on the App Store
          </a>
          <a
            href="https://play.google.com/store/apps/details?id=family.fomo.app"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-outline"
          >
            Get it on Google Play
          </a>
          <button
            type="button"
            className="btn btn-accent"
            onClick={onOpenWallet}
          >
            Login
          </button>
        </div>
      </nav>

      {/* Hero */}
      <section className="hero">
        <div className="hero-eyebrow">where traders become legends.</div>
        <h1 className="hero-title">From crypto to perps, trade any asset in seconds.</h1>
        <div className="hero-actions">
          <a href="/download" className="btn btn-accent btn-large">
            Download app
          </a>
          <button type="button" className="btn btn-outline btn-large" onClick={onOpenWallet}>
            Start trading
          </button>
        </div>
        <p className="hero-note">Solana · Devnet · Non-custodial</p>
      </section>

      {/* Trade from anywhere */}
      <section className="feature-row">
        <div className="feature-text">
          <h2 className="feature-heading">trade from anywhere.</h2>
          <p className="feature-sub">never lose a beat.</p>
          <p className="feature-body">
            Open a trade on your phone, close it on your desktop — all in one app.
          </p>
        </div>
        <div className="feature-visual">
          <div className="feature-card">
            <div className="feature-card-inner">
              <div className="feature-card-header">
                <span className="feature-badge">WEB</span>
              </div>
              <div className="feature-card-body">
                <h3>BONK to $0.00000248</h3>
                <p className="feature-card-text">@frontier · 2m ago</p>
                <div className="feature-card-chart">
                  <svg width="200" height="80" viewBox="0 0 200 80">
                    <path d="M10 40 Q50 20 90 40 T170 40" stroke="var(--color-accent-primary)" strokeWidth="3" fill="none" />
                    <circle cx="170" cy="40" r="4" fill="var(--color-accent-primary)" />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Never miss out again */}
      <section className="feature-row feature-row-reverse">
        <div className="feature-text">
          <h2 className="feature-heading">never miss out again</h2>
          <p className="feature-sub">the only social-first trading app</p>
        </div>
        <div className="feature-visual">
          <div className="feature-card">
            <div className="feature-card-inner">
              <div className="feature-card-header">
                <span className="feature-badge">FEED</span>
              </div>
              <div className="feature-card-body">
                <h3>Discover and follow top traders</h3>
                <p className="feature-card-text">See who's buying what, when they buy it.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Leaderboard */}
      <section className="feature-section">
        <div className="section-header">
          <div className="section-badge">LEADERBOARD</div>
          <h2 className="section-title">become a legend, top the leaderboard</h2>
        </div>
        <div className="leaderboard-preview">
          {["frontier", "quietalpha", "nix", "solkite", "mev_mia"].map((h, i) => (
            <div key={h} className="leaderboard-row">
              <span className="leaderboard-rank">{i + 1}</span>
              <div className="leaderboard-avatar">
                <span className="av" style={{ width: 44, height: 44, fontSize: 18 }}>
                  {(h[0]?.toUpperCase() ?? "")}{(h[1]?.toUpperCase() ?? "")}
                </span>
              </div>
              <div className="leaderboard-info">
                <span className="leaderboard-handle">@{h}</span>
                <span className="leaderboard-calls">12 calls · 84% win rate</span>
              </div>
              <span className="leaderboard-score">9,842</span>
            </div>
          ))}
        </div>
      </section>

      {/* Feed */}
      <section className="feature-section">
        <div className="section-header">
          <div className="section-badge">FEED</div>
          <h2 className="section-title">discover and follow top traders</h2>
        </div>
        <div className="feed-preview">
          <div className="feed-card">
            <div className="feed-header">
              <span className="feed-avatar av" style={{ width: 32, height: 32, fontSize: 14 }}>
                F
              </span>
              <div className="feed-meta">
                <span className="feed-user">@frontier</span>
                <span className="feed-time">2m ago</span>
              </div>
            </div>
            <div className="feed-body">
              <div className="feed-token">
                <span className="feed-token-symbol">BONK</span>
                <span className="feed-token-target">to $0.00000248</span>
              </div>
              <div className="feed-thesis">
                BONK holds the 142 shelf and retests 210 before the January unlock.
              </div>
              <div className="feed-chart">
                <svg width="100%" height="60" viewBox="0 0 200 60">
                  <path d="M10 30 Q50 10 90 30 T190 30" stroke="var(--color-accent-primary)" strokeWidth="2.5" fill="none" />
                  <circle cx="190" cy="30" r="3" fill="var(--color-accent-primary)" />
                </svg>
              </div>
            </div>
            <div className="feed-footer">
              <span className="feed-pl">+12.4%</span>
              <span className="feed-size">1–2% of book</span>
            </div>
          </div>
        </div>
      </section>

      {/* Alerts */}
      <section className="feature-section feature-section-alt">
        <div className="section-header">
          <div className="section-badge">ALERTS</div>
          <h2 className="section-title">real time notifications for what the best are buying</h2>
        </div>
        <div className="alerts-preview">
          <div className="alert-card">
            <span className="alert-badge">BUY</span>
            <div className="alert-body">
              <span className="alert-user">@quietalpha</span>
              <span className="alert-text">just bought $SOL at $186.40</span>
            </div>
            <span className="alert-time">just now</span>
          </div>
          <div className="alert-card">
            <span className="alert-badge">SELL</span>
            <div className="alert-body">
              <span className="alert-user">@nix</span>
              <span className="alert-text">just sold $JUP at $1.23</span>
            </div>
            <span className="alert-time">5m ago</span>
          </div>
        </div>
      </section>

      {/* Easy onboarding */}
      <section className="feature-section">
        <div className="section-header">
          <div className="section-badge">EASY ONBOARDING</div>
          <h2 className="section-title">create an account in an instant</h2>
        </div>
        <div className="feature-body-text">
          Link your wallet in seconds. No complex setup, no seed phrases to manage.
        </div>
      </section>

      {/* Zero complexity */}
      <section className="feature-section feature-section-alt">
        <div className="section-header">
          <div className="section-badge">ZERO COMPLEXITY</div>
          <h2 className="section-title">multichain, gas covered on solana</h2>
        </div>
        <div className="feature-body-text">
          Trade across chains from one balance. Gas is covered — you just trade.
        </div>
      </section>

      {/* One click to buy */}
      <section className="feature-section">
        <div className="section-header">
          <div className="section-badge">ONE CLICK TO BUY</div>
          <h2 className="section-title">fund with apple pay</h2>
        </div>
        <div className="feature-body-text">
          Apple Pay integration means you're trading in taps, not minutes.
        </div>
      </section>

      {/* CTA */}
      <section className="hero-cta">
        <h2 className="hero-cta-title">a trading app for the rest of us</h2>
        <p className="hero-cta-sub">join 4,000,000+ users making their name on fomo</p>
        <div className="hero-cta-actions">
          <a href="/download" className="btn btn-accent btn-large">
            Download app
          </a>
          <button type="button" className="btn btn-outline btn-large" onClick={onOpenWallet}>
            Start trading
          </button>
        </div>
      </section>
    </div>
  );
}
