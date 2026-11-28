/// Card colours, and the rule that turns a staff level into them.
///
/// The colour values come from the generator page. The level to colour mapping is data: the Admin
/// can change it, and the resolved pair is copied onto each request when it is submitted, so a
/// later rule change never alters a card that has already been approved.

export const STAFF_LEVELS = ['BLUE_COLLAR', 'WHITE_COLLAR', 'SUPERVISOR_SENIOR', 'MANAGER'] as const;
export type StaffLevel = (typeof STAFF_LEVELS)[number];

export const STAFF_LEVEL_LABELS: Record<StaffLevel, string> = {
  BLUE_COLLAR: 'Blue Collar',
  WHITE_COLLAR: 'White Collar',
  SUPERVISOR_SENIOR: 'Supervisor / Senior',
  MANAGER: 'Manager',
};

export const FRONT_TEMPLATES = ['ORANGE', 'BLUE', 'BLACK'] as const;
export type FrontTemplate = (typeof FRONT_TEMPLATES)[number];

export const BACK_COLORS = ['NAVY', 'TEAL', 'MAROON', 'WHITE'] as const;
export type BackColor = (typeof BACK_COLORS)[number];

/// On the blue template the name, the employee ID, the divider and the logo all turn blue; on the
/// other two the name colour is dark and only the job title carries the accent.
export const FRONT_TEMPLATE_COLORS: Record<FrontTemplate, { name: string; jobTitle: string; label: string }> = {
  ORANGE: { name: '#1A2238', jobTitle: '#F15A2D', label: 'Orange' },
  BLUE: { name: '#2B5CB8', jobTitle: '#2B5CB8', label: 'Blue' },
  BLACK: { name: '#000000', jobTitle: '#000000', label: 'Black' },
};

export const BACK_COLOR_VALUES: Record<BackColor, { background: string; logo: string; label: string }> = {
  NAVY: { background: '#131A26', logo: '#FFFFFF', label: 'Navy' },
  TEAL: { background: '#162C2F', logo: '#FFFFFF', label: 'Teal' },
  MAROON: { background: '#501D17', logo: '#FFFFFF', label: 'Maroon' },
  WHITE: { background: '#FFFFFF', logo: '#2F4AA3', label: 'White' },
};

export type LevelColorRule = { level: StaffLevel; frontTemplate: FrontTemplate; backColor: BackColor };

/// Starting rules, agreed with the owner on 23 November 2026 and editable in the Admin console.
export const DEFAULT_LEVEL_COLOR_RULES: readonly LevelColorRule[] = [
  { level: 'MANAGER', frontTemplate: 'BLUE', backColor: 'NAVY' },
  { level: 'SUPERVISOR_SENIOR', frontTemplate: 'BLACK', backColor: 'WHITE' },
  { level: 'WHITE_COLLAR', frontTemplate: 'ORANGE', backColor: 'TEAL' },
  { level: 'BLUE_COLLAR', frontTemplate: 'ORANGE', backColor: 'MAROON' },
];

export type CardTheme = {
  frontTemplate: FrontTemplate;
  backColor: BackColor;
  nameColor: string;
  jobTitleColor: string;
  backBackground: string;
  backLogoColor: string;
};

export function cardTheme(frontTemplate: FrontTemplate, backColor: BackColor): CardTheme {
  const front = FRONT_TEMPLATE_COLORS[frontTemplate];
  const back = BACK_COLOR_VALUES[backColor];
  return {
    frontTemplate,
    backColor,
    nameColor: front.name,
    jobTitleColor: front.jobTitle,
    backBackground: back.background,
    backLogoColor: back.logo,
  };
}

/// The colours for a level. An unknown level, or a level with no rule, falls back to the default
/// rule for it and then to White Collar, so a card is never rendered without colours.
export function resolveCardTheme(level: string, rules: readonly LevelColorRule[] = DEFAULT_LEVEL_COLOR_RULES): CardTheme {
  const match = rules.find((rule) => rule.level === level)
    ?? DEFAULT_LEVEL_COLOR_RULES.find((rule) => rule.level === level)
    ?? DEFAULT_LEVEL_COLOR_RULES.find((rule) => rule.level === 'WHITE_COLLAR')!;
  const frontTemplate = FRONT_TEMPLATES.includes(match.frontTemplate) ? match.frontTemplate : 'ORANGE';
  const backColor = BACK_COLORS.includes(match.backColor) ? match.backColor : 'NAVY';
  return cardTheme(frontTemplate, backColor);
}

export function isStaffLevel(value: unknown): value is StaffLevel {
  return typeof value === 'string' && (STAFF_LEVELS as readonly string[]).includes(value);
}
