/**
 * Checks on the downloadable plugins (plugins/<slug>/), shared by the static
 * suite and tests/plugins.test.ts:
 *
 * - the network/coin list in scripts/check-plugins.mjs (read from its source,
 *   since importing it would run the checks);
 * - plugin.json, held to the same rules scripts/build-plugins.mjs enforces,
 *   plus the fields scripts/check-plugins.mjs reads;
 * - which of the mainnet pairs a plugin's PHP sources name;
 * - the WooCommerce PHP that src/lib/woocommerce-plugin.ts exports.
 *
 * Reads files; never writes.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const REQUIRED_PLUGIN_FIELDS = [
  "slug",
  "platform",
  "name",
  "version",
  "fileName",
  "releasedAt",
  "requires",
  "testedUpTo",
  "changelog",
] as const;

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const TESTNET_WORDING = [/base[_ -]?sepolia/i, /testnet/i, /test tokens/i];

export interface PluginMeta {
  slug?: unknown;
  platform?: unknown;
  name?: unknown;
  version?: unknown;
  fileName?: unknown;
  releasedAt?: unknown;
  requires?: unknown;
  testedUpTo?: unknown;
  changelog?: unknown;
  minPhp?: unknown;
  phpGuard?: unknown;
  phpGuardExempt?: unknown;
  packageRoot?: unknown;
  railsCheck?: unknown;
  phpModule?: unknown;
  [key: string]: unknown;
}

export interface PluginEntry {
  slug: string;
  dir: string;
  meta: PluginMeta | null;
  /** Set when plugin.json is missing or is not JSON. */
  loadError: string | null;
}

