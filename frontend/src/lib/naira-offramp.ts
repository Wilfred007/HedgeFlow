// Naira payout stub. Server-side only — never imported into a client
// component, only called from app/api/naira-offramp/route.ts, same
// separation as the engine's decision-log.ts (plain Node fs, no browser).
//
// HONEST STATUS: this does not move real Naira. Actually disbursing Naira
// needs a licensed off-ramp partner — Busha's developer docs describe a
// real sandbox (NGN supported, documented test addresses) but onboarding
// looks human-mediated ("we'll set up a shared Slack channel", contact
// eng@busha.co), not instant self-serve like the API keys used elsewhere
// in this project. Confirmed this session, not assumed.
//
// The request/response shape below is a best-effort approximation of what
// Busha's off-ramp widget publicly documents (NGN, KYC/AML, an off-ramp
// request/status concept) — not their actual API contract, which isn't
// public without a partner relationship. Treat every field name here as
// "shaped like it might work," not "verified against real docs," and
// expect to revise this once real API access exists.
//
// The smart contract layer (LendingVault.sol) never has a currency concept
// at all — a "Naira loan" is just a normal USDC openLoan() call, followed
// by this stub as a purely off-chain, post-disbursement step.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface NairaPayoutRequest {
  loanId: string;
  usdcAmount: string;
  chainId: number;
  borrowerAddress: string;
  bankAccountNumber: string;
  bankName: string;
  accountHolderName: string;
}

export interface NairaPayoutRecord extends NairaPayoutRequest {
  timestamp: number;
  status: "simulated-pending";
  note: string;
}

const frontendRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LOG_PATH = process.env.NAIRA_PAYOUT_LOG_PATH || join(frontendRoot, "naira-payouts.log");

/// Simulates requesting a Naira off-ramp for a completed USDC loan. Logs
/// the request and returns a "pending" status — this is the entire
/// implementation. No network call, no real money movement, by design.
export function requestNairaPayout(request: NairaPayoutRequest): NairaPayoutRecord {
  const record: NairaPayoutRecord = {
    ...request,
    timestamp: Date.now(),
    status: "simulated-pending",
    note: "Not a real transfer. Naira off-ramp requires a licensed partner integration (e.g. Busha) not yet wired in — see this file's header comment.",
  };
  mkdirSync(dirname(LOG_PATH), { recursive: true });
  appendFileSync(LOG_PATH, `${JSON.stringify(record)}\n`, "utf8");
  return record;
}

export function readAllNairaPayoutRequests(): NairaPayoutRecord[] {
  if (!existsSync(LOG_PATH)) return [];
  return readFileSync(LOG_PATH, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as NairaPayoutRecord);
}
