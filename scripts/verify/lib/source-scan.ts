/**
 * Small helpers for reading TypeScript source without a compiler: mask the
 * parts that are not code (comments, strings, template text, regular
 * expressions) so brace matching and word searches only see code, and pull
 * function bodies out by matching braces.
 *
 * Pure.
 */

const REGEX_PRECEDERS = new Set(["(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"]);
const REGEX_KEYWORDS = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);

/**
 * The source with comments, string literals, template literal text and regular
 * expression literals replaced by spaces (newlines kept), so the result has the
 * same length and line numbers. Code inside `${...}` stays visible.
 */
export function maskNonCode(source: string): string {
  const out = source.split("");
  const n = source.length;
  let i = 0;
  // Each entry is the brace depth at which a template expression returns to its template.
  const templateStack: number[] = [];
  let braceDepth = 0;
  let lastSignificant = "";
  let lastWord = "";

  const blank = (from: number, to: number) => {
    for (let k = from; k < to && k < n; k++) if (out[k] !== "\n" && out[k] !== "\r") out[k] = " ";
  };

  // Scans template text from i (just after ` or }) to the closing ` or to ${.
  const scanTemplateText = () => {
    const start = i;
    while (i < n) {
      const c = source[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === "`") {
        blank(start, i);
        i++;
        lastSignificant = "`";
        lastWord = "";
        return;
      }
      if (c === "$" && source[i + 1] === "{") {
        // The "${" is blanked like its closing "}", so braces stay balanced.
        blank(start, i + 2);
        i += 2;
        templateStack.push(braceDepth);
        braceDepth++;
        lastSignificant = "{";
        lastWord = "";
        return;
      }
      i++;
    }
    blank(start, n);
  };

  while (i < n) {
    const c = source[i];
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      const end = source.indexOf("\n", i);
      const stop = end === -1 ? n : end;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? n : end + 2;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === "'" || c === '"') {
      const start = i;
      i++;
      while (i < n && source[i] !== c && source[i] !== "\n") {
        if (source[i] === "\\") i++;
        i++;
      }
      i++;
      // Keep the quotes, blank the content: imports stay recognisable by their quotes.
      blank(start + 1, i - 1);
      lastSignificant = c;
      lastWord = "";
      continue;
    }
    if (c === "`") {
      i++;
      scanTemplateText();
      continue;
    }
    if (c === "/") {
      const isRegex = lastSignificant === "" || REGEX_PRECEDERS.has(lastSignificant) || REGEX_KEYWORDS.has(lastWord);
      if (isRegex) {
        const start = i;
        i++;
        let inClass = false;
        while (i < n && source[i] !== "\n") {
          const ch = source[i];
          if (ch === "\\") {
            i += 2;
            continue;
          }
          if (ch === "[") inClass = true;
          else if (ch === "]") inClass = false;
          else if (ch === "/" && !inClass) break;
          i++;
        }
        i++;
        while (i < n && /[a-z]/i.test(source[i])) i++;
        blank(start + 1, i);
        lastSignificant = "/";
        lastWord = "";
        continue;
      }
    }
    if (c === "{") {
      braceDepth++;
    } else if (c === "}") {
      if (templateStack.length && templateStack[templateStack.length - 1] === braceDepth - 1) {
        templateStack.pop();
        braceDepth--;
        out[i] = " ";
        i++;
        scanTemplateText();
        continue;
      }
      braceDepth--;
    }
    if (/[A-Za-z0-9_$]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(source[j])) j++;
      lastWord = source.slice(i, j);
      lastSignificant = lastWord[lastWord.length - 1];
      // A word ending in a digit or letter: a following "/" is division.
      lastSignificant = "a";
      i = j;
      continue;
    }
    if (!/\s/.test(c)) {
      lastSignificant = c;
      lastWord = "";
      if (c === ")" || c === "]") lastSignificant = "a";
    }
    i++;
  }
  return out.join("");
}

/** Index of the bracket closing the one at `openIndex` in masked text, or -1. */
export function findClosing(masked: string, openIndex: number): number {
  const open = masked[openIndex];
  const close = open === "{" ? "}" : open === "(" ? ")" : open === "[" ? "]" : open === "<" ? ">" : "";
  if (!close) return -1;
  let depth = 0;
  for (let k = openIndex; k < masked.length; k++) {
    const ch = masked[k];
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return k;
    }
  }
  return -1;
}

export function lineOf(source: string, index: number): number {
  let line = 1;
  for (let k = 0; k < index && k < source.length; k++) if (source[k] === "\n") line++;
  return line;
}

