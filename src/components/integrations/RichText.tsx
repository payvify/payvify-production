import React from "react";
import { parseInline, parseRichText, type InlinePart } from "./rich-text";

const CODE_CLASS =
  "px-1.5 py-0.5 rounded-md bg-carbon-950 border border-white/[0.08] font-mono text-[0.85em] text-emerald-200 [overflow-wrap:anywhere]";

function Parts({ parts }: { parts: InlinePart[] }) {
  return (
    <>
      {parts.map((part, i) =>
        part.kind === "code" ? (
          <code key={i} className={CODE_CLASS}>
            {part.text}
          </code>
        ) : (
          <React.Fragment key={i}>{part.text}</React.Fragment>
        )
      )}
    </>
  );
}

/** One line of entry text with `code` spans. */
export function InlineText({ text }: { text: string }) {
  return <Parts parts={parseInline(text)} />;
}

/** A step body or note: paragraphs and bullet lists, no HTML. */
export function RichText({ text, className = "" }: { text: string; className?: string }) {
  const blocks = parseRichText(text);
  return (
    <div className={`space-y-3 text-sm sm:text-[15px] leading-relaxed text-slate-300 [overflow-wrap:anywhere] ${className}`.trim()}>
      {blocks.map((block, i) =>
        block.kind === "paragraph" ? (
          <p key={i}>
            <Parts parts={block.parts} />
          </p>
        ) : (
          <ul key={i} className="space-y-1.5 pl-5 list-disc marker:text-emerald-500">
            {block.items.map((item, j) => (
              <li key={j}>
                <Parts parts={item} />
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
