/**
 * Shared by scripts/settings-text-codemod.ts and scripts/settings-text-invariant.ts
 * (not a command): finds the text pieces of a source file in order, with
 * where each sits and whether the codemod may write a token into it.
 *
 * .ts/.tsx/.js/.mjs/.cjs: string literals, no-substitution templates,
 * template parts, JSX text (normalised the way React renders it) and JSX
 * attribute strings, via the TypeScript compiler API. Never import
 * specifiers, object keys, literal types, directives or className/class.
 * Any other file (.md, .txt, .json, .php, ...) is one piece: the whole text.
 */

import { relative, resolve, sep } from "node:path";
import ts from "typescript";

export const ROOT = resolve(__dirname, "..");

export type PieceKind = "string" | "template-part" | "jsx-text" | "jsx-attr" | "text";

export interface StringPiece {
  kind: PieceKind;
  /** The text as the program sees it (escapes decoded; JSX text as React renders it). */
  text: string;
  /** The raw source range of the text (between the quotes). */
  rawStart: number;
  rawEnd: number;
  /** 1-based line of rawStart. */
  line: number;
  /** Whether the codemod may write tokens here. */
  editable: boolean;
  /** Why not, when not editable. */
  why?: string;
  /** Context for the tokenizer: property, variable or attribute name and the entity next to it. */
  hint: string;
  /** Cooked index -> raw offset from rawStart (length text.length + 1), for editable pieces. */
  map?: number[];
  /** Template parts: inserting "{{" right after a "$" would open a substitution. */
  template?: boolean;
}

/** Repository-relative path with forward slashes. */
export function repoPath(file: string): string {
  return relative(ROOT, resolve(ROOT, file)).split(sep).join("/");
}

export function isTestFile(path: string): boolean {
  const p = repoPath(path);
  return p.startsWith("tests/") || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(p);
}

/** The engine's own files: their comments and tests quote the WRITTEN values on purpose. */
export function isEngineFile(path: string): boolean {
  const p = repoPath(path);
  return (
    /^src\/lib\/settings-text[\w-]*\.ts$/.test(p) ||
    p === "src/components/SettingsTextProvider.tsx" ||
    /^scripts\/settings-text-[\w-]+\.ts$/.test(p)
  );
}

/**
 * Only site source (src/**) is rendered through applySettingsText. Tokens in
 * docs, plugins or READMEs would be shown raw, so those are reported only.
 */
export function rendersThroughSettings(path: string): boolean {
  return repoPath(path).startsWith("src/");
}

export function isScriptFile(path: string): boolean {
  return /\.(?:[cm]?[jt]sx?)$/.test(path) && !/\.d\.ts$/.test(path);
}

// ---------------------------------------------------------------------------
// Escapes

/**
 * Decodes the raw text of a string literal or template part, with a map from
 * each decoded index to its raw offset. Null when it cannot be decoded.
 */
export function decodeWithMap(raw: string, template: boolean): { cooked: string; map: number[] } | null {
  let cooked = "";
  const map: number[] = [];
  const push = (s: string, at: number) => {
    for (let k = 0; k < s.length; k++) map.push(at);
    cooked += s;
  };
  for (let i = 0; i < raw.length; ) {
    const ch = raw[i];
    if (ch === "\\") {
      const next = raw[i + 1];
      if (next === undefined) return null;
      if (next === "\r" && raw[i + 2] === "\n") {
        i += 3;
        continue;
      }
      if (next === "\n" || next === "\r" || next === String.fromCharCode(0x2028) || next === String.fromCharCode(0x2029)) {
        i += 2;
        continue;
      }
      const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v" };
      if (simple[next] !== undefined) {
        push(simple[next], i);
        i += 2;
        continue;
      }
      if (next === "0" && !/[0-9]/.test(raw[i + 2] ?? "")) {
        push("\0", i);
        i += 2;
        continue;
      }
      if (next === "x") {
        const hex = raw.slice(i + 2, i + 4);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) return null;
        push(String.fromCharCode(parseInt(hex, 16)), i);
        i += 4;
        continue;
      }
      if (next === "u") {
        if (raw[i + 2] === "{") {
          const close = raw.indexOf("}", i + 3);
          if (close < 0) return null;
          const cp = parseInt(raw.slice(i + 3, close), 16);
          if (!Number.isFinite(cp)) return null;
          push(String.fromCodePoint(cp), i);
          i = close + 1;
          continue;
        }
        const hex = raw.slice(i + 2, i + 6);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
        push(String.fromCharCode(parseInt(hex, 16)), i);
        i += 6;
        continue;
      }
      if (/[1-9]/.test(next)) return null; // legacy octal: never in this codebase
      push(next, i);
      i += 2;
      continue;
    }
    if (template && ch === "\r") {
      push("\n", i);
      i += raw[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    push(ch, i);
    i += 1;
  }
  map.push(raw.length);
  return { cooked, map };
}

// ---------------------------------------------------------------------------
// JSX text as React renders it

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: String.fromCharCode(0xa0),
  mdash: String.fromCharCode(0x2014),
  ndash: String.fromCharCode(0x2013),
  rarr: String.fromCharCode(0x2192),
  larr: String.fromCharCode(0x2190),
  middot: String.fromCharCode(0xb7),
  hellip: String.fromCharCode(0x2026),
  rsquo: String.fromCharCode(0x2019),
  lsquo: String.fromCharCode(0x2018),
  rdquo: String.fromCharCode(0x201d),
  ldquo: String.fromCharCode(0x201c),
  times: String.fromCharCode(0xd7),
  copy: String.fromCharCode(0xa9),
  reg: String.fromCharCode(0xae),
  trade: String.fromCharCode(0x2122),
  euro: String.fromCharCode(0x20ac),
  bull: String.fromCharCode(0x2022),
  check: String.fromCharCode(0x2713),
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith("#x")) return String.fromCodePoint(parseInt(body.slice(2), 16));
    if (body.startsWith("#")) return String.fromCodePoint(parseInt(body.slice(1), 10));
    return ENTITIES[body] ?? whole;
  });
}

