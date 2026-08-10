// Plain chain-list data — deliberately NOT in gateway.ts, which is "use
// client" (needs window.ethereum). A Server Component (the landing page)
// importing a plain constant from a "use client" module breaks at prerender
// time: Next.js resolves it to a client reference, not the real value, and
// GATEWAY_CHAINS.map() fails with "is not a function". Hit this live.
import { Blockchain } from "@circle-fin/adapter-viem-v2";
import { UnifiedBalanceChain } from "@circle-fin/unified-balance-kit";

// Two parallel chain enums exist across these packages (confirmed against
// each package's real .d.ts, not assumed to match): adapter-viem-v2's
// `Blockchain` (used for wallet/RPC capabilities) and unified-balance-kit's
// own `UnifiedBalanceChain` (used for deposit/balance chain params). Both
// happen to use the same "Ethereum_Sepolia" string values, but they are
// different types — use the right one for each call site below.
// Arc Testnet confirmed as a genuine Gateway-supported chain by resolving it
// directly against the installed SDK (not assumed from CCTP support alone —
// Gateway is a separate Circle product with its own supported-chains list):
// gateway.contracts.v1.wallet is present, forwarderSupported is true for
// both source and destination, and its usdcAddress (0x3600...0000) matches
// what the engine side already uses independently.
export const GATEWAY_CHAINS = [UnifiedBalanceChain.Ethereum_Sepolia, UnifiedBalanceChain.Arbitrum_Sepolia, UnifiedBalanceChain.Arc_Testnet] as const;
export type GatewayChain = (typeof GATEWAY_CHAINS)[number];

// Explicit mapping rather than leaning on the two enums' string values
// happening to match — clearer, and doesn't silently break if that ever
// stops being true for a chain added later.
export const GATEWAY_TO_BLOCKCHAIN: Record<GatewayChain, Blockchain> = {
  [UnifiedBalanceChain.Ethereum_Sepolia]: Blockchain.Ethereum_Sepolia,
  [UnifiedBalanceChain.Arbitrum_Sepolia]: Blockchain.Arbitrum_Sepolia,
  [UnifiedBalanceChain.Arc_Testnet]: Blockchain.Arc_Testnet,
};
