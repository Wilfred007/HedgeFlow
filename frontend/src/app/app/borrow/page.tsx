"use client";

import { useEffect, useState, type SyntheticEvent } from "react";
import Link from "next/link";
import { connectLendingWallet, getLoansForBorrower, getMaxBorrowable, LENDING_CHAINS, openLoan, repayLoan, type LoanView } from "@/lib/lending";

function truncateAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function formatHealthFactor(hf: bigint | null): string {
  if (hf === null) return "—";
  if (hf > 1000000000000000000000n) return "∞"; // effectively unlimited (shouldn't normally show for active loans)
  return (Number(hf) / 1e18).toFixed(2);
}

export default function Borrow() {
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number>(LENDING_CHAINS[0].chainId);
  const [collateralEth, setCollateralEth] = useState("");
  const [maxBorrowable, setMaxBorrowable] = useState<string | null>(null);
  const [borrowAmount, setBorrowAmount] = useState("");
  const [payoutCurrency, setPayoutCurrency] = useState<"usdc" | "naira">("usdc");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [loans, setLoans] = useState<LoanView[]>([]);
  const [lastResult, setLastResult] = useState<{ loanId: bigint; txHash: string; naira?: boolean } | null>(null);
  const [busy, setBusy] = useState<"connect" | "estimate" | "borrow" | "repay" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedChain = LENDING_CHAINS.find((c) => c.chainId === chainId) ?? LENDING_CHAINS[0];

  async function refreshLoans(addr: string) {
    setBusy("refresh");
    try {
      setLoans(await getLoansForBorrower(chainId, addr as `0x${string}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleConnect() {
    setBusy("connect");
    setError(null);
    try {
      const conn = await connectLendingWallet();
      setAddress(conn.address);
      await refreshLoans(conn.address);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (!collateralEth || Number(collateralEth) <= 0) {
      setMaxBorrowable(null);
      return;
    }
    let cancelled = false;
    setBusy("estimate");
    getMaxBorrowable(chainId, collateralEth)
      .then((max) => {
        if (!cancelled) setMaxBorrowable(max);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setBusy(null);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collateralEth, chainId]);

  async function handleBorrow(e: SyntheticEvent) {
    e.preventDefault();
    if (!address || !collateralEth || !borrowAmount) return;
    if (payoutCurrency === "naira" && (!bankAccountNumber || !bankName || !accountHolderName)) {
      setError("Bank details are required for the Naira payout option.");
      return;
    }
    setBusy("borrow");
    setError(null);
    setLastResult(null);
    try {
      const result = await openLoan(chainId, collateralEth, borrowAmount);

      if (payoutCurrency === "naira") {
        const res = await fetch("/api/naira-offramp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            loanId: result.loanId.toString(),
            usdcAmount: borrowAmount,
            chainId,
            borrowerAddress: address,
            bankAccountNumber,
            bankName,
            accountHolderName,
          }),
        });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(`Naira request failed: ${data.error ?? res.statusText}`);
        }
      }

      setLastResult({ loanId: result.loanId, txHash: result.txHash, naira: payoutCurrency === "naira" });
      setCollateralEth("");
      setBorrowAmount("");
      setMaxBorrowable(null);
      await refreshLoans(address);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleRepay(loanId: bigint) {
    if (!address) return;
    setBusy("repay");
    setError(null);
    try {
      await repayLoan(chainId, loanId);
      await refreshLoans(address);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="page">
      <div className="brand">
        <div className="nav-links">
          <Link href="/app" className="back-link">
            ← Dashboard
          </Link>
        </div>
        <p className="brand-tagline">Deposit ETH as collateral, borrow USDC — get your ETH back when you repay.</p>
      </div>

      {!address ? (
        <div className="card connect-card">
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
              <div className="card-title">Connected</div>
              <div className="address-pill mono">{truncateAddress(address)}</div>
            </div>
          </div>

          <form onSubmit={handleBorrow} className="card">
            <div className="card-title">Open a loan</div>
            <div className="field-group">
              <select value={chainId} onChange={(e) => setChainId(Number(e.target.value))} className="select" disabled={busy === "borrow"}>
                {LENDING_CHAINS.map((c) => (
                  <option key={c.chainId} value={c.chainId}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Collateral (ETH)"
                value={collateralEth}
                onChange={(e) => setCollateralEth(e.target.value)}
                className="input"
                disabled={busy === "borrow"}
              />
              {maxBorrowable && (
                <div className="hint">
                  Max borrowable at 50% LTV: <span className="mono">{maxBorrowable} USDC</span>
                </div>
              )}
              <input
                type="text"
                inputMode="decimal"
                placeholder="Borrow amount (USDC)"
                value={borrowAmount}
                onChange={(e) => setBorrowAmount(e.target.value)}
                className="input"
                disabled={busy === "borrow"}
              />

              <div className="field-row">
                <button type="button" onClick={() => setPayoutCurrency("usdc")} className={`btn ${payoutCurrency === "usdc" ? "btn-primary" : "btn-secondary"}`}>
                  USDC
                </button>
                <button type="button" onClick={() => setPayoutCurrency("naira")} className={`btn ${payoutCurrency === "naira" ? "btn-primary" : "btn-secondary"}`}>
                  Naira
                </button>
              </div>

              {payoutCurrency === "naira" && (
                <>
                  <div className="hint" style={{ color: "#f0b95c" }}>
                    Simulated for now — no real Naira transfer happens yet. The USDC loan itself is fully real; only the Naira off-ramp step is a stand-in
                    pending a licensed partner integration.
                  </div>
                  <input type="text" placeholder="Bank account number" value={bankAccountNumber} onChange={(e) => setBankAccountNumber(e.target.value)} className="input" />
                  <input type="text" placeholder="Bank name" value={bankName} onChange={(e) => setBankName(e.target.value)} className="input" />
                  <input type="text" placeholder="Account holder name" value={accountHolderName} onChange={(e) => setAccountHolderName(e.target.value)} className="input" />
                </>
              )}

              <button type="submit" disabled={busy === "borrow" || !collateralEth || !borrowAmount} className="btn btn-primary btn-block">
                {busy === "borrow" && <span className="spinner" />}
                {busy === "borrow" ? "Opening loan…" : "Deposit & Borrow"}
              </button>
            </div>

            {lastResult && (
              <div className="alert alert-success">
                <span>
                  Loan #{lastResult.loanId.toString()} opened — <span className="mono">{truncateAddress(lastResult.txHash)}</span>
                  {lastResult.naira && " — Naira request logged (simulated)."}
                </span>
              </div>
            )}
          </form>

          <div className="card">
            <div className="card-header">
              <div className="card-title">My loans on {selectedChain.name}</div>
              <button onClick={() => refreshLoans(address)} disabled={busy === "refresh"} className="btn-link">
                {busy === "refresh" ? "Refreshing" : "Refresh"}
              </button>
            </div>
            {loans.length === 0 ? (
              <div className="hint">No loans yet on this chain.</div>
            ) : (
              <div className="field-group">
                {loans.map((loan) => (
                  <div key={loan.loanId.toString()} className="fee-list">
                    <div className="fee-row">
                      <span>Loan #{loan.loanId.toString()}</span>
                      <span className="mono">{loan.active ? "active" : "closed"}</span>
                    </div>
                    <div className="fee-row">
                      <span className="fee-type">Collateral</span>
                      <span className="mono">{loan.collateralEth} ETH</span>
                    </div>
                    <div className="fee-row">
                      <span className="fee-type">Borrowed</span>
                      <span className="mono">{loan.principalUsdc} USDC</span>
                    </div>
                    {loan.active && (
                      <div className="fee-row">
                        <span className="fee-type">Health factor</span>
                        <span className="mono">{formatHealthFactor(loan.healthFactor)}</span>
                      </div>
                    )}
                    {loan.active && (
                      <button onClick={() => handleRepay(loan.loanId)} disabled={busy === "repay"} className="btn btn-secondary" style={{ marginTop: 8 }}>
                        {busy === "repay" ? "Repaying…" : "Repay & reclaim collateral"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {error && (
        <div className="alert alert-error">
          <span>{error}</span>
        </div>
      )}
    </main>
  );
}
