import {
  BLEED_MM, CARD_HEIGHT_MM, CARD_WIDTH_MM, EMPLOYEE_ID_SIZE_PT, JOB_TITLE_SIZE_PT, JOB_TITLE_TRACKING_PT,
  LOGO_HEIGHT_MM, MM_TO_VIEWBOX, NAME_SIZE_PT, NAME_TRACKING_PT, PADDING_BOTTOM_MM, PADDING_TOP_MM,
  PADDING_X_MM, PAGE_HEIGHT_MM, PAGE_WIDTH_MM, PHOTO_RATIO_HEIGHT, PHOTO_RATIO_WIDTH, PT_TO_VIEWBOX,
} from './geometry.js';
import { KODE_LOGO_ASPECT, KODE_LOGO_INNER_SVG, KODE_LOGO_VIEWBOX } from './logo.js';
import { measureText, wrapText } from './metrics.js';
import type { CardTheme } from './theme.js';

export type CardData = {
  firstName: string;
  lastName: string;
  jobTitle: string;
  employeeId: string;
  /// The photo as a URL the renderer can load: a data URL for the print file, or an authorised
  /// portal URL for the on-screen preview. Left out while a request has no photo yet.
  photoUrl?: string;
};

export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]!);
}

const FONT_STACK = 'Montserrat, Arial, sans-serif';

/// Draws the front of the card as one SVG.
///
/// Everything except the photo is vector: text stays text in the PDF, so it prints at the
/// printer's full resolution instead of being turned into pixels. The viewBox is in tenths of a
/// millimetre and covers the card plus its bleed.
export function renderCardFrontSvg(data: CardData, theme: CardTheme): string {
  const width = PAGE_WIDTH_MM * MM_TO_VIEWBOX;
  const height = PAGE_HEIGHT_MM * MM_TO_VIEWBOX;
  const bleed = BLEED_MM * MM_TO_VIEWBOX;

  const contentX = bleed + PADDING_X_MM * MM_TO_VIEWBOX;
  const contentWidth = CARD_WIDTH_MM * MM_TO_VIEWBOX - 2 * PADDING_X_MM * MM_TO_VIEWBOX;

  const photoY = bleed + PADDING_TOP_MM * MM_TO_VIEWBOX;
  const photoHeight = (contentWidth * PHOTO_RATIO_HEIGHT) / PHOTO_RATIO_WIDTH;

  const jobTitleSize = JOB_TITLE_SIZE_PT * PT_TO_VIEWBOX;
  const nameSize = NAME_SIZE_PT * PT_TO_VIEWBOX;
  const employeeIdSize = EMPLOYEE_ID_SIZE_PT * PT_TO_VIEWBOX;
  const jobTitleTracking = JOB_TITLE_TRACKING_PT * PT_TO_VIEWBOX;
  const nameTracking = NAME_TRACKING_PT * PT_TO_VIEWBOX;

  // 1.8 mm below the photo, then 1.5 mm between the title block and the name.
  const jobTitleBaseline = photoY + photoHeight + 18 + jobTitleSize * 0.85;
  const jobTitleLines = wrapText(data.jobTitle.toUpperCase(), { maxWidth: contentWidth, maxLines: 2, fontSize: jobTitleSize, weight: 500, letterSpacing: jobTitleTracking });
  const jobTitleLineHeight = jobTitleSize * 1.1;
  const nameFirstBaseline = jobTitleBaseline + (jobTitleLines.length - 1) * jobTitleLineHeight + 15 + nameSize * 0.9;
  const nameSecondBaseline = nameFirstBaseline + nameSize;

  const footerBaseline = bleed + CARD_HEIGHT_MM * MM_TO_VIEWBOX - PADDING_BOTTOM_MM * MM_TO_VIEWBOX;
  const logoHeight = LOGO_HEIGHT_MM * MM_TO_VIEWBOX;
  const logoWidth = logoHeight * KODE_LOGO_ASPECT;
  const dividerY = footerBaseline - logoHeight - 12;

  const photo = data.photoUrl
    ? `<image x="${contentX}" y="${photoY}" width="${contentWidth}" height="${photoHeight}" preserveAspectRatio="xMidYMin slice" href="${escapeXml(data.photoUrl)}"/>`
    : `<rect x="${contentX}" y="${photoY}" width="${contentWidth}" height="${photoHeight}" fill="#E6E6E6"/>`
      + `<text x="${contentX + contentWidth / 2}" y="${photoY + photoHeight / 2}" font-family="${FONT_STACK}" font-size="26" font-weight="800" fill="#999999" text-anchor="middle">PHOTO</text>`;

  const jobTitleTspans = jobTitleLines
    .map((line, index) => `<tspan x="${contentX}" dy="${index === 0 ? 0 : jobTitleLineHeight}">${escapeXml(line)}</tspan>`)
    .join('');

  const nameLines = [data.firstName, data.lastName].map((line) => fitNameLine(line.toUpperCase(), contentWidth, nameSize, nameTracking));

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round(width)} ${round(height)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Staff card front">`,
    `<rect x="0" y="0" width="${round(width)}" height="${round(height)}" fill="#FFFFFF"/>`,
    photo,
    `<text x="${contentX}" y="${round(jobTitleBaseline)}" font-family="${FONT_STACK}" font-size="${round(jobTitleSize)}" font-weight="500" letter-spacing="${round(jobTitleTracking)}" fill="${theme.jobTitleColor}">${jobTitleTspans}</text>`,
    `<text x="${contentX}" y="${round(nameFirstBaseline)}" font-family="${FONT_STACK}" font-size="${round(nameLines[0]!.fontSize)}" font-weight="800" letter-spacing="${round(nameTracking)}" fill="${theme.nameColor}">${escapeXml(nameLines[0]!.text)}</text>`,
    `<text x="${contentX}" y="${round(nameSecondBaseline)}" font-family="${FONT_STACK}" font-size="${round(nameLines[1]!.fontSize)}" font-weight="800" letter-spacing="${round(nameTracking)}" fill="${theme.nameColor}">${escapeXml(nameLines[1]!.text)}</text>`,
    `<line x1="${contentX}" y1="${round(dividerY)}" x2="${round(contentX + contentWidth)}" y2="${round(dividerY)}" stroke="${theme.nameColor}" stroke-width="2.5" opacity="0.9"/>`,
    logoSvg({ x: contentX, y: footerBaseline - logoHeight, width: logoWidth, height: logoHeight, color: theme.nameColor, align: 'xMinYMid' }),
    `<text x="${round(contentX + contentWidth)}" y="${round(footerBaseline)}" font-family="${FONT_STACK}" font-size="${round(employeeIdSize)}" font-weight="500" fill="${theme.nameColor}" text-anchor="end">${escapeXml(data.employeeId)}</text>`,
    '</svg>',
  ].join('');
}

