// Tool: read the rebalance decision history (FR-9 log, feeds FR-11/FR-12/FR-13).
// Read-only — appendFileSync in lib/decision-log.ts is never exposed here.
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { readAllDecisions } from "../../lib/decision-log.js";

export const getDecisionHistoryTool = createTool({
  id: "get-decision-history",
  description: "Read the full history of completed rebalance decisions (reason, source/destination chain, amount, timestamp, tx hashes). Returns an empty array if no rebalances have been logged yet.",
  // .nullable(): some models (observed with Groq/Llama) send `null` instead
  // of `{}` as the args payload for a zero-parameter tool call. A plain
  // z.object({}) rejects that and forces a failed-then-retried call; accept
  // both so the first attempt just works.
  inputSchema: z.object({}).nullable(),
  outputSchema: z.object({
    decisions: z.array(
      z.object({
        reason: z.string(),
        sourceChain: z.string(),
        destinationChain: z.string(),
        amountRaw: z.string(),
        timestamp: z.number(),
        burnTxHash: z.string().optional(),
        mintTxHash: z.string().optional(),
      }),
    ),
  }),
  execute: async () => {
    return { decisions: readAllDecisions() };
  },
});