/** JSX text whitespace as React keeps it (Babel's cleanJSXElementLiteralChild). */
export function normalizeJsxText(raw: string): string {
  const lines = raw.split(/\r\n|\n|\r/);
  let lastNonEmpty = 0;
  for (let i = 0; i < lines.length; i++) if (/[^ \t]/.test(lines[i])) lastNonEmpty = i;
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\t/g, " ");
    if (i !== 0) line = line.replace(/^[ ]+/, "");
    if (i !== lines.length - 1) line = line.replace(/[ ]+$/, "");
    if (line) {
      if (i !== lastNonEmpty) line += " ";
      out += line;
    }
  }
  return decodeEntities(out);
}

// ---------------------------------------------------------------------------
// Where a string sits

/** Names of code samples, SQL and patterns: SNAKE_CASE parts, camelCase endings or the whole name. */
const CODE_NAME =
  /(?:^|_)(?:code|snippet|sample|samples|curl|request|response|payload|json|php|liquid|html|sql|ddl|query|queries|migrations?|command|cmd|shell|bash|script|regex|regexp|pattern|env)(?:_|$)|(?:Code|Snippet|Sample|Curl|Request|Response|Payload|Json|Php|Liquid|Html|Sql|Ddl|Query|Command|Shell|Script|Regex|Pattern|Env|Migrations?)$/i;
const MATCH_NAME = /^(?:pattern|patterns|from|match|matches|regex|regexp|find|search|needle|old|before)$/;
const ENTITY_NAME = /^(?:name|title|label|provider|processor|competitor|brand|platform|vendor|company|gateway|option[A-Z]?\w*|heading)$/;
const PATTERN_CALLEES = /^(?:RegExp|phrase|limitPhrase|replace|replaceAll|match|matchAll|test|exec|includes|startsWith|endsWith|indexOf|lastIndexOf|split|search)$/;
const MESSAGE_CALLEES = /^(?:Error|TypeError|RangeError|log|warn|error|info|debug|trace|query|queryOne|execute|rawQuery|rawQueryOne|rawExecute|sql)$/;
const SKIP_ATTRIBUTES = /^(?:className|class|style|key|id|href|src|srcSet|rel|target|type|name|role|htmlFor|method|action|lang|dir|as|form|data-[\w-]+|aria-hidden|aria-controls|aria-labelledby|aria-describedby|viewBox|d|fill|stroke|xmlns|width|height|x|y|cx|cy|r|points|transform|tabIndex|autoComplete|inputMode|pattern|accept|encType|loading|decoding|sizes|media|crossOrigin|referrerPolicy|integrity|nonce|slot|prefetch|scroll|replace)$/;

function nameText(name: ts.Node | undefined): string {
  if (!name) return "";
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) return name.text;
  if (ts.isStringLiteral(name) || ts.isNumericLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
  if (ts.isComputedPropertyName(name)) return name.expression.getText();
  return "";
}

function calleeName(call: ts.CallExpression | ts.NewExpression): string {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  return "";
}

/** camelCase and snake_case to words: "payvifyFeeLabel" -> "payvify fee label". */
function words(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase();
}

