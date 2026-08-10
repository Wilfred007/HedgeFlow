import Link from "next/link";

// Plain display strings, deliberately not imported from lib/chains — this is
// a Server Component, and importing Circle's SDK enums here (even from a
// "use client"-free module) pulled their runtime into server-side rendering
// and broke with "exports is not defined", a CJS/ESM interop mismatch that
// only showed up when Turbopack evaluated the SDK during SSR rather than in
// the browser. The landing page only needs chain names as text — no reason
// to depend on live SDK values for that. lib/chains.ts's real enum-backed
// list is still what gateway.ts and the dashboard use for actual chain logic.
const LANDING_CHAIN_NAMES = ["Ethereum Sepolia", "Arbitrum Sepolia", "Arc Testnet"];

export default function Landing() {
  return (
    <div className="landing">
      <nav className="nav">
        <Link href="/" className="nav-brand">
          HedgeFlow
        </Link>
        <Link href="/app" className="btn btn-primary">
          Launch App
        </Link>
      </nav>

      <section className="hero">
        <h1 className="hero-title">Deposit once. Spend USDC anywhere.</h1>
        <p className="hero-subtitle">
          HedgeFlow gives you one USDC balance that works across chains, powered by Circle Gateway. Deposit on any supported chain, spend on any other — no manual bridging, no juggling
          per-chain balances.
        </p>
        <div className="hero-cta-row">
          <Link href="/app" className="btn btn-primary">
            Launch App
          </Link>
          <a href="#how-it-works" className="btn btn-secondary">
            How it works
          </a>
        </div>
        <div className="chain-pills">
          {LANDING_CHAIN_NAMES.map((chain) => (
            <span key={chain} className="chain-pill">
              <span className="chain-pill-dot" />
              {chain}
            </span>
          ))}
        </div>
      </section>

      <section id="how-it-works">
        <p className="section-eyebrow">How it works</p>
        <h2 className="section-heading">Three steps, one balance</h2>
        <div className="steps">
          <div className="step-card">
            <span className="step-number">1</span>
            <div className="step-title">Connect your wallet</div>
            <p className="step-desc">MetaMask or any browser wallet. No account, no signup — Circle Gateway is fully permissionless.</p>
          </div>
          <div className="step-card">
            <span className="step-number">2</span>
            <div className="step-title">Deposit USDC</div>
            <p className="step-desc">Pick a chain, deposit once. Your balance is now unified — usable from any supported chain, not locked to where you deposited.</p>
          </div>
          <div className="step-card">
            <span className="step-number">3</span>
            <div className="step-title">Spend anywhere</div>
            <p className="step-desc">Pull from your balance and send USDC on a different chain than you deposited on, in one signature — no separate bridge transaction.</p>
          </div>
        </div>
      </section>

      <section>
        <p className="section-eyebrow">Why HedgeFlow</p>
        <h2 className="section-heading">Built on Circle's real infrastructure</h2>
        <div className="features">
          <div className="feature-card">
            <div className="feature-icon">
              <LayersIcon />
            </div>
            <div className="feature-title">One balance, every chain</div>
            <p className="feature-desc">No more checking three wallets to see if you have enough. Your USDC is one number, everywhere.</p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">
              <BoltIcon />
            </div>
            <div className="feature-title">One signature to spend</div>
            <p className="feature-desc">Spends use Circle's Forwarding Service for the destination mint — no second wallet prompt on a second chain.</p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">
              <ShieldIcon />
            </div>
            <div className="feature-title">Your funds, your wallet</div>
            <p className="feature-desc">Deposits go straight to Circle's Gateway contracts from your own wallet — HedgeFlow never takes custody.</p>
          </div>
        </div>
      </section>

      <section className="cta-band">
        <h2 className="cta-band-title">Try it on testnet</h2>
        <p className="hero-subtitle" style={{ maxWidth: 420 }}>
          Ethereum Sepolia, Arbitrum Sepolia, and Arc Testnet are live right now.
        </p>
        <Link href="/app" className="btn btn-primary">
          Launch App
        </Link>
      </section>

      <footer className="landing-footer">
        Testnet only — nothing here has been audited, and this is not investment advice. Built on Circle's CCTP V2 and Gateway.
      </footer>
    </div>
  );
}

function LayersIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 2 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5" />
      <path d="m3 17 9 5 9-5" />
    </svg>
  );
}

function BoltIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13 2 3 14h8l-1 8 10-12h-8l1-8Z" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}
