import assert from "node:assert/strict";
import { ethers } from "hardhat";

const USDC = (n: number | string) => ethers.parseUnits(String(n), 6);
const invoiceIdOf = (id: string) => ethers.keccak256(ethers.toUtf8Bytes(id));

async function expectRevert(tx: Promise<unknown>, errorName: string) {
  try {
    await tx;
  } catch (err) {
    const message = (err as Error).message;
    assert.ok(
      message.includes(errorName),
      `expected revert with ${errorName}, got: ${message.slice(0, 200)}`
    );
    return;
  }
  assert.fail(`expected revert with ${errorName}, but the call succeeded`);
}

async function deployFixture() {
  const [owner, treasury, merchant, payer, attacker, other] = await ethers.getSigners();

  const Token = await ethers.getContractFactory("MockERC20");
  const usdc = await Token.deploy("USD Coin", "USDC", 6);
  const stray = await Token.deploy("Other Token", "OTHER", 18);

  const Router = await ethers.getContractFactory("PayvifyRouter");
  const router = await Router.deploy(treasury.address, [await usdc.getAddress()]);

  await usdc.mint(payer.address, USDC(10_000));
  await usdc.mint(attacker.address, USDC(10_000));
  await usdc.connect(payer).approve(await router.getAddress(), ethers.MaxUint256);
  await usdc.connect(attacker).approve(await router.getAddress(), ethers.MaxUint256);

  return { owner, treasury, merchant, payer, attacker, other, usdc, stray, router };
}

