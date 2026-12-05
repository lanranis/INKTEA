export type RGB = readonly [number, number, number];

export interface PaletteColor {
  key: string;
  name: string;
  pigmentName: string;
  hex: string;
  rgb: RGB;
}

/**
 * 18 curated fresh traditional mineral/botanical tones.
 * Tuned ~5% brighter & fresher than the initial prototype so multi-tag
 * Xuan-paper ink overlays stay clear, airy, and luminous.
 */
export const CURATED_PALETTE: readonly PaletteColor[] = [
  { key: 'terracotta', name: '清朱磦', pigmentName: '朱磦', hex: '#D96D61', rgb: [217, 109, 97] },
  { key: 'jade', name: '清石绿', pigmentName: '石绿', hex: '#4FAF86', rgb: [79, 175, 134] },
  { key: 'indigo', name: '清花青', pigmentName: '花青', hex: '#4C87BD', rgb: [76, 135, 189] },
  { key: 'ochre', name: '清藤黄', pigmentName: '藤黄', hex: '#EBB558', rgb: [235, 181, 88] },
  { key: 'coral', name: '珊瑚桃', pigmentName: '珊瑚', hex: '#ED8980', rgb: [237, 137, 128] },
  { key: 'apricot', name: '暖杏橙', pigmentName: '杏黄', hex: '#EFA06B', rgb: [239, 160, 107] },
  { key: 'citron', name: '柚子黄', pigmentName: '栀子', hex: '#DEC361', rgb: [222, 195, 97] },
  { key: 'bamboo', name: '嫩竹青', pigmentName: '竹青', hex: '#82B270', rgb: [130, 178, 112] },
  { key: 'mint', name: '浅薄荷', pigmentName: '碧玉', hex: '#62B6A7', rgb: [98, 182, 167] },
  { key: 'celadon', name: '天青釉', pigmentName: '天青', hex: '#71B3C5', rgb: [113, 179, 197] },
  { key: 'cerulean', name: '晴山蓝', pigmentName: '晴山', hex: '#689DD3', rgb: [104, 157, 211] },
  { key: 'wisteria', name: '紫藤蓝', pigmentName: '紫藤', hex: '#8B8ECD', rgb: [139, 142, 205] },
  { key: 'lotus', name: '藕荷紫', pigmentName: '藕荷', hex: '#B28EC4', rgb: [178, 142, 196] },
  { key: 'plum', name: '烟梅红', pigmentName: '烟梅', hex: '#C57B9B', rgb: [197, 123, 155] },
  { key: 'rose', name: '浅绯粉', pigmentName: '绯红', hex: '#E493A4', rgb: [228, 147, 164] },
  { key: 'sand', name: '暖砂赭', pigmentName: '赭石', hex: '#CEA581', rgb: [206, 165, 129] },
  { key: 'olive', name: '青榄绿', pigmentName: '秋香', hex: '#9CAB6D', rgb: [156, 171, 109] },
  { key: 'mist', name: '远山灰蓝', pigmentName: '远山', hex: '#8B9FB1', rgb: [139, 159, 177] }
] as const;

export const UNTAGGED_PALETTE_COLOR: PaletteColor = {
  key: 'pine_smoke',
  name: '淡松烟',
  pigmentName: '松烟',
  hex: '#AAB0B7',
  rgb: [170, 176, 183]
};

const PALETTE_MAP = new Map<string, PaletteColor>(
  CURATED_PALETTE.map((c) => [c.key, c])
);

export function getPaletteColor(key: string): PaletteColor {
  if (key === UNTAGGED_PALETTE_COLOR.key) return UNTAGGED_PALETTE_COLOR;
  return PALETTE_MAP.get(key) ?? CURATED_PALETTE[0];
}

export function isValidPaletteKey(key: string): boolean {
  return PALETTE_MAP.has(key);
}

export const SURFACES = {
  canvas: '#FFFFFF',
  xuanPanel: '#FAF8F3',
  xuanBorder: '#EFECE3',
  hairline: '#F0F0F0',
  divider: '#EBEBEB',
  inkText: '#141413',
  mutedText: '#8E8E93',
  subtleTagBg: '#F7F5F0'
} as const;
