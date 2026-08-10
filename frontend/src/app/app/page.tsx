"use client";

import { useState, type SyntheticEvent } from "react";
import Link from "next/link";
import {
  connectWallet,
  depositUsdc,
  estimateSpendFee,
  fetchBalances,
  GATEWAY_CHAINS,
  type GatewayBalances,
  type GatewayChain,
  getConnectedAddress,
  isKitError,
  spendUsdc,
  type SpendFee,
  type SpendResult,
} from "@/lib/gateway";
import type { ViemAdapter } from "@circle-fin/adapter-viem-v2";

function truncateAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function formatChainName(chain: string): string {
  return chain.replace("_", " ");
}

export default function Dashboard() {
  const [adapter, setAdapter] = useState<ViemAdapter | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [balances, setBalances] = useState<GatewayBalances | null>(null);
  const [depositChain, setDepositChain] = useState<GatewayChain>(GATEWAY_CHAINS[0]);
  const [depositAmount, setDepositAmount] = useState("");
  const [spendFromChain, setSpendFromChain] = useState<GatewayChain>(GATEWAY_CHAINS[0]);
  const [spendToChain, setSpendToChain] = useState<GatewayChain>(GATEWAY_CHAINS[1] ?? GATEWAY_CHAINS[0]);
  const [spendAmount, setSpendAmount] = useState("");
  const [spendRecipient, setSpendRecipient] = useState("");
  const [spendFees, setSpendFees] = useState<SpendFee[] | null>(null);
  const [spendResult, setSpendResult] = useState<SpendResult | null>(null);
  const [busy, setBusy] = useState<"connect" | "deposit" | "refresh" | "estimate" | "spend" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function describeError(err: unknown): string {
    if (isKitError(err)) return `${err.name}: ${err.message}`;
    return err instanceof Error ? err.message : String(err);
  }

  async function handleConnect() {
    setBusy("connect");
    setError(null);
    try {
      const a = await connectWallet();
      setAdapter(a);
      setAddress(await getConnectedAddress(a));
      setBalances(await fetchBalances(a));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleRefresh() {
    if (!adapter) return;
    setBusy("refresh");
    setError(null);
    try {
      setBalances(await fetchBalances(adapter));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleDeposit(e: SyntheticEvent) {
    e.preventDefault();
    if (!adapter || !depositAmount) return;
    setBusy("deposit");
    setError(null);
    try {
      await depositUsdc(adapter, depositChain, depositAmount);
      setDepositAmount("");
      setBalances(await fetchBalances(adapter));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleEstimate() {
    if (!adapter || !spendAmount) return;
    setBusy("estimate");
    setError(null);
    setSpendFees(null);
    try {
      setSpendFees(await estimateSpendFee(adapter, spendFromChain, spendToChain, spendAmount));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleSpend(e: SyntheticEvent) {
    e.preventDefault();
    if (!adapter || !spendAmount) return;
    setBusy("spend");
    setError(null);
    setSpendResult(null);
    try {
      const result = await spendUsdc(adapter, spendFromChain, spendToChain, spendAmount, spendRecipient || undefined);
      setSpendResult(result);
      setSpendAmount("");
      setSpendFees(null);
      setBalances(await fetchBalances(adapter));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="page">
      <div className="brand">
        <div className="nav-links">
          <Link href="/" className="back-link">
            ← HedgeFlow
          </Link>
          <Link href="/app/borrow" className="text-link">
            Borrow →
          </Link>
          <Link href="/app/protocol" className="text-link">
            Protocol Health →
          </Link>
        </div>
        <p className="brand-tagline">Deposit once, spend USDC anywhere — unified balance via Circle Gateway.</p>
      </div>

      {!address ? (
        <div className="card connect-card">
          <div className="connect-icon">
            <WalletIcon />
          </div>
          <div>
            <div className="card-title">Connect your wallet</div>
            <div className="card-subtitle">MetaMask or another browser wallet</div>
          </div>
          <button onClick={handleConnect} disabled={busy === "connect"} className="btn btn-primary">
            {busy === "connect" && <span className="spinner" />}
            {busy === "connect" ? "Connecting…" : "Connect Wallet"}
          </button>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="wallet-row">
              <div className="card-header">
                <div className="card-icon">
                  <WalletIcon size={16} />
                </div>
                <div>
                  <div className="card-title">Connected</div>
                </div>
              </div>
              <div className="address-pill mono">{truncateAddress(address)}</div>
            </div>
          </div>

          <div className="card balance-card">
            <div className="balance-label-row">
              <span className="balance-label">Unified balance</span>
              <button onClick={handleRefresh} disabled={busy === "refresh"} className="btn-link">
                <RefreshIcon spinning={busy === "refresh"} />
                {busy === "refresh" ? "Refreshing" : "Refresh"}
              </button>
            </div>
            <div className="balance-amount">
              {balances?.totalConfirmedBalance ?? "0.000000"}
              <span className="unit">USDC</span>
            </div>
            {balances && Number(balances.totalPendingBalance) > 0 && (
              <div className="balance-pending">
                <span className="pulse-dot" />+{balances.totalPendingBalance} USDC pending
              </div>
            )}
          </div>

          <form onSubmit={handleDeposit} className="card">
            <div className="card-header">
              <div className="card-icon">
                <DepositIcon />
              </div>
              <div className="card-title">Deposit USDC</div>
            </div>
            <div className="field-group">
              <select value={depositChain} onChange={(e) => setDepositChain(e.target.value as GatewayChain)} className="select" disabled={busy === "deposit"}>
                {GATEWAY_CHAINS.map((chain) => (
                  <option key={chain} value={chain}>
                    {formatChainName(chain)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Amount (USDC)"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                className="input"
                disabled={busy === "deposit"}
              />
              <button type="submit" disabled={busy === "deposit" || !depositAmount} className="btn btn-primary btn-block">
                {busy === "deposit" && <span className="spinner" />}
                {busy === "deposit" ? "Depositing…" : "Deposit"}
              </button>
            </div>
          </form>

          <form onSubmit={handleSpend} className="card">
            <div className="card-header">
              <div className="card-icon">
                <SpendIcon />
              </div>
              <div>
                <div className="card-title">Spend on another chain</div>
                <div className="card-subtitle">Pulls from your unified balance, mints on the destination</div>
              </div>
            </div>

            <div className="field-group">
              <div className="field-row">
                <select value={spendFromChain} onChange={(e) => setSpendFromChain(e.target.value as GatewayChain)} className="select" disabled={busy === "spend" || busy === "estimate"}>
                  {GATEWAY_CHAINS.map((chain) => (
                    <option key={chain} value={chain}>
                      From {formatChainName(chain)}
                    </option>
                  ))}
                </select>
                <select value={spendToChain} onChange={(e) => setSpendToChain(e.target.value as GatewayChain)} className="select" disabled={busy === "spend" || busy === "estimate"}>
                  {GATEWAY_CHAINS.map((chain) => (
                    <option key={chain} value={chain}>
                      To {formatChainName(chain)}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Amount (USDC)"
                value={spendAmount}
                onChange={(e) => setSpendAmount(e.target.value)}
                className="input"
                disabled={busy === "spend" || busy === "estimate"}
              />
              <input
                type="text"
                placeholder="Recipient address (optional — defaults to you)"
                value={spendRecipient}
                onChange={(e) => setSpendRecipient(e.target.value)}
                className="input mono"
                disabled={busy === "spend" || busy === "estimate"}
              />

              <div className="field-row">
                <button type="button" onClick={handleEstimate} disabled={busy === "estimate" || !spendAmount} className="btn btn-secondary">
                  {busy === "estimate" && <span className="spinner" />}
                  {busy === "estimate" ? "Estimating…" : "Estimate fee"}
                </button>
                <button type="submit" disabled={busy === "spend" || !spendAmount} className="btn btn-primary">
                  {busy === "spend" && <span className="spinner" />}
                  {busy === "spend" ? "Spending…" : "Spend"}
                </button>
              </div>
            </div>

            {spendFees && spendFees.length > 0 && (
              <div className="fee-list">
                {spendFees.map((fee, i) => (
                  <div key={i} className="fee-row">
                    <span className="fee-type">{fee.type} fee</span>
                    <span className="mono">
                      {fee.amount} {fee.token}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {spendResult && (
              <div className="alert alert-success">
                <span className="alert-icon">
                  <CheckIcon />
                </span>
                <span>
                  Sent — <span className="mono">{truncateAddress(spendResult.txHash)}</span>
                  {spendResult.explorerUrl && (
                    <>
                      {" "}
                      <a href={spendResult.explorerUrl} target="_blank" rel="noreferrer">
                        View on explorer
                      </a>
                    </>
                  )}
                </span>
              </div>
            )}
          </form>
        </>
      )}

      {error && (
        <div className="alert alert-error">
          <span className="alert-icon">
            <AlertIcon />
          </span>
          <span>{error}</span>
        </div>
      )}
    </main>
  );
}

function WalletIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-1.5" />
      <path d="M21 12.5H15a2 2 0 0 1 0-4h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1Z" />
    </svg>
  );
}

function DepositIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4v13" />
      <path d="m6 12 6 6 6-6" />
      <path d="M4 21h16" />
    </svg>
  );
}

function SpendIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 7 7 17" />
      <path d="M8 7h9v9" />
    </svg>
  );
}

function RefreshIcon({ spinning }: { spinning?: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={spinning ? { animation: "spin 0.7s linear infinite" } : undefined}
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5" />
      <path d="M12 16h.01" />
    </svg>
  );
}
