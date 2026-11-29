import { test } from "node:test";
import assert from "node:assert/strict";
import {
  encodeAbiParameters,
  encodeEventTopics,
  getAddress,
  keccak256,
  parseAbiItem,
  toHex,
} from "viem";
import {
  ERC20_TRANSFER_EVENT,
  PAYMENT_ROUTED_EVENT,
  findDirectTransferLog,
  findRouterPaymentLog,
  isMinedAtOrAfterInvoiceCreation,
  type RawEvmLog,
} from "../src/lib/evm-payment-logs";

const ROUTER = "0x1111111111111111111111111111111111111111";
const OTHER_CONTRACT = "0x2222222222222222222222222222222222222222";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const OTHER_TOKEN = "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2";
const MERCHANT = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ATTACKER = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const PAYER = "0xcccccccccccccccccccccccccccccccccccccccc";

const INVOICE_ID = keccak256(toHex("inv_0123456789abcdef0123"));
const OTHER_INVOICE_ID = keccak256(toHex("inv_ffffffffffffffffffff"));
const AMOUNT = 25_000_000n; // 25.00 USDC

const APPROVAL_EVENT = parseAbiItem(
  "event Approval(address indexed owner, address indexed spender, uint256 value)"
);

function routedLog(opts: {
  emitter?: string;
  invoiceId?: `0x${string}`;
  merchant?: string;
  payer?: string;
  token?: string;
  total?: bigint;
}): RawEvmLog {
  const total = opts.total ?? AMOUNT;
  const fee = (total * 50n) / 10000n;
  return {
    address: opts.emitter ?? ROUTER,
    topics: encodeEventTopics({
      abi: [PAYMENT_ROUTED_EVENT],
      eventName: "PaymentRouted",
      args: {
        invoiceId: opts.invoiceId ?? INVOICE_ID,
        merchant: (opts.merchant ?? MERCHANT) as `0x${string}`,
        payer: (opts.payer ?? PAYER) as `0x${string}`,
      },
    }) as string[],
    data: encodeAbiParameters(
      [
        { type: "address" },
        { type: "uint256" },
        { type: "uint256" },
        { type: "uint256" },
      ],
      [(opts.token ?? USDC) as `0x${string}`, total, total - fee, fee]
    ),
  };
}

function transferLog(opts: {
  emitter?: string;
  from?: string;
  to?: string;
  value?: bigint;
}): RawEvmLog {
  return {
    address: opts.emitter ?? USDC,
    topics: encodeEventTopics({
      abi: [ERC20_TRANSFER_EVENT],
      eventName: "Transfer",
      args: {
        from: (opts.from ?? PAYER) as `0x${string}`,
        to: (opts.to ?? MERCHANT) as `0x${string}`,
      },
    }) as string[],
    data: encodeAbiParameters([{ type: "uint256" }], [opts.value ?? AMOUNT]),
  };
}

function approvalLog(opts: { spender: string; value: bigint }): RawEvmLog {
  return {
    address: USDC,
    topics: encodeEventTopics({
      abi: [APPROVAL_EVENT],
      eventName: "Approval",
      args: {
        owner: ATTACKER as `0x${string}`,
        spender: opts.spender as `0x${string}`,
      },
    }) as string[],
    data: encodeAbiParameters([{ type: "uint256" }], [opts.value]),
  };
}

const routerExpectation = {
  routerAddress: ROUTER,
  invoiceBytes32: INVOICE_ID,
  merchantWallet: MERCHANT,
  tokenAddress: USDC,
  minTotalUnits: AMOUNT,
};

const directExpectation = {
  tokenAddress: USDC,
  merchantWallet: MERCHANT,
  exactUnits: AMOUNT,
};

test("router: a genuine payment to the merchant for the full amount matches", () => {
  const match = findRouterPaymentLog([routedLog({})], routerExpectation);
  assert.ok(match);
  assert.equal(match.payer.toLowerCase(), PAYER.toLowerCase());
  assert.equal(match.totalAmount, AMOUNT);
});

test("router: address casing of stored values does not matter", () => {
  const match = findRouterPaymentLog([routedLog({})], {
    ...routerExpectation,
    routerAddress: ROUTER.toUpperCase().replace("0X", "0x"),
    merchantWallet: getAddress(MERCHANT),
    tokenAddress: USDC.toLowerCase(),
  });
  assert.ok(match);
  assert.ok(
    findDirectTransferLog([transferLog({})], {
      ...directExpectation,
      tokenAddress: USDC.toLowerCase(),
      merchantWallet: getAddress(MERCHANT),
    })
  );
});

