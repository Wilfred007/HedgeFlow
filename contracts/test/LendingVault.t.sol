// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {LendingVault} from "../src/LendingVault.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {MockPriceFeed} from "./mocks/MockPriceFeed.sol";

contract LendingVaultTest is Test {
    LendingVault vault;
    MockERC20 usdc;
    MockPriceFeed priceFeed;

    address controller = makeAddr("controller");
    address borrower = makeAddr("borrower");
    address liquidator = makeAddr("liquidator");

    uint256 constant MAX_LTV_BPS = 5000; // 50%
    uint256 constant LIQUIDATION_THRESHOLD_BPS = 6500; // 65%
    uint256 constant LIQUIDATION_BONUS_BPS = 800; // 8%
    uint256 constant STALENESS_THRESHOLD = 1 hours;
    int256 constant INITIAL_PRICE = 2000e8; // $2000/ETH, 8 decimals

    function setUp() public {
        usdc = new MockERC20();
        priceFeed = new MockPriceFeed(8, INITIAL_PRICE);
        vault = new LendingVault(
            address(usdc), address(priceFeed), controller, MAX_LTV_BPS, LIQUIDATION_THRESHOLD_BPS, LIQUIDATION_BONUS_BPS, STALENESS_THRESHOLD
        );

        usdc.mint(controller, 1_000_000e6);
        vm.startPrank(controller);
        usdc.approve(address(vault), 1_000_000e6);
        vault.depositLiquidity(1_000_000e6);
        vm.stopPrank();

        vm.deal(borrower, 10 ether);
        usdc.mint(liquidator, 1_000_000e6);
        vm.prank(liquidator);
        usdc.approve(address(vault), type(uint256).max);
    }

    function _openStandardLoan() internal returns (uint256 loanId) {
        // 1 ETH collateral at $2000 => max borrowable at 50% LTV = 1000 USDC.
        vm.prank(borrower);
        loanId = vault.openLoan{value: 1 ether}(1000e6);
    }

    // --- constructor ---

    function test_constructor_rejectsZeroAddresses() public {
        vm.expectRevert(LendingVault.ZeroAddress.selector);
        new LendingVault(address(0), address(priceFeed), controller, MAX_LTV_BPS, LIQUIDATION_THRESHOLD_BPS, LIQUIDATION_BONUS_BPS, STALENESS_THRESHOLD);
    }

    function test_constructor_rejectsInvalidRiskParams() public {
        // maxLtv >= liquidationThreshold must revert.
        vm.expectRevert(LendingVault.ExceedsMaxLtv.selector);
        new LendingVault(address(usdc), address(priceFeed), controller, 7000, 6500, LIQUIDATION_BONUS_BPS, STALENESS_THRESHOLD);
    }

    // --- openLoan ---

    function test_openLoan_atExactMaxLtv_succeeds() public {
        uint256 loanId = _openStandardLoan();
        (address b, uint256 collateral, uint256 principal, bool active) = vault.getLoan(loanId);
        assertEq(b, borrower);
        assertEq(collateral, 1 ether);
        assertEq(principal, 1000e6);
        assertTrue(active);
        assertEq(usdc.balanceOf(borrower), 1000e6);
    }

    function test_openLoan_overMaxLtv_reverts() public {
        vm.prank(borrower);
        vm.expectRevert(LendingVault.ExceedsMaxLtv.selector);
        vault.openLoan{value: 1 ether}(1001e6);
    }

    function test_openLoan_revertsForZeroCollateral() public {
        vm.prank(borrower);
        vm.expectRevert(LendingVault.ZeroAmount.selector);
        vault.openLoan{value: 0}(100e6);
    }

    function test_openLoan_revertsForZeroAmount() public {
        vm.prank(borrower);
        vm.expectRevert(LendingVault.ZeroAmount.selector);
        vault.openLoan{value: 1 ether}(0);
    }

    function test_openLoan_revertsWhenPaused() public {
        vm.prank(controller);
        vault.setPaused(true);
        vm.prank(borrower);
        vm.expectRevert(LendingVault.IsPaused.selector);
        vault.openLoan{value: 1 ether}(100e6);
    }

    function test_openLoan_revertsOnInsufficientLiquidity() public {
        // Fresh vault seeded with only 100 USDC — well within LTV, but pool can't cover it.
        LendingVault thin = new LendingVault(
            address(usdc), address(priceFeed), controller, MAX_LTV_BPS, LIQUIDATION_THRESHOLD_BPS, LIQUIDATION_BONUS_BPS, STALENESS_THRESHOLD
        );
        usdc.mint(controller, 100e6); // setUp() already spent controller's initial mint on the main vault
        vm.startPrank(controller);
        usdc.approve(address(thin), 100e6);
        thin.depositLiquidity(100e6);
        vm.stopPrank();

        vm.deal(borrower, 1 ether);
        vm.prank(borrower);
        vm.expectRevert(LendingVault.InsufficientLiquidity.selector);
        thin.openLoan{value: 1 ether}(500e6); // 500 < max LTV (1000), but pool only has 100
    }

    function test_openLoan_revertsOnStalePrice() public {
        vm.warp(block.timestamp + STALENESS_THRESHOLD + 1 days); // ensure the subtraction below can't underflow
        priceFeed.setStalePrice(INITIAL_PRICE, block.timestamp - STALENESS_THRESHOLD - 1);
        vm.prank(borrower);
        vm.expectRevert(LendingVault.StalePrice.selector);
        vault.openLoan{value: 1 ether}(100e6);
    }

    // --- repay ---

    function test_repay_releasesCollateralAndPullsUsdc() public {
        uint256 loanId = _openStandardLoan();

        vm.startPrank(borrower);
        usdc.approve(address(vault), 1000e6);
        uint256 balBefore = borrower.balance;
        vault.repay(loanId);
        vm.stopPrank();

        assertEq(borrower.balance, balBefore + 1 ether);
        (,,, bool active) = vault.getLoan(loanId);
        assertFalse(active);
        assertEq(vault.getHealthFactor(loanId), type(uint256).max);
    }

    function test_repay_revertsForNonBorrower() public {
        uint256 loanId = _openStandardLoan();
        vm.prank(liquidator);
        vm.expectRevert(LendingVault.NotBorrower.selector);
        vault.repay(loanId);
    }

    function test_repay_revertsForAlreadyRepaidLoan() public {
        uint256 loanId = _openStandardLoan();
        vm.startPrank(borrower);
        usdc.approve(address(vault), 2000e6);
        vault.repay(loanId);
        vm.expectRevert(LendingVault.LoanNotActive.selector);
        vault.repay(loanId);
        vm.stopPrank();
    }

    // --- health factor / liquidation ---

    function test_getHealthFactor_safeLoanAboveOne() public {
        uint256 loanId = _openStandardLoan();
        // 50% LTV against a 65% liquidation threshold => healthy.
        assertGt(vault.getHealthFactor(loanId), 1e18);
    }

    function test_liquidate_revertsWhileHealthy() public {
        uint256 loanId = _openStandardLoan();
        vm.prank(liquidator);
        vm.expectRevert(LendingVault.LoanHealthy.selector);
        vault.liquidate(loanId);
    }

    function test_liquidate_succeedsWhenUnderwater_withLeftoverToBorrower() public {
        uint256 loanId = _openStandardLoan(); // 1 ETH collateral, 1000 USDC debt, opened at $2000/ETH

        priceFeed.setPrice(1500e8); // ETH drops to $1500 => health factor now < 1e18
        assertLt(vault.getHealthFactor(loanId), 1e18);

        uint256 liquidatorEthBefore = liquidator.balance;
        uint256 borrowerEthBefore = borrower.balance;
        uint256 liquidatorUsdcBefore = usdc.balanceOf(liquidator);

        vm.prank(liquidator);
        vault.liquidate(loanId);

        // seizeValueUsd18 = 1000e18 * 10800/10000 = 1080e18
        // seizeWei = 1080e18 * 1e8 / 150000000000 = 0.72 ether
        uint256 expectedSeizeWei = 0.72 ether;
        uint256 expectedLeftoverWei = 1 ether - expectedSeizeWei;

        assertEq(liquidator.balance, liquidatorEthBefore + expectedSeizeWei);
        assertEq(borrower.balance, borrowerEthBefore + expectedLeftoverWei);
        assertEq(usdc.balanceOf(liquidator), liquidatorUsdcBefore - 1000e6);

        (,,, bool active) = vault.getLoan(loanId);
        assertFalse(active);
    }

    function test_liquidate_capsSeizureAtCollateral_onSevereCrash() public {
        uint256 loanId = _openStandardLoan(); // 1 ETH collateral, 1000 USDC debt

        priceFeed.setPrice(500e8); // severe crash — computed seizure would exceed actual collateral

        uint256 liquidatorEthBefore = liquidator.balance;
        uint256 borrowerEthBefore = borrower.balance;

        vm.prank(liquidator);
        vault.liquidate(loanId);

        // Capped at the full 1 ETH collateral; borrower gets nothing back.
        assertEq(liquidator.balance, liquidatorEthBefore + 1 ether);
        assertEq(borrower.balance, borrowerEthBefore);
    }

    function test_liquidate_revertsForInactiveLoan() public {
        uint256 loanId = _openStandardLoan();
        vm.startPrank(borrower);
        usdc.approve(address(vault), 1000e6);
        vault.repay(loanId);
        vm.stopPrank();

        vm.prank(liquidator);
        vm.expectRevert(LendingVault.LoanNotActive.selector);
        vault.liquidate(loanId);
    }

    // --- misc ---

    function test_invalidLoanId_reverts() public {
        vm.expectRevert(LendingVault.InvalidLoanId.selector);
        vault.getLoan(999);
    }

    function test_getMaxBorrowable_matchesOpenLoanBoundary() public view {
        uint256 max = vault.getMaxBorrowable(1 ether);
        assertEq(max, 1000e6);
    }

    function test_liquidity_depositAndWithdraw_onlyController() public {
        vm.prank(borrower);
        vm.expectRevert(LendingVault.NotController.selector);
        vault.withdrawLiquidity(borrower, 1e6);
    }

    function test_setController_rotates() public {
        vm.prank(controller);
        vault.setController(liquidator);
        assertEq(vault.controller(), liquidator);
    }
}