/** The pairs listed in `const RAILS = [ ... ];` of scripts/check-plugins.mjs. */
export function parseCheckPluginsRails(source: string): string[] {
  const start = source.indexOf("const RAILS = [");
  if (start < 0) return [];
  const end = source.indexOf("];", start);
  if (end < 0) return [];
  const block = source.slice(start, end);
  return [...block.matchAll(/["']([a-z_]+:[A-Z]+)["']/g)].map((m) => m[1]);
}

/** Every folder under plugins/ that is a plugin (has, or should have, plugin.json). */
export function listPlugins(projectRoot: string): PluginEntry[] {
  const dir = join(projectRoot, "plugins");
  if (!existsSync(dir)) return [];
  const out: PluginEntry[] = [];
  for (const slug of readdirSync(dir).sort()) {
    if (slug.startsWith("_") || slug.startsWith(".")) continue;
    const full = join(dir, slug);
    if (!statSync(full).isDirectory()) continue;
    const metaPath = join(full, "plugin.json");
    if (!existsSync(metaPath)) {
      out.push({ slug, dir: full, meta: null, loadError: "plugin.json is missing" });
      continue;
    }
    try {
      out.push({ slug, dir: full, meta: JSON.parse(readFileSync(metaPath, "utf8")) as PluginMeta, loadError: null });
    } catch (err) {
      out.push({ slug, dir: full, meta: null, loadError: `plugin.json is not valid JSON: ${err instanceof Error ? err.message : String(err)}` });
    }
  }
  return out;
}

function isStringArray(value: unknown, minLength = 1): value is string[] {
  return Array.isArray(value) && value.length >= minLength && value.every((v) => typeof v === "string" && v.trim().length > 0);
}

/**
 * Problems with one plugin.json: the build-plugins.mjs rules (required fields,
 * slug equal to the folder, x.y.z version, lowercase .zip name, YYYY-MM-DD
 * release date, existing package folder) and what check-plugins.mjs reads
 * (minPhp, a phpGuard that compiles). Text fields carry no emoji and no
 * testnet wording (payvify.io has no testnet).
 */
export function validatePluginMeta(entry: PluginEntry): string[] {
  if (entry.loadError || !entry.meta) return [entry.loadError ?? "plugin.json could not be read"];
  const meta = entry.meta;
  const problems: string[] = [];
  for (const key of REQUIRED_PLUGIN_FIELDS) {
    if (meta[key] === undefined) problems.push(`missing "${key}"`);
  }
  if (meta.slug !== undefined && meta.slug !== entry.slug) problems.push(`slug is "${String(meta.slug)}", the folder is "${entry.slug}"`);
  for (const key of ["platform", "name"] as const) {
    if (meta[key] !== undefined && (typeof meta[key] !== "string" || !(meta[key] as string).trim())) problems.push(`${key} must be a non-empty string`);
  }
  if (meta.version !== undefined && !(typeof meta.version === "string" && /^\d+\.\d+\.\d+$/.test(meta.version))) {
    problems.push(`version must be x.y.z (got ${JSON.stringify(meta.version)})`);
  }
  if (meta.fileName !== undefined && !(typeof meta.fileName === "string" && /^[a-z0-9.-]+\.zip$/.test(meta.fileName))) {
    problems.push(`fileName must be a lowercase .zip name (got ${JSON.stringify(meta.fileName)})`);
  }
  if (meta.releasedAt !== undefined) {
    const ok = typeof meta.releasedAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(meta.releasedAt) && !Number.isNaN(Date.parse(`${meta.releasedAt}T00:00:00Z`));
    if (!ok) problems.push(`releasedAt must be a real YYYY-MM-DD date (got ${JSON.stringify(meta.releasedAt)})`);
  }
  for (const key of ["requires", "testedUpTo", "changelog"] as const) {
    if (meta[key] !== undefined && !isStringArray(meta[key])) problems.push(`${key} must be a non-empty list of non-empty strings`);
  }
  if (meta.minPhp !== undefined && !(typeof meta.minPhp === "string" && /^\d+\.\d+$/.test(meta.minPhp))) {
    problems.push(`minPhp must look like "7.4" (got ${JSON.stringify(meta.minPhp)})`);
  }
  if (meta.phpGuard !== undefined) {
    if (typeof meta.phpGuard !== "string") problems.push("phpGuard must be a regular expression string");
    else {
      try {
        new RegExp(meta.phpGuard);
      } catch (err) {
        problems.push(`phpGuard is not a valid regular expression: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  if (meta.phpGuardExempt !== undefined && !(Array.isArray(meta.phpGuardExempt) && meta.phpGuardExempt.every((v) => typeof v === "string"))) {
    problems.push("phpGuardExempt must be a list of file paths");
  }
  const pkgRoot = typeof meta.packageRoot === "string" && meta.packageRoot ? meta.packageRoot : "package";
  const pkgDir = join(entry.dir, pkgRoot);
  if (!existsSync(pkgDir) || !statSync(pkgDir).isDirectory()) problems.push(`package folder "${pkgRoot}" not found`);
  else if (readdirSync(pkgDir).length === 0) problems.push(`package folder "${pkgRoot}" is empty`);
  if (meta.phpModule !== undefined) {
    const spec = meta.phpModule as { file?: unknown; module?: unknown; constName?: unknown };
    if (typeof spec?.file !== "string" || typeof spec?.module !== "string" || typeof spec?.constName !== "string") {
      problems.push("phpModule needs file, module and constName strings");
    }
  }
  const text = JSON.stringify(meta);
  if (EMOJI.test(text)) problems.push("contains an emoji");
  for (const rx of TESTNET_WORDING) if (rx.test(text)) problems.push(`mentions ${rx} (payvify.io has no testnet)`);
  return problems;
}

/** Every file under a folder. */
export function listFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...listFilesRecursive(full));
    else if (st.isFile()) out.push(full);
  }
  return out;
}

/** The plugin's PHP sources joined, or "" when it has none. */
export function readPluginPhp(entry: PluginEntry): string {
  const pkgRoot = typeof entry.meta?.packageRoot === "string" && entry.meta.packageRoot ? entry.meta.packageRoot : "package";
  const pkgDir = join(entry.dir, pkgRoot);
  if (!existsSync(pkgDir)) return "";
  return listFilesRecursive(pkgDir)
    .filter((f) => f.endsWith(".php"))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
}

/** Pairs the PHP does not name as a quoted 'network:COIN' string (check-plugins.mjs's rule). */
export function missingRailsInPhp(php: string, rails: readonly string[]): string[] {
  return rails.filter((r) => !php.includes(`'${r}'`) && !php.includes(`"${r}"`));
}

/**
 * Whether the TypeScript module that a plugin.json "phpModule" generates holds
 * exactly the package file (line endings normalised, as the generator does).
 */
export function phpModuleInSync(projectRoot: string, entry: PluginEntry, exported: string | undefined): { ok: boolean; detail: string } {
  const spec = entry.meta?.phpModule as { file?: string; module?: string; constName?: string } | undefined;
  if (!spec?.file || !spec.module || !spec.constName) return { ok: false, detail: `${entry.slug} has no phpModule in plugin.json` };
  const pkgRoot = typeof entry.meta?.packageRoot === "string" && entry.meta.packageRoot ? entry.meta.packageRoot : "package";
  const filePath = join(entry.dir, pkgRoot, spec.file);
  if (!existsSync(filePath)) return { ok: false, detail: `${spec.file} is not in the package` };
  const expected = readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
  if (typeof exported !== "string") return { ok: false, detail: `${spec.module} does not export ${spec.constName}` };
  if (exported === expected) return { ok: true, detail: `${spec.module} ${spec.constName} equals ${spec.file} (${expected.length} characters)` };
  let at = 0;
  while (at < expected.length && expected[at] === exported[at]) at++;
  const line = expected.slice(0, at).split("\n").length;
  return {
    ok: false,
    detail: `${spec.module} ${spec.constName} differs from ${spec.file} from line ${line} (exported ${exported.length} characters, file ${expected.length}). Run npm run build:plugins.`,
  };
}
