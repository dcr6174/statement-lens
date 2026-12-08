/** Extract text lines from a PDF with pdf.js, in the browser, without uploading it. */
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

interface Item { str: string; x: number; y: number; w: number }

export async function extractPdfText(data: ArrayBuffer, password?: string): Promise<string> {
  const doc = await pdfjs.getDocument({ data, password, isEvalSupported: false }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items: Item[] = [];
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width });
    }
    // Group items into rows by y (within 2.5pt), top to bottom, then left to right.
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: Item[][] = [];
    for (const it of items) {
      const row = rows[rows.length - 1];
      if (row && Math.abs(row[0].y - it.y) <= 2.5) row.push(it);
      else rows.push([it]);
    }
    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      let line = '';
      let end = -Infinity;
      for (const it of row) {
        const gap = it.x - end;
        line += line ? (gap > 12 ? '   ' : gap > 1 ? ' ' : '') : '';
        line += it.str;
        end = it.x + it.w;
      }
      pages.push(line);
    }
    page.cleanup();
  }
  await doc.destroy();
  return pages.join('\n');
}
