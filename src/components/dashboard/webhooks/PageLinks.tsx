import React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { paginationItems } from "./delivery-model";

const ITEM =
  "inline-flex items-center justify-center min-w-[2.25rem] h-9 px-2.5 rounded-lg text-xs font-semibold border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400";

/** "Showing 26 to 50 of 312" and page links built by `hrefFor`. */
export function PageLinks({
  label,
  page,
  pages,
  total,
  pageSize,
  hrefFor,
}: {
  label: string;
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  hrefFor: (page: number) => string;
}) {
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  const count = new Intl.NumberFormat("en-US");

  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-slate-400">
        Showing {count.format(first)} to {count.format(last)} of {count.format(total)}
      </p>
      {pages > 1 && (
        <ul className="flex flex-wrap items-center gap-1">
          <li>
            {page > 1 ? (
              <Link href={hrefFor(page - 1)} scroll={false} className={`${ITEM} border-slate-700 bg-carbon-900 text-slate-200 hover:text-white`}>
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
                  href={hrefFor(item)}
                  scroll={false}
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
              <Link href={hrefFor(page + 1)} scroll={false} className={`${ITEM} border-slate-700 bg-carbon-900 text-slate-200 hover:text-white`}>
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
