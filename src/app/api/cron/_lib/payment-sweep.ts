import { expireOverdueInvoices } from "@/lib/db";
import { collectDeferredTasks, type DeferredDrainReport } from "@/lib/defer";
import {
  sweepInvoicesAwaitingPayment,
  type InvoiceSweepResult,
} from "@/lib/invoice-verification";
import { retryDueWebhooks, type WebhookRetryRunResult } from "@/lib/webhooks";
import {
  SWEEP_LEASE_KEY,
  SWEEP_LEASE_TTL_MS,
  acquireCronLease,
  releaseCronLease,
} from "./lease";

/**
 * The payment work shared by the 15-minute sweep and the daily maintenance:
 *
 * 1. expire invoices whose payment window has passed;
 * 2. look for payments nobody was watching for (the payer closed the tab, paid
 *    by QR from another device, or paid just after the window closed), at most
 *    40 invoices, taken in turn;
 * 3. retry merchant webhooks that are due, at most 25.
 *
 * Webhooks and notifications that steps 1 and 2 trigger are sent before step
 * 3 starts, and those of step 3 before the run reports. No alert of the
 * operator's is sent from here: these steps run every 15 minutes.
 *
 * Every time below is measured from the start of the request; the function
 * stops at maxDuration (60 seconds), so each step stops taking new work at
 * its own point and the result is always recorded.
 */
export interface SweepTimings {
  /** No new invoice check starts after this. */
  sweepStopMs: number;
  /** Deferred work of the expiry and the checks is waited for until this. */
  sweepDrainUntilMs: number;
  /** No new webhook delivery starts after this. */
  retryStopMs: number;
  /** Deferred work of the deliveries is waited for until this. */
  retryDrainUntilMs: number;
}

/** The sweep route does only this work. */
export const SWEEP_ROUTE_TIMINGS: SweepTimings = {
  sweepStopMs: 25_000,
  sweepDrainUntilMs: 34_000,
  retryStopMs: 42_000,
  retryDrainUntilMs: 52_000,
};

/** The daily maintenance does the same, earlier, to leave time for its own steps. */
export const MAINTENANCE_SWEEP_TIMINGS: SweepTimings = {
  sweepStopMs: 20_000,
  sweepDrainUntilMs: 27_000,
  retryStopMs: 33_000,
  retryDrainUntilMs: 42_000,
};

export const SWEEP_MAX_INVOICES = 40;
export const WEBHOOK_RETRIES_PER_RUN = 25;
/** Webhook deliveries in flight at once during the retries. */
export const WEBHOOK_RETRY_CONCURRENCY = 4;

/** The longest a single webhook delivery can take (its timeout), plus margin. */
const WEBHOOK_DELIVERY_WORST_MS = 9_000;

/**
 * Whether a set of timings fits a function of `maxDurationMs`: in order, with
 * a webhook started at the last moment finished before the run reports, and
 * time left to record the result.
 */
export function sweepTimingsFit(timings: SweepTimings, maxDurationMs = 60_000): boolean {
  const ordered =
    timings.sweepStopMs > 0 &&
    timings.sweepStopMs <= timings.sweepDrainUntilMs &&
    timings.sweepDrainUntilMs <= timings.retryStopMs &&
    timings.retryStopMs <= timings.retryDrainUntilMs;
  return (
    ordered &&
    timings.retryStopMs + WEBHOOK_DELIVERY_WORST_MS <= maxDurationMs - 3_000 &&
    timings.retryDrainUntilMs <= maxDurationMs - 5_000
  );
}

export interface PaymentSweepReport {
  ok: boolean;
  /** Set when another sweep held the lease, so this run did none of the work. */
  skipped?: string;
  expiredInvoices?: number;
  paymentSweep?: InvoiceSweepResult;
  webhookRetries?: WebhookRetryRunResult;
  /** Deferred work still running when its wait ended (finished after the response). */
  unfinishedDeferred?: number;
  errors?: string[];
}

function errorText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 240);
}

function remainingUntil(startedAt: number, offsetMs: number): number {
  return Math.max(0, startedAt + offsetMs - Date.now());
}

export async function runPaymentSweep(params: {
  startedAt: number;
  timings: SweepTimings;
}): Promise<PaymentSweepReport> {
  const { startedAt, timings } = params;

  const lease = await acquireCronLease(SWEEP_LEASE_KEY, SWEEP_LEASE_TTL_MS);
  if (!lease) {
    return { ok: true, skipped: "Another payment sweep is running." };
  }

  const report: PaymentSweepReport = { ok: true, unfinishedDeferred: 0 };
  const errors: string[] = [];
  const noteDrain = (drain: DeferredDrainReport) => {
    report.unfinishedDeferred = (report.unfinishedDeferred ?? 0) + drain.stillRunning;
  };

  try {
    // Steps 1 and 2, then their webhooks and notifications.
    try {
      const { drain } = await collectDeferredTasks(
        async () => {
          try {
            report.expiredInvoices = await expireOverdueInvoices();
          } catch (err) {
            errors.push(`expire: ${errorText(err)}`);
          }
          try {
            report.paymentSweep = await sweepInvoicesAwaitingPayment({
              maxInvoices: SWEEP_MAX_INVOICES,
              deadlineMs: startedAt + timings.sweepStopMs,
            });
          } catch (err) {
            errors.push(`payment sweep: ${errorText(err)}`);
          }
        },
        { drainTimeoutMs: Math.max(2_000, remainingUntil(startedAt, timings.sweepDrainUntilMs)) }
      );
      noteDrain(drain);
    } catch (err) {
      errors.push(`payment sweep: ${errorText(err)}`);
    }

    // Step 3, then the notifications it triggers.
    try {
      const { result, drain } = await collectDeferredTasks(
        () =>
          retryDueWebhooks({
            maxPerRun: WEBHOOK_RETRIES_PER_RUN,
            deadlineMs: startedAt + timings.retryStopMs,
            concurrency: WEBHOOK_RETRY_CONCURRENCY,
          }),
        { drainTimeoutMs: Math.max(1_000, remainingUntil(startedAt, timings.retryDrainUntilMs)) }
      );
      report.webhookRetries = result;
      noteDrain(drain);
    } catch (err) {
      errors.push(`webhook retries: ${errorText(err)}`);
    }
  } finally {
    try {
      await releaseCronLease(lease);
    } catch {
      // The lease expires on its own.
    }
  }

  if (errors.length > 0) {
    report.ok = false;
    report.errors = errors;
  }
  return report;
}
