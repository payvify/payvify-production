import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

/** The last thing on the page: what to do next, and what it costs. */
export function ClosingCta({ feePercent }: { feePercent: number }) {
  const fee = Number.isFinite(feePercent) && feePercent >= 0 ? Number(feePercent.toFixed(2)) : 0.5;
  return (
    <section aria-labelledby="closing-heading" className="pv-closing">
      <div className="max-w-3xl space-y-5">
        <h2 id="closing-heading" className="pv-h2">
          Take your first crypto payment today
        </h2>
        <p className="pv-lead">
          Create an account, add a payout address for each network you want and share your first
          payment link. No documents to sign up, no monthly fee, {fee}% per payment.
        </p>
      </div>
      <div className="flex flex-wrap gap-3 mt-8">
        <Link href="/register" className="btn-primary-fintech px-6 py-3.5 rounded-xl text-sm">
          <span>Create merchant account</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
        <Link href="/docs" className="btn-secondary-fintech px-6 py-3.5 rounded-xl text-sm">
          Read the docs
        </Link>
        <Link href="/contact" className="btn-secondary-fintech px-6 py-3.5 rounded-xl text-sm">
          Talk to the team
        </Link>
      </div>
    </section>
  );
}