/** Short string values of the entity-like siblings of a property (name, title, provider...). */
function siblingEntities(obj: ts.ObjectLiteralExpression, self: ts.Node): string {
  const out: string[] = [];
  for (const p of obj.properties) {
    if (p === self || !ts.isPropertyAssignment(p)) continue;
    const key = nameText(p.name);
    if (!ENTITY_NAME.test(key)) continue;
    const v = p.initializer;
    if ((ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v)) && v.text.length <= 100) out.push(v.text);
  }
  return out.join(" | ");
}

interface Placement {
  editable: boolean;
  why?: string;
  hint: string;
  skip?: boolean;
}

/** Walks up from a string to the construct that gives it meaning. */
function placementOf(node: ts.Node): Placement {
  let child: ts.Node = node;
  let parent = node.parent;
  const hints: string[] = [];
  let why: string | undefined;
  for (let depth = 0; parent && depth < 12; depth++) {
    if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isImportTypeNode(parent) || ts.isExternalModuleReference(parent)) {
      return { editable: false, hint: "", skip: true };
    }
    if (ts.isLiteralTypeNode(parent)) return { editable: false, hint: "", skip: true };
    if (
      (ts.isPropertyAssignment(parent) ||
        ts.isPropertySignature(parent) ||
        ts.isPropertyDeclaration(parent) ||
        ts.isMethodDeclaration(parent) ||
        ts.isEnumMember(parent) ||
        ts.isGetAccessorDeclaration(parent) ||
        ts.isSetAccessorDeclaration(parent)) &&
      parent.name === child
    ) {
      return { editable: false, hint: "", skip: true };
    }
    if (ts.isExpressionStatement(parent) && ts.isStringLiteral(child) && parent.parent && (ts.isSourceFile(parent.parent) || ts.isBlock(parent.parent))) {
      // A directive such as "use client".
      if (/^use [a-z]+$/.test((child as ts.StringLiteral).text)) return { editable: false, hint: "", skip: true };
    }
    if (ts.isElementAccessExpression(parent) && parent.argumentExpression === child) return { editable: false, hint: "", skip: true };
    if (ts.isTaggedTemplateExpression(parent)) {
      why ??= "tagged template";
    }
    if (ts.isCaseClause(parent)) {
      why ??= "compared in code (case label)";
    }
    if (
      ts.isBinaryExpression(parent) &&
      [
        ts.SyntaxKind.EqualsEqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsEqualsToken,
        ts.SyntaxKind.EqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsToken,
      ].includes(parent.operatorToken.kind)
    ) {
      why ??= "compared in code";
    }
    if (ts.isJsxAttribute(parent)) {
      const attr = nameText(parent.name);
      if (SKIP_ATTRIBUTES.test(attr)) return { editable: false, hint: "", skip: true };
      const element = parent.parent?.parent;
      const tag = element && (ts.isJsxOpeningElement(element) || ts.isJsxSelfClosingElement(element)) ? element.tagName.getText() : "";
      hints.push(words(attr), tag);
      return { editable: false, why: why ?? `JSX attribute ${attr}: pass the text through t() or applySettingsText`, hint: hints.join(" ") };
    }
    if (ts.isJsxExpression(parent)) {
      const holder = parent.parent;
      if (holder && ts.isJsxAttribute(holder)) {
        child = parent;
        parent = holder;
        continue;
      }
      return { editable: false, why: why ?? "JSX child expression: wrap it in t() or applySettingsText", hint: hints.join(" ") };
    }
    if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
      const callee = calleeName(parent);
      if (parent.arguments?.some((a) => a === child)) {
        if (PATTERN_CALLEES.test(callee)) why ??= `used as a pattern in code (${callee})`;
        else if (MESSAGE_CALLEES.test(callee)) why ??= `${callee} message: format it from the live value`;
        hints.push(words(callee));
        return { editable: !why, why, hint: hints.join(" ") };
      }
      return { editable: !why, why, hint: hints.join(" ") };
    }
    if (ts.isPropertyAssignment(parent) || ts.isShorthandPropertyAssignment(parent)) {
      const key = nameText(parent.name);
      if (MATCH_NAME.test(key)) why ??= `match pattern (${key}): must stay as the text it matches`;
      else if (CODE_NAME.test(key)) why ??= `code sample (${key})`;
      hints.push(words(key));
      const obj = parent.parent;
      if (obj && ts.isObjectLiteralExpression(obj)) {
        const siblings = siblingEntities(obj, parent);
        if (siblings) hints.push(siblings);
      }
      return { editable: !why, why, hint: hints.join(" ") };
    }
    if (ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isPropertyDeclaration(parent) || ts.isBindingElement(parent)) {
      const name = nameText(parent.name);
      if (CODE_NAME.test(name)) why ??= `code sample (${name})`;
      hints.push(words(name));
      return { editable: !why, why, hint: hints.join(" ") };
    }
    if (ts.isReturnStatement(parent) || ts.isExportAssignment(parent) || ts.isArrowFunction(parent)) {
      return { editable: !why, why, hint: hints.join(" ") };
    }
    child = parent;
    parent = parent.parent;
  }
  return { editable: !why, why, hint: hints.join(" ") };
}

