// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AggregatorV3Interface} from "../../src/interfaces/AggregatorV3Interface.sol";

/// @dev Minimal settable Chainlink-shaped price feed for LendingVault tests
/// — not a real oracle. setPrice also stamps updatedAt to block.timestamp,
/// use setStalePrice to test the staleness rejection path explicitly.
contract MockPriceFeed is AggregatorV3Interface {
    int256 private _price;
    uint256 private _updatedAt;
    uint8 private immutable _decimals;

    constructor(uint8 decimals_, int256 initialPrice) {
        _decimals = decimals_;
        _price = initialPrice;
        _updatedAt = block.timestamp;
    }

    function setPrice(int256 price) external {
        _price = price;
        _updatedAt = block.timestamp;
    }

    function setStalePrice(int256 price, uint256 updatedAt) external {
        _price = price;
        _updatedAt = updatedAt;
    }

    function decimals() external view returns (uint8) {
        return _decimals;
    }

    function description() external pure returns (string memory) {
        return "Mock ETH / USD";
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (0, _price, _updatedAt, _updatedAt, 0);
    }
}
