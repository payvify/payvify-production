/**
 * Readers for the output of the tools the static suite runs.
 *
 * Pure.
 */

/** TypeScript errors grouped by file, from `tsc --pretty false`: "path(line,col): error TS1234: message". */
export function summariseTscOutput(output: string): { count: number; byFile: Map<string, string[]> } {
  const byFile = new Map<string, string[]>();
  let count = 0;
  for (const line of output.split(/\r?\n/)) {
    const m = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(line.trim());
    if (!m) continue;
    count++;
    const file = m[1].replace(/\\/g, "/");
    const list = byFile.get(file) ?? [];
    list.push(`${m[2]}:${m[3]} ${m[4]} ${m[5]}`);
    byFile.set(file, list);
  }
  return { count, byFile };
}

/** Counts and failing test names from node --test TAP output. */
export function summariseTap(output: string): { tests: number; pass: number; fail: number; skipped: number; failures: string[] } {
  const num = (label: string) => {
    const m = new RegExp(`^# ${label} (\\d+)`, "m").exec(output);
    return m ? Number(m[1]) : 0;
  };
  const failures: string[] = [];
  const outLines = output.split(/\r?\n/);
  for (let i = 0; i < outLines.length; i++) {
    const m = /^(\s*)not ok \d+ - (.*)$/.exec(outLines[i]);
    if (!m) continue;
    let message = "";
    for (let j = i + 1; j < Math.min(outLines.length, i + 60); j++) {
      const l = outLines[j];
      if (/^\s*(not )?ok \d+ - /.test(l)) break;
      const em = /^\s*error:\s*(.*)$/.exec(l);
      if (em) {
        message = em[1].replace(/^['"|>-]+\s*/, "").replace(/['"]$/, "").trim();
        if (!message) message = (outLines[j + 1] || "").trim();
        message = message.slice(0, 300);
        break;
      }
    }
    // A file or suite that failed only because a test inside it failed adds nothing.
    if (/subtest(s)? failed/i.test(message)) continue;
    failures.push(`${m[2]}${message ? ` -- ${message}` : ""}`);
  }
  return { tests: num("tests"), pass: num("pass"), fail: num("fail"), skipped: num("skipped"), failures };
}
