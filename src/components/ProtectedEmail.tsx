import React from "react";

/**
 * Email addresses rendered as real mailto links that Cloudflare leaves alone.
 *
 * Cloudflare's email obfuscation rewrites every address in a page into a link
 * to /cdn-cgi/l/email-protection, which answers 404 to crawlers and readers
 * without JavaScript. Text between <!--email_off--> and <!--/email_off--> is
 * skipped by that rewrite; React can only emit such comments through
 * dangerouslySetInnerHTML, so the address is validated first and nothing else
 * is ever placed in the HTML string.
 */

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const SAFE_CLASS = /^[a-z0-9 :/_.\-[\]#%]*$/i;

export function ProtectedEmail({
  address,
  className = "text-emerald-400 underline underline-offset-4 hover:text-emerald-300",
  link = true,
}: {
  address: string;
  className?: string;
  /** False for an example address in a hint: shown as text, not linked. */
  link?: boolean;
}) {
  const clean = address.trim();
  if (!EMAIL.test(clean)) return <>{address}</>;
  if (!link) {
    return <span dangerouslySetInnerHTML={{ __html: `<!--email_off-->${clean}<!--/email_off-->` }} />;
  }
  const cls = SAFE_CLASS.test(className) ? className : "";
  return (
    <span
      dangerouslySetInnerHTML={{
        __html: `<!--email_off--><a href="mailto:${clean}" class="${cls}">${clean}</a><!--/email_off-->`,
      }}
    />
  );
}

const IN_TEXT = /([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;

/** Splits plain text and renders every address in it with ProtectedEmail. */
export function withProtectedEmails(text: string, className?: string, link = true): React.ReactNode {
  if (!text.includes("@")) return text;
  const parts = text.split(IN_TEXT);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <ProtectedEmail key={i} address={part} className={className} link={link} />
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}
