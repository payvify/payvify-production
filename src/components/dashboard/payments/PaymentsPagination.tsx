import React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  PAYMENTS_PAGE_SIZE,
  formatCount,
  paginationItems,
  paymentFiltersToQuery,
  type PaymentFilters,
} from "@/lib/merchant-analytics";

const ITEM =
  "inline-flex items-center justify-center min-w-[2.25rem] h-9 px-2.5 rounded-lg text-xs font-semibold border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400";

/** Page links that keep the filters; "Showing 26 to 50 of 312". */
export function PaymentsPagination({
  filters,
  page,
  pages,
  total,
}: {
  filters: PaymentFilters;
  page: number;
  pages: number;
  total: number;
}) {
  const first = total === 0 ? 0 : (page - 1) * PAYMENTS_PAGE_SIZE + 1;
  const last = Math.min(total, page * PAYMENTS_PAGE_SIZE);
  const href = (p: number) => `/dashboard/payments${paymentFiltersToQuery(filters, { page: p })}`;

  return (
    <nav aria-label="Payment pages" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-slate-400">
        Showing {formatCount(first)} to {formatCount(last)} of {formatCount(total)}
      </p>
      {pages > 1 && (
        <ul className="flex flex-wrap items-center gap-1">
          <li>
            {page > 1 ? (
              <Link href={href(page - 1)} className={`${ITEM} border-slate-700 bg-carbon-900 text-slate-200 hover:text-white`}>
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>Previous</span>
              </Link>
            ) : (
              <span aria-disabled="true" className={`${ITEM} border-slate-800 text-slate-600`}>
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>Previous</span>
              </span>
            )}
          </li>
          {paginationItems(page, pages).map((item, i) =>
            item === "gap" ? (
              <li key={`gap-${i}`} aria-hidden="true" className="px-1 text-xs text-slate-500">
                ...
              </li>
            ) : (
              <li key={item}>
                <Link
                  href={href(item)}
                  aria-current={item === page ? "page" : undefined}
                  aria-label={`Page ${item}`}
                  className={`${ITEM} ${
                    item === page
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                      : "border-slate-700 bg-carbon-900 text-slate-200 hover:text-white"
                  }`}
                >
                  {item}
                </Link>
              </li>
            )
          )}
          <li>
            {page < pages ? (
              <Link href={href(page + 1)} className={`${ITEM} border-slate-700 bg-carbon-900 text-slate-200 hover:text-white`}>
                <span>Next</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            ) : (
              <span aria-disabled="true" className={`${ITEM} border-slate-800 text-slate-600`}>
                <span>Next</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </span>
            )}
          </li>
        </ul>
      )}
    </nav>
  );
}
