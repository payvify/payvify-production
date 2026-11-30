import { test } from "node:test";
import assert from "node:assert/strict";
import {
  describeWaiters,
  readPollResult,
  startLockWatchdog,
  watchdogPollSql,
  watchdogTerminateSql,
  type LockWatchdogOptions,
} from "../db/watchdog";

type Answer = { alive: boolean; waiters: unknown[] } | Error;

/** A database stand-in for the watchdog's own connection. */
class FakeWatchdogClient {
  readonly sent: string[] = [];
  ended = false;
  terminations = 0;
  /** Answers to the checks, in order; the last one repeats. */
  constructor(private readonly answers: Answer[]) {}
  async query(text: string): Promise<unknown> {
    this.sent.push(text);
    if (text === "ROLLBACK") return { rows: [] };
    if (text.includes("pg_terminate_backend")) {
      this.terminations++;
      return { rows: [{ terminated: true }] };
    }
    const next = this.answers.length > 1 ? this.answers.shift()! : this.answers[0];
    if (next instanceof Error) throw next;
    // node-postgres answers several statements sent together with one result each.
    return [{ rows: [] }, { rows: [] }, { rows: [] }, { rows: [next] }, { rows: [] }];
  }
  async end(): Promise<void> {
    this.ended = true;
  }
  get checks(): number {
    return this.sent.filter((s) => s.startsWith("BEGIN READ ONLY")).length;
  }
}

const quiet = { alive: true, waiters: [] };
const ALTER_WAITER = { pid: 4242, mode: "AccessExclusiveLock", locktype: "relation", relation: "users" };

function options(client: FakeWatchdogClient, over: Partial<LockWatchdogOptions> = {}): LockWatchdogOptions {
  return {
    connectionString: "postgresql://unused",
    targetPid: 31337,
    targetApplicationName: "payvify-verify-0a1b2c3d",
    maxTransactionMs: 60_000,
    intervalMs: 5,
    onTrip: () => undefined,
    connect: async () => client,
    ...over,
  };
}

function tripPromise(): { onTrip: (reason: string) => void; tripped: Promise<string> } {
  let resolve!: (reason: string) => void;
  const tripped = new Promise<string>((r) => (resolve = r));
  const timeout = new Promise<string>((_, reject) => setTimeout(() => reject(new Error("the watchdog did not trip")), 3000));
  return { onTrip: (reason) => resolve(reason), tripped: Promise.race([tripped, timeout]) };
}

test("the check runs read-only with short limits and names the backend by pid and by the run's application_name", () => {
  const poll = watchdogPollSql(31337, "payvify-verify-0a1b2c3d");
  assert.match(poll, /^BEGIN READ ONLY;/);
  assert.match(poll, /SET LOCAL statement_timeout = '5s'/);
  assert.match(poll, /SET LOCAL lock_timeout = '1s'/);
  assert.match(poll, /pg_blocking_pids\(w\.pid\)/);
  assert.match(poll, /WHERE NOT granted AND pid <> 31337 OFFSET 0/, "pg_blocking_pids runs only for waiting sessions");
  assert.match(poll, /COMMIT$/);
  const kill = watchdogTerminateSql(31337, "payvify-verify-0a1b2c3d");
  assert.match(kill, /pg_terminate_backend\(pid\)/);
  assert.match(kill, /WHERE pid = 31337 AND application_name = 'payvify-verify-0a1b2c3d'/);
  for (const [pid, name] of [[0, "payvify-verify-x"], [-1, "payvify-verify-x"], [1.5, "payvify-verify-x"], [42, "x'; DROP TABLE users; --"], [42, ""]] as const) {
    assert.throws(() => watchdogTerminateSql(pid, name), /invalid/);
  }
});

test("another session waiting for a lock the run holds ends the transaction at once", async () => {
  const client = new FakeWatchdogClient([quiet, quiet, { alive: true, waiters: [ALTER_WAITER] }]);
  const { onTrip, tripped } = tripPromise();
  const dog = await startLockWatchdog(options(client, { onTrip }));
  const reason = await tripped;
  assert.match(reason, /database session 4242 was waiting for an AccessExclusiveLock on users that this run holds/);
  assert.match(reason, /ended the transaction on the server/);
  assert.equal(client.terminations, 1);
  assert.ok(client.sent.some((s) => s.includes("WHERE pid = 31337 AND application_name = 'payvify-verify-0a1b2c3d'")));
  assert.equal(dog.tripped?.startsWith("database session 4242"), true);
  const checks = client.checks;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(client.checks, checks, "no check after the trip");
  await dog.stop();
  assert.equal(client.ended, true);
});

