// Automated poll loop (PRD milestone 2, FR-5). Runs the deterministic
// rebalance workflow on POLL_INTERVAL_MS, strictly sequentially — the next
// cycle never starts until the previous one has fully finished, so there is
// no risk of two overlapping runs racing a burn against each other.
//
// A failed cycle (RPC hiccup, stuck attestation, etc.) is logged and the
// loop continues to the next interval rather than crashing the process.
// Fund-moving steps (burn/mint, in lib/cctp.ts) are deliberately NOT
// auto-retried at the step level: if a transaction actually landed on-chain
// but the receipt-wait timed out (RPC flakiness), blindly retrying would
// resubmit and double-spend. A failed cycle needs a human to check
// decisions.log and on-chain state before manually resuming — this loop
// does not attempt to do that automatically.
import "dotenv/config";
import { env } from "./lib/env.js";
import { logger } from "./lib/logger.js";
import { mastra } from "./mastra/index.js";

let shuttingDown = false;
let wakeSleep: (() => void) | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    wakeSleep = () => {
      clearTimeout(timer);
      resolve();
    };
  });
}

function requestShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received — finishing current cycle, then stopping`);
  wakeSleep?.();
}

async function runOnce(): Promise<void> {
  const workflow = mastra.getWorkflow("rebalanceWorkflow");
  const run = await workflow.createRun();
  const result = await run.start({ inputData: {} });

  if (result.status === "success") {
    logger.info("Rebalance cycle complete", result.result);
  } else {
    logger.error("Rebalance cycle did not complete", {
      status: result.status,
      error: "error" in result ? result.error.message : undefined,
    });
  }
}

async function main() {
  // Fail fast on missing config rather than discovering it mid-cycle, after
  // a burn has possibly already gone out.
  env.controllerPrivateKey;
  const intervalMs = env.pollIntervalMs;

  process.on("SIGINT", () => requestShutdown("SIGINT"));
  process.on("SIGTERM", () => requestShutdown("SIGTERM"));

  logger.info(`HedgeFlow engine starting — polling every ${intervalMs}ms`);

  while (!shuttingDown) {
    try {
      await runOnce();
    } catch (err) {
      logger.error("Rebalance cycle threw unexpectedly", { error: err instanceof Error ? err.message : String(err) });
    }
    if (shuttingDown) break;
    await sleep(intervalMs);
  }

  logger.info("HedgeFlow engine stopped");
}

main().catch((err) => {
  logger.error("Engine crashed", { error: err instanceof Error ? err.message : String(err) });
  process.exitCode = 1;
});
