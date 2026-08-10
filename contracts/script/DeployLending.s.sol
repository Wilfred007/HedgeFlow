// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {LendingVault} from "../src/LendingVault.sol";

/// @dev Deploys one LendingVault to whichever chain `--rpc-url` points at.
///      Run once per target chain (ethereum_sepolia / arbitrum_sepolia —
///      NOT arc_testnet or base_sepolia, neither has native ETH). Seeding
///      the USDC liquidity pool is a deliberate separate step afterward
///      (via `cast send depositLiquidity`), same pattern as how the
///      original Vault.sol deployments were funded — not bundled into this
///      script, so moving real testnet USDC stays a distinct, visible action.
///
///      Required env:
///        CONTROLLER_PRIVATE_KEY — broadcaster key; its address becomes the vault's controller
///        USDC_ADDRESS            — USDC token address on the target chain
///        PRICE_FEED_ADDRESS      — Chainlink ETH/USD feed on the target chain
///
///      Verified on-chain before use (description()/decimals()/latestRoundData()):
///        ethereum-sepolia: 0x694AA1769357215DE4FAC081bf1f309aDC325306
///        arbitrum-sepolia: 0xd30e2101a97dcbAeBCBC04F14C3f624E67A35165
contract DeployLending is Script {
    uint256 constant MAX_LTV_BPS = 5000; // 50%
    uint256 constant LIQUIDATION_THRESHOLD_BPS = 6500; // 65%
    uint256 constant LIQUIDATION_BONUS_BPS = 800; // 8%
    uint256 constant PRICE_STALENESS_THRESHOLD = 1 hours;

    function run() external {
        uint256 controllerKey = vm.envUint("CONTROLLER_PRIVATE_KEY");
        address usdc = vm.envAddress("USDC_ADDRESS");
        address priceFeed = vm.envAddress("PRICE_FEED_ADDRESS");
        address controller = vm.addr(controllerKey);

        vm.startBroadcast(controllerKey);
        LendingVault vault =
            new LendingVault(usdc, priceFeed, controller, MAX_LTV_BPS, LIQUIDATION_THRESHOLD_BPS, LIQUIDATION_BONUS_BPS, PRICE_STALENESS_THRESHOLD);
        vm.stopBroadcast();

        console.log("LendingVault deployed:", address(vault));
        console.log("  chainid:", block.chainid);
        console.log("  usdc:", usdc);
        console.log("  priceFeed:", priceFeed);
        console.log("  controller:", controller);
    }
}
