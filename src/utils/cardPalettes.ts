export type CardPaletteId = 'moss' | 'clay' | 'teal' | 'slate' | 'plum';

export type LegacyCardTone = 'green' | 'orange' | 'blue' | 'purple' | 'teal';

export type CardToneValue = CardPaletteId | LegacyCardTone;

export interface CardPaletteTokens {
  id: CardPaletteId;
  label: string;
  surface: string;
  border: string;
  accent: string;
  hover: string;
}

export const CARD_TEXT_TOKENS = {
  title: '#173B35',
  secondary: '#34443D',
} as const;

export const CARD_PALETTE_ORDER: readonly CardPaletteId[] = [
  'moss',
  'clay',
  'teal',
  'slate',
  'plum',
] as const;

export const CARD_PALETTES: Record<CardPaletteId, CardPaletteTokens> = {
  moss: {
    id: 'moss',
    label: 'Moss',
    surface: '#F0F3E5',
    border: '#C8D2B0',
    accent: '#43532B',
    hover: '#E5EBD4',
  },
  clay: {
    id: 'clay',
    label: 'Clay',
    surface: '#FBEDE2',
    border: '#E3C1AA',
    accent: '#794528',
    hover: '#F6E0D0',
  },
  teal: {
    id: 'teal',
    label: 'Teal',
    surface: '#E6F2EE',
    border: '#B7D7CD',
    accent: '#215B52',
    hover: '#D7EBE3',
  },
  slate: {
    id: 'slate',
    label: 'Slate',
    surface: '#EAF0F7',
    border: '#BECDE0',
    accent: '#344D6B',
    hover: '#DCE7F3',
  },
  plum: {
    id: 'plum',
    label: 'Plum',
    surface: '#F4EBF5',
    border: '#D7C2DB',
    accent: '#623E67',
    hover: '#EBDEEE',
  },
};

export const CARD_PALETTE_LIST: CardPaletteTokens[] = CARD_PALETTE_ORDER.map(
  (id) => CARD_PALETTES[id]
);

const LEGACY_TONE_ALIASES: Record<string, CardPaletteId> = {
  moss: 'moss',
  green: 'moss',
  clay: 'clay',
  orange: 'clay',
  teal: 'teal',
  slate: 'slate',
  blue: 'slate',
  plum: 'plum',
  purple: 'plum',
};

/**
 * Resolves any saved or legacy card tone to one of the five canonical palettes
 * at render time without mutating stored records. Falls back to Moss.
 */
export function resolveCardPaletteId(tone?: string | null): CardPaletteId {
  if (!tone) return 'moss';
  const normalized = tone.trim().toLowerCase();
  return LEGACY_TONE_ALIASES[normalized] || 'moss';
}

export function resolveCardPalette(tone?: string | null): CardPaletteTokens {
  return CARD_PALETTES[resolveCardPaletteId(tone)];
}