describe("PayvifyRouter v2", function () {
  describe("deployment", function () {
    it("starts with the default fee, the given treasury and whitelist", async function () {
      const { router, treasury, usdc, owner } = await deployFixture();
      assert.equal(await router.VERSION(), "2");
      assert.equal(await router.feeBps(), 50n);
      assert.equal(await router.MAX_FEE_BPS(), 500n);
      assert.equal(await router.treasuryWallet(), treasury.address);
      assert.equal(await router.owner(), owner.address);
      assert.equal(await router.whitelistedTokens(await usdc.getAddress()), true);
    });

    it("rejects a zero treasury or a zero token", async function () {
      const { usdc } = await deployFixture();
      const Router = await ethers.getContractFactory("PayvifyRouter");
      await expectRevert(Router.deploy(ethers.ZeroAddress, [await usdc.getAddress()]), "InvalidTreasuryAddress");
      const [, treasury] = await ethers.getSigners();
      await expectRevert(Router.deploy(treasury.address, [ethers.ZeroAddress]), "InvalidTokenAddress");
    });
  });

  describe("processPayment", function () {
    it("splits a payment between merchant and treasury and holds nothing", async function () {
      const { router, usdc, merchant, treasury, payer } = await deployFixture();
      const id = invoiceIdOf("inv_1");
      const total = USDC(100);

      const tx = await router.connect(payer).processPayment(id, merchant.address, await usdc.getAddress(), total);
      const receipt = await tx.wait();

      assert.equal(await usdc.balanceOf(merchant.address), USDC("99.5"));
      assert.equal(await usdc.balanceOf(treasury.address), USDC("0.5"));
      assert.equal(await usdc.balanceOf(payer.address), USDC(9_900));
      assert.equal(await usdc.balanceOf(await router.getAddress()), 0n);

      const routed = receipt!.logs
        .map((log) => {
          try {
            return router.interface.parseLog(log);
          } catch {
            return null;
          }
        })
        .find((parsed) => parsed?.name === "PaymentRouted");
      assert.ok(routed, "PaymentRouted emitted");
      assert.equal(routed!.args.invoiceId, id);
      assert.equal(routed!.args.merchant, merchant.address);
      assert.equal(routed!.args.payer, payer.address);
      assert.equal(routed!.args.token, await usdc.getAddress());
      assert.equal(routed!.args.totalAmount, total);
      assert.equal(routed!.args.merchantAmount, USDC("99.5"));
      assert.equal(routed!.args.feeAmount, USDC("0.5"));
    });

    it("keeps the event signature of v1, so existing verifiers keep working", async function () {
      const { router } = await deployFixture();
      assert.equal(
        router.interface.getEvent("PaymentRouted")!.topicHash,
        ethers.id("PaymentRouted(bytes32,address,address,address,uint256,uint256,uint256)")
      );
      assert.equal(
        router.interface.getFunction("processPayment")!.selector,
        ethers.id("processPayment(bytes32,address,address,uint256)").slice(0, 10)
      );
    });

    it("rounds the fee down, so merchant plus fee always equals the total", async function () {
      const { router, usdc, merchant, treasury, payer } = await deployFixture();
      // 0.000199 USDC at 0.5% = 0.000000995 -> fee 0, merchant gets everything
      await router.connect(payer).processPayment(invoiceIdOf("dust"), merchant.address, await usdc.getAddress(), 199n);
      assert.equal(await usdc.balanceOf(merchant.address), 199n);
      assert.equal(await usdc.balanceOf(treasury.address), 0n);

      const [merchantAmount, feeAmount] = await router.quoteSplit(USDC("33.333333"));
      assert.equal(merchantAmount + feeAmount, USDC("33.333333"));
    });

    it("refuses to route the same payment twice", async function () {
      const { router, usdc, merchant, payer } = await deployFixture();
      const args = [invoiceIdOf("inv_2"), merchant.address, await usdc.getAddress(), USDC(25)] as const;
      await router.connect(payer).processPayment(...args);
      assert.equal(await router.isPaymentProcessed(...args), true);
      await expectRevert(router.connect(payer).processPayment(...args), "PaymentAlreadyProcessed");
      assert.equal(await usdc.balanceOf(payer.address), USDC(9_975), "payer charged once only");
    });

    it("cannot be blocked by someone else calling with the same invoice id and different terms", async function () {
      const { router, usdc, merchant, payer, attacker } = await deployFixture();
      const id = invoiceIdOf("inv_victim");
      const token = await usdc.getAddress();

      // The v1 griefing calls: victim's invoice id, attacker as merchant, dust amount;
      // then the right merchant with a wrong amount.
      await router.connect(attacker).processPayment(id, attacker.address, token, 1n);
      await router.connect(attacker).processPayment(id, merchant.address, token, 1n);

      // The real payment still goes through.
      await router.connect(payer).processPayment(id, merchant.address, token, USDC(100));
      assert.equal(await usdc.balanceOf(merchant.address), USDC("99.5") + 1n);
      assert.equal(await router.isPaymentProcessed(id, merchant.address, token, USDC(100)), true);
    });

    it("treats the exact terms paid by anyone as the payment itself", async function () {
      const { router, usdc, merchant, payer, attacker } = await deployFixture();
      const args = [invoiceIdOf("inv_3"), merchant.address, await usdc.getAddress(), USDC(40)] as const;
      // A third party paying the invoice in full is simply a payment to the merchant.
      await router.connect(attacker).processPayment(...args);
      assert.equal(await usdc.balanceOf(merchant.address), USDC("39.8"));
      await expectRevert(router.connect(payer).processPayment(...args), "PaymentAlreadyProcessed");
    });

    it("rejects a token that is not whitelisted, a zero or self merchant, and a zero amount", async function () {
      const { router, usdc, stray, merchant, payer } = await deployFixture();
      const id = invoiceIdOf("inv_4");
      const token = await usdc.getAddress();
      await expectRevert(router.connect(payer).processPayment(id, merchant.address, await stray.getAddress(), 1n), "TokenNotWhitelisted");
      await expectRevert(router.connect(payer).processPayment(id, ethers.ZeroAddress, token, 1n), "InvalidMerchantAddress");
      await expectRevert(router.connect(payer).processPayment(id, await router.getAddress(), token, 1n), "InvalidMerchantAddress");
      await expectRevert(router.connect(payer).processPayment(id, merchant.address, token, 0n), "InvalidPaymentAmount");
    });

    it("reverts as a whole when the payer has not approved enough, leaving the payment payable", async function () {
      const { router, usdc, merchant, other } = await deployFixture();
      const args = [invoiceIdOf("inv_5"), merchant.address, await usdc.getAddress(), USDC(10)] as const;
      await usdc.mint(other.address, USDC(10));
      let reverted = false;
      try {
        await router.connect(other).processPayment(...args);
      } catch {
        reverted = true;
      }
      assert.equal(reverted, true);
      assert.equal(await router.isPaymentProcessed(...args), false);
      assert.equal(await usdc.balanceOf(merchant.address), 0n);

      await usdc.connect(other).approve(await router.getAddress(), USDC(10));
      await router.connect(other).processPayment(...args);
      assert.equal(await usdc.balanceOf(merchant.address), USDC("9.95"));
    });
  });

  describe("owner controls", function () {
    it("lets the owner change the fee up to the cap, and nobody else", async function () {
      const { router, usdc, merchant, treasury, payer, attacker } = await deployFixture();
      await expectRevert(router.connect(attacker).setFeeBps(100), "OwnableUnauthorizedAccount");
      await expectRevert(router.setFeeBps(501), "FeeExceedsMaximumCap");

      await router.setFeeBps(500);
      await router.connect(payer).processPayment(invoiceIdOf("fee5"), merchant.address, await usdc.getAddress(), USDC(100));
      assert.equal(await usdc.balanceOf(treasury.address), USDC(5));

      await router.setFeeBps(0);
      await router.connect(payer).processPayment(invoiceIdOf("fee0"), merchant.address, await usdc.getAddress(), USDC(100));
      assert.equal(await usdc.balanceOf(treasury.address), USDC(5), "no fee at 0 bps");
      assert.equal(await usdc.balanceOf(merchant.address), USDC(195));
    });

    it("lets only the owner change the treasury and the whitelist", async function () {
      const { router, usdc, stray, attacker, other, merchant, payer } = await deployFixture();
      await expectRevert(router.connect(attacker).setTreasuryWallet(attacker.address), "OwnableUnauthorizedAccount");
      await expectRevert(router.setTreasuryWallet(ethers.ZeroAddress), "InvalidTreasuryAddress");
      await expectRevert(router.connect(attacker).setTokenWhitelist(await stray.getAddress(), true), "OwnableUnauthorizedAccount");

      await router.setTreasuryWallet(other.address);
      await router.connect(payer).processPayment(invoiceIdOf("t"), merchant.address, await usdc.getAddress(), USDC(100));
      assert.equal(await usdc.balanceOf(other.address), USDC("0.5"));

      await router.setTokenWhitelist(await usdc.getAddress(), false);
      await expectRevert(
        router.connect(payer).processPayment(invoiceIdOf("t2"), merchant.address, await usdc.getAddress(), USDC(1)),
        "TokenNotWhitelisted"
      );
    });

    it("transfers ownership in two steps", async function () {
      const { router, owner, other, attacker } = await deployFixture();
      await router.transferOwnership(other.address);
      assert.equal(await router.owner(), owner.address, "unchanged until accepted");
      assert.equal(await router.pendingOwner(), other.address);
      await expectRevert(router.connect(attacker).acceptOwnership(), "OwnableUnauthorizedAccount");
      await router.connect(other).acceptOwnership();
      assert.equal(await router.owner(), other.address);
      await expectRevert(router.setFeeBps(10), "OwnableUnauthorizedAccount");
    });
  });

  describe("rescueTokens", function () {
    it("returns tokens sent to the router by mistake", async function () {
      const { router, usdc, stray, payer, owner } = await deployFixture();
      const routerAddress = await router.getAddress();

      // The mistake the old QR code caused: a plain transfer to the router.
      await usdc.connect(payer).transfer(routerAddress, USDC(50));
      await stray.mint(routerAddress, 7n);
      assert.equal(await usdc.balanceOf(routerAddress), USDC(50));

      await router.connect(owner).rescueTokens(await usdc.getAddress(), payer.address, USDC(50));
      await router.connect(owner).rescueTokens(await stray.getAddress(), payer.address, 7n);
      assert.equal(await usdc.balanceOf(routerAddress), 0n);
      assert.equal(await usdc.balanceOf(payer.address), USDC(10_000));
      assert.equal(await stray.balanceOf(payer.address), 7n);
    });

    it("is restricted to the owner and to valid recipients", async function () {
      const { router, usdc, payer, attacker } = await deployFixture();
      const routerAddress = await router.getAddress();
      await usdc.connect(payer).transfer(routerAddress, USDC(5));
      await expectRevert(router.connect(attacker).rescueTokens(await usdc.getAddress(), attacker.address, USDC(5)), "OwnableUnauthorizedAccount");
      await expectRevert(router.rescueTokens(await usdc.getAddress(), ethers.ZeroAddress, USDC(5)), "InvalidRecipientAddress");
      await expectRevert(router.rescueTokens(await usdc.getAddress(), routerAddress, USDC(5)), "InvalidRecipientAddress");
      await expectRevert(router.rescueTokens(ethers.ZeroAddress, payer.address, USDC(5)), "InvalidTokenAddress");
    });

    it("cannot touch a payer's approved funds: only the router's own balance moves", async function () {
      const { router, usdc, payer, owner } = await deployFixture();
      // The payer has an unlimited approval on the router, and the router holds nothing.
      let reverted = false;
      try {
        await router.connect(owner).rescueTokens(await usdc.getAddress(), owner.address, USDC(1));
      } catch {
        reverted = true;
      }
      assert.equal(reverted, true, "nothing to rescue");
      assert.equal(await usdc.balanceOf(payer.address), USDC(10_000));
    });
  });
});
