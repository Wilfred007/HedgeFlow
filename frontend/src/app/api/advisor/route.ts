// Server-side only — runs the engine's real advisory agent (PRD FR-11..FR-14)
// and returns its report. Imports the actual agent from the engine workspace
// package (see next.config.ts's transpilePackages) rather than duplicating
// its config here, so this is exactly the same agent, same read-only tools,
// same FR-14 guarantee as `npm run advise` in engine/ — one source of truth.
//
// This reads HedgeFlow's own protocol reserve vaults (Ethereum/Arbitrum
// Sepolia + Arc Testnet) and the engine's local decision log — nothing to do
// with the connected user's personal Gateway balance from lib/gateway.ts.
// Needs GROQ_API_KEY (or ADVISOR_MODEL + its provider's key) and the same
// RPC URLs as the engine, set server-side only in frontend/.env.local —
// never CONTROLLER_PRIVATE_KEY, which this path never touches.
import { mastra } from "@hedgeflow/engine/mastra";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  try {
    const agent = mastra.getAgent("anomalyAgent");
    const result = await agent.generate(
      "Give a status report with three clearly labeled sections — Anomalies, Latest Rebalance Explained, and Threshold Suggestion. " +
        "Check current balances on every configured chain and review the full decision history before answering.",
    );
    return NextResponse.json({ report: result.text });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
