// A results table as a picture, as a phone shows it: the site's own look
// (src/app.css) at a phone's width and proportions, with the columns the
// phone keeps. The near-black ground, hairline rules, the condensed face for
// positions, labels and totals, amber for the total, the palette's green
// washed over a clean driver's row. Discord cannot render the site's HTML,
// so each post carries one of these as a PNG.
//
// `tableSvg` is pure (an SVG string from a table spec) so it can be tested;
// `renderPng` rasterizes it with sharp at three times the size, as a phone
// does. The site's web fonts are bundled beside this file and handed to
// fontconfig, since the runtime image has no fonts of its own.
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const THEME = {
  bg: '#0e0e0e', border: '#262626', ruleStrong: '#3a3a3a',
  text: '#e8e5de', muted: '#8f8c85', accent: '#f4a102', green: '#86b584', red: '#d98b73',
};
const DISPLAY = "'Barlow Condensed', 'Oswald', Arial, sans-serif";
const BODY = "'Inter', Arial, sans-serif";

// A phone's CSS pixels: the site's phone gutter is 1.2rem.
export const WIDTH = 420;
export const SCALE = 3;
const PAD = 19;
const CELL_PAD = 8;
const HEAD_H = 34; // the label row
const ROW_H = 44;
const LINE = 19; // a second line of a wrapped name

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Rough text widths: Inter runs about 0.56em a character, the condensed face about 0.44em.
const bodyWidth = (s, size) => String(s ?? '').length * size * 0.56;
const displayWidth = (s, size) => String(s ?? '').length * size * 0.44;

// A name wrapped to at most two lines in `width`, as the phone's td.drv
// wraps (white-space: normal); past two lines the rest is clipped.
function wrap(text, width, measure) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && measure(next) > width) { lines.push(line); line = w; } else line = next;
    if (lines.length === 2) break;
  }
  if (lines.length < 2 && line) lines.push(line);
  return lines;
}

/**
 * A cell: { text, style, chg? }. Styles, as the site's classes:
 *   pos    — the position, condensed and muted; `chg` ({ text, up }) sits beside it in green or red
 *   drv    — a driver's name in Inter (the results list)
 *   drvd   — a driver's name in the condensed face (the standings and stake pages)
 *   num    — a figure in Inter, tabular
 *   numd   — a figure in the condensed face (the stake page's rate)
 *   inc    — incidents per corner in Inter (a result)
 *   incd   — incidents per corner, condensed and muted (the standings)
 *   total  — the total in amber, condensed and bold
 *   prov   — a provisional total: muted, condensed, italic (the stake page's .prov)
 *   muted  — a dash or an absent figure
 * A column: { head, width, align: 'left' | 'right' }; one without a width takes the rest.
 * A row: { cells: [cell], clean?: level in (0, 1] }.
 */
