export type MorphId =
  | 'tangerine'
  | 'electric_tangerine'
  | 'black_night'
  | 'diablo_blanco'
  | 'blizzard'
  | 'super_snow'
  | 'bell_albino'
  | 'dreamsicle';

export interface GeckoMorph {
  id: MorphId;
  name: string;
  englishName: string;
  rarity: string;
  trait: string;
  carrotPct: number;
  /** Hex strings for Canvas2D / UI swatches */
  swatchHex: string;
  tailHex: string;
  /** Normalized linear-friendly RGB triplets [0..1] for the 2.5D SDF shader */
  headRgb: [number, number, number];
  torsoStartRgb: [number, number, number];
  torsoEndRgb: [number, number, number];
  tailBaseRgb: [number, number, number];
  tailMidRgb: [number, number, number];
  tailTipRgb: [number, number, number];
  bellyRgb: [number, number, number];
  limbRgb: [number, number, number];
  spotRgb: [number, number, number];
  irisRgb: [number, number, number];
  pupilRgb: [number, number, number];
  outlineRgb: [number, number, number];
  blushRgb: [number, number, number];
  /** 0..1 fraction of tail with intense carrot-orange pigment */
  carrotCoverage: number;
  /** 0..1 spot pattern intensity (0 = patternless, 1 = dense leopard spots) */
  spotDensity: number;
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const GECKO_MORPHS: GeckoMorph[] = [
  {
    id: 'tangerine',
    name: '蜜橘胡萝卜尾',
    englishName: 'SHTCT Tangerine',
    rarity: '经典人气',
    trait: '见光标就扭腰，肥尾储粮 94%',
    carrotPct: 68,
    swatchHex: '#F59B23',
    tailHex: '#E04B12',
    headRgb: hexToRgb01('#FFBE44'),
    torsoStartRgb: hexToRgb01('#F99F24'),
    torsoEndRgb: hexToRgb01('#EC7416'),
    tailBaseRgb: hexToRgb01('#E34E12'),
    tailMidRgb: hexToRgb01('#D13D0E'),
    tailTipRgb: hexToRgb01('#F8ECDA'),
    bellyRgb: hexToRgb01('#FFF6E8'),
    limbRgb: hexToRgb01('#F2AD44'),
    spotRgb: hexToRgb01('#542914'),
    irisRgb: hexToRgb01('#DDA03C'),
    pupilRgb: hexToRgb01('#160E0A'),
    outlineRgb: hexToRgb01('#9A4B1A'),
    blushRgb: hexToRgb01('#FF7C6E'),
    carrotCoverage: 0.66,
    spotDensity: 0.28,
  },
  {
    id: 'electric_tangerine',
    name: '太阳电橘',
    englishName: 'Electric Tangerine',
    rarity: '高饱和稀有',
    trait: '自带暖光滤镜，尾巴像小辣椒',
    carrotPct: 86,
    swatchHex: '#E55B0A',
    tailHex: '#BA2004',
    headRgb: hexToRgb01('#EC7416'),
    torsoStartRgb: hexToRgb01('#E55B0A'),
    torsoEndRgb: hexToRgb01('#D43E06'),
    tailBaseRgb: hexToRgb01('#C42604'),
    tailMidRgb: hexToRgb01('#A81A04'),
    tailTipRgb: hexToRgb01('#EAB27E'),
    bellyRgb: hexToRgb01('#F6E2CA'),
    limbRgb: hexToRgb01('#DC6C18'),
    spotRgb: hexToRgb01('#3B1406'),
    irisRgb: hexToRgb01('#CF852E'),
    pupilRgb: hexToRgb01('#120906'),
    outlineRgb: hexToRgb01('#782208'),
    blushRgb: hexToRgb01('#E65248'),
    carrotCoverage: 0.86,
    spotDensity: 0.16,
  },
  {
    id: 'black_night',
    name: '黑夜守宫',
    englishName: 'Black Night',
    rarity: '顶奢暗夜',
    trait: '炭黑丝绒酷哥，其实超爱被摸头',
    carrotPct: 0,
    swatchHex: '#2E2826',
    tailHex: '#1C1817',
    headRgb: hexToRgb01('#362F2C'),
    torsoStartRgb: hexToRgb01('#2A2422'),
    torsoEndRgb: hexToRgb01('#201B19'),
    tailBaseRgb: hexToRgb01('#221D1B'),
    tailMidRgb: hexToRgb01('#191514'),
    tailTipRgb: hexToRgb01('#443B36'),
    bellyRgb: hexToRgb01('#867970'),
    limbRgb: hexToRgb01('#312A27'),
    spotRgb: hexToRgb01('#100C0B'),
    irisRgb: hexToRgb01('#B8762C'),
    pupilRgb: hexToRgb01('#0A0706'),
    outlineRgb: hexToRgb01('#120E0D'),
    blushRgb: hexToRgb01('#CC5254'),
    carrotCoverage: 0.0,
    spotDensity: 0.35,
  },
  {
    id: 'diablo_blanco',
    name: '恶魔白酒',
    englishName: 'Diablo Blanco',
    rarity: '红眼秘藏',
    trait: '奶油雪白配红宝石眼，高冷小甜豆',
    carrotPct: 0,
    swatchHex: '#F3EAE0',
    tailHex: '#EAD8CE',
    headRgb: hexToRgb01('#F4ECE4'),
    torsoStartRgb: hexToRgb01('#F0E5DC'),
    torsoEndRgb: hexToRgb01('#EADCD3'),
    tailBaseRgb: hexToRgb01('#E8D6CC'),
    tailMidRgb: hexToRgb01('#E2CCC2'),
    tailTipRgb: hexToRgb01('#F2E8E2'),
    bellyRgb: hexToRgb01('#FAF6F0'),
    limbRgb: hexToRgb01('#EBDAD0'),
    spotRgb: hexToRgb01('#DCC0B4'),
    irisRgb: hexToRgb01('#B41C2A'),
    pupilRgb: hexToRgb01('#46060E'),
    outlineRgb: hexToRgb01('#AD867C'),
    blushRgb: hexToRgb01('#EA7A84'),
    carrotCoverage: 0.0,
    spotDensity: 0.0,
  },
  {
    id: 'super_snow',
    name: '超级雪花',
    englishName: 'Mack Super Snow',
    rarity: '黑眼萌主',
    trait: '全黑日蚀大眼睛，像一颗芝麻汤圆',
    carrotPct: 0,
    swatchHex: '#E0DAD0',
    tailHex: '#CFC8BE',
    headRgb: hexToRgb01('#E4DFD6'),
    torsoStartRgb: hexToRgb01('#DDD7CE'),
    torsoEndRgb: hexToRgb01('#D4CDC2'),
    tailBaseRgb: hexToRgb01('#D8D1C7'),
    tailMidRgb: hexToRgb01('#CFC8BE'),
    tailTipRgb: hexToRgb01('#EAE5DC'),
    bellyRgb: hexToRgb01('#F4F1EC'),
    limbRgb: hexToRgb01('#DBD4CA'),
    spotRgb: hexToRgb01('#24201F'),
    irisRgb: hexToRgb01('#141112'),
    pupilRgb: hexToRgb01('#080607'),
    outlineRgb: hexToRgb01('#5E5650'),
    blushRgb: hexToRgb01('#E57680'),
    carrotCoverage: 0.0,
    spotDensity: 0.92,
  },
  {
    id: 'blizzard',
    name: '暴风雪',
    englishName: 'Blizzard',
    rarity: '纯净无纹',
    trait: '奶呼呼半透明质感，爱趴平睡觉',
    carrotPct: 0,
    swatchHex: '#E8D9BE',
    tailHex: '#DDC6AE',
    headRgb: hexToRgb01('#ECDEC4'),
    torsoStartRgb: hexToRgb01('#E6D6B8'),
    torsoEndRgb: hexToRgb01('#DFCCB0'),
    tailBaseRgb: hexToRgb01('#DAC2AA'),
    tailMidRgb: hexToRgb01('#D3B8A2'),
    tailTipRgb: hexToRgb01('#E8D6C8'),
    bellyRgb: hexToRgb01('#F6EFE2'),
    limbRgb: hexToRgb01('#E2CEB4'),
    spotRgb: hexToRgb01('#C4AA8E'),
    irisRgb: hexToRgb01('#A88E64'),
    pupilRgb: hexToRgb01('#1A120D'),
    outlineRgb: hexToRgb01('#9A7C60'),
    blushRgb: hexToRgb01('#E88078'),
    carrotCoverage: 0.0,
    spotDensity: 0.0,
  },
  {
    id: 'bell_albino',
    name: '贝尔白化',
    englishName: 'Bell Albino',
    rarity: '奶油薰衣草',
    trait: '淡紫焦糖花纹配粉金眸，温柔挂件',
    carrotPct: 28,
    swatchHex: '#E8C858',
    tailHex: '#D2A6C4',
    headRgb: hexToRgb01('#EED068'),
    torsoStartRgb: hexToRgb01('#E8C452'),
    torsoEndRgb: hexToRgb01('#DFA844'),
    tailBaseRgb: hexToRgb01('#DC9040'),
    tailMidRgb: hexToRgb01('#D2B4C8'),
    tailTipRgb: hexToRgb01('#EDE2E6'),
    bellyRgb: hexToRgb01('#F6EEDB'),
    limbRgb: hexToRgb01('#E6C268'),
    spotRgb: hexToRgb01('#8E4A56'),
    irisRgb: hexToRgb01('#D25A68'),
    pupilRgb: hexToRgb01('#5A1420'),
    outlineRgb: hexToRgb01('#9A5C4C'),
    blushRgb: hexToRgb01('#EA767C'),
    carrotCoverage: 0.28,
    spotDensity: 0.56,
  },
  {
    id: 'dreamsicle',
    name: '梦幻冰橘',
    englishName: 'Dreamsicle',
    rarity: '限定隐藏',
    trait: '粉白与蜜橘拼色，自带好运 buff',
    carrotPct: 48,
    swatchHex: '#ECB582',
    tailHex: '#E06E3C',
    headRgb: hexToRgb01('#F0C8A4'),
    torsoStartRgb: hexToRgb01('#ECB580'),
    torsoEndRgb: hexToRgb01('#E49B60'),
    tailBaseRgb: hexToRgb01('#DF743A'),
    tailMidRgb: hexToRgb01('#DE9A7C'),
    tailTipRgb: hexToRgb01('#F2E4DA'),
    bellyRgb: hexToRgb01('#F8F0E8'),
    limbRgb: hexToRgb01('#ECC098'),
    spotRgb: hexToRgb01('#C6623E'),
    irisRgb: hexToRgb01('#C63440'),
    pupilRgb: hexToRgb01('#4E0A14'),
    outlineRgb: hexToRgb01('#9E5236'),
    blushRgb: hexToRgb01('#E86272'),
    carrotCoverage: 0.48,
    spotDensity: 0.42,
  },
];

export const DEFAULT_MORPH_ID: MorphId = 'tangerine';

export function getMorphById(id: string | null | undefined): GeckoMorph {
  return GECKO_MORPHS.find((m) => m.id === id) ?? GECKO_MORPHS[0];
}

export interface GeckoShareState {
  morphId: MorphId;
  petName: string;
  seed: number;
  petSize: number;
  obsMode: boolean;
}

const DEFAULT_NAMES: Record<MorphId, string> = {
  tangerine: '小蜜橘',
  electric_tangerine: '橘子汽水',
  black_night: '小煤球',
  diablo_blanco: '糯米团',
  super_snow: '芝麻汤圆',
  blizzard: '奶油泡芙',
  bell_albino: '布丁酱',
  dreamsicle: '桃桃橘',
};

export function getDefaultPetName(morphId: MorphId): string {
  return DEFAULT_NAMES[morphId] ?? '小蜜橘';
}

export function rollBlindboxGene(seedInput: number): {
  morphId: MorphId;
  petName: string;
  seed: number;
} {
  const seed = Math.abs(Math.floor(seedInput * 1664525 + 1013904223)) % 9999 + 1;
  const morph = GECKO_MORPHS[seed % GECKO_MORPHS.length];
  return {
    morphId: morph.id,
    petName: getDefaultPetName(morph.id),
    seed,
  };
}

export function parseShareStateFromSearch(search: string): GeckoShareState {
  const params = new URLSearchParams(search);
  const morph = getMorphById(params.get('m'));
  const rawName = (params.get('n') ?? '').trim().slice(0, 12);
  const rawSeed = Number(params.get('seed'));
  const rawSize = Number(params.get('s'));
  const mode = params.get('mode');
  return {
    morphId: morph.id,
    petName: rawName || getDefaultPetName(morph.id),
    seed: Number.isInteger(rawSeed) && rawSeed > 0 && rawSeed <= 9999 ? rawSeed : 1024,
    petSize:
      rawSize === 96 || rawSize === 128 || rawSize === 168 ? rawSize : 128,
    obsMode: mode === 'obs' || mode === 'overlay',
  };
}

export function buildShareQuery(state: Omit<GeckoShareState, 'obsMode'>, obsMode = false): string {
  const params = new URLSearchParams();
  params.set('m', state.morphId);
  if (state.petName.trim()) {
    params.set('n', state.petName.trim().slice(0, 12));
  }
  params.set('seed', String(state.seed));
  if (state.petSize !== 128) {
    params.set('s', String(state.petSize));
  }
  if (obsMode) {
    params.set('mode', 'obs');
  }
  return `?${params.toString()}`;
}

export function rgb01ToCss(rgb: [number, number, number], alpha = 1): string {
  const r = Math.round(Math.max(0, Math.min(1, rgb[0])) * 255);
  const g = Math.round(Math.max(0, Math.min(1, rgb[1])) * 255);
  const b = Math.round(Math.max(0, Math.min(1, rgb[2])) * 255);
  return alpha >= 0.999 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Stable ids independent of the order of the swatches on screen. Also used by the Rust app.
const CODE_ORDER: MorphId[] = [
  'tangerine', 'electric_tangerine', 'black_night', 'diablo_blanco',
  'super_snow', 'blizzard', 'bell_albino', 'dreamsicle',
];

export function adoptionCode(id: MorphId, seed: number): string {
  return String(CODE_ORDER.indexOf(id) + 1) + '-' + String(seed).padStart(4, '0');
}

export function readAdoptionCode(code: string) {
  const m = /^([1-8])-([0-9]{4})$/.exec(code.trim());
  if (!m || Number(m[2]) === 0) return null;
  const morphId = CODE_ORDER[Number(m[1]) - 1];
  return { morphId, seed: Number(m[2]), petName: getDefaultPetName(morphId) };
}
