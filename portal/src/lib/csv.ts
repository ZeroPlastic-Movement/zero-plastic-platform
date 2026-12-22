function csvCell(value: string): string {
  // Quote every cell, and stop spreadsheet apps from running values as formulas.
  const safe = /^(=|@|[+\-](?!\d))/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Save rows as a CSV file in the browser. */
export function downloadCsv(
  filename: string,
  header: string[],
  rows: string[][],
): void {
  const lines = rows.map((row) => row.map(csvCell).join(","));
  const blob = new Blob([[header.join(","), ...lines].join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
