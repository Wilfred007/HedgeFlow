# HedgeFlow

**AI-assisted USDC liquidity infrastructure.**

HedgeFlow exists to keep dollars usable on-chain — available on whatever chain someone is standing on, and reachable without having to sell the assets they already hold. Those are two halves of one problem, and the protocol addresses them with shared machinery:

- **Availability.** Per-chain vaults hold USDC reserves, and a deterministic engine moves real USDC between them over Circle's CCTP V2 before any chain runs dry. Users see one deposit and one unified balance through Circle Gateway, spendable anywhere.
- **Access.** The same vault pattern, extended: `LendingVault.sol` accepts ETH as collateral and lends USDC against it, so a holder can raise dollars without selling. Aimed at emerging markets, Nigeria first, where USDC already functions as a de-facto dollar substitute.

Both sides run on the same foundations — one controller-gated vault contract per chain, one rule about which code path may move funds, the same three chains, and an AI layer that is advisory only and never holds a key capable of moving money. Lending pays out on the chain the collateral was posted on and composes with the existing Gateway flow when a borrower wants those dollars elsewhere, reusing the cross-chain infrastructure rather than duplicating it. See [Lending Protocol](#lending-protocol) for the credit side in detail.

> **Status:** testnet only. Milestones 1–3 and the lending protocol are implemented and verified live on-chain. Nothing has been audited. Do not point this at real funds.

Full product spec: [`docs/PRD.md`](docs/PRD.md). This README maps that spec to the code.

---

## Table of contents

- [Why this exists](#why-this-exists)
- [Architecture](#architecture)
- [Repo layout](#repo-layout)
- [Prerequisites](#prerequisites)
- [Getting started](#getting-started)
  - [Contracts](#contracts)
  - [Engine](#engine)
  - [Frontend](#frontend)
  - [Protocol Health](#protocol-health)
- [Environment variables](#environment-variables)
- [The fund-movement rule](#the-fund-movement-rule)
- [Lending Protocol](#lending-protocol)
- [Implementation notes](#implementation-notes)
- [Roadmap](#roadmap)
- [Open questions](#open-questions)
- [Security](#security)

---

## Why this exists

USDC liquidity is fragmented across chains: one chain drains while another sits idle, causing failed transactions and stuck withdrawals. The usual workarounds — manual bridging, wrapped-asset bridges, holding gas tokens on several chains — push that complexity onto the user. HedgeFlow absorbs it into the protocol instead.

The same fragmentation shows up a second way. In markets where USDC already serves as a working dollar, holders who need cash face a choice between selling assets they want to keep and going without. Pooled, well-distributed USDC reserves are exactly what makes it possible to lend against collateral on demand — so the liquidity layer and the credit layer are the same problem viewed from either side, which is why they share a vault pattern, a chain set, and a fund-movement rule.

## Architecture

Two layers, matching PRD §5:

```mermaid
flowchart TB
    subgraph User-facing layer
        GW[Gateway<br/>unified balance]
        PM[Paymaster<br/>gasless txs]
    end

    subgraph Protocol-facing layer
        RE[Rebalancing Engine]
        WF[Deterministic Workflow<br/>balances → deltas → burn → attest → mint]
        AG[Advisory Agent<br/>anomalies, explanations, tuning suggestions]
        CCTP[CCTP V2<br/>burn / mint]
        V1[Vault: Chain A]
        V2[Vault: Chain B]
        V3[Vault: Chain C]
    end

    User((User)) -->|deposit once| GW
    User -->|spend, gasless| PM
    GW -.->|reads| V1 & V2 & V3

    RE --> WF
    RE --> AG
    WF -->|burn/mint, real USDC| CCTP
    CCTP --> V1 & V2 & V3
    AG -.->|reads decision log, advisory only<br/>no fund-moving permission| WF
```

**User-facing layer**
- **Gateway** — one deposit, unified balance, usable on any supported chain in under ~500ms.
- **Paymaster** — fees sponsored or paid in USDC, no native gas token required. Not yet implemented.

**Protocol-facing layer**
- **Rebalancing engine** — decides when and how much USDC to move.
  - **Workflow (deterministic)** — check balances, compute deltas against target thresholds, burn on the surplus chain, poll the CCTP attestation, mint on the deficit chain. No LLM in this path.
  - **Agent (advisory)** — anomaly detection, rebalance explanations, threshold suggestions. Requires human approval to change anything and cannot hold a fund-moving key.
- **CCTP V2** — burns real USDC on the source chain and mints real USDC on the destination. No wrapped assets.
- **Vaults** — one contract per supported chain, holding that chain's share of protocol reserves.

## Repo layout

```
HedgeFlow/
├── contracts/            Foundry project (PRD §6.1)
│   ├── src/Vault.sol         controller-gated reserve vault (FR-1..FR-4, FR-10)
│   ├── src/LendingVault.sol  ETH-collateralized USDC lending
│   ├── src/interfaces/AggregatorV3Interface.sol   vendored Chainlink price feed interface
│   ├── script/Deploy.s.sol          deploys one Vault per chain
│   ├── script/DeployLending.s.sol   deploys one LendingVault per chain
│   ├── test/Vault.t.sol             access control, accounting, pause, events (14 tests)
│   ├── test/LendingVault.t.sol      LTV, liquidation, staleness, health factor (21 tests)
│   ├── test/mocks/MockPriceFeed.sol settable mock AggregatorV3Interface
│   └── foundry.toml
├── engine/                TypeScript rebalancing engine on Mastra (PRD §6.2, §6.3, §9)
│   └── src/
│       ├── config/chains.ts   active chain set + pendingChains
│       ├── mastra/
│       │   ├── workflows/rebalance.workflow.ts   deterministic execution graph (FR-5..FR-9)
│       │   ├── agents/anomaly-agent.ts           advisory-only AI layer (FR-11..FR-14)
│       │   └── tools/                            Mastra wrappers over lib/
│       ├── lib/               chain-rpc, cctp, rebalance-math, decision-log, env, viem clients
│       ├── run-rebalance.ts   manual trigger — `npm run rebalance`
│       ├── run-advisor.ts     advisory agent — `npm run advise`
│       └── index.ts           automated poll loop — `npm run dev`
├── frontend/              Next.js app (PRD §6.4)
│   └── src/
│       ├── app/page.tsx             landing page ("/")
│       ├── app/app/page.tsx         dashboard ("/app") — connect, balance, deposit, spend
│       ├── app/app/borrow/          lending UI ("/app/borrow")
│       ├── app/app/protocol/        Protocol Health ("/app/protocol")
│       ├── app/api/advisor/         server route running the engine's real agent
│       ├── app/api/naira-offramp/   server-side Naira payout stub
│       ├── app/globals.css          design system: CSS custom properties + component classes
│       ├── lib/chains.ts            plain chain data, no "use client"
│       ├── lib/gateway.ts           Circle Gateway wiring
│       ├── lib/lending.ts           viem calls against LendingVault
│       ├── lib/lending-chains.ts    deployed vault/USDC addresses, RPC URLs
│       └── lib/naira-offramp.ts     server-only Naira payout stub
├── docs/PRD.md
├── package.json           npm workspaces root (engine, frontend)
└── README.md
```

## Prerequisites

- Node.js 22.13+ and npm (workspaces are npm-based; required by `@mastra/core`)
- [Foundry](https://getfoundry.sh/) (`forge`, `cast`, `anvil`) for the contracts package
- Testnet RPC access for Ethereum Sepolia and Arbitrum Sepolia. Arc Testnet has a public RPC (`https://rpc.testnet.arc.io`), no provider account needed
- No Circle developer account is required for CCTP V2 or Gateway — both are permissionless. A Circle account is only needed for Paymaster
- An API key for the advisory agent (Groq free tier by default, or any provider via `ADVISOR_MODEL`)

## Getting started

### Contracts

```bash
cd contracts
forge install foundry-rs/forge-std
forge build
forge test
```

`Vault.sol` implements controller-gated deposit/withdraw, a `balance()` read, events for every fund movement, and a pause switch (FR-1–FR-4, FR-10). The MVP custody model is a single controller EOA — the same key as `CONTROLLER_PRIVATE_KEY` — with `setController` in place so moving to a Safe multisig (PRD §8) is a configuration change rather than a redeploy.

Deploy per chain with `CONTROLLER_PRIVATE_KEY` and `USDC_ADDRESS` set, then copy the logged vault address into `engine/src/config/chains.ts`:

```bash
forge script script/Deploy.s.sol --rpc-url <chain> --broadcast
```

All 35 tests pass (14 `Vault.t.sol`, 21 `LendingVault.t.sol`).

### Engine

```bash
cd engine
cp .env.example .env
npm install
npm run dev
```

The deterministic rebalance loop (FR-5–FR-9) reads balances, computes deltas against `MIN_RESERVE_RATIO`, burns via CCTP V2, polls Circle's attestation, mints on the destination chain, and logs the decision to `engine/decisions.log`. It no-ops cleanly when every chain is within threshold.

- `npm run rebalance` — one-shot manual trigger (milestone 1).
- `npm run dev` — automated poll loop on `POLL_INTERVAL_MS` (milestone 2). Runs sequentially without overlapping, exits gracefully on `SIGINT`/`SIGTERM` after finishing the in-flight cycle, and logs and skips a failed cycle rather than crashing. The fund-moving burn/mint steps deliberately have no automatic step-level retries; see the comment block in `src/index.ts`.

**Chain set:** Ethereum Sepolia, Arbitrum Sepolia, and Arc Testnet, all deployed and verified on-chain. Arc is Circle's own L1 (EVM-compatible, public testnet since October 2025) where USDC is the native gas token, exposed at a fixed system address (`0x3600...0000`) with a dual interface — 18 decimals as native/gas, 6 decimals via ERC-20. The vault and engine use the ERC-20 interface exclusively, per Arc's documentation. Never read Arc's native balance as a USDC amount; it differs from the ERC-20 balance by 10^12. Base Sepolia is pre-vetted in `pendingChains` but not deployed. Celo was ruled out — it is not CCTP V2-supported.

**CCTP fees:** `maxFee` for `depositForBurn` is fetched live per transfer from `GET /v2/burn/USDC/fees`. It is basis points of the transfer amount, not a flat value; a static default silently falls back to slow standard-finality confirmation instead of erroring. `CCTP_MIN_FINALITY_THRESHOLD` selects the Fast Transfer tier — verify it against Circle's current documentation before relying on it.

**Advisory agent (FR-11–FR-14):** `npm run advise` produces a status report covering anomalies in balance and decision history, an explanation of the latest rebalance, and a `MIN_RESERVE_RATIO` suggestion, always framed as requiring human approval. The code default is Groq; this instance is configured for NVIDIA's `nemotron-3-ultra-550b-a55b` via `ADVISOR_MODEL`. FR-14 is enforced structurally: `anomaly-agent.ts` hand-lists exactly two read-only tools, never imports `lib/cctp.ts` or the vault withdraw path, and has no access to `CONTROLLER_PRIVATE_KEY`.

`npm test` runs the unit-tested pieces (currently the threshold and target-share math in `lib/rebalance-math.ts`). The chain-rpc and CCTP tools require a live testnet, which they have been exercised against.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Four routes: `/` (landing), `/app` (dashboard), `/app/borrow` (lending), `/app/protocol` (Protocol Health).

The dashboard connects a browser wallet, shows the Circle Gateway unified balance across all three chains, deposits USDC into it, and spends it on a different chain than the deposit — the full unified-balance flow, not just deposit and view. Built on `@circle-fin/unified-balance-kit` and `@circle-fin/adapter-viem-v2`, both permissionless.

The spend form takes a source chain, destination chain, amount, and optional recipient (defaulting to the connected wallet). It uses Circle's Forwarding Service (`useForwarder: true`) for the destination mint, so a spend needs only one signature, on the source chain. An "Estimate fee" button calls `estimateSpend` first so costs are visible before committing.

Arc Testnet's Gateway support was verified directly against the installed SDK before being added — `resolveChainIdentifier(Blockchain.Arc_Testnet)` returns a real `gateway.contracts.v1.wallet` entry, forwarder support on both source and destination, and a `usdcAddress` matching the engine's.

**This is the end user's own Gateway balance, not HedgeFlow's protocol reserves.** It is entirely separate from `Vault.sol` and the engine's CCTP path; see the header comment in `lib/gateway.ts`.

**Paymaster is not implemented.** Circle Paymaster requires ERC-4337 smart wallets via Circle's Modular Wallets SDK (passkey-based), which needs a separate Circle Developer account and Client Key — a materially different onboarding flow rather than a small addition.

**Development over a LAN IP:** `next.config.ts` sets `allowedDevOrigins`. Next treats a request served over the machine's LAN address as cross-origin and refuses the HMR websocket upgrade, which breaks hot reload (the page itself still works). Update the listed origin if your local address changes.

### Protocol Health

`/app/protocol` calls `/api/advisor`, a server-side route that runs the actual engine agent (`mastra.getAgent("anomalyAgent")`) rather than a reimplementation. It is deliberately separate from the dashboard: it reports on HedgeFlow's own reserve vaults, not the connected user's Gateway balance.

`frontend/package.json` depends on `@hedgeflow/engine` as a workspace package, and `engine/package.json` exports `./mastra` pointing at compiled `dist/` output rather than raw TypeScript source. The `predev` and `prebuild` scripts rebuild the engine automatically. Running `next dev` or `next build` directly bypasses that step, and a stale or missing `engine/dist/` will break `/api/advisor`.

## Environment variables

Engine (`engine/.env`, see `engine/.env.example`):

| Variable | Purpose |
|---|---|
| `ETH_SEPOLIA_RPC_URL`, `ARB_SEPOLIA_RPC_URL`, `ARC_TESTNET_RPC_URL` | Per-chain RPC endpoints for the active chain set |
| `BASE_SEPOLIA_RPC_URL` | For `pendingChains`' Base Sepolia — not currently deployed |
| `CONTROLLER_PRIVATE_KEY` | Key authorized to move vault funds. Never give this to the AI agent (FR-14) |
| `GROQ_API_KEY` | Code-default model access for the advisory agent |
| `ADVISOR_MODEL` | Currently `nvidia/nvidia/nemotron-3-ultra-550b-a55b` — the doubled prefix is required, see [Implementation notes](#implementation-notes) |
| `NVIDIA_API_KEY` | Key for the active advisor model; needs `@ai-sdk/openai-compatible` |
| `POLL_INTERVAL_MS` | How often the engine checks balances (FR-5) |
| `MIN_RESERVE_RATIO` | Threshold that triggers a rebalance (FR-6, FR-7) |

Frontend (`frontend/.env.local`, gitignored, server-side only):

| Variable | Purpose |
|---|---|
| `GROQ_API_KEY`, `ADVISOR_MODEL`, `ANTHROPIC_API_KEY`, `NVIDIA_API_KEY` | Needed by `/api/advisor` to run the real agent |
| `ETH_SEPOLIA_RPC_URL`, `ARB_SEPOLIA_RPC_URL`, `ARC_TESTNET_RPC_URL` | Needed by `/api/advisor`'s balance-reading tool |

`CONTROLLER_PRIVATE_KEY` is deliberately absent. The advisor's tools are read-only, so the frontend process has no reason to hold the fund-moving key.

Contracts (`contracts/foundry.toml` reads these from the shell environment):

| Variable | Purpose |
|---|---|
| `ETH_SEPOLIA_RPC_URL`, `ARB_SEPOLIA_RPC_URL`, `ARC_TESTNET_RPC_URL`, `BASE_SEPOLIA_RPC_URL` | Used by `forge script` |
| `ETHERSCAN_API_KEY`, `ARBISCAN_API_KEY`, `BASESCAN_API_KEY` | Contract verification (Arc uses no Etherscan-family verifier) |
| `CONTROLLER_PRIVATE_KEY` | Broadcaster for `Deploy.s.sol`; its address becomes the vault's controller |
| `USDC_ADDRESS` | USDC token address on the chain targeted by `--rpc-url` |

## The fund-movement rule

The single rule governing this codebase, from the PRD:

> If it is the **user's own action** (deposit, spend, withdraw) → **Gateway + Paymaster**.
> If it is the **protocol moving its own reserves** → **CCTP V2 via the deterministic workflow**.

The AI agent initiates neither. It reads, explains, and suggests; it does not hold keys.

## Lending Protocol

The credit side of the protocol: deposit ETH as collateral, borrow USDC against it, repay to reclaim the ETH. Standard over-collateralized lending in the Aave/Compound shape, aimed at emerging markets — Nigeria first, where USDC already functions as a de-facto dollar substitute.

It is built on the same foundations as the reserve layer rather than beside it — the same per-chain vault pattern, the same controller-gated admin surface, the same chain set, and the same Gateway flow whenever a borrower's dollars need to end up on another chain.

**Contract: `contracts/src/LendingVault.sol`**, one per chain, mirroring `Vault.sol`'s patterns (controller-gated admin, custom errors, an event per state change, and a `paused` switch that deliberately does not block `repay`). It holds its own USDC liquidity pool, seeded separately from the rebalancing reserves, and holds ETH collateral directly via `payable` functions.

- **Price oracle:** Chainlink `latestRoundData()` with an explicit staleness check rejecting prices older than `PRICE_STALENESS_THRESHOLD`. Both feed addresses were verified on-chain (`description()` = "ETH / USD", `decimals()` = 8, live `latestRoundData()`) before being written into the deploy script.
- **Risk parameters are `immutable`** — constructor-only, not controller-mutable after deployment: `MAX_LTV` 50%, `LIQUIDATION_THRESHOLD` 65%, `LIQUIDATION_BONUS` 8%. This removes a class of "quietly loosen the risk model" mistake.
- **Liquidation is permissionless and bonus-incentivized:** anyone may call `liquidate(loanId)` once a loan's health factor falls below 1.0. The caller repays the USDC debt and receives the ETH collateral plus an 8% bonus, capped at the available collateral, with any remainder returned to the borrower. It does not depend on HedgeFlow's own infrastructure staying online.
- **No interest in the MVP** — borrow X USDC, repay exactly X. This keeps the accounting and the bug surface small.
- **Same-chain disbursement, multi-chain by composition:** the vault always pays out USDC on the chain the collateral was deposited on. A borrower wanting USDC elsewhere runs it through the existing Gateway deposit/spend flow, reusing tested code rather than adding cross-chain lending logic.

**Tests: `contracts/test/LendingVault.t.sol`** — 21 tests, deterministic and independent of live Chainlink data via `MockPriceFeed.sol`: constructor validation, borrowing at and over max LTV, zero-amount/paused/insufficient-liquidity/stale-price reverts, repayment behaviour (collateral release, non-borrower rejection, double-repay rejection), health factor math, liquidation (blocked while healthy, hand-computed payout math when underwater, correctly capped on a severe price crash), invalid loan IDs, and controller-only liquidity functions.

**Deployed on testnet:**

| Chain | LendingVault | Initial liquidity | Chainlink ETH/USD feed |
|---|---|---|---|
| Ethereum Sepolia | `0xE21980BDe5CcE08EcFE1a916255AC0e72fdcc75e` | 8 USDC | `0x694AA1769357215DE4FAC081bf1f309aDC325306` |
| Arbitrum Sepolia | `0xE6760Dbc35966AA3D5C6121488dB1c1c0b474eF5` | 20 USDC | `0xd30e2101a97dcbAeBCBC04F14C3f624E67A35165` |

Pool balances move as loans open and close; read `usdc.balanceOf(vault)` for the current figure.

**Live verification.** The full deposit → borrow → repay → reclaim loop has been proven on Ethereum Sepolia with real transactions: `getMaxBorrowable` returned 4.788581 USDC for 0.005 ETH at 50% LTV; a loan for 0.005 ETH / 4 USDC was opened; `getLoan` reflected the exact collateral and principal on-chain and `getHealthFactor` returned ≈1.556. Repayment (tx `0x59485b5ae53e358aebc941a1c40dd871823853491d031cac20497ddb543c6cfd`) flipped `active` to `false`, returned the `type(uint256).max` sentinel from `getHealthFactor`, and released the collateral. The browser UI has since been exercised end-to-end on Ethereum Sepolia across multiple loans and two distinct borrower accounts. Arbitrum Sepolia is deployed and seeded but has no loans yet.

**Naira payout is a labelled stub, not an integration.** The contract layer has no currency concept; a "Naira loan" is an ordinary USDC `openLoan()` call followed by an off-chain step. Real disbursement requires a licensed off-ramp partner — Busha documents a sandbox with NGN support, but onboarding is human-mediated rather than self-serve. `lib/naira-offramp.ts` implements a Busha-shaped stub that appends to `frontend/naira-payouts.log` and returns `status: "simulated-pending"`, with no network call and no money movement. Its field names approximate Busha's publicly documented concepts and are not a verified API contract. The borrow UI shows a persistent, non-dismissible warning on the Naira option.

**Frontend: `/app/borrow`** — connect a wallet, pick a chain, enter collateral and borrow amounts with a live max-borrowable estimate, choose USDC or Naira payout, then submit. A "My loans" list shows each loan's health factor with a per-loan repay button. Built with plain viem against the raw `EIP1193Provider`, deliberately independent of Circle's Gateway adapter, because this is HedgeFlow's own contract rather than a Gateway operation. After a successful `openLoan`, the app issues an EIP-747 `wallet_watchAsset` request so the wallet offers to display the borrowed USDC; wallets only show ERC-20 balances for tokens the user has imported, so without it a successful loan appears to do nothing. The request is non-fatal by design — the loan is already confirmed on-chain by that point.

## Implementation notes

Issues found while building that are worth knowing before changing the relevant code.

**Env fallbacks must use `||`, not `??`.** Every `process.env.X ?? "default"` in `lib/env.ts`, `lib/cctp.ts`, and `lib/decision-log.ts` was wrong: `??` falls back only on `null`/`undefined`, so a variable present but blank (`DECISION_LOG_PATH=`) is `""` and is treated as set. This produced an empty log path and a `POLL_INTERVAL_MS` of `0`. It was hit twice live, once mid-way through an otherwise successful rebalance where burn and mint both succeeded on Arc Testnet and only the audit-log write failed, silently. All engine fallbacks now use `||`.

**NVIDIA model IDs need a doubled prefix.** Mastra's `parseModelString` splits `ADVISOR_MODEL` on the first `/` only, treating everything before it as the provider selector. NVIDIA's own catalog IDs are themselves `org/model` (`nvidia/nemotron-3-ultra-550b-a55b` is the complete ID their API expects), so a single prefix sends a truncated model name and returns `404 page not found`. The correct value is `ADVISOR_MODEL=nvidia/nvidia/nemotron-3-ultra-550b-a55b`. NVIDIA also routes through Mastra's generic OpenAI-compatible gateway, requiring `@ai-sdk/openai-compatible` in both `engine/` and `frontend/`.

**Agent behaviour that is model-specific, not schema-guaranteed:**
- Groq rejects forced JSON output combined with tool calls in one request, so the report is plain text with three labelled sections. A provider supporting both (Anthropic, OpenAI) could return to a `structuredOutput` schema.
- Zero-argument tool schemas need `.nullable()`. The model sent `args: null` rather than `{}` on its first call to a no-parameter tool, which a plain `z.object({})` rejects.
- The agent will fabricate data when a tool call fails unless explicitly instructed not to. A failed call once produced invented balances presented as real. Fixed by removing the main way it could guess wrong (`get-all-vault-balances` needs no chain argument) and adding a hard rule against presenting assumed data as real. Re-test this whenever the model or provider changes.

**Server/Client Component boundaries in Next.js.** A Server Component importing a plain constant from a `"use client"` module resolves to a client reference, not the value. The landing page importing `GATEWAY_CHAINS` from `gateway.ts` typechecked and built cleanly, then failed only at prerender with `GATEWAY_CHAINS.map is not a function`. Fixed by extracting the data into `lib/chains.ts`, which carries no `"use client"` directive. Importing Circle's SDK into that same Server Component failed differently, with `exports is not defined` at runtime under `next dev` — a CJS/ESM interop mismatch in how Turbopack evaluates the SDK server-side. Fixed by not importing the SDK there at all, since the page only needs chain names as display text.

**Workspace package resolution.** The engine's `.js`-suffixed relative imports, required by its `NodeNext` resolution, do not resolve when Next transpiles the raw TypeScript source (`transpilePackages`), because Next's bundler does not do `tsc`'s `.js`→`.ts` remapping. Fixed by pointing the package export at compiled `dist/` output.

**`tsc --declaration` and inferred viem types.** Emitting declarations failed with TS2742 on `lib/viem.ts`'s client factories — an inferred return type that cannot be named. Widening to `ReturnType<typeof createWalletClient>` surfaced a second, legitimate issue: viem's stricter generic `WalletClient` requires `chain` on every `writeContract` call and makes `wallet.account` possibly undefined, both real safety features the narrower inferred type had satisfied by coincidence. Fixed by parameterizing precisely as `WalletClient<Transport, Chain, PrivateKeyAccount>`.

**Wallet network handling.** A deposit's target chain must match the wallet's active network before it will sign, and nothing prompted the switch — hit live as "Provided chainId must match the active chainId". `ensureChain()` alone is insufficient, because switching fails outright when the wallet has never seen the chain ("Unrecognized chain ID... Try adding the chain using wallet_addEthereumChain first"). Both are handled in `lib/gateway.ts`: on switch failure it calls `wallet_addEthereumChain`, built entirely from fields already on the resolved chain definition, then retries. `lib/lending.ts` reimplements the same pattern against the raw EIP-1193 provider.

**Public RPC endpoints and rate limits.** An in-flight `openLoan` on Arbitrum Sepolia failed at MetaMask's `eth_getBlockByNumber` pre-flight with a rate-limit error, surfaced by viem as "Request exceeds defined limit" — misleading, since it is the RPC provider's message and not a contract-level limit. `lending-chains.ts` now uses `arbitrum-sepolia-rpc.publicnode.com`, matching the Ethereum Sepolia entry. Note that changing this value does not affect a network the wallet has already registered; `wallet_addEthereumChain` will not overwrite an existing entry, so the URL must be updated in the wallet itself.

**Two Circle SDK details**, both confirmed against the packages' type definitions:
- `getBalances`'s `networkType` defaults to `'mainnet'`. `fetchBalances` always passes `'testnet'` explicitly.
- Two chain-identifier enums are in play: `Blockchain` from `adapter-viem-v2` for wallet capabilities, and `UnifiedBalanceChain` from `unified-balance-kit` for deposit and balance calls. Their string values match but the types are distinct; use the correct one per call site.

## Roadmap

Matches PRD §10.

1. **Testnet proof of concept** — one rebalance loop end-to-end, two chains, manually triggered. **Done**, proven live: USDC deposited into the Arbitrum Sepolia vault, burned on Arbitrum and minted on Ethereum Sepolia.
2. **Automated rebalancing** — deterministic workflow on a schedule across three chains. **Done**, including the three-chain target. The poll loop ran multiple unattended cycles with graceful shutdown, and a real two-hop rebalance (Ethereum Sepolia → Arc Testnet, then Arbitrum Sepolia → Arc Testnet) settled all three vaults to an even ~6.666 USDC split.
3. **AI agent layer** — anomaly detection and decision explanations. **Implemented**; FR-14 verified structurally. `engine/decisions.log` is currently empty, because the one real transfer was completed manually after the workflow's attestation polling timed out, so `logDecisionStep` never ran. No backtesting against real history yet.
4. **User-facing layer** — Gateway and Paymaster in a real frontend. **Partial.** Connect, balance, and deposit are live-verified with a real USDC deposit landing as a pending Gateway balance. Spend is built and build-verified but not yet click-tested. Still missing: FR-18's trustless fallback withdrawal path, and Paymaster.
5. **Audit and mainnet** — third-party audit, then launch with capped reserves. **Not started**, and should not start until the above are solid.
6. **Lending protocol** — ETH-collateralized USDC lending. **Done**: contract, 21 tests, deployment on two chains, and the full deposit → borrow → repay → reclaim loop verified live on Ethereum Sepolia, including through the browser UI. Naira payout remains a labelled stub pending a licensed partner.

## Open questions

Carried over from PRD §8; decide each before implementing the corresponding piece.

- **Vault custody model** — owned EOA, Safe multisig, or on-chain governance for `Vault.controller`?
- **Rebalance trigger logic** — simple threshold, or predictive signals such as utilization trend and withdrawal queue?
- ~~**Chain set for MVP**~~ — resolved: Ethereum Sepolia, Arbitrum Sepolia, and Arc Testnet. Celo ruled out (not CCTP V2-supported); Base Sepolia deprioritized.
- **Threshold-tuning approval flow** — who reviews AI-suggested changes, and how often?
- **Fee model** — does the protocol or the user absorb Gateway's onchain fee and Paymaster's markup?
- **Operator and borrower separation** — the lending deployments currently use one EOA as both `LendingVault` controller and a borrower, which is workable for testing but conflates two roles that should be distinct.

## Security

- Nothing in this repo has been audited. Testnet only until PRD §7's audit requirement is satisfied.
- The advisory agent must never hold a tool, key, or permission capable of moving funds (FR-14). Enforce this in the Mastra agent configuration, not by convention.
- Vault fund movement is controller-gated by design (FR-3). Treat `CONTROLLER_PRIVATE_KEY` as the hot wallet key it is.
- `LendingVault`'s risk parameters are `immutable` by design and cannot be loosened after deployment. Its oracle has an explicit staleness check but does **not** check an L2 Sequencer Uptime Feed on the Arbitrum deployment — a known, documented gap.
- The Naira off-ramp stub never touches real funds or banking rails; it only writes to a local log file. Treat it as UI scaffolding until a licensed partner is integrated.
