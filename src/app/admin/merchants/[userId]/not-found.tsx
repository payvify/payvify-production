import React from "react";
import Link from "next/link";
import { ArrowLeft, UserRound } from "lucide-react";

/** Shown for /admin/merchants/<id> when no account has that id. Static: it reads no data. */
export default function MerchantNotFound() {
  return (
    <div className="max-w-xl p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
      <div className="flex items-center gap-2.5">
        <UserRound className="w-5 h-5 text-amber-400" aria-hidden="true" />
        <h2 className="text-base font-bold text-white">No account with this id</h2>
      </div>
      <p className="text-xs text-slate-300 leading-relaxed">
        The link may be mistyped, or the account was deleted. Search the merchant directory by username, store name,
        store id or payout address instead.
      </p>
      <Link
        href="/admin/merchants"
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        Merchant directory
      </Link>
    </div>
  );
}
