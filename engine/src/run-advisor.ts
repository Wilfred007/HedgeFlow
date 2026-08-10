// Manual trigger for the advisory agent (PRD milestone 3: anomaly detection +
// decision explanations). Deliberately separate from run-rebalance.ts /
// index.ts — the deterministic fund-moving path never depends on this
// running, and this never touches the fund-moving path (FR-14).
//
// Plain-text report, not structured JSON output: Groq's API (the default
// provider) rejects combining tool calls with forced JSON response format
// in one call ("json mode cannot be combined with tool/function calling") —
// a real provider-level constraint, not something worth working around with
// a two-call dance for a CLI report nothing downstream parses yet.
import "dotenv/config";
import { logger } from "./lib/logger.js";
import { mastra } from "./mastra/index.js";

async function main() {
  const agent = mastra.getAgent("anomalyAgent");
  const result = await agent.generate(
    "Give a status report with three clearly labeled sections — Anomalies, Latest Rebalance Explained, and Threshold Suggestion. " +
      "Check current balances on every configured chain and review the full decision history before answering.",
  );

  logger.info("Advisor report:\n" + result.text);
}

main().catch((err) => {
  logger.error("Advisor run failed", { error: err instanceof Error ? err.message : String(err) });
  process.exitCode = 1;
});
