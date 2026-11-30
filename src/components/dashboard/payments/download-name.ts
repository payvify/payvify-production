/**
 * The file name a download response asks for, read from its
 * Content-Disposition header: the UTF-8 `filename*` when there is one
 * (RFC 6266, RFC 8187; the export sends it for usernames outside ASCII), else
 * the plain `filename`, else `fallback`. Slashes, backslashes and control
 * characters are replaced, so the result is only ever a file name.
 *
 * No imports: the client-side export button and unit tests use it.
 */
export function fileNameFromContentDisposition(header: string | null | undefined, fallback: string): string {
  const value = header || "";
  let name = "";

  const extended = /filename\*\s*=\s*UTF-8'[^']*'([^;\s]+)/i.exec(value);
  if (extended) {
    try {
      name = decodeURIComponent(extended[1]);
    } catch {
      name = ""; // malformed percent-encoding: use the plain name
    }
  }
  if (!name) {
    const quoted = /filename\s*=\s*"([^"]*)"/i.exec(value);
    const bare = quoted ? null : /filename\s*=\s*([^;\s"]+)/i.exec(value);
    name = quoted?.[1] ?? bare?.[1] ?? "";
  }

  // eslint-disable-next-line no-control-regex
  const safe = name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim();
  return safe && safe !== "." && safe !== ".." ? safe : fallback;
}
