import { DEFAULT_LEVEL_COLOR_RULES, cardTheme, resolveCardTheme, type CardTheme, type LevelColorRule } from '@kode/card-template';
import type { BackColor, FrontTemplate, Prisma, StaffLevel } from '../../generated/prisma/client.js';
import { prisma } from '../../db/prisma.js';

/// The Admin-managed level colour rules, with the agreed defaults as a fallback for any level that
/// has no row yet.
export async function levelColorRules(tx?: Prisma.TransactionClient): Promise<LevelColorRule[]> {
  const db = tx ?? prisma;
  const stored = await db.levelColorRule.findMany({ orderBy: { level: 'asc' } });
  return DEFAULT_LEVEL_COLOR_RULES.map((fallback) => {
    const row = stored.find((rule) => rule.level === fallback.level);
    return row ? { level: row.level, frontTemplate: row.frontTemplate, backColor: row.backColor } : fallback;
  });
}

/// The colours a card should use.
///
/// A submitted request carries its own snapshot, taken when it was submitted, and that always
/// wins. A draft has no snapshot yet, so the current rules are used for the preview.
export async function themeForRequest(
  request: { staffLevel: StaffLevel; frontTemplate: FrontTemplate | null; backColor: BackColor | null },
  tx?: Prisma.TransactionClient,
): Promise<CardTheme> {
  if (request.frontTemplate && request.backColor) return cardTheme(request.frontTemplate, request.backColor);
  return resolveCardTheme(request.staffLevel, await levelColorRules(tx));
}
