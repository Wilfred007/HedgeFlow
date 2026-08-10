// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Chainlink's standard price feed interface. Vendored locally (no
/// Chainlink forge/npm dependency) — matches the real, deployed interface
/// exactly, verified on-chain against both feeds this project uses:
///   Ethereum Sepolia: 0x694AA1769357215DE4FAC081bf1f309aDC325306
///   Arbitrum Sepolia: 0xd30e2101a97dcbAeBCBC04F14C3f624E67A35165
/// Both confirmed live via description()/decimals()/latestRoundData() before
/// writing this interface — not assumed from Chainlink's docs alone.
interface AggregatorV3Interface {
    function decimals() external view returns (uint8);
    function description() external view returns (string memory);
    function latestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);
}