test("a waiter seen by the first check trips before the run goes on", async () => {
  const client = new FakeWatchdogClient([{ alive: true, waiters: [ALTER_WAITER, { ...ALTER_WAITER, pid: 4243 }] }]);
  const { onTrip, tripped } = tripPromise();
  await startLockWatchdog(options(client, { onTrip }));
  assert.match(await tripped, /\(and 1 other session\)/);
  assert.equal(client.terminations, 1);
});

test("the transaction is ended when it reaches its time limit", async () => {
  let clock = 0;
  const client = new FakeWatchdogClient([quiet]);
  const { onTrip, tripped } = tripPromise();
  await startLockWatchdog(options(client, { onTrip, now: () => clock, startedAt: 0, maxTransactionMs: 2 * 60_000 }));
  clock = 2 * 60_000;
  assert.match(await tripped, /reached its 2 min limit/);
  assert.equal(client.terminations, 1);
});

test("three failed checks in a row end the transaction (fail closed); each failure is rolled back", async () => {
  const client = new FakeWatchdogClient([quiet, new Error("timeout"), new Error("timeout"), new Error("timeout")]);
  const { onTrip, tripped } = tripPromise();
  const lines: string[] = [];
  await startLockWatchdog(options(client, { onTrip, log: (l) => lines.push(l) }));
  assert.match(await tripped, /could not check for waiting sessions 3 times in a row/);
  assert.equal(client.sent.filter((s) => s === "ROLLBACK").length, 3);
  assert.equal(lines.filter((l) => /a check failed/.test(l)).length, 3);
});

test("a session that left its transaction (or was never visible) is not watched in silence", async () => {
  const gone = new FakeWatchdogClient([quiet, { alive: false, waiters: [] }]);
  const { onTrip, tripped } = tripPromise();
  await startLockWatchdog(options(gone, { onTrip }));
  assert.match(await tripped, /no longer inside its transaction/);
  // At start: the watchdog refuses to run when it cannot see the transaction, and closes its connection.
  const invisible = new FakeWatchdogClient([{ alive: false, waiters: [] }]);
  await assert.rejects(startLockWatchdog(options(invisible)), /not visible/);
  assert.equal(invisible.ended, true);
  const broken = new FakeWatchdogClient([new Error("permission denied")]);
  await assert.rejects(startLockWatchdog(options(broken)), /first check failed: permission denied/);
  assert.equal(broken.ended, true);
});

test("after stop() the watchdog never acts again; terminateNow ends the transaction without onTrip", async () => {
  const client = new FakeWatchdogClient([quiet]);
  let trips = 0;
  const dog = await startLockWatchdog(options(client, { onTrip: () => trips++ }));
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(dog.stats.polls >= 2, `polls ${dog.stats.polls}`);
  await dog.stop();
  const sent = client.sent.length;
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(client.sent.length, sent, "nothing sent after stop()");
  assert.equal(await dog.terminateNow("SIGINT"), false, "a stopped watchdog cannot end anything");
  assert.equal(trips, 0);

  const other = new FakeWatchdogClient([quiet]);
  const dog2 = await startLockWatchdog(options(other, { onTrip: () => trips++ }));
  assert.equal(await dog2.terminateNow("SIGINT"), true);
  assert.equal(other.terminations, 1);
  assert.equal(trips, 0);
  await dog2.stop();
});

test("the check's answer is read from the results of the statements sent together", () => {
  assert.deepEqual(readPollResult([{ rows: [] }, { rows: [{ alive: true, waiters: [ALTER_WAITER] }] }]), { alive: true, waiters: [ALTER_WAITER] });
  assert.deepEqual(readPollResult({ rows: [{ alive: false, waiters: "[]" }] }), { alive: false, waiters: [] });
  assert.equal(readPollResult([{ rows: [] }]), null);
  assert.match(describeWaiters([{ pid: 7, mode: "ExclusiveLock", locktype: "advisory", relation: null }]), /waiting for an ExclusiveLock \(advisory lock\)/);
  assert.match(describeWaiters([{ pid: 8, mode: "ShareLock", locktype: "transactionid", relation: null }]), /waiting for a ShareLock/);
});
