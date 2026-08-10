"use client";

import { useState } from "react";
import Link from "next/link";

export default function ProtocolHealth() {
  const [report, setReport] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRun() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/advisor");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Advisor request failed");
      setReport(data.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <div className="brand">
        <Link href="/app" className="back-link">
          ← Dashboard
        </Link>
        <p className="brand-tagline">
          <span className="ai-badge">AI advisory</span> — read-only monitoring of HedgeFlow's own protocol reserves. Not your personal Gateway balance.
        </p>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Protocol Health</div>
            <div className="card-subtitle">Watches the Ethereum Sepolia, Arbitrum Sepolia, and Arc Testnet vaults HedgeFlow's rebalancing engine manages automatically.</div>
          </div>
        </div>

        <button onClick={handleRun} disabled={busy} className="btn btn-primary btn-block">
          {busy && <span className="spinner" />}
          {busy ? "Running report…" : report ? "Run again" : "Run report"}
        </button>

        {report && <div className="report-text">{report}</div>}
      </div>

      <p className="hint">
        This agent can only read vault balances and past rebalance decisions — it has no key or function capable of moving funds. Any threshold change it suggests requires a human to apply
        it manually.
      </p>

      {error && (
        <div className="alert alert-error">
          <span>{error}</span>
        </div>
      )}
    </main>
  );
}
