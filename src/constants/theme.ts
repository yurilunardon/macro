/**
 * Design tokens. Surfaces follow iOS grouped lists; macro colours are fixed across the app so
 * protein, carbs and fat are always recognisable at a glance. The ring colours are the iOS
 * system red, orange and green, as in the Activity rings.
 */
export const Colors = {
  light: {
    background: '#F2F2F7',
    card: '#FFFFFF',
    cardPressed: '#E5E5EA',
    /** Elements inside a card, such as the nutrient tiles: a shade off the card, never a hole. */
    fill: '#F2F2F7',
    text: '#000000',
    textSecondary: '#6C6C70',
    textTertiary: '#AEAEB2',
    separator: '#D1D1D6',
    track: '#E5E5EA',
    accent: '#15803D',
    onAccent: '#FFFFFF',
    accentSoft: '#DCF5E3',
    danger: '#D70015',
    warning: '#B25000',
    /** Behind a warning that takes room, as a banner. */
    warningSoft: '#FFF1DB',
    /** Behind a word in the danger colour, as a chip. */
    dangerSoft: '#FDE2E4',
    protein: '#D9480F',
    carbs: '#0B7285',
    fat: '#9C36B5',
    fiber: '#5C7F00',
    sugars: '#C2255C',
    satFat: '#8A6100',
    salt: '#1971C2',
    ringFar: '#FF3B30',
    ringCloser: '#FF9500',
    ringNear: '#E6B800',
    ringOnTarget: '#34C759',
    scrim: 'rgba(0,0,0,0.55)',
  },
  dark: {
    background: '#000000',
    card: '#1C1C1E',
    cardPressed: '#2C2C2E',
    fill: '#2C2C2E',
    text: '#FFFFFF',
    textSecondary: '#AEAEB2',
    textTertiary: '#636366',
    separator: '#38383A',
    track: '#2C2C2E',
    accent: '#30D158',
    onAccent: '#00210B',
    accentSoft: '#0E2E18',
    danger: '#FF6961',
    warning: '#FFB340',
    warningSoft: '#33260D',
    dangerSoft: '#3A1414',
    protein: '#FF9F0A',
    carbs: '#3BC9DB',
    fat: '#DA8FFF',
    fiber: '#A9E34B',
    sugars: '#FF8FAB',
    satFat: '#FFD60A',
    salt: '#64D2FF',
    ringFar: '#FF453A',
    ringCloser: '#FF9F0A',
    ringNear: '#FFD60A',
    ringOnTarget: '#30D158',
    scrim: 'rgba(0,0,0,0.6)',
  },
} as const;

export type Palette = { [K in keyof typeof Colors.light]: string };
export type ColorName = keyof Palette;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** iOS 26 rounds grouped sections and cards more than before. */
export const Radius = {
  sm: 10,
  md: 14,
  lg: 22,
  pill: 999,
} as const;

export const MaxContentWidth = 640;

/** The colours a kind of activity can have in the calendar: iOS system colours, as in Calendar. */
export const ActivityColors = {
  light: {
    green: '#34C759',
    orange: '#FF9500',
    red: '#FF3B30',
    blue: '#007AFF',
    purple: '#AF52DE',
    teal: '#30B0C7',
    pink: '#FF2D55',
    yellow: '#FFCC00',
    indigo: '#5856D6',
  },
  dark: {
    green: '#30D158',
    orange: '#FF9F0A',
    red: '#FF453A',
    blue: '#0A84FF',
    purple: '#BF5AF2',
    teal: '#40C8E0',
    pink: '#FF375F',
    yellow: '#FFD60A',
    indigo: '#5E5CE6',
  },
} as const;