export function tableSvg({ label, title, meta, columns, rows }) {
  const fixed = columns.reduce((n, c) => n + (c.width ?? 0), 0);
  const flex = columns.filter((c) => !c.width).length;
  const inner = WIDTH - 2 * PAD;
  const flexW = flex ? Math.max(80, (inner - fixed) / flex) : 0;
  const widths = columns.map((c) => c.width ?? flexW);
  const xs = [];
  let x = PAD;
  for (const w of widths) { xs.push(x); x += w; }

  // The header block: the amber label, the title, the meta line.
  let y = PAD + 6;
  const head = [];
  if (label) { head.push(`<text x="${PAD}" y="${y + 11}" font-family="${DISPLAY}" font-weight="500" font-size="11" letter-spacing="1.5" fill="${THEME.accent}">${esc(String(label).toUpperCase())}</text>`); y += 20; }
  if (title) { head.push(`<text x="${PAD}" y="${y + 23}" font-family="${DISPLAY}" font-weight="500" font-size="26" fill="${THEME.text}">${esc(title)}</text>`); y += 32; }
  if (meta) {
    // The meta line wraps to two lines as a phone wraps it.
    for (const line of wrap(meta, inner, (s) => bodyWidth(s, 12.5))) { head.push(`<text x="${PAD}" y="${y + 12}" font-family="${BODY}" font-size="12.5" fill="${THEME.muted}">${esc(line)}</text>`); y += 18; }
  }
  if (head.length) y += 14;

  // The label row.
  const parts = [];
  const tableTop = y;
  for (const [i, c] of columns.entries()) {
    const right = c.align === 'right';
    const tx = right ? xs[i] + widths[i] - CELL_PAD : xs[i] + CELL_PAD;
    parts.push(`<text x="${tx}" y="${y + 22}" text-anchor="${right ? 'end' : 'start'}" font-family="${DISPLAY}" font-weight="500" font-size="11" letter-spacing="1.4" fill="${THEME.muted}">${esc(String(c.head).toUpperCase())}</text>`);
  }
  y += HEAD_H;
  parts.push(`<line x1="${PAD}" x2="${WIDTH - PAD}" y1="${y}" y2="${y}" stroke="${THEME.ruleStrong}" stroke-width="1"/>`);

  const defs = [];
  rows.forEach((row, r) => {
    // A wrapped name makes its row taller.
    const nameLines = row.cells.map((cell, i) => {
      if (cell?.style !== 'drv' && cell?.style !== 'drvd') return null;
      const measure = cell.style === 'drv' ? (s) => bodyWidth(s, 15.5) : (s) => displayWidth(s, 17.5);
      return wrap(cell.text, widths[i] - 2 * CELL_PAD, measure);
    });
    const tall = nameLines.some((l) => l && l.length > 1);
    const rowH = ROW_H + (tall ? LINE : 0);
    const top = y;
    const mid = top + rowH / 2;
    if (row.clean > 0) {
      // tr.clean: the green at a quarter strength at most, fading out by 85% of the width.
      const a = Math.min(1, row.clean) * 0.25;
      defs.push(`<linearGradient id="g${r}" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${THEME.green}" stop-opacity="${a.toFixed(3)}"/><stop offset="0.85" stop-color="${THEME.green}" stop-opacity="0"/></linearGradient>`);
      parts.push(`<rect x="${PAD}" y="${top}" width="${inner}" height="${rowH}" fill="url(#g${r})"/>`);
    }
    row.cells.forEach((cell, i) => {
      const c = columns[i];
      const right = c.align === 'right';
      const left = xs[i] + CELL_PAD, rightEdge = xs[i] + widths[i] - CELL_PAD;
      const anchor = right ? 'end' : 'start';
      const tx = right ? rightEdge : left;
      const text = cell?.text ?? '';
      const line = (y, font, size, fill, extra = '') => parts.push(`<text x="${tx}" y="${y}" text-anchor="${anchor}" font-family="${font}" font-size="${size}" fill="${fill}" ${extra}>${esc(text)}</text>`);
      switch (cell?.style) {
        case 'pos':
          parts.push(`<text x="${left}" y="${mid + 5.5}" font-family="${DISPLAY}" font-weight="500" font-size="16" fill="${THEME.muted}">${esc(text)}</text>`);
          if (cell.chg?.text) parts.push(`<text x="${left + 22}" y="${mid + 4.5}" font-family="${DISPLAY}" font-size="11.5" fill="${cell.chg.up ? THEME.green : THEME.red}">${esc(cell.chg.text)}</text>`);
          break;
        case 'drv':
        case 'drvd': {
          const lines = nameLines[i];
          const font = cell.style === 'drv' ? BODY : DISPLAY;
          const size = cell.style === 'drv' ? 15.5 : 17.5;
          const weight = cell.style === 'drv' ? 400 : 500;
          const y0 = mid + 5.5 - (lines.length > 1 ? LINE / 2 : 0);
          lines.forEach((l, k) => parts.push(`<text x="${left}" y="${(y0 + k * LINE).toFixed(1)}" font-family="${font}" font-weight="${weight}" font-size="${size}" letter-spacing="${cell.style === 'drvd' ? 0.35 : 0}" fill="${THEME.text}" clip-path="url(#c${i})">${esc(l)}</text>`));
          break;
        }
        case 'total':
          line(mid + 6, DISPLAY, 18, THEME.accent, 'font-weight="600"');
          break;
        case 'prov':
          line(mid + 6, DISPLAY, 18, THEME.muted, 'font-weight="500" font-style="italic"');
          parts.push(`<line x1="${(tx - displayWidth(text, 18)).toFixed(1)}" x2="${tx}" y1="${mid + 10.5}" y2="${mid + 10.5}" stroke="${THEME.muted}" stroke-width="1" stroke-dasharray="1 2"/>`);
          break;
        case 'numd':
          line(mid + 5.5, DISPLAY, 17, THEME.text, 'font-weight="500"');
          break;
        case 'incd':
          line(mid + 5.5, DISPLAY, 17, THEME.muted, 'font-weight="500"');
          break;
        case 'muted':
          line(mid + 5.5, BODY, 15, THEME.muted);
          break;
        default:
          line(mid + 5.5, BODY, 15, THEME.text);
      }
    });
    y += rowH;
    if (r < rows.length - 1) parts.push(`<line x1="${PAD}" x2="${WIDTH - PAD}" y1="${y}" y2="${y}" stroke="${THEME.border}" stroke-width="1"/>`);
  });
  if (!rows.length) {
    parts.push(`<text x="${PAD + CELL_PAD}" y="${y + 27}" font-family="${BODY}" font-size="15" fill="${THEME.muted}">Nothing to show yet.</text>`);
    y += ROW_H;
  }
  const height = y + PAD;
  // Each column clips its own text, so a long name never runs into the next figure.
  for (const [i, w] of widths.entries()) defs.push(`<clipPath id="c${i}"><rect x="${xs[i]}" y="${tableTop}" width="${w}" height="${height - tableTop}"/></clipPath>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">`
    + `<defs>${defs.join('')}</defs>`
    + `<rect width="${WIDTH}" height="${height}" fill="${THEME.bg}"/>`
    + head.join('') + parts.join('')
    + '</svg>';
}

// ---- Rasterizing ----
// The bundled fonts live beside this module in the source tree; the runtime
// image copies src/lib/server as-is (see Dockerfile), so the path is resolved
// from the working directory, as og.js resolves the logo.
const FONT_DIR = resolve('src/lib/server/discord/fonts');
let fontsReady = null;
async function prepareFonts() {
  if (process.env.FONTCONFIG_FILE) return;
  const dir = join(tmpdir(), 'arc-fontconfig');
  await mkdir(join(dir, 'cache'), { recursive: true });
  const conf = join(dir, 'fonts.conf');
  await writeFile(conf, `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig>\n  <dir>${esc(FONT_DIR)}</dir>\n  <cachedir>${esc(join(dir, 'cache'))}</cachedir>\n  <config></config>\n</fontconfig>\n`);
  process.env.FONTCONFIG_FILE = conf;
}

/** The SVG as a PNG at SCALE times the size, as a phone's screen draws it. */
export async function renderPng(svg) {
  fontsReady ??= prepareFonts();
  await fontsReady;
  // Imported after fontconfig is pointed at the bundled fonts, which it reads on first use.
  const { default: sharp } = await import('sharp');
  return sharp(Buffer.from(svg), { density: 72 * SCALE }).png().toBuffer();
}
