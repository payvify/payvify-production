#!/usr/bin/env node
// Builds the downloadable plugin zips and the manifest the site reads.
//
//   node scripts/build-plugins.mjs          write public/downloads/*.zip and
//                                           src/lib/integrations/plugin-manifest.ts
//   node scripts/build-plugins.mjs --check  exit 1 if anything written above is
//                                           out of date with plugins/*/
//
// Each plugin lives in plugins/<slug>/ with a plugin.json and a package/
// folder whose CONTENTS become the root of the zip (so the folder layout the
// platform expects is decided there). Zips are deterministic: files sorted,
// fixed timestamps, text files with LF line endings, so the same sources
// always give the same bytes and SHA-256 on any machine.
import { createHash } from "node:crypto";
import { deflateRawSync, crc32 } from "node:zlib";
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PLUGINS_DIR = join(ROOT, "plugins");
const DOWNLOADS_DIR = join(ROOT, "public", "downloads");
const MANIFEST_PATH = join(ROOT, "src", "lib", "integrations", "plugin-manifest.ts");
const CHECK = process.argv.includes("--check");

const TEXT_EXT = new Set([
  ".php", ".js", ".json", ".txt", ".md", ".tpl", ".twig", ".xml", ".html", ".css",
  ".yml", ".yaml", ".ini", ".csv", ".svg", ".htaccess", ".phtml", ".less", ".sql",
]);
// 2026-01-01 00:00:00 in MS-DOS format (zip has no time zone).
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

function extOf(path) {
  const base = path.split("/").pop() || "";
  if (base === ".htaccess") return ".htaccess";
  const i = base.lastIndexOf(".");
  return i >= 0 ? base.slice(i).toLowerCase() : "";
}

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...listFiles(full));
    else if (st.isFile()) out.push(full);
  }
  return out;
}

function readNormalized(full, zipPath) {
  const raw = readFileSync(full);
  if (!TEXT_EXT.has(extOf(zipPath))) return raw;
  return Buffer.from(raw.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
}

function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const compressed = deflateRawSync(data, { level: 9 });
    const useDeflate = compressed.length < data.length;
    const body = useDeflate ? compressed : data;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(data) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4); // made by: Unix, spec 3.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38); // -rw-r--r--
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, ...centrals, end]);
}

function fail(message) {
  console.error(`build-plugins: ${message}`);
  process.exit(1);
}

const REQUIRED = ["slug", "platform", "name", "version", "fileName", "releasedAt", "requires", "testedUpTo", "changelog"];

function loadPlugins() {
  if (!existsSync(PLUGINS_DIR)) return [];
  const out = [];
  for (const slug of readdirSync(PLUGINS_DIR).sort()) {
    if (slug.startsWith("_") || slug.startsWith(".")) continue;
    const dir = join(PLUGINS_DIR, slug);
    if (!statSync(dir).isDirectory()) continue;
    const metaPath = join(dir, "plugin.json");
    if (!existsSync(metaPath)) continue;
    const meta = JSON.parse(readFileSync(metaPath, "utf8"));
    for (const key of REQUIRED) if (meta[key] === undefined) fail(`${slug}/plugin.json is missing "${key}"`);
    if (meta.slug !== slug) fail(`${slug}/plugin.json has slug "${meta.slug}"`);
    if (!/^\d+\.\d+\.\d+$/.test(meta.version)) fail(`${slug}: version must be x.y.z`);
    if (!/^[a-z0-9.-]+\.zip$/.test(meta.fileName)) fail(`${slug}: fileName must be a lowercase .zip name`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.releasedAt)) fail(`${slug}: releasedAt must be YYYY-MM-DD`);
    const pkgDir = join(dir, meta.packageRoot || "package");
    if (!existsSync(pkgDir)) fail(`${slug}: package folder not found`);
    const files = listFiles(pkgDir)
      .map((full) => ({ full, name: relative(pkgDir, full).split(sep).join("/") }))
      .filter((f) => !/(^|\/)(\.DS_Store|Thumbs\.db)$/.test(f.name))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    if (files.length === 0) fail(`${slug}: package folder is empty`);
    const entries = files.map((f) => ({ name: f.name, data: readNormalized(f.full, f.name) }));
    const zip = buildZip(entries);
    out.push({ meta, entries, zip });
  }
  return out;
}