/// Draws the back: a solid colour with the wordmark centred. The background is a filled rectangle
/// rather than a CSS background, so it still prints when "background graphics" is switched off.
export function renderCardBackSvg(theme: CardTheme): string {
  const width = PAGE_WIDTH_MM * MM_TO_VIEWBOX;
  const height = PAGE_HEIGHT_MM * MM_TO_VIEWBOX;
  const logoWidth = CARD_WIDTH_MM * MM_TO_VIEWBOX * 0.4;
  const logoHeight = logoWidth / KODE_LOGO_ASPECT;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round(width)} ${round(height)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Staff card back">`,
    `<rect x="0" y="0" width="${round(width)}" height="${round(height)}" fill="${theme.backBackground}"/>`,
    logoSvg({ x: (width - logoWidth) / 2, y: (height - logoHeight) / 2, width: logoWidth, height: logoHeight, color: theme.backLogoColor, align: 'xMidYMid' }),
    '</svg>',
  ].join('');
}

function logoSvg(options: { x: number; y: number; width: number; height: number; color: string; align: 'xMinYMid' | 'xMidYMid' }): string {
  return `<svg x="${round(options.x)}" y="${round(options.y)}" width="${round(options.width)}" height="${round(options.height)}" viewBox="${KODE_LOGO_VIEWBOX}" preserveAspectRatio="${options.align} meet" fill="${options.color}">${KODE_LOGO_INNER_SVG}</svg>`;
}

/// A long family name is reduced in size rather than running off the card. Below 70% of the normal
/// size it stops shrinking and is cut with an ellipsis instead, so the card stays readable.
function fitNameLine(text: string, maxWidth: number, fontSize: number, letterSpacing: number): { text: string; fontSize: number } {
  let size = fontSize;
  while (size > fontSize * 0.7 && measureText(text, { fontSize: size, weight: 800, letterSpacing }) > maxWidth) size -= fontSize * 0.02;
  let shortened = text;
  while (shortened.length > 1 && measureText(shortened, { fontSize: size, weight: 800, letterSpacing }) > maxWidth) {
    shortened = shortened.slice(0, -1);
  }
  return { text: shortened === text ? text : `${shortened.slice(0, -1)}…`, fontSize: size };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
