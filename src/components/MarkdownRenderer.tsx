import React from "react";
import { withProtectedEmails } from "@/components/ProtectedEmail";
import { applySettingsText, type SettingsTextValues } from "@/lib/settings-text";

export interface TocHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80);
}

/**
 * The ## and ### headings of stored Markdown, with settings tokens replaced
 * the way MarkdownRenderer replaces them, so each entry and its id match the
 * heading on the page.
 */
export function extractTocHeadings(markdown: string, settings?: SettingsTextValues): TocHeading[] {
  const lines = applySettingsText(markdown, settings).split(/\r?\n/);
  const headings: TocHeading[] = [];
  let inCodeBlock = false;

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    const h2Match = /^##\s+(.+)$/.exec(line.trim());
    if (h2Match) {
      const cleanText = h2Match[1].replace(/`/g, "").trim();
      headings.push({
        id: slugifyHeading(cleanText),
        text: cleanText,
        level: 2,
      });
      continue;
    }

    const h3Match = /^###\s+(.+)$/.exec(line.trim());
    if (h3Match) {
      const cleanText = h3Match[1].replace(/`/g, "").trim();
      headings.push({
        id: slugifyHeading(cleanText),
        text: cleanText,
        level: 3,
      });
    }
  }

  return headings;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokenRegex =
    /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded-md bg-carbon-850 border border-white/[0.09] font-mono text-[0.85em] text-emerald-300"
        >
          {withProtectedEmails(part.slice(1, -1), "text-emerald-300 underline underline-offset-4")}
        </code>
      );
    }
    if (part.startsWith("*") && part.endsWith("*")) {
      return (
        <em key={idx} className="italic text-slate-200">
          {part.slice(1, -1)}
        </em>
      );
    }
    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href={linkMatch[2]}
          className="text-emerald-400 underline underline-offset-4 hover:text-emerald-300"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <React.Fragment key={idx}>{withProtectedEmails(part)}</React.Fragment>;
  });
}

/**
 * Renders stored Markdown (articles and guides). Settings tokens such as
 * {{fee_limit}} (settings-text.ts) are replaced with `settings`, the values a
 * page reads with getSettingsTextValues(); without them the built-in defaults
 * are used, so a raw token never reaches the page.
 */
export function MarkdownRenderer({
  content,
  settings,
}: {
  content: string;
  settings?: SettingsTextValues;
}) {
  const lines = applySettingsText(content, settings).split(/\r?\n/);
  const blocks: React.ReactNode[] = [];

  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // consume closing ```
      blocks.push(
        <div
          key={blockKey++}
          className="my-6 rounded-2xl overflow-hidden border border-white/[0.09] bg-carbon-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
        >
          {lang && (
            <div className="px-4 py-2 bg-carbon-900 border-b border-white/[0.08] text-[11px] font-mono font-semibold uppercase tracking-wider text-emerald-300">
              {lang}
            </div>
          )}
          <pre className="p-4 overflow-x-auto text-xs sm:text-sm font-mono text-slate-200 leading-relaxed">
            <code>{withProtectedEmails(codeLines.join("\n"), undefined, false)}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Markdown Table
    if (trimmed.startsWith("|") && i + 1 < lines.length && lines[i + 1].trim().startsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableLines.push(lines[i].trim());
        i++;
      }
      if (tableLines.length >= 2) {
        const parseCells = (row: string) =>
          row
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => c.trim());

        const headers = parseCells(tableLines[0]);
        const dataRows = tableLines.slice(2).map(parseCells);

        blocks.push(
          <div
            key={blockKey++}
            tabIndex={0}
            role="region"
            aria-label="Comparison Table"
            className="table-wrapper my-6"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  {headers.map((h, hIdx) => (
                    <th key={hIdx}>{renderInlineFormatting(h)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dataRows.map((r, rIdx) => (
                  <tr key={rIdx}>
                    {r.map((cell, cIdx) =>
                      cIdx === 0 ? (
                        <th key={cIdx} scope="row">
                          {renderInlineFormatting(cell)}
                        </th>
                      ) : (
                        <td
                          key={cIdx}
                          data-label={headers[cIdx]?.replace(/\*\*/g, "") || ""}
                        >
                          {renderInlineFormatting(cell)}
                        </td>
                      )
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }
    }

    // Headings
    if (trimmed.startsWith("## ")) {
      const rawText = trimmed.slice(3).trim();
      const id = slugifyHeading(rawText.replace(/`/g, ""));
      blocks.push(
        <h2
          key={blockKey++}
          id={id}
          className="scroll-mt-24 text-2xl font-bold tracking-tight text-white mt-10 mb-4 pb-2 border-b border-slate-800/80"
        >
          {renderInlineFormatting(rawText)}
        </h2>
      );
      i++;
      continue;
    }

    if (trimmed.startsWith("### ")) {
      const rawText = trimmed.slice(4).trim();
      const id = slugifyHeading(rawText.replace(/`/g, ""));
      blocks.push(
        <h3
          key={blockKey++}
          id={id}
          className="scroll-mt-24 text-lg font-semibold text-emerald-300 mt-7 mb-3"
        >
          {renderInlineFormatting(rawText)}
        </h3>
      );
      i++;
      continue;
    }

    // Blockquote / Callout
    if (trimmed.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, "").trim());
        i++;
      }
      blocks.push(
        <blockquote
          key={blockKey++}
          className="my-5 p-4 rounded-2xl bg-carbon-900/95 border border-white/[0.08] border-l-4 border-l-emerald-500 text-xs sm:text-sm text-slate-200 leading-relaxed"
        >
          {renderInlineFormatting(quoteLines.join(" "))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (trimmed.startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("- ")) {
        items.push(lines[i].trim().slice(2).trim());
        i++;
      }
      blocks.push(
        <ul
          key={blockKey++}
          className="my-4 space-y-2.5 pl-5 list-disc marker:text-emerald-400 text-slate-300 leading-relaxed"
        >
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineFormatting(it)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, "").trim());
        i++;
      }
      blocks.push(
        <ol
          key={blockKey++}
          className="my-4 space-y-2.5 pl-5 list-decimal marker:text-emerald-400 marker:font-semibold text-slate-300 leading-relaxed"
        >
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineFormatting(it)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("#") &&
      !lines[i].trim().startsWith("```") &&
      !lines[i].trim().startsWith("- ") &&
      !lines[i].trim().startsWith("|") &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }

    blocks.push(
      <p key={blockKey++} className="my-4 text-slate-300 leading-7">
        {renderInlineFormatting(paraLines.join(" "))}
      </p>
    );
  }

  return <div className="prose-carbon">{blocks}</div>;
}