function manifestSource(plugins) {
  const releases = plugins.map(({ meta, entries, zip }) => ({
    slug: meta.slug,
    platform: meta.platform,
    name: meta.name,
    version: meta.version,
    fileName: meta.fileName,
    downloadPath: `/downloads/${meta.fileName}`,
    sizeBytes: zip.length,
    sha256: createHash("sha256").update(zip).digest("hex"),
    releasedAt: meta.releasedAt,
    requires: meta.requires,
    testedUpTo: meta.testedUpTo,
    changelog: meta.changelog,
    files: entries.map((e) => e.name),
  }));
  return [
    "// Generated by scripts/build-plugins.mjs from plugins/*/plugin.json. Do not edit by hand:",
    "// change the plugin sources, then run `npm run build:plugins`.",
    'import type { PluginRelease } from "./types";',
    "",
    `export const PLUGIN_RELEASES: PluginRelease[] = ${JSON.stringify(releases, null, 2)};`,
    "",
    "export function getPluginRelease(slug: string): PluginRelease | undefined {",
    "  return PLUGIN_RELEASES.find((p) => p.slug === slug);",
    "}",
    "",
  ].join("\n");
}

// Optional: a plugin.json "phpModule" {file, module, constName} also writes the
// given package file into a TypeScript module, for routes that serve it as text.
function phpModuleSource(meta, entries) {
  const spec = meta.phpModule;
  const entry = entries.find((e) => e.name === spec.file);
  if (!entry) fail(`${meta.slug}: phpModule file ${spec.file} is not in the package`);
  return [
    `// Generated by scripts/build-plugins.mjs from plugins/${meta.slug}/package/${spec.file}.`,
    "// Do not edit by hand: change the plugin source, then run `npm run build:plugins`.",
    `export const ${spec.constName} = ${JSON.stringify(entry.data.toString("utf8"))};`,
    "",
  ].join("\n");
}

const plugins = loadPlugins();
const outputs = [];
for (const p of plugins) {
  outputs.push({ path: join(DOWNLOADS_DIR, p.meta.fileName), data: p.zip });
  if (p.meta.phpModule) {
    outputs.push({ path: join(ROOT, p.meta.phpModule.module), data: Buffer.from(phpModuleSource(p.meta, p.entries), "utf8") });
  }
}
outputs.push({ path: MANIFEST_PATH, data: Buffer.from(manifestSource(plugins), "utf8") });

if (CHECK) {
  const stale = outputs.filter((o) => {
    if (!existsSync(o.path)) return true;
    const current = readFileSync(o.path);
    const a = o.path.endsWith(".zip") ? current : Buffer.from(current.toString("utf8").replace(/\r\n/g, "\n"));
    return !a.equals(o.data);
  });
  if (stale.length) {
    for (const o of stale) console.error(`stale: ${relative(ROOT, o.path)}`);
    console.error("Run `npm run build:plugins` and commit the result.");
    process.exit(1);
  }
  console.log(`build-plugins: ${plugins.length} plugin(s) up to date`);
} else {
  mkdirSync(DOWNLOADS_DIR, { recursive: true });
  for (const o of outputs) writeFileSync(o.path, o.data);
  for (const p of plugins) {
    console.log(`${p.meta.slug} ${p.meta.version}  ${p.meta.fileName}  ${p.zip.length} bytes  ${p.entries.length} files`);
  }
  console.log(`build-plugins: wrote ${outputs.length} file(s)`);
}
