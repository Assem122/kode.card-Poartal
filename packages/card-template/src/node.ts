import { readFile } from 'node:fs/promises';
import type { EmbeddedFonts } from './print-document.js';

/// Reads the two Montserrat files that ship with this package and returns them as data URLs, so
/// the print document carries its fonts and needs no network access.
///
/// Node only: the browser gets the same files as asset URLs through its bundler.
let cached: EmbeddedFonts | undefined;

export async function loadEmbeddedFonts(): Promise<EmbeddedFonts> {
  if (cached) return cached;
  const [medium, extraBold] = await Promise.all([
    readFile(new URL('../assets/montserrat-500.woff2', import.meta.url)),
    readFile(new URL('../assets/montserrat-800.woff2', import.meta.url)),
  ]);
  cached = {
    medium: `data:font/woff2;base64,${medium.toString('base64')}`,
    extraBold: `data:font/woff2;base64,${extraBold.toString('base64')}`,
  };
  return cached;
}
