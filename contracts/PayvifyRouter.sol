// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title PayvifyRouter
 * @notice Non-custodial atomic payment splitter for Payvify.io merchants.
 * @dev Routes ERC-20 stablecoin payments (USDC/USDT) directly from payer to merchant
 *      and platform treasury in a single atomic transaction. Never holds merchant funds.
 */
contract PayvifyRouter is ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;

    /// @notice Basis points denominator (10,000 = 100.00%)
    uint256 public constant BPS_DENOMINATOR = 10000;

    /// @notice Hardcoded 5.00% maximum fee cap providing cryptographic protection to merchants
    uint256 public constant MAX_FEE_BPS = 500;

    /// @notice Active platform fee in basis points (50 = 0.50% default)
    uint256 public feeBps = 50;

    /// @notice Platform treasury wallet receiving the fee split
    address public treasuryWallet;

    /// @notice Approved ERC-20 stablecoin contracts (USDC, USDT)
    mapping(address => bool) public whitelistedTokens;

    /// @notice Replay protection tracking settled invoice identifiers
    mapping(bytes32 => bool) public processedInvoices;

    error InvalidTreasuryAddress();
    error InvalidMerchantAddress();
    error InvalidTokenAddress();
    error TokenNotWhitelisted(address token);
    error InvalidPaymentAmount();
    error InvoiceAlreadyProcessed(bytes32 invoiceId);
    error FeeExceedsMaximumCap(uint256 requestedBps, uint256 maxBps);

    event PaymentRouted(
        bytes32 indexed invoiceId,
        address indexed merchant,
        address indexed payer,
        address token,
        uint256 totalAmount,
        uint256 merchantAmount,
        uint256 feeAmount
    );

    event FeeUpdated(uint256 previousFeeBps, uint256 newFeeBps);
    event TreasuryUpdated(address indexed previousTreasury, address indexed newTreasury);
    event TokenWhitelistUpdated(address indexed token, bool allowed);

    /**
     * @param _initialTreasury Address receiving platform fees on this network
     * @param _initialTokens Initial list of whitelisted ERC-20 token addresses
     */
    constructor(
        address _initialTreasury,
        address[] memory _initialTokens
    ) Ownable(msg.sender) {
        if (_initialTreasury == address(0)) revert InvalidTreasuryAddress();
        treasuryWallet = _initialTreasury;

        uint256 length = _initialTokens.length;
        for (uint256 i = 0; i < length; ) {
            address token = _initialTokens[i];
            if (token == address(0)) revert InvalidTokenAddress();
            whitelistedTokens[token] = true;
            emit TokenWhitelistUpdated(token, true);
            unchecked {
                ++i;
            }
        }
    }

    /**
     * @notice Settles an invoice atomically by splitting ERC-20 tokens between merchant and treasury.
     * @dev Requires caller (`msg.sender`) to have approved `totalAmount` on `token` to this router.
     * @param invoiceId Unique 32-byte deterministic hash of the Payvify invoice ID
     * @param merchant Destination payout wallet belonging to the merchant
     * @param token Whitelisted ERC-20 contract address (USDC or USDT)
     * @param totalAmount Exact gross token amount in token smallest units (e.g., 6 decimals for USDC)
     */
    function processPayment(
        bytes32 invoiceId,
        address merchant,
        address token,
        uint256 totalAmount
    ) external nonReentrant {
        if (!whitelistedTokens[token]) revert TokenNotWhitelisted(token);
        if (merchant == address(0)) revert InvalidMerchantAddress();
        if (totalAmount == 0) revert InvalidPaymentAmount();
        if (processedInvoices[invoiceId]) revert InvoiceAlreadyProcessed(invoiceId);

        processedInvoices[invoiceId] = true;

        uint256 feeAmount = (totalAmount * feeBps) / BPS_DENOMINATOR;
        uint256 merchantAmount = totalAmount - feeAmount;

        IERC20 paymentToken = IERC20(token);

        if (merchantAmount > 0) {
            paymentToken.safeTransferFrom(msg.sender, merchant, merchantAmount);
        }

        if (feeAmount > 0) {
            paymentToken.safeTransferFrom(msg.sender, treasuryWallet, feeAmount);
        }

        emit PaymentRouted(
            invoiceId,
            merchant,
            msg.sender,
            token,
            totalAmount,
            merchantAmount,
            feeAmount
        );
    }

    /**
     * @notice Preview exact merchant net payout and platform fee for a given gross token amount.
     * @param totalAmount Gross token amount in token smallest units
     * @return merchantAmount Net amount routed directly to merchant
     * @return feeAmount Fee amount routed directly to treasuryWallet
     */
    function quoteSplit(
        uint256 totalAmount
    ) external view returns (uint256 merchantAmount, uint256 feeAmount) {
        feeAmount = (totalAmount * feeBps) / BPS_DENOMINATOR;
        merchantAmount = totalAmount - feeAmount;
    }

    /**
     * @notice Updates the platform fee in basis points. Capped permanently at MAX_FEE_BPS (5.00%).
     * @param _newFeeBps New fee in basis points (e.g., 50 = 0.50%, 0 = 0.00% promo)
     */
    function setFeeBps(uint256 _newFeeBps) external onlyOwner {
        if (_newFeeBps > MAX_FEE_BPS) {
            revert FeeExceedsMaximumCap(_newFeeBps, MAX_FEE_BPS);
        }
        uint256 previous = feeBps;
        feeBps = _newFeeBps;
        emit FeeUpdated(previous, _newFeeBps);
    }

    /**
     * @notice Updates the platform treasury wallet address.
     * @param _newTreasury Non-zero EVM wallet address
     */
    function setTreasuryWallet(address _newTreasury) external onlyOwner {
        if (_newTreasury == address(0)) revert InvalidTreasuryAddress();
        address previous = treasuryWallet;
        treasuryWallet = _newTreasury;
        emit TreasuryUpdated(previous, _newTreasury);
    }

    /**
     * @notice Adds or removes an ERC-20 token contract from the router whitelist.
     * @param _token ERC-20 contract address
     * @param _allowed True to allow payments in this token, false to disable
     */
    function setTokenWhitelist(address _token, bool _allowed) external onlyOwner {
        if (_token == address(0)) revert InvalidTokenAddress();
        whitelistedTokens[_token] = _allowed;
        emit TokenWhitelistUpdated(_token, _allowed);
    }
}
