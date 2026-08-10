// Tool: read USDC vault balances per chain (PRD FR-2, FR-5). Thin wrapper —
// actual logic in lib/chain-rpc.ts, shared with rebalance.workflow.ts's
// checkBalances step so both the agent-callable tool and the deterministic
// workflow call the same code path.
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { readAllVaultBalances, readVaultBalance } from "../../lib/chain-rpc.js";

export const getVaultBalanceTool = createTool({
  id: "get-vault-balance",
  description: "Read a chain vault's current USDC balance (raw units, 6 decimals). Requires an exact chain name — if you don't already know it, use get-all-vault-balances instead.",
  inputSchema: z.object({ chainName: z.string() }),
  outputSchema: z.object({
    chainName: z.string(),
    balanceRaw: z.string(),
    asOf: z.number(),
  }),
  execute: async (inputData) => {
    const result = await readVaultBalance(inputData.chainName);
    return { chainName: result.chainName, balanceRaw: result.balanceRaw.toString(), asOf: result.asOf };
  },
});

// No arguments — reads every configured chain, so nothing needs guessing.
export const getAllVaultBalancesTool = createTool({
  id: "get-all-vault-balances",
  description: "Read every configured chain vault's current USDC balance (raw units, 6 decimals). Takes no arguments — use this instead of get-vault-balance unless you already know an exact chain name.",
  // .nullable(): some models (observed with Groq/Llama) send `null` instead
  // of `{}` as the args payload for a zero-parameter tool call. Accept both
  // so the first attempt just works instead of failing then retrying.
  inputSchema: z.object({}).nullable(),
  outputSchema: z.object({
    balances: z.array(z.object({ chainName: z.string(), balanceRaw: z.string(), asOf: z.number() })),
  }),
  execute: async () => {
    const balances = await readAllVaultBalances();
    return { balances: balances.map((b) => ({ chainName: b.chainName, balanceRaw: b.balanceRaw.toString(), asOf: b.asOf })) };
  },
});
