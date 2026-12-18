'use client';

/** Downloads text as a file named exactly `name` (the caller adds the extension). UTF-8, and a BOM for CSV so Excel shows Arabic correctly. */
export function downloadFile(name: string, text: string, mime: string): void {
  const bom = mime.startsWith('text/csv') ? String.fromCharCode(0xfeff) : '';
  const url = URL.createObjectURL(new Blob([bom + text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
