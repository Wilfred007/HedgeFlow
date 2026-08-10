// Circle Gateway wiring (PRD FR-15, FR-17). This is the END USER'S OWN
// unified balance in Circle's Gateway system — a completely separate thing
// from HedgeFlow's own Vault.sol protocol reserves that the engine/
// rebalancing workflow manages. Matches the PRD's two-layer split: user
// actions (deposit/spend/withdraw) go through Gateway; the protocol moving
// its own reserves goes through CCTP V2 via the engine (see engine/lib/cctp.ts).
"use client";

import { Blockchain, createViemAdapterFromProvider, resolveChainIdentifier, type ViemAdapter } from "@circle-fin/adapter-viem-v2";
import { createUnifiedBalanceKitContext, deposit, estimateSpend, getBalances, isKitError, spend } from "@circle-fin/unified-balance-kit";
import type { EIP1193Provider } from "viem";
import { GATEWAY_CHAINS, GATEWAY_TO_BLOCKCHAIN, type GatewayChain } from "./chains";

// Re-exported so existing imports of the chain list from this module keep
// working — the values themselves live in chains.ts (see its header
// comment for why: this module is "use client" and a Server Component
// importing a plain constant from it breaks at prerender time).
export { GATEWAY_CHAINS, type GatewayChain };

const kitContext = createUnifiedBalanceKitContext();

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export async function connectWallet(): Promise<ViemAdapter> {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("No injected wallet found — install MetaMask or another browser wallet extension.");
  }
  return createViemAdapterFromProvider({
    provider: window.ethereum,
    capabilities: {
      addressContext: "user-controlled",
      supportedChains: [resolveChainIdentifier(Blockchain.Ethereum_Sepolia), resolveChainIdentifier(Blockchain.Arbitrum_Sepolia), resolveChainIdentifier(Blockchain.Arc_Testnet)],
    },
  });
}

// getAddress() takes a chain argument, but for a user-controlled adapter the
// resolved address is the same across EVM chains — any configured chain works.
// EVMChainDefinition isn't a publicly exported type from this package, so the
// parameter type is inferred from the method itself rather than named/cast.
type GetAddressChainParam = Parameters<ViemAdapter["getAddress"]>[0];
export async function getConnectedAddress(adapter: ViemAdapter): Promise<string> {
  return adapter.getAddress(resolveChainIdentifier(Blockchain.Ethereum_Sepolia) as GetAddressChainParam);
}

export interface GatewayBalances {
  totalConfirmedBalance: string;
  totalPendingBalance: string;
}

export async function fetchBalances(adapter: ViemAdapter): Promise<GatewayBalances> {
  const result = await getBalances(kitContext, {
    sources: { adapter, chains: [...GATEWAY_CHAINS] },
    includePending: true,
    networkType: "testnet",
  });
  return {
    totalConfirmedBalance: result.totalConfirmedBalance,
    totalPendingBalance: result.totalPendingBalance ?? "0",
  };
}

// Minimal shape of the fields we need off the resolved chain definition —
// EVMChainDefinition itself isn't a publicly exported type (see
// GetAddressChainParam above for the same situation), but the real object
// resolveChainIdentifier returns has exactly these fields for EVM chains.
interface EvmChainInfo {
  chainId: number;
  name: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  rpcEndpoints: readonly string[];
  explorerUrl: string;
}

// wallet_switchEthereumChain fails outright if the wallet has never seen
// the network before — hit this live: "Unrecognized chain ID... Try adding
// the chain using wallet_addEthereumChain first," after MetaMask correctly
// rejected switching to a network it didn't have registered. A successful
// wallet_addEthereumChain call also switches to it (EIP-3326), so this is
// the whole fix, built entirely from data we already have — no hardcoded
// RPC URL or currency info duplicated here.
async function addChainToWallet(provider: EIP1193Provider, chain: EvmChainInfo): Promise<void> {
  await provider.request({
    method: "wallet_addEthereumChain",
    params: [
      {
        chainId: `0x${chain.chainId.toString(16)}`,
        chainName: chain.name,
        nativeCurrency: chain.nativeCurrency,
        rpcUrls: [...chain.rpcEndpoints],
        blockExplorerUrls: [chain.explorerUrl.replace(/\/tx\/\{hash\}\/?$/, "")],
      },
    ],
  } as Parameters<EIP1193Provider["request"]>[0]);
}

// The wallet's currently-active network must match whichever chain a
// transaction is about to be signed on — MetaMask doesn't switch itself.
// Hit this live twice: "Provided chainId ... must match the active
// chainId" (wallet on the wrong network), then "Unrecognized chain ID...
// Try adding the chain using wallet_addEthereumChain first" (wallet had
// never seen the network at all). ensureChain() handles the first case;
// on failure we register the chain ourselves (built entirely from fields
// already on the resolved chain definition, nothing hardcoded) and retry.
async function ensureWalletOnChain(adapter: ViemAdapter, chain: EvmChainInfo): Promise<void> {
  const chainDefParam = chain as unknown as Parameters<ViemAdapter["ensureChain"]>[0];
  try {
    await adapter.ensureChain(chainDefParam);
  } catch {
    if (typeof window === "undefined" || !window.ethereum) throw new Error("No injected wallet found.");
    await addChainToWallet(window.ethereum, chain);
    await adapter.ensureChain(chainDefParam);
  }
}

export async function depositUsdc(adapter: ViemAdapter, chain: GatewayChain, amount: string): Promise<void> {
  const chainDef = resolveChainIdentifier(GATEWAY_TO_BLOCKCHAIN[chain]) as unknown as EvmChainInfo;
  await ensureWalletOnChain(adapter, chainDef);
  await deposit(kitContext, { from: { adapter, chain }, amount });
}

export interface SpendFee {
  type: string;
  token: string;
  amount: string;
}

export async function estimateSpendFee(adapter: ViemAdapter, fromChain: GatewayChain, toChain: GatewayChain, amount: string): Promise<SpendFee[]> {
  const result = await estimateSpend(kitContext, {
    amount,
    from: { adapter, allocations: { amount, chain: fromChain } },
    // useForwarder: Circle's relayer submits the destination mint instead
    // of requiring a second wallet signature on a second chain — avoids
    // stacking another network-switch prompt on top of the deposit flow's.
    to: { adapter, chain: toChain, useForwarder: true },
  });
  return result.fees.map((fee) => ({ type: fee.type, token: fee.token, amount: fee.amount }));
}

export interface SpendResult {
  txHash: string;
  explorerUrl?: string;
  recipientAddress: string;
}

export async function spendUsdc(adapter: ViemAdapter, fromChain: GatewayChain, toChain: GatewayChain, amount: string, recipientAddress?: string): Promise<SpendResult> {
  // The spend's first signature happens on the source chain (authorizing
  // the allocation) — same network-switch requirement as deposit.
  const fromChainDef = resolveChainIdentifier(GATEWAY_TO_BLOCKCHAIN[fromChain]) as unknown as EvmChainInfo;
  await ensureWalletOnChain(adapter, fromChainDef);
  const result = await spend(kitContext, {
    amount,
    from: { adapter, allocations: { amount, chain: fromChain } },
    to: {
      adapter,
      chain: toChain,
      useForwarder: true,
      ...(recipientAddress ? { recipientAddress } : {}),
    },
  });
  return { txHash: result.txHash, explorerUrl: result.explorerUrl, recipientAddress: result.recipientAddress };
}

// Re-exported so the UI layer can branch on Gateway's structured error shape
// (code/name/type/recoverability) instead of parsing message strings.
export { isKitError };