export interface FunctionSpan {
  name: string;
  /** Index of the function's first character (the export/function keyword). */
  start: number;
  /** Index of the body's opening brace, or of the initializer for an arrow without braces. */
  bodyStart: number;
  /** Index just past the body. */
  bodyEnd: number;
  exported: boolean;
  /** "function" for declarations, "const" for `const x = ...` forms. */
  form: "function" | "const";
}

/**
 * Skips a return type annotation (`: Promise<Response>`) after a parameter
 * list and returns the index of the body's opening brace, or -1.
 */
function findBodyBrace(masked: string, from: number): number {
  let k = from;
  while (k < masked.length && /\s/.test(masked[k])) k++;
  if (masked[k] === "{") return k;
  if (masked[k] !== ":") return -1;
  k++;
  let angle = 0;
  let paren = 0;
  for (; k < masked.length; k++) {
    const ch = masked[k];
    if (ch === "<") angle++;
    else if (ch === ">" && masked[k - 1] !== "=") angle--;
    else if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "{") {
      if (angle <= 0 && paren <= 0) return k;
      const close = findClosing(masked, k);
      if (close === -1) return -1;
      k = close;
    }
  }
  return -1;
}

/** End of an expression statement starting at `from` (a `;` or a line end at depth 0). */
function findStatementEnd(masked: string, from: number): number {
  let depth = 0;
  for (let k = from; k < masked.length; k++) {
    const ch = masked[k];
    if (ch === "(" || ch === "{" || ch === "[") depth++;
    else if (ch === ")" || ch === "}" || ch === "]") {
      depth--;
      if (depth < 0) return k;
    } else if (depth === 0 && ch === ";") return k + 1;
    else if (depth === 0 && ch === "\n") {
      // A line that continues the expression ends with an operator or a dot.
      const rest = masked.slice(k + 1).match(/^\s*(\S)/);
      const prev = masked.slice(from, k).trimEnd();
      if (rest && /[.?:|&+\-*/,(=]/.test(rest[1])) continue;
      if (/[=>(,+\-*/?:|&.]$/.test(prev)) continue;
      return k;
    }
  }
  return masked.length;
}

/** Top-level and nested function declarations and `const name = (...) => ...` forms. */
export function listFunctions(source: string, masked = maskNonCode(source)): FunctionSpan[] {
  const spans: FunctionSpan[] = [];
  const declaration = /(export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*(<[^>(]*>)?\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = declaration.exec(masked))) {
    const parenOpen = m.index + m[0].length - 1;
    const parenClose = findClosing(masked, parenOpen);
    if (parenClose === -1) continue;
    const brace = findBodyBrace(masked, parenClose + 1);
    if (brace === -1) continue;
    const end = findClosing(masked, brace);
    if (end === -1) continue;
    spans.push({ name: m[2], start: m.index, bodyStart: brace, bodyEnd: end + 1, exported: Boolean(m[1]), form: "function" });
  }
  const constForm = /(export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(:[^=;]+)?=\s*/g;
  while ((m = constForm.exec(masked))) {
    const initStart = m.index + m[0].length;
    const end = findStatementEnd(masked, initStart);
    const init = masked.slice(initStart, end);
    // Only functions: arrows, function expressions, or wrapper calls taking one.
    if (!/=>|\bfunction\b/.test(init)) continue;
    spans.push({ name: m[2], start: m.index, bodyStart: initStart, bodyEnd: end, exported: Boolean(m[1]), form: "const" });
  }
  return spans.sort((a, b) => a.start - b.start);
}

/** Names exported through `export { a, b as GET }` lists (re-exports included). */
export function listExportLists(masked: string): Array<{ local: string; exported: string; from: string | null }> {
  const out: Array<{ local: string; exported: string; from: string | null }> = [];
  const re = /export\s*\{([^}]*)\}\s*(from\s*["'])?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked))) {
    for (const part of m[1].split(",")) {
      const clean = part.trim();
      if (!clean) continue;
      const [local, alias] = clean.split(/\s+as\s+/);
      out.push({ local: local.trim(), exported: (alias || local).trim(), from: m[2] ? "module" : null });
    }
  }
  return out;
}

/** Index of the first match of `pattern` in `text` at or after `from`, or -1. */
export function firstIndex(text: string, pattern: RegExp, from = 0): number {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  re.lastIndex = from;
  const m = re.exec(text);
  return m ? m.index : -1;
}
