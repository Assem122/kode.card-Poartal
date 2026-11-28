import { z } from 'zod';
import { BACK_COLORS, DEFAULT_LEVEL_COLOR_RULES, FRONT_TEMPLATES, STAFF_LEVELS } from '@kode/card-template';

/// Validation for the Admin screen that maps each staff level to a card front and back.
/// The colour values themselves are fixed by the card design and are never typed in.
export const levelColorRuleSchema = z.object({
  level: z.enum(STAFF_LEVELS),
  frontTemplate: z.enum(FRONT_TEMPLATES),
  backColor: z.enum(BACK_COLORS),
}).strict();

export const levelColorRulesSchema = z.object({
  rules: z.array(levelColorRuleSchema)
    .length(STAFF_LEVELS.length)
    .refine((rules) => new Set(rules.map((rule) => rule.level)).size === rules.length, 'Give exactly one rule per staff level.'),
});

export { DEFAULT_LEVEL_COLOR_RULES };
export type LevelColorRuleInput = z.infer<typeof levelColorRuleSchema>;
