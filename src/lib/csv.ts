/**
 * CSV cell encoding for exports that people open in a spreadsheet.
 *
 * Besides the usual quoting, a cell that starts with `=`, `+`, `-`, `@`, a tab
 * or a carriage return is treated by Excel, Sheets and LibreOffice as a formula.
 * Exported cells include text that strangers can set (a payment note, a claimed
 * wallet address), so such a cell is prefixed with an apostrophe, which
 * spreadsheets display as plain text. Plain numbers such as `-12.50` are left
 * alone so they stay numeric.
 */
export function toCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);

  const isPlainNumber = /^[+-]?\d+(\.\d+)?$/.test(text);
  if (!isPlainNumber && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }

  if (/[",\n\r]/.test(text) || /^\s|\s$/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsvRow(values: readonly unknown[]): string {
  return values.map(toCsvCell).join(",");
}