// ---------------------------------------------------------------------------

function scriptKind(file: string): ts.ScriptKind {
  if (/\.tsx$/.test(file)) return ts.ScriptKind.TSX;
  if (/\.jsx$/.test(file)) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/** The text pieces of a file, in source order. */
export function collectStringPieces(file: string, source: string): StringPiece[] {
  if (!isScriptFile(file)) {
    return [{ kind: "text", text: source.replace(/\r\n/g, "\n"), rawStart: 0, rawEnd: source.length, line: 1, editable: true, hint: "" }];
  }
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind(file));
  const pieces: StringPiece[] = [];
  const lineOf = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  // API routes answer with JSON that never passes through applySettingsText.
  const apiRoute = repoPath(file).startsWith("src/app/api/");

  const addLiteral = (cooked: string, rawStart: number, rawEnd: number, kind: PieceKind, template: boolean, place: Placement) => {
    const raw = source.slice(rawStart, rawEnd);
    const decoded = decodeWithMap(raw, template);
    const mapped = decoded !== null && decoded.cooked === cooked;
    const why =
      place.why ??
      (apiRoute ? "API route: format the message from the live value; a token would reach the response raw" : undefined) ??
      (mapped ? undefined : "escapes could not be mapped");
    pieces.push({
      kind,
      text: cooked,
      rawStart,
      rawEnd,
      line: lineOf(rawStart),
      editable: place.editable && mapped && !apiRoute,
      why,
      hint: place.hint,
      map: mapped ? decoded.map : undefined,
      template,
    });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node)) {
      const place = placementOf(node);
      if (!place.skip) {
        const start = node.getStart(sf);
        const inJsxAttr = node.parent && ts.isJsxAttribute(node.parent);
        if (inJsxAttr) {
          // JSX attribute strings have no escapes: the raw text is the value.
          pieces.push({
            kind: "jsx-attr",
            text: decodeEntities(node.text),
            rawStart: start + 1,
            rawEnd: node.end - 1,
            line: lineOf(start),
            editable: false,
            why: place.why,
            hint: place.hint,
          });
        } else {
          addLiteral(node.text, start + 1, node.end - 1, "string", false, place);
        }
      }
      return;
    }
    if (ts.isNoSubstitutionTemplateLiteral(node)) {
      const place = placementOf(node);
      if (!place.skip) addLiteral(node.text, node.getStart(sf) + 1, node.end - 1, "string", true, place);
      return;
    }
    if (ts.isTemplateExpression(node)) {
      const place = placementOf(node);
      if (!place.skip) {
        const head = node.head;
        addLiteral(head.text, head.getStart(sf) + 1, head.end - 2, "template-part", true, place);
        for (const span of node.templateSpans) {
          visit(span.expression);
          const lit = span.literal;
          const isTail = ts.isTemplateTail(lit);
          addLiteral(lit.text, lit.getStart(sf) + 1, lit.end - (isTail ? 1 : 2), "template-part", true, place);
        }
      } else {
        for (const span of node.templateSpans) visit(span.expression);
      }
      return;
    }
    if (ts.isJsxText(node)) {
      if (node.containsOnlyTriviaWhiteSpaces) return;
      const text = normalizeJsxText(node.text);
      if (!text.trim()) return;
      const start = node.getStart(sf);
      const element = node.parent && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent)) ? node.parent : undefined;
      const tag = element && ts.isJsxElement(element) ? element.openingElement.tagName.getText() : "";
      pieces.push({
        kind: "jsx-text",
        text,
        rawStart: start,
        rawEnd: node.end,
        line: lineOf(start),
        editable: false,
        why: "JSX text: rewrite it as an expression with the values (t(), <SettingsText />, props)",
        hint: tag,
      });
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return pieces;
}

/** A function from a source offset to its 1-based line. */
export function lineLookup(source: string): (pos: number) => number {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 10) starts.push(i + 1);
  return (pos: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/** Line of a decoded index inside a piece (the piece's first line for JSX text). */
export function lineOfIndex(lineAt: (pos: number) => number, piece: StringPiece, index: number): number {
  if (piece.kind === "text") return 1 + (piece.text.slice(0, index).match(/\n/g)?.length ?? 0);
  if (piece.map) return lineAt(piece.rawStart + (piece.map[index] ?? 0));
  return piece.line;
}