test("router: one base unit sent to the attacker's own wallet is rejected", () => {
  const forged = routedLog({ merchant: ATTACKER, payer: ATTACKER, total: 1n });
  assert.equal(findRouterPaymentLog([forged], routerExpectation), null);
});

test("router: the full amount routed to a different merchant is rejected", () => {
  const selfPay = routedLog({ merchant: ATTACKER, payer: ATTACKER });
  assert.equal(findRouterPaymentLog([selfPay], routerExpectation), null);
});

test("router: an underpayment to the right merchant is rejected", () => {
  const short = routedLog({ total: AMOUNT - 1n });
  assert.equal(findRouterPaymentLog([short], routerExpectation), null);
});

test("router: an overpayment to the right merchant is accepted", () => {
  const over = routedLog({ total: AMOUNT + 5n });
  assert.ok(findRouterPaymentLog([over], routerExpectation));
});

test("router: the wrong token is rejected", () => {
  const wrongToken = routedLog({ token: OTHER_TOKEN });
  assert.equal(findRouterPaymentLog([wrongToken], routerExpectation), null);
});

test("router: another invoice's payment is rejected", () => {
  const other = routedLog({ invoiceId: OTHER_INVOICE_ID });
  assert.equal(findRouterPaymentLog([other], routerExpectation), null);
});

test("router: the same event emitted by a look-alike contract is rejected", () => {
  const fake = routedLog({ emitter: OTHER_CONTRACT });
  assert.equal(findRouterPaymentLog([fake], routerExpectation), null);
});

test("router: a non-PaymentRouted router log carrying the invoice id is rejected", () => {
  const bogus: RawEvmLog = {
    address: ROUTER,
    topics: [keccak256(toHex("SomethingElse(bytes32)")), INVOICE_ID],
    data: "0x",
  };
  assert.equal(findRouterPaymentLog([bogus], routerExpectation), null);
});

test("router: the genuine log is found among unrelated logs", () => {
  const logs = [
    approvalLog({ spender: ROUTER, value: AMOUNT }),
    transferLog({}),
    routedLog({ merchant: ATTACKER, total: 1n }),
    routedLog({}),
  ];
  assert.ok(findRouterPaymentLog(logs, routerExpectation));
});

test("direct: an exact transfer to the merchant matches and reports the sender", () => {
  const match = findDirectTransferLog([transferLog({})], directExpectation);
  assert.ok(match);
  assert.equal(match.from.toLowerCase(), PAYER.toLowerCase());
  assert.equal(match.value, AMOUNT);
});

test("direct: approve(merchant, amount) moves no funds and is rejected", () => {
  const approval = approvalLog({ spender: MERCHANT, value: AMOUNT });
  assert.equal(findDirectTransferLog([approval], directExpectation), null);
});

test("direct: a different amount is rejected in both directions", () => {
  for (const value of [AMOUNT - 1n, AMOUNT + 1n]) {
    assert.equal(
      findDirectTransferLog([transferLog({ value })], directExpectation),
      null
    );
  }
});

test("direct: a transfer to someone else is rejected", () => {
  const elsewhere = transferLog({ to: ATTACKER });
  assert.equal(findDirectTransferLog([elsewhere], directExpectation), null);
});

test("direct: the same transfer in a different token contract is rejected", () => {
  const wrongToken = transferLog({ emitter: OTHER_TOKEN });
  assert.equal(findDirectTransferLog([wrongToken], directExpectation), null);
});

test("direct: malformed log data does not throw", () => {
  const malformed: RawEvmLog = { ...transferLog({}), data: "0x1234" };
  assert.equal(findDirectTransferLog([malformed], directExpectation), null);
});

test("a zero expected amount never matches", () => {
  assert.equal(
    findRouterPaymentLog([routedLog({ total: 0n })], {
      ...routerExpectation,
      minTotalUnits: 0n,
    }),
    null
  );
  assert.equal(
    findDirectTransferLog([transferLog({ value: 0n })], {
      ...directExpectation,
      exactUnits: 0n,
    }),
    null
  );
});

test("a transaction mined before the invoice existed is rejected", () => {
  assert.equal(isMinedAtOrAfterInvoiceCreation(99n, "100"), false);
  assert.equal(isMinedAtOrAfterInvoiceCreation(100n, "100"), true);
  assert.equal(isMinedAtOrAfterInvoiceCreation(101n, "100"), true);
});

test("an unknown creation block does not block verification", () => {
  assert.equal(isMinedAtOrAfterInvoiceCreation(5n, null), true);
  assert.equal(isMinedAtOrAfterInvoiceCreation(5n, ""), true);
  assert.equal(isMinedAtOrAfterInvoiceCreation(5n, "not-a-number"), true);
});
