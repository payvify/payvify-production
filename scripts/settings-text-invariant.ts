/**
 * Usage: npx tsx scripts/settings-text-invariant.ts [--base <git-ref>] [--files-from <list>] <file|glob> ...
 *
 *   npx tsx scripts/settings-text-invariant.ts src/lib/commercial/accept-data.ts
 *   npx tsx scripts/settings-text-invariant.ts "src/lib/integrations/platforms/*.ts"
 *   npx tsx scripts/settings-text-invariant.ts --base fa8cf8c src/lib/seed-guides-track1.ts
 *
 * For each file, compares the committed version (HEAD unless --base; read
 * with `git show <ref>:<path>`, which changes nothing) with the working copy:
 * the text pieces in order (string literals, template parts, JSX text as
 * React renders it, JSX attribute strings; any other file as one text), each
 * piece rendered at the WRITTEN values (settings-text.ts; tokens already in
 * the committed text render the same way). Prints every difference (a
 * changed text, a removed or an added string) so owners and reviewers can
 * confirm each one, any token the committed file had that is gone, and any
 * settings token still in the text after rendering (malformed, or a name
 * that does not exist).
 *
 * Exit code 0 when every file renders back to its committed text, 1 otherwise.
 * Never touches the database; reads git, writes nothing.
 */

import { spawnSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { WRITTEN_SETTINGS_TEXT_VALUES, applySettingsText, findSettingsTokens, hasSettingsTokens } from "../src/lib/settings-text";
import { ROOT, collectStringPieces, repoPath, type StringPiece } from "./settings-text-ast";

interface Piece {
  text: string;
  line: number;
}

function parseArgs(argv: string[]): { base: string; files: string[] } {
  let base = "HEAD";
  const files: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") base = argv[++i] ?? "HEAD";
    else if (a === "--files-from") {
      const list = readFileSync(resolve(argv[++i] ?? ""), "utf8");
      for (const line of list.split(/\r?\n/)) {
        const m = /^\s*-\s+(\S.*?)\s+\(\d+\)\s*$/.exec(line) ?? /^\s*([\w./[\]@-]+\.[a-z]+)\s*$/.exec(line);
        if (m) files.push(m[1]);
      }
    } else if (a === "--help" || a === "-h") {
      console.log(readFileSync(__filename, "utf8").split("*/")[0]);
      process.exit(0);
    } else files.push(a);
  }
  return { base, files };
}

function expand(patterns: string[]): string[] {
  const out: string[] = [];
  for (const p of patterns) {
    if (/[*?{]/.test(p) || (/\[/.test(p) && !existsSync(resolve(ROOT, p)))) {
      for (const f of globSync(p, { cwd: ROOT })) out.push(repoPath(f));
    } else out.push(repoPath(p));
  }
  return [...new Set(out)];
}

function committed(ref: string, path: string): string | null {
  const r = spawnSync("git", ["show", `${ref}:${path}`], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

const toPieces = (path: string, source: string, render: boolean): Piece[] =>
  collectStringPieces(path, source).map((p: StringPiece) => ({
    text: render ? applySettingsText(p.text, WRITTEN_SETTINGS_TEXT_VALUES) : p.text,
    line: p.line,
  }));

type Op = { kind: "same" | "removed" | "added"; a?: Piece; b?: Piece };

/** Alignment of two text sequences (common prefix and suffix, then LCS). */
function diff(a: Piece[], b: Piece[]): Op[] {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre].text === b[pre].text) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf].text === b[b.length - 1 - suf].text) suf++;
  const am = a.slice(pre, a.length - suf);
  const bm = b.slice(pre, b.length - suf);
  const ops: Op[] = a.slice(0, pre).map((p, i) => ({ kind: "same" as const, a: p, b: b[i] }));
  if (am.length * bm.length <= 4_000_000) {
    const n = am.length;
    const m = bm.length;
    const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i][j] = am[i].text === bm[j].text ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (am[i].text === bm[j].text) {
        ops.push({ kind: "same", a: am[i++], b: bm[j++] });
      } else if (table[i + 1][j] >= table[i][j + 1]) {
        ops.push({ kind: "removed", a: am[i++] });
      } else {
        ops.push({ kind: "added", b: bm[j++] });
      }
    }
    while (i < n) ops.push({ kind: "removed", a: am[i++] });
    while (j < m) ops.push({ kind: "added", b: bm[j++] });
  } else {
    for (const p of am) ops.push({ kind: "removed", a: p });
    for (const p of bm) ops.push({ kind: "added", b: p });
  }
  for (let k = 0; k < suf; k++) ops.push({ kind: "same", a: a[a.length - suf + k], b: b[b.length - suf + k] });
  return ops;
}

