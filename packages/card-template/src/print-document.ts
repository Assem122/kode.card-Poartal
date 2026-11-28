import { renderCardBackSvg, renderCardFrontSvg, type CardData } from './card-svg.js';
import { PAGE_HEIGHT_MM, PAGE_WIDTH_MM } from './geometry.js';
import type { CardTheme } from './theme.js';

export type EmbeddedFonts = {
  /// Montserrat Medium and ExtraBold as `data:font/woff2;base64,...` URLs, or any URL the renderer
  /// can reach. The fonts must be embedded for Gotenberg, which has no network access to the app.
  medium: string;
  extraBold: string;
};

export type PrintCard = { data: CardData; theme: CardTheme };

/// The page that Gotenberg turns into the print PDF.
///
/// One card side per page, front then back, at card size plus bleed. `window.__CARD_READY` is set
/// once the fonts and photos have loaded, and Gotenberg is told to wait for it, so nothing is
/// printed half-drawn.
export function renderPrintDocument(cards: readonly PrintCard[], fonts: EmbeddedFonts): string {
  const pages = cards
    .map((card) => `<div class="card-page">${renderCardFrontSvg(card.data, card.theme)}</div><div class="card-page">${renderCardBackSvg(card.theme)}</div>`)
    .join('');

  const styles = `
@font-face { font-family: 'Montserrat'; font-weight: 500; font-display: block; src: url(${fonts.medium}) format('woff2'); }
@font-face { font-family: 'Montserrat'; font-weight: 800; font-display: block; src: url(${fonts.extraBold}) format('woff2'); }
@page { size: ${PAGE_WIDTH_MM}mm ${PAGE_HEIGHT_MM}mm; margin: 0; }
html, body { margin: 0; padding: 0; background: #FFFFFF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.card-page { width: ${PAGE_WIDTH_MM}mm; height: ${PAGE_HEIGHT_MM}mm; overflow: hidden; page-break-after: always; break-after: page; }
.card-page:last-child { page-break-after: auto; break-after: auto; }
.card-page > svg { display: block; width: 100%; height: 100%; }`;

  const readyScript = `
Promise.all([
  document.fonts.ready,
  ...Array.from(document.images).map((image) => image.decode().catch(() => undefined))
]).then(() => { window.__CARD_READY = true; });`;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>KODE staff cards</title><style>${styles}</style></head><body>${pages}<script>${readyScript}</script></body></html>`;
}
