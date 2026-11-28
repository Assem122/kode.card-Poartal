/// Text measurement for the card renderer.
///
/// The card is drawn as SVG so the PDF keeps crisp vector text, which means the job title has to
/// be wrapped by us rather than by the browser. These tables are the real advance widths of the
/// two embedded Montserrat weights (in units of the font size), read out of
/// `assets/montserrat-500.woff2` and `assets/montserrat-800.woff2`. They let the API and the
/// browser measure text identically, with no canvas and no font loading.
///
/// Generated from those files; regenerate them together if the fonts are ever replaced.

export type FontWeight = 500 | 800;

const MEDIUM_WIDTHS = new Map<number, number>([[32, 0.269], [33, 0.268], [34, 0.391], [35, 0.703], [36, 0.621], [38, 0.686], [39, 0.21], [40, 0.337], [41, 0.338], [44, 0.227], [45, 0.383], [46, 0.227], [47, 0.352], [48, 0.667], [49, 0.37], [50, 0.574], [51, 0.572], [52, 0.669], [53, 0.574], [54, 0.617], [55, 0.598], [56, 0.644], [57, 0.617], [58, 0.227], [59, 0.227], [63, 0.573], [64, 1.034], [65, 0.732], [66, 0.757], [67, 0.723], [68, 0.826], [69, 0.67], [70, 0.635], [71, 0.772], [72, 0.812], [73, 0.31], [74, 0.513], [75, 0.719], [76, 0.594], [77, 0.955], [78, 0.812], [79, 0.84], [80, 0.722], [81, 0.84], [82, 0.727], [83, 0.621], [84, 0.587], [85, 0.791], [86, 0.712], [87, 1.126], [88, 0.673], [89, 0.647], [90, 0.657], [97, 0.598], [98, 0.682], [99, 0.571], [100, 0.682], [101, 0.612], [102, 0.353], [103, 0.69], [104, 0.681], [105, 0.279], [106, 0.284], [107, 0.616], [108, 0.279], [109, 1.057], [110, 0.681], [111, 0.635], [112, 0.682], [113, 0.682], [114, 0.41], [115, 0.501], [116, 0.414], [117, 0.677], [118, 0.559], [119, 0.899], [120, 0.552], [121, 0.559], [122, 0.521], [169, 0.802], [174, 0.802], [176, 0.419], [8216, 0.227], [8217, 0.227], [8220, 0.416], [8221, 0.416], [8482, 1.029]]);
const EXTRA_BOLD_WIDTHS = new Map<number, number>([[32, 0.291], [33, 0.301], [34, 0.462], [35, 0.73], [36, 0.647], [38, 0.752], [39, 0.242], [40, 0.369], [41, 0.369], [44, 0.283], [45, 0.388], [46, 0.283], [47, 0.415], [48, 0.685], [49, 0.405], [50, 0.599], [51, 0.603], [52, 0.7], [53, 0.607], [54, 0.649], [55, 0.632], [56, 0.669], [57, 0.649], [58, 0.283], [59, 0.283], [63, 0.597], [64, 1.036], [65, 0.786], [66, 0.769], [67, 0.738], [68, 0.826], [69, 0.672], [70, 0.642], [71, 0.77], [72, 0.806], [73, 0.339], [74, 0.557], [75, 0.752], [76, 0.61], [77, 0.954], [78, 0.806], [79, 0.846], [80, 0.737], [81, 0.846], [82, 0.74], [83, 0.647], [84, 0.635], [85, 0.786], [86, 0.766], [87, 1.184], [88, 0.737], [89, 0.693], [90, 0.679], [97, 0.628], [98, 0.695], [99, 0.603], [100, 0.698], [101, 0.642], [102, 0.406], [103, 0.705], [104, 0.696], [105, 0.313], [106, 0.32], [107, 0.686], [108, 0.313], [109, 1.045], [110, 0.696], [111, 0.666], [112, 0.695], [113, 0.695], [114, 0.443], [115, 0.547], [116, 0.447], [117, 0.692], [118, 0.62], [119, 0.956], [120, 0.619], [121, 0.62], [122, 0.556], [169, 0.775], [174, 0.775], [176, 0.417], [8216, 0.283], [8217, 0.283], [8220, 0.545], [8221, 0.545], [8482, 1.056]]);

/// Width used for a character the subset does not contain, so an unexpected letter still produces
/// a sensible layout instead of a zero-width gap.
const FALLBACK_WIDTH = 0.673;

export function characterWidths(weight: FontWeight): Map<number, number> {
  return weight === 800 ? EXTRA_BOLD_WIDTHS : MEDIUM_WIDTHS;
}

/// True when every character of the text exists in the embedded font subset. The subset carries
/// basic Latin only, so an Arabic or accented name would not print.
export function isPrintableText(text: string, weight: FontWeight = 500): boolean {
  const widths = characterWidths(weight);
  return [...text].every((character) => widths.has(character.codePointAt(0)!));
}

export function unsupportedCharacters(text: string, weight: FontWeight = 500): string[] {
  const widths = characterWidths(weight);
  return [...new Set([...text].filter((character) => !widths.has(character.codePointAt(0)!)))];
}

/// Width of a string at a given font size, including letter spacing between characters.
export function measureText(text: string, options: { fontSize: number; weight: FontWeight; letterSpacing?: number }): number {
  const widths = characterWidths(options.weight);
  const characters = [...text];
  const advance = characters.reduce((total, character) => total + (widths.get(character.codePointAt(0)!) ?? FALLBACK_WIDTH), 0);
  const spacing = (options.letterSpacing ?? 0) * Math.max(0, characters.length - 1);
  return advance * options.fontSize + spacing;
}

/// Wraps the job title to at most `maxLines` lines that fit `maxWidth`, shortening the last line
/// with an ellipsis when even that is too long. A single word that cannot fit is kept on its own
/// line rather than dropped.
export function wrapText(
  text: string,
  options: { maxWidth: number; maxLines?: number; fontSize: number; weight: FontWeight; letterSpacing?: number },
): string[] {
  const maxLines = options.maxLines ?? 2;
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const fits = (candidate: string) => measureText(candidate, options) <= options.maxWidth;

  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || fits(candidate)) current = candidate;
    else { lines.push(current); current = word; }
  }
  if (current) lines.push(current);

  if (lines.length > maxLines) {
    let last = lines.slice(maxLines - 1).join(' ');
    while (last && !fits(`${last}…`)) last = last.slice(0, -1).trimEnd();
    lines.length = maxLines;
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}