function show(text: string, max = 220): string {
  const one = JSON.stringify(text);
  return one.length > max ? `${one.slice(0, max - 4)}..."` : one;
}

/** The two texts around their first difference. */
function firstDifference(before: string, after: string): [string, string] {
  if (before.length <= 200 && after.length <= 200) return [show(before), show(after)];
  let i = 0;
  while (i < before.length && i < after.length && before[i] === after[i]) i++;
  const from = Math.max(0, i - 60);
  const cut = (s: string) => `${from > 0 ? "..." : ""}${s.slice(from, i + 80)}${s.length > i + 80 ? "..." : ""}`;
  return [`at character ${i}: ${show(cut(before), 260)}`, `at character ${i}: ${show(cut(after), 260)}`];
}

/**
 * The differences between a committed source and a working source of the
 * same file (each working string rendered at the WRITTEN values), and the
 * tokens still in the working text after rendering. Pure.
 */
export function invariantReport(path: string, oldSource: string, newSource: string): { differences: string[]; leftovers: string[] } {
  const leftovers: string[] = [];
  for (const p of collectStringPieces(path, newSource)) {
    for (const t of findSettingsTokens(applySettingsText(p.text, WRITTEN_SETTINGS_TEXT_VALUES))) leftovers.push(`L${p.line} ${t}`);
  }
  // Both sides rendered: a token already in the committed text is not a change.
  const ops = diff(toPieces(path, oldSource, true), toPieces(path, newSource, true));
  const differences: string[] = [];
  // A token that disappears freezes a value: report it even when the text is equal.
  const count = (source: string) => {
    const counts = new Map<string, number>();
    for (const p of collectStringPieces(path, source)) {
      for (const t of findSettingsTokens(p.text)) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return counts;
  };
  const before = count(oldSource);
  const after = count(newSource);
  for (const [token, n] of before) {
    const m = after.get(token) ?? 0;
    if (m < n) differences.push(`  token removed: ${token} (${n} in the committed file, ${m} now)`);
  }
  for (let k = 0; k < ops.length; k++) {
    if (ops[k].kind === "same") continue;
    // A run of removals and additions: pair them as changes.
    const removed: Op[] = [];
    const added: Op[] = [];
    while (k < ops.length && ops[k].kind !== "same") {
      if (ops[k].kind === "removed") removed.push(ops[k]);
      else added.push(ops[k]);
      k++;
    }
    k--;
    const pairs = Math.min(removed.length, added.length);
    for (let p = 0; p < pairs; p++) {
      const [a, b] = firstDifference(removed[p].a!.text, added[p].b!.text);
      differences.push(`  changed  L${removed[p].a!.line} -> L${added[p].b!.line}\n    before:   ${a}\n    rendered: ${b}`);
    }
    for (const r of removed.slice(pairs)) differences.push(`  removed  L${r.a!.line}: ${show(r.a!.text)}`);
    for (const a of added.slice(pairs)) differences.push(`  added    L${a.b!.line}: ${show(a.b!.text)}`);
  }
  return { differences, leftovers };
}

function main(): void {
  const { base, files } = parseArgs(process.argv.slice(2));
  if (files.length === 0) {
    console.error("Usage: npx tsx scripts/settings-text-invariant.ts [--base <git-ref>] [--files-from <list>] <file|glob> ...");
    process.exit(2);
  }
  let failing = 0;
  let checked = 0;
  for (const path of expand(files)) {
    const abs = resolve(ROOT, path);
    if (!existsSync(abs)) {
      console.log(`== ${path}: missing in the working copy`);
      failing++;
      continue;
    }
    checked++;
    const working = readFileSync(abs, "utf8");
    const workingPieces = collectStringPieces(path, working);
    const tokenPieces = workingPieces.filter((p) => hasSettingsTokens(p.text)).length;
    const old = committed(base, path);
    const { differences, leftovers } = invariantReport(path, old ?? working, working);
    if (old === null) {
      console.log(`== ${path}: new file (not in ${base}); ${tokenPieces} strings with tokens`);
      for (const l of leftovers) console.log(`  token left after rendering: ${l}`);
      if (leftovers.length) failing++;
      continue;
    }
    if (differences.length === 0 && leftovers.length === 0) {
      console.log(`== ${path}: renders back to ${base} (${workingPieces.length} strings, ${tokenPieces} with tokens)`);
    } else {
      failing++;
      console.log(`== ${path}: ${differences.length} differences, ${leftovers.length} tokens left after rendering`);
      for (const d of differences) console.log(d);
      for (const l of leftovers) console.log(`  token left after rendering: ${l}`);
    }
  }
  console.log(`\nSummary: ${checked} files checked against ${base}; ${failing} with differences.`);
  process.exitCode = failing > 0 ? 1 : 0;
}

if (require.main === module) main();
