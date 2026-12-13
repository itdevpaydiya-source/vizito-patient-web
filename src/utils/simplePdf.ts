// A small, dependency-free PDF writer for one-column documents (A4, built-in Helvetica). Downloads a real .pdf file,
// unlike the print window the glass documents use. The built-in fonts have no rupee sign, so ₹ is written "Rs."
export interface PdfRow { left: string; right?: string; bold?: boolean; size?: number; muted?: boolean; rule?: boolean; gap?: number }

const W = 595, H = 842, M = 48;
const clean = (s: string) => s.replace(/₹\s?/g, 'Rs. ').replace(/[–—−]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/→/g, 'to').replace(/…/g, '...')
  .replace(/[^\x20-\x7e\xa0-\xff]/g, '');
const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

let ctx: CanvasRenderingContext2D | null = null;
/** Arial has the same widths as Helvetica; without a canvas a safe average is used. */
const width = (s: string, size: number, bold?: boolean) => {
  try {
    ctx ||= document.createElement('canvas').getContext('2d');
    if (ctx) { ctx.font = `${bold ? 'bold ' : ''}100px Arial, Helvetica, sans-serif`; return (ctx.measureText(s).width * size) / 100; }
  } catch { /* no canvas */ }
  return s.length * size * (bold ? 0.58 : 0.53);
};
const wrap = (s: string, size: number, max: number, bold?: boolean) => {
  const out: string[] = [];
  let line = '';
  for (let word of s.split(/\s+/)) {
    while (width(word, size, bold) > max && word.length > 8) { const n = Math.floor((word.length * max) / width(word, size, bold)) - 1; if (line) { out.push(line); line = ''; } out.push(word.slice(0, n)); word = word.slice(n); }
    const next = line ? `${line} ${word}` : word;
    if (line && width(next, size, bold) > max) { out.push(line); line = word; } else line = next;
  }
  return [...out, line];
};

export function buildPdf(title: string, rows: PdfRow[]): Blob {
  const pages: string[] = [];
  let body = '', y = H - M;
  const newPage = () => { if (body) pages.push(body); body = ''; y = H - M; };
  const text = (s: string, x: number, size: number, bold?: boolean, grey?: boolean) => { body += `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${grey ? '0.39 0.45 0.55' : '0.06 0.09 0.16'} rg ${x.toFixed(1)} ${y.toFixed(1)} Td (${esc(s)}) Tj ET\n`; };
  for (const r of rows) {
    const size = r.size || 11, right = r.right ? clean(r.right) : '';
    y -= r.gap || 0;
    const rightLines = right ? wrap(right, size, 320, r.bold) : [];
    const rw = Math.max(0, ...rightLines.map((l) => width(l, size, r.bold)));
    const leftLines = wrap(clean(r.left), size, W - 2 * M - (rw ? rw + 18 : 0), r.bold);
    const n = Math.max(leftLines.length, rightLines.length), lh = size * 1.45;
    if (y - n * lh < M) newPage();
    if (r.rule) { body += `0.85 0.88 0.92 RG 0.8 w ${M} ${(y + 2).toFixed(1)} m ${W - M} ${(y + 2).toFixed(1)} l S\n`; y -= 4; }
    for (let i = 0; i < n; i++) {
      y -= lh;
      if (leftLines[i]) text(leftLines[i], M, size, r.bold, r.muted);
      if (rightLines[i]) text(rightLines[i], W - M - width(rightLines[i], size, r.bold), size, r.bold, false);
    }
  }
  newPage();

  const objs: string[] = [];
  const kids = pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ');
  objs.push('<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${kids}]/Count ${pages.length}>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>',
    `<</Title(${esc(clean(title))})/Producer(Vizito)>>`);
  pages.forEach((p, i) => objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${7 + i * 2} 0 R>>`, `<</Length ${p.length}>>\nstream\n${p}endstream`));
  let pdf = '%PDF-1.4\n';
  const at: number[] = [];
  objs.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${objs.length + 1}/Root 1 0 R/Info 5 0 R>>\nstartxref\n${xref}\n%%EOF`;
  // One byte per character: every character above is Latin-1.
  return new Blob([Uint8Array.from(pdf, (c) => c.charCodeAt(0) & 0xff)], { type: 'application/pdf' });
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
