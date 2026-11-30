/**
 * Runs a command as a child process with a hard time limit. When the limit is
 * reached the whole process tree is killed (taskkill /T on Windows, the
 * process group elsewhere), so a hung grandchild cannot outlive the check.
 */
import { spawn, spawnSync } from "node:child_process";

export interface CommandResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
  /** Set when the command could not be started at all. */
  startError?: string;
}

export interface CommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** Output kept per stream; the tail is kept when it is longer. */
  maxOutputBytes?: number;
  /** Print the child's output as it arrives (the runner does, for suites). */
  echo?: boolean;
  /** Prefix for echoed lines. */
  echoPrefix?: string;
  /** Called with the child's pid once it started (to stop it on Ctrl+C). */
  onSpawn?: (pid: number) => void;
}

/** Kills a process and everything it started. */
export function killTree(pid: number): void {
  if (!pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
}

function appendCapped(current: string, chunk: string, cap: number): string {
  const next = current + chunk;
  return next.length > cap ? next.slice(next.length - cap) : next;
}

export function runCommand(command: string, args: string[], options: CommandOptions): Promise<CommandResult> {
  const cap = options.maxOutputBytes ?? 4 * 1024 * 1024;
  const started = Date.now();
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        // A process group of its own, so the tree can be killed (POSIX).
        detached: process.platform !== "win32",
      });
    } catch (err) {
      resolve({
        exitCode: null,
        signal: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        durationMs: Date.now() - started,
        startError: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    if (child.pid && options.onSpawn) options.onSpawn(child.pid);
    const echo = (prefix: string, text: string) => {
      if (!options.echo) return;
      for (const line of text.split(/\r?\n/)) {
        if (line.length) process.stdout.write(`${prefix}${line}\n`);
      }
    };
    let stdoutPartial = "";
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout = appendCapped(stdout, chunk, cap);
      if (options.echo) {
        const textChunk = stdoutPartial + chunk;
        const cut = textChunk.lastIndexOf("\n");
        if (cut >= 0) {
          echo(options.echoPrefix ?? "", textChunk.slice(0, cut));
          stdoutPartial = textChunk.slice(cut + 1);
        } else {
          stdoutPartial = textChunk;
        }
      }
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr = appendCapped(stderr, chunk, cap);
    });

    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) killTree(child.pid);
    }, options.timeoutMs);

    const done = (exitCode: number | null, signal: NodeJS.Signals | null, startError?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (stdoutPartial) echo(options.echoPrefix ?? "", stdoutPartial);
      resolve({ exitCode, signal, stdout, stderr, timedOut, durationMs: Date.now() - started, startError });
    };
    child.on("error", (err) => done(null, null, err.message));
    child.on("close", (code, signal) => done(code, signal));
  });
}

/** `node <args>` with the same Node binary that runs the verifier. */
export function runNode(args: string[], options: CommandOptions): Promise<CommandResult> {
  return runCommand(process.execPath, args, options);
}

/** The last `n` non-empty lines of a text. */
export function tailLines(text: string, n: number): string {
  const all = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  return all.slice(Math.max(0, all.length - n)).join("\n");
}
