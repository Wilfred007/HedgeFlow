// ETH-collateralized USDC lending against LendingVault (contracts/src/LendingVault.sol).
// Plain viem, not Circle's adapter — this isn't a Gateway operation, it's
// our own contract, same reasoning as why the engine calls Vault.sol/CCTP
// directly via viem rather than through any Circle SDK. Deliberately
// self-contained from gateway.ts's wallet connection state — this page
// connects its own wallet client rather than reusing Circle's ViemAdapter,
// which isn't meant for arbitrary contract calls.
"use client";

import { createPublicClient, createWalletClient, custom, formatEther, formatUnits, http, parseAbi, parseEther, parseUnits, type Address, type EIP1193Provider } from "viem";
import { getLendingChain, type LendingChain } from "./lending-chains";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export const lendingVaultAbi = parseAbi([
  "function openLoan(uint256 usdcAmount) external payable returns (uint256 loanId)",
  "function repay(uint256 loanId) external",
  "function liquidate(uint256 loanId) external",
  "function getLoan(uint256 loanId) view returns (address borrower, uint256 collateralWei, uint256 principalUsdc, bool active)",
  "function getHealthFactor(uint256 loanId) view returns (uint256)",
  "function getMaxBorrowable(uint256 collateralWei) view returns (uint256)",
  "function loanCount() view returns (uint256)",
]);

const usdcAbi = parseAbi([
  "function approve(address spender, uint256 amount) external returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
]);

export interface LendingConnection {
  address: Address;
  chainId: number;
}

export async function connectLendingWallet(): Promise<LendingConnection> {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("No injected wallet found — install MetaMask or another browser wallet extension.");
  }
  const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as Address[];
  const chainIdHex = (await window.ethereum.request({ method: "eth_chainId" })) as string;
  return { address: accounts[0], chainId: parseInt(chainIdHex, 16) };
}

function toViemChain(chain: LendingChain) {
  return {
    id: chain.chainId,
    name: chain.name,
    nativeCurrency: chain.nativeCurrency,
    rpcUrls: { default: { http: [chain.rpcUrl] } },
    blockExplorers: { default: { name: "Explorer", url: chain.explorerUrl } },
  } as const;
}

// Same proven pattern as gateway.ts's addChainToWallet/ensureWalletOnChain
// (network switch, add-then-retry on failure), reimplemented against the
// raw EIP1193 provider instead of Circle's ViemAdapter, since this module
// has no Circle SDK dependency at all.
async function ensureWalletOnChain(provider: EIP1193Provider, chain: LendingChain): Promise<void> {
  const chainIdHex = `0x${chain.chainId.toString(16)}`;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] } as Parameters<EIP1193Provider["request"]>[0]);
  } catch {
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: chainIdHex,
          chainName: chain.name,
          nativeCurrency: chain.nativeCurrency,
          rpcUrls: [chain.rpcUrl],
          blockExplorerUrls: [chain.explorerUrl],
        },
      ],
    } as Parameters<EIP1193Provider["request"]>[0]);
  }
}

function requireProvider(): EIP1193Provider {
  if (typeof window === "undefined" || !window.ethereum) throw new Error("No injected wallet found.");
  return window.ethereum;
}

// EIP-747. Wallets only display ERC-20 balances for tokens the user has
// explicitly imported, so a successful loan otherwise lands invisibly — the
// USDC is in the account, but MetaMask shows nothing and it reads as a failed
// borrow. This asks the wallet to offer a one-click "add token" prompt.
//
// Deliberately non-fatal: by the time this runs the loan is already confirmed
// on-chain, so a declined prompt or a wallet that doesn't implement the method
// must not turn a successful borrow into a thrown error.
async function watchUsdc(provider: EIP1193Provider, chain: LendingChain): Promise<void> {
  try {
    await provider.request({
      method: "wallet_watchAsset",
      params: { type: "ERC20", options: { address: chain.usdcAddress, symbol: "USDC", decimals: 6 } },
    });
  } catch {
    // Wallet declined or doesn't support EIP-747 — the balance is still there.
  }
}

export interface OpenLoanResult {
  txHash: `0x${string}`;
  loanId: bigint;
}

