/**
 * One spreadsheet cell for a CSV the browser saves. Text that starts with = + - @ (or a tab or
 * return) would run as a formula when the file is opened in Excel or Sheets, so it gets a leading
 * apostrophe, as the API's own CSV files do. Plain numbers stay numbers.
 */
export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Rows of cells as CSV text. */
export function csvText(rows: ReadonlyArray<ReadonlyArray<unknown>>, newline = '\n'): string {
  return rows.map((row) => row.map(csvCell).join(',')).join(newline);
}
