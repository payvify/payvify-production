/**
 * The small text format of integration entries (see IntegrationStep.body):
 * paragraphs are separated by a blank line, a line starting with "- " is a
 * bullet, and `code` in backticks is shown as code. There is no HTML, so the
 * renderer never needs dangerouslySetInnerHTML.
 *
 * Pure: safe to import anywhere, including tests.
 */

export type InlinePart = { kind: "text"; text: string } | { kind: "code"; text: string };

export type RichBlock =
  | { kind: "paragraph"; parts: InlinePart[] }
  | { kind: "list"; items: InlinePart[][] };

/** Splits one line of text into plain and `code` parts. An unmatched backtick stays as text. */
export function parseInline(text: string): InlinePart[] {
  const source = String(text ?? "");
  const parts: InlinePart[] = [];
  const pattern = /`([^`\n]+)`/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    if (match.index > last) parts.push({ kind: "text", text: source.slice(last, match.index) });
    parts.push({ kind: "code", text: match[1] });
    last = match.index + match[0].length;
  }
  if (last < source.length) parts.push({ kind: "text", text: source.slice(last) });
  return parts;
}

/** Paragraphs and bullet lists, in order. Consecutive bullets form one list. */
export function parseRichText(body: string): RichBlock[] {
  const blocks: RichBlock[] = [];
  const chunks = String(body ?? "")
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/);
  for (const chunk of chunks) {
    let paragraph: string[] = [];
    let items: string[] = [];
    const flushParagraph = () => {
      if (paragraph.length) blocks.push({ kind: "paragraph", parts: parseInline(paragraph.join(" ")) });
      paragraph = [];
    };
    const flushList = () => {
      if (items.length) blocks.push({ kind: "list", items: items.map(parseInline) });
      items = [];
    };
    for (const raw of chunk.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("- ")) {
        flushParagraph();
        items.push(line.slice(2).trim());
      } else {
        flushList();
        paragraph.push(line);
      }
    }
    flushParagraph();
    flushList();
  }
  return blocks;
}

/** The same text without markup, for structured data and plain-text exports. */
export function toPlainText(body: string): string {
  return parseRichText(body)
    .map((block) =>
      block.kind === "paragraph"
        ? block.parts.map((p) => p.text).join("")
        : block.items.map((item) => item.map((p) => p.text).join("")).join("; ")
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
