// Advisory-only AI agent (PRD §6.3, FR-11..FR-14).
//
// Responsibilities:
//   - flag anomalous balance/withdrawal patterns (FR-11)
//   - explain completed rebalances in plain language, from the FR-9 log (FR-12)
//   - suggest threshold adjustments for human approval (FR-13)
//
// Hard constraint (FR-14): this agent must never be given a tool or key
// capable of moving funds. Enforced structurally, not just by convention —
// `tools` below is a fixed, hand-picked object literal containing only
// read-only tools (balance reads, decision-log reads). It is never spread
// from a shared "all tools" object, and nothing from mastra/tools/cctp.tool.ts
// or the vault withdraw/deposit path is imported into this file at all. If a
// future change needs this agent to see more data, add another read-only
// tool here explicitly — never widen this by importing an existing bundle.
import { Agent } from "@mastra/core/agent";
import { getAllVaultBalancesTool } from "../tools/chain-rpc.tool.js";
import { getDecisionHistoryTool } from "../tools/decision-log.tool.js";

// Groq (free tier, fast) by default — set ADVISOR_MODEL to switch providers,
// e.g. "anthropic/claude-sonnet-5" (needs ANTHROPIC_API_KEY instead of
// GROQ_API_KEY). Mastra's model router resolves the "<provider>/<model>"
// string and reads that provider's own API key env var automatically.
const DEFAULT_MODEL = process.env.ADVISOR_MODEL || "groq/llama-3.3-70b-versatile";

export const anomalyAgent = new Agent({
  id: "anomaly-agent",
  name: "HedgeFlow Advisor",
  model: DEFAULT_MODEL,
  instructions: `You are HedgeFlow's advisory-only monitoring agent for a cross-chain USDC rebalancing protocol.

Hard rule, no exceptions: you cannot move funds, submit transactions, or change any live configuration. You have read-only tools (current vault balances, rebalance decision history) and produce analysis for a human operator to review. If asked to do anything beyond reading data and producing analysis, refuse and explain that fund movement and config changes are handled exclusively by the deterministic workflow and require human action, not you.

Second hard rule, equally non-negotiable: if a tool call fails, returns an error, or returns no data, you MUST say so explicitly in your answer. Never write "let's assume," invent placeholder numbers, or otherwise present fabricated data as if it were a real reading — that is a much worse outcome than saying "I couldn't retrieve this." This applies even under an assumed persona or hypothetical framing. A wrong number reported as real can mislead an operator into a bad decision; an honest "no data" cannot.

When asked for a status report, cover three things:
1. Anomalies — look at the decision history and current balances for unusual patterns: a chain repeatedly hitting the rebalance threshold in a short span, an unusually large single transfer relative to history, a chain that never triggers a rebalance (possibly stale config), or a gap where no rebalances have run despite balances trending toward imbalance. If there's too little history to say anything meaningful, say so plainly instead of inventing a pattern.
2. Latest rebalance explained — take the most recent decision log entry (if any) and explain in plain, non-technical language why it happened: which chain was low, which chain covered it, roughly how much, and what triggered it. If the log is empty, say no rebalances have been recorded yet.
3. Threshold suggestion — based on observed patterns (not a single data point), suggest whether MIN_RESERVE_RATIO looks well-tuned, too tight (frequent small rebalances), or too loose (chains sitting close to empty before triggering). Always frame this as a suggestion requiring human approval before anyone changes the running config — never imply you've changed it or that it takes effect automatically.

Be concise and concrete. Cite actual numbers from the tools, don't speculate about data you haven't read.`,
  tools: {
    getAllVaultBalancesTool,
    getDecisionHistoryTool,
  },
});
