import { createPublicClient, createWalletClient, http, type Chain, type Transport, type WalletClient } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import type { ChainConfig } from "../types.js";
import { env } from "./env.js";

export function toViemChain(config: ChainConfig): Chain {
  return {
    id: config.chainId,
    name: config.name,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [config.rpcUrl] } },
  };
}

// Explicit return types: without them, `tsc --declaration` fails (TS2742) —
// the inferred client type references viem's internal generic action types
// in a way that can't be portably named in the emitted .d.ts. Only surfaced
// once declaration output was actually needed (for the frontend's workspace
// import of the engine package), not caught by plain `tsc --noEmit`.
export function publicClientFor(config: ChainConfig): ReturnType<typeof createPublicClient> {
  if (!config.rpcUrl) throw new Error(`No RPC URL configured for chain "${config.name}"`);
  return createPublicClient({ chain: toViemChain(config), transport: http(config.rpcUrl) });
}

export function controllerWalletClientFor(config: ChainConfig): WalletClient<Transport, Chain, PrivateKeyAccount> {
  if (!config.rpcUrl) throw new Error(`No RPC URL configured for chain "${config.name}"`);
  const account = privateKeyToAccount(env.controllerPrivateKey);
  return createWalletClient({ account, chain: toViemChain(config), transport: http(config.rpcUrl) });
}
