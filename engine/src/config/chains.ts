import type { ChainConfig } from "../types.js";

// Active chain set (PRD §8). USDC/CCTP V2 addresses below are from
// developers.circle.com/cctp/references/contract-addresses (checked
// 2026-08-03, cross-referenced against a second Circle docs page) —
// re-verify there before a real run; Circle's terms/deployments are still
// evolving per PRD §7. vaultAddress is filled in after `forge script` deploys
// (contracts/script/Deploy.s.sol).
//
// Celo was ruled out (not a CCTP V2-supported chain on mainnet or testnet,
// confirmed 2026-08-05) — never added. Base Sepolia is pre-vetted for CCTP V2
// but not deployed; see pendingChains below.
export const chains: ChainConfig[] = [
  {
    name: "ethereum-sepolia",
    chainId: 11155111,
    cctpDomain: 0,
    rpcUrl: process.env.ETH_SEPOLIA_RPC_URL ?? "",
    vaultAddress: "0x87a37DE2bA75A851cA15568021E2748d43b7972D",
    usdcAddress: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
    tokenMessengerAddress: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
    messageTransmitterAddress: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
  },
  {
    name: "arbitrum-sepolia",
    chainId: 421614,
    cctpDomain: 3,
    rpcUrl: process.env.ARB_SEPOLIA_RPC_URL ?? "",
    vaultAddress: "0x87a37DE2bA75A851cA15568021E2748d43b7972D",
    usdcAddress: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d",
    tokenMessengerAddress: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
    messageTransmitterAddress: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
  },
  {
    // Circle's own L1 (public testnet since Oct 2025, EVM-compatible).
    // Notable: USDC is Arc's NATIVE gas token, exposed at a fixed system
    // address with a dual interface — the native/gas view uses 18 decimals,
    // the ERC20 view (transfer/transferFrom/balanceOf, what Vault.sol and
    // this engine exclusively use) is 6 decimals, matching every other
    // chain here. Confirmed against docs.arc.io 2026-08-06: "it's
    // recommended to rely solely on the standard ERC-20 interface." Do not
    // read this chain's native/gas balance and treat it as a USDC amount —
    // it's off by 10^12 from the ERC20 balance our code actually cares about.
    name: "arc-testnet",
    chainId: 5042002,
    cctpDomain: 26,
    rpcUrl: process.env.ARC_TESTNET_RPC_URL ?? "",
    vaultAddress: "0x87a37DE2bA75A851cA15568021E2748d43b7972D",
    usdcAddress: "0x3600000000000000000000000000000000000000",
    tokenMessengerAddress: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
    messageTransmitterAddress: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
  },
];

// CCTP V2-verified but not yet deployed/activated — move into `chains` once
// funded + deployed (see contracts/script/Deploy.s.sol).
export const pendingChains: ChainConfig[] = [
  {
    name: "base-sepolia",
    chainId: 84532,
    cctpDomain: 6,
    rpcUrl: process.env.BASE_SEPOLIA_RPC_URL ?? "",
    vaultAddress: null,
    usdcAddress: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    tokenMessengerAddress: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
    messageTransmitterAddress: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
  },
];

export function getChain(name: string): ChainConfig {
  const chain = [...chains, ...pendingChains].find((c) => c.name === name);
  if (!chain) throw new Error(`Unknown chain "${name}" — not in config/chains.ts`);
  return chain;
}
