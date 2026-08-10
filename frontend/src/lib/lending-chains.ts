// Plain data — LendingVault deployment addresses + chain metadata. No
// browser dependency, no @circle-fin/* import (learned the hard way on the
// landing page: even a plain-data module importing anything from Circle's
// SDK breaks under SSR with "exports is not defined" — a CJS/ESM interop
// issue specific to how Turbopack evaluates those packages server-side, not
// related to "use client"). RPC URLs here are public endpoints, verified
// reachable and returning the correct chain ID before use — never our
// private Alchemy-keyed URLs, which live only in server-side env files and
// must never reach the browser bundle.
//
// LendingVault only deploys to chains with native ETH — Arc Testnet (native
// asset is USDC) and Base Sepolia (not deployed) are deliberately absent.
export interface LendingChain {
  chainId: number;
  name: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  rpcUrl: string;
  explorerUrl: string;
  vaultAddress: `0x${string}`;
  usdcAddress: `0x${string}`;
}

export const LENDING_CHAINS: LendingChain[] = [
  {
    chainId: 11155111,
    name: "Ethereum Sepolia",
    nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
    rpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
    explorerUrl: "https://sepolia.etherscan.io",
    vaultAddress: "0xE21980BDe5CcE08EcFE1a916255AC0e72fdcc75e",
    usdcAddress: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  },
  {
    chainId: 421614,
    name: "Arbitrum Sepolia",
    nativeCurrency: { name: "Arbitrum Sepolia Ether", symbol: "ETH", decimals: 18 },
    // Was sepolia-rollup.arbitrum.io/rpc, which rate-limited an in-flight
    // openLoan at the eth_getBlockByNumber pre-flight. Verified before swap:
    // returns 0x66eee, and served 25 rapid eth_getBlockByNumber calls without
    // an error. Matches the publicnode endpoint already used above.
    rpcUrl: "https://arbitrum-sepolia-rpc.publicnode.com",
    explorerUrl: "https://sepolia.arbiscan.io",
    vaultAddress: "0xE6760Dbc35966AA3D5C6121488dB1c1c0b474eF5",
    usdcAddress: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d",
  },
];

export function getLendingChain(chainId: number): LendingChain {
  const chain = LENDING_CHAINS.find((c) => c.chainId === chainId);
  if (!chain) throw new Error(`No LendingVault deployed on chain ${chainId}`);
  return chain;
}