/// Deposits `collateralEth` ETH and borrows `usdcAmount` USDC in one
/// transaction, on `chainId` (must be one of LENDING_CHAINS). loanId is
/// read back via loanCount()-1 immediately after confirmation rather than
/// decoding the LoanOpened event log — simple and correct for this MVP's
/// single-writer-at-a-time usage; a higher-concurrency version should
/// decode the event instead.
export async function openLoan(chainId: number, collateralEth: string, usdcAmount: string): Promise<OpenLoanResult> {
  const provider = requireProvider();
  const chain = getLendingChain(chainId);
  await ensureWalletOnChain(provider, chain);

  const walletClient = createWalletClient({ transport: custom(provider) });
  const [account] = await walletClient.getAddresses();
  const publicClient = createPublicClient({ transport: custom(provider) });

  const txHash = await walletClient.writeContract({
    account,
    chain: toViemChain(chain),
    address: chain.vaultAddress,
    abi: lendingVaultAbi,
    functionName: "openLoan",
    args: [parseUnits(usdcAmount, 6)],
    value: parseEther(collateralEth),
  });
  await publicClient.waitForTransactionReceipt({ hash: txHash });
  await watchUsdc(provider, chain);

  const count = await publicClient.readContract({ address: chain.vaultAddress, abi: lendingVaultAbi, functionName: "loanCount" });
  return { txHash, loanId: count - 1n };
}

/// Repays a loan in full (no interest — exactly the borrowed amount) and
/// releases the ETH collateral. Two transactions: approve, then repay.
export async function repayLoan(chainId: number, loanId: bigint): Promise<`0x${string}`> {
  const provider = requireProvider();
  const chain = getLendingChain(chainId);
  await ensureWalletOnChain(provider, chain);

  const walletClient = createWalletClient({ transport: custom(provider) });
  const [account] = await walletClient.getAddresses();
  const publicClient = createPublicClient({ transport: custom(provider) });
  const viemChain = toViemChain(chain);

  const loan = await publicClient.readContract({ address: chain.vaultAddress, abi: lendingVaultAbi, functionName: "getLoan", args: [loanId] });
  const principalUsdc = loan[2];

  const allowance = await publicClient.readContract({ address: chain.usdcAddress, abi: usdcAbi, functionName: "allowance", args: [account, chain.vaultAddress] });
  if (allowance < principalUsdc) {
    const approveHash = await walletClient.writeContract({
      account,
      chain: viemChain,
      address: chain.usdcAddress,
      abi: usdcAbi,
      functionName: "approve",
      args: [chain.vaultAddress, principalUsdc],
    });
    await publicClient.waitForTransactionReceipt({ hash: approveHash });
  }

  const repayHash = await walletClient.writeContract({
    account,
    chain: viemChain,
    address: chain.vaultAddress,
    abi: lendingVaultAbi,
    functionName: "repay",
    args: [loanId],
  });
  await publicClient.waitForTransactionReceipt({ hash: repayHash });
  return repayHash;
}

export interface LoanView {
  loanId: bigint;
  borrower: Address;
  collateralEth: string;
  principalUsdc: string;
  active: boolean;
  healthFactor: bigint | null; // null when inactive (health factor is meaningless)
}

export async function getLoan(chainId: number, loanId: bigint): Promise<LoanView> {
  const chain = getLendingChain(chainId);
  const publicClient = createPublicClient({ transport: http(chain.rpcUrl) });
  const [borrower, collateralWei, principalUsdc, active] = await publicClient.readContract({
    address: chain.vaultAddress,
    abi: lendingVaultAbi,
    functionName: "getLoan",
    args: [loanId],
  });
  const healthFactor = active
    ? await publicClient.readContract({ address: chain.vaultAddress, abi: lendingVaultAbi, functionName: "getHealthFactor", args: [loanId] })
    : null;
  return {
    loanId,
    borrower,
    collateralEth: formatEther(collateralWei),
    principalUsdc: formatUnits(principalUsdc, 6),
    active,
    healthFactor,
  };
}

/// Scans all loans and returns the ones belonging to `borrower`. Fine for a
/// demo-scale loan count; a real deployment would index this off-chain
/// instead of scanning on every page load.
export async function getLoansForBorrower(chainId: number, borrower: Address): Promise<LoanView[]> {
  const chain = getLendingChain(chainId);
  const publicClient = createPublicClient({ transport: http(chain.rpcUrl) });
  const count = await publicClient.readContract({ address: chain.vaultAddress, abi: lendingVaultAbi, functionName: "loanCount" });

  const results: LoanView[] = [];
  for (let id = 0n; id < count; id++) {
    const [addr] = await publicClient.readContract({ address: chain.vaultAddress, abi: lendingVaultAbi, functionName: "getLoan", args: [id] });
    if (addr.toLowerCase() === borrower.toLowerCase()) {
      results.push(await getLoan(chainId, id));
    }
  }
  return results;
}

export async function getMaxBorrowable(chainId: number, collateralEth: string): Promise<string> {
  const chain = getLendingChain(chainId);
  const publicClient = createPublicClient({ transport: http(chain.rpcUrl) });
  const maxUsdc = await publicClient.readContract({
    address: chain.vaultAddress,
    abi: lendingVaultAbi,
    functionName: "getMaxBorrowable",
    args: [parseEther(collateralEth || "0")],
  });
  return formatUnits(maxUsdc, 6);
}

export { LENDING_CHAINS } from "./lending-chains";
