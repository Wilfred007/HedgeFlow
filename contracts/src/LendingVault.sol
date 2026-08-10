// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "forge-std/interfaces/IERC20.sol";
import {AggregatorV3Interface} from "./interfaces/AggregatorV3Interface.sol";

/// @title LendingVault
/// @notice ETH-collateralized USDC lending, one instance per chain. Deposit
///         ETH, borrow USDC against it, repay to get the ETH back. No
///         interest (MVP scope). Permissionless, bonus-incentivized
///         liquidation — doesn't depend on any of HedgeFlow's own
///         infrastructure staying online to catch bad debt.
/// @dev Deliberately separate from Vault.sol's USDC reserves — this pool's
///      solvency is its own concern, not mixed with the protocol's
///      cross-chain rebalancing float. Custody model mirrors Vault.sol:
///      single controller EOA for this testnet MVP.
///
///      Risk parameters (MAX_LTV, LIQUIDATION_THRESHOLD, LIQUIDATION_BONUS)
///      are immutable, set once at construction — not controller-mutable.
///      This is a deliberate choice: a compromised controller key can move
///      liquidity (like Vault.sol's controller can), but cannot retroactively
///      change the risk terms of loans already open. Smaller attack surface
///      than adding governance/setters for an MVP.
///
///      Known gap, flagged rather than silently skipped: Chainlink recommends
///      also checking an L2 Sequencer Uptime feed on Arbitrum specifically
///      (a stale-but-fresh-looking price can occur if the sequencer is down).
///      Not implemented in this pass — the price staleness check below
///      covers the general case, not this L2-specific one. Worth adding
///      before this handles anything beyond testnet.
contract LendingVault {
    IERC20 public immutable usdc;
    AggregatorV3Interface public immutable priceFeed;
    address public controller;
    bool public paused;

    /// @dev Basis points (10000 = 100%).
    uint256 public immutable maxLtvBps;
    uint256 public immutable liquidationThresholdBps;
    uint256 public immutable liquidationBonusBps;
    uint256 private constant BPS_DENOMINATOR = 10000;
    uint256 public immutable priceStalenessThreshold;

    struct Loan {
        address borrower;
        uint256 collateralWei;
        uint256 principalUsdc;
        bool active;
    }

    Loan[] public loans;

    event LiquidityDeposited(address indexed from, uint256 amount);
    event LiquidityWithdrawn(address indexed to, uint256 amount);
    event ControllerUpdated(address indexed previousController, address indexed newController);
    event PausedSet(bool paused);
    event LoanOpened(uint256 indexed loanId, address indexed borrower, uint256 collateralWei, uint256 principalUsdc);
    event LoanRepaid(uint256 indexed loanId, address indexed borrower);
    event LoanLiquidated(uint256 indexed loanId, address indexed liquidator, uint256 collateralSeizedWei, uint256 debtRepaidUsdc);

    error NotController();
    error IsPaused();
    error ZeroAddress();
    error ZeroAmount();
    error TransferFailed();
    error ExceedsMaxLtv();
    error InvalidLoanId();
    error LoanNotActive();
    error NotBorrower();
    error StalePrice();
    error InvalidPrice();
    error LoanHealthy();
    error InsufficientLiquidity();

    modifier onlyController() {
        if (msg.sender != controller) revert NotController();
        _;
    }

    constructor(
        address usdc_,
        address priceFeed_,
        address controller_,
        uint256 maxLtvBps_,
        uint256 liquidationThresholdBps_,
        uint256 liquidationBonusBps_,
        uint256 priceStalenessThreshold_
    ) {
        if (usdc_ == address(0) || priceFeed_ == address(0) || controller_ == address(0)) revert ZeroAddress();
        if (maxLtvBps_ == 0 || maxLtvBps_ >= liquidationThresholdBps_ || liquidationThresholdBps_ >= BPS_DENOMINATOR) {
            revert ExceedsMaxLtv();
        }
        usdc = IERC20(usdc_);
        priceFeed = AggregatorV3Interface(priceFeed_);
        controller = controller_;
        maxLtvBps = maxLtvBps_;
        liquidationThresholdBps = liquidationThresholdBps_;
        liquidationBonusBps = liquidationBonusBps_;
        priceStalenessThreshold = priceStalenessThreshold_;
    }

    // --- controller: liquidity + admin (mirrors Vault.sol's pattern) ---

    /// @notice Seed the USDC pool that loans are disbursed from.
    function depositLiquidity(uint256 amount) external onlyController {
        if (amount == 0) revert ZeroAmount();
        bool ok = usdc.transferFrom(msg.sender, address(this), amount);
        if (!ok) revert TransferFailed();
        emit LiquidityDeposited(msg.sender, amount);
    }

    function withdrawLiquidity(address to, uint256 amount) external onlyController {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        bool ok = usdc.transfer(to, amount);
        if (!ok) revert TransferFailed();
        emit LiquidityWithdrawn(to, amount);
    }

    function setPaused(bool paused_) external onlyController {
        paused = paused_;
        emit PausedSet(paused_);
    }

    function setController(address newController) external onlyController {
        if (newController == address(0)) revert ZeroAddress();
        emit ControllerUpdated(controller, newController);
        controller = newController;
    }

    // --- price ---

    function _getEthPriceUsd() internal view returns (uint256 price, uint8 decimals) {
        (, int256 answer,, uint256 updatedAt,) = priceFeed.latestRoundData();
        if (answer <= 0) revert InvalidPrice();
        if (block.timestamp - updatedAt > priceStalenessThreshold) revert StalePrice();
        decimals = priceFeed.decimals();
        // forge-lint: disable-next-line(unsafe-typecast)
        price = uint256(answer); // safe: answer > 0 is enforced above
    }

    /// @dev USD value of `weiAmount` ETH, normalized to 1e18 regardless of
    /// the feed's own decimals (confirmed 8 for both feeds this project
    /// uses, but read dynamically rather than hardcoded).
    function _ethValueUsd18(uint256 weiAmount) internal view returns (uint256) {
        (uint256 price, uint8 decimals) = _getEthPriceUsd();
        return (weiAmount * price) / (10 ** decimals);
    }

    /// @dev USDC (1e6) to a comparable 1e18 USD value.
    function _usdcToUsd18(uint256 usdcAmount) internal pure returns (uint256) {
        return usdcAmount * 1e12;
    }

    function _requireValidLoan(uint256 loanId) internal view returns (Loan storage loan) {
        if (loanId >= loans.length) revert InvalidLoanId();
        loan = loans[loanId];
    }

    // --- core ---

    /// @notice Deposit ETH as collateral and borrow `usdcAmount` against it
    /// in the same transaction. Same-chain only — a borrower who wants the
    /// USDC on a different chain uses Circle Gateway afterward (this
    /// contract has no cross-chain concept at all).
    /// @dev `paused` only blocks new loans here — deliberately not checked in
    /// repay() or liquidate(). An emergency pause should never trap an
    /// existing borrower's collateral or block a protective liquidation.
    function openLoan(uint256 usdcAmount) external payable returns (uint256 loanId) {
        if (paused) revert IsPaused();
        if (msg.value == 0) revert ZeroAmount();
        if (usdcAmount == 0) revert ZeroAmount();
        if (usdc.balanceOf(address(this)) < usdcAmount) revert InsufficientLiquidity();

        uint256 collateralValueUsd18 = _ethValueUsd18(msg.value);
        uint256 loanValueUsd18 = _usdcToUsd18(usdcAmount);
        if (loanValueUsd18 * BPS_DENOMINATOR > collateralValueUsd18 * maxLtvBps) revert ExceedsMaxLtv();

        loanId = loans.length;
        loans.push(Loan({borrower: msg.sender, collateralWei: msg.value, principalUsdc: usdcAmount, active: true}));

        bool ok = usdc.transfer(msg.sender, usdcAmount);
        if (!ok) revert TransferFailed();

        emit LoanOpened(loanId, msg.sender, msg.value, usdcAmount);
    }

    /// @notice Repay the exact borrowed USDC amount (no interest) and get
    /// the ETH collateral back.
    function repay(uint256 loanId) external {
        Loan storage loan = _requireValidLoan(loanId);
        if (!loan.active) revert LoanNotActive();
        if (loan.borrower != msg.sender) revert NotBorrower();

        loan.active = false;
        uint256 collateralWei = loan.collateralWei;

        bool ok = usdc.transferFrom(msg.sender, address(this), loan.principalUsdc);
        if (!ok) revert TransferFailed();

        (bool sent,) = msg.sender.call{value: collateralWei}("");
        if (!sent) revert TransferFailed();

        emit LoanRepaid(loanId, msg.sender);
    }

    /// @notice Health factor in 1e18 fixed point: >= 1e18 is safe, < 1e18 is
    /// liquidatable. type(uint256).max for inactive/repaid loans.
    function getHealthFactor(uint256 loanId) public view returns (uint256) {
        Loan storage loan = _requireValidLoan(loanId);
        if (!loan.active || loan.principalUsdc == 0) return type(uint256).max;
        uint256 collateralValueUsd18 = _ethValueUsd18(loan.collateralWei);
        uint256 debtValueUsd18 = _usdcToUsd18(loan.principalUsdc);
        return (collateralValueUsd18 * liquidationThresholdBps * 1e18) / (BPS_DENOMINATOR * debtValueUsd18);
    }

    /// @notice Permissionless liquidation of an underwater loan. The caller
    /// repays the USDC debt and receives ETH collateral worth debt value
    /// plus `liquidationBonusBps` as their incentive — capped at the loan's
    /// actual collateral. Any leftover collateral (there usually is some,
    /// since liquidation triggers below 100% of collateral value) returns
    /// to the original borrower, not the liquidator or the protocol.
    function liquidate(uint256 loanId) external {
        Loan storage loan = _requireValidLoan(loanId);
        if (!loan.active) revert LoanNotActive();
        if (getHealthFactor(loanId) >= 1e18) revert LoanHealthy();

        loan.active = false;
        uint256 principalUsdc = loan.principalUsdc;
        uint256 collateralWei = loan.collateralWei;
        address borrower = loan.borrower;

        bool ok = usdc.transferFrom(msg.sender, address(this), principalUsdc);
        if (!ok) revert TransferFailed();

        uint256 debtValueUsd18 = _usdcToUsd18(principalUsdc);
        uint256 seizeValueUsd18 = (debtValueUsd18 * (BPS_DENOMINATOR + liquidationBonusBps)) / BPS_DENOMINATOR;
        (uint256 price, uint8 decimals) = _getEthPriceUsd();
        uint256 seizeWei = (seizeValueUsd18 * (10 ** decimals)) / price;
        if (seizeWei > collateralWei) seizeWei = collateralWei;

        (bool sentLiquidator,) = msg.sender.call{value: seizeWei}("");
        if (!sentLiquidator) revert TransferFailed();

        uint256 leftoverWei = collateralWei - seizeWei;
        if (leftoverWei > 0) {
            (bool sentBorrower,) = borrower.call{value: leftoverWei}("");
            if (!sentBorrower) revert TransferFailed();
        }

        emit LoanLiquidated(loanId, msg.sender, seizeWei, principalUsdc);
    }

    // --- views ---

    function getLoan(uint256 loanId) external view returns (address borrower, uint256 collateralWei, uint256 principalUsdc, bool active) {
        Loan storage loan = _requireValidLoan(loanId);
        return (loan.borrower, loan.collateralWei, loan.principalUsdc, loan.active);
    }

    function loanCount() external view returns (uint256) {
        return loans.length;
    }

    /// @notice Maximum USDC borrowable against `collateralWei` ETH at the
    /// configured max LTV — for frontend display before the user commits.
    function getMaxBorrowable(uint256 collateralWei) external view returns (uint256) {
        uint256 collateralValueUsd18 = _ethValueUsd18(collateralWei);
        uint256 maxLoanUsd18 = (collateralValueUsd18 * maxLtvBps) / BPS_DENOMINATOR;
        return maxLoanUsd18 / 1e12; // back to USDC's 6 decimals
    }
}
