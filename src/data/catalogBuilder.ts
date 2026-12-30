import baseBuildingsJson from './buildings.json';
import type { BuildingDefinition } from '../types/world';

/**
 * 데이터 기반 대규모 건축물 카탈로그 빌더 (총 250종: 상점 120 · 주택 100 · 꾸미기 30)
 *
 * - 기존 Phase 1~4-A의 5개 핵심 ID(house_cottage, house_townhouse, shop_bakery, shop_cafe, nature_oak)는
 *   그대로 유지해 100% 세이브 호환성을 보장합니다.
 * - 10개 티어(Lv.1 ~ Lv.200)에 걸쳐 체계적인 밸런스와 파스텔 색감 변형(tint), 아이콘 배지를 생성하며,
 *   추후 public/assets/buildings/<id>.png 파일만 추가하면 즉시 실제 스프라이트로 자동 전환됩니다.
 */

interface TierMeta {
  tier: number;
  themeLabel: string;
  startLevel: number;
  endLevel: number;
  costMult: number;
  incomeMult: number;
  popMult: number;
  shopColors: [string, string];
  houseColors: [string, string];
  natureColors: [string, string];
}

const TIER_METAS: readonly TierMeta[] = [
  { tier: 1, themeLabel: '시골 마을', startLevel: 1, endLevel: 15, costMult: 1, incomeMult: 1, popMult: 1, shopColors: ['#f1c97a', '#c87b2d'], houseColors: ['#e7a46c', '#c95b45'], natureColors: ['#63a85c', '#3c743a'] },
  { tier: 2, themeLabel: '골목 상권', startLevel: 16, endLevel: 35, costMult: 2.2, incomeMult: 1.9, popMult: 1.5, shopColors: ['#f2b880', '#b8683b'], houseColors: ['#e29d80', '#a8523d'], natureColors: ['#72b368', '#468240'] },
  { tier: 3, themeLabel: '호수 마을', startLevel: 36, endLevel: 55, costMult: 4.5, incomeMult: 3.4, popMult: 2.1, shopColors: ['#82c0c4', '#3b7e86'], houseColors: ['#95b8d9', '#4c7399'], natureColors: ['#5da88c', '#34735c'] },
  { tier: 4, themeLabel: '베이커리 거리', startLevel: 56, endLevel: 75, costMult: 8.8, incomeMult: 5.8, popMult: 2.8, shopColors: ['#f5c28b', '#bd6c3a'], houseColors: ['#f0b796', '#b86a4b'], natureColors: ['#8bb868', '#56803b'] },
  { tier: 5, themeLabel: '예술가 지구', startLevel: 76, endLevel: 95, costMult: 16, incomeMult: 9.5, popMult: 3.6, shopColors: ['#c8a6db', '#7b5399'], houseColors: ['#e3a8be', '#9e5874'], natureColors: ['#a2b565', '#687a35'] },
  { tier: 6, themeLabel: '온천 리조트', startLevel: 96, endLevel: 115, costMult: 28, incomeMult: 15, popMult: 4.5, shopColors: ['#94c9b8', '#438570'], houseColors: ['#d9b894', '#8f6942'], natureColors: ['#69a87a', '#3d734b'] },
  { tier: 7, themeLabel: '항구 무역지구', startLevel: 116, endLevel: 135, costMult: 48, incomeMult: 24, popMult: 5.5, shopColors: ['#86b6de', '#3c6d99'], houseColors: ['#b8c9d9', '#5e7a94'], natureColors: ['#639ea8', '#386b75'] },
  { tier: 8, themeLabel: '클래식 광장', startLevel: 136, endLevel: 155, costMult: 82, incomeMult: 38, popMult: 6.8, shopColors: ['#e6c58a', '#9c7233'], houseColors: ['#dec29e', '#8c6943'], natureColors: ['#82a86b', '#4d703b'] },
  { tier: 9, themeLabel: '스카이 가든', startLevel: 156, endLevel: 175, costMult: 138, incomeMult: 60, popMult: 8.2, shopColors: ['#9ed4c9', '#42877a'], houseColors: ['#c9dff2', '#648db3'], natureColors: ['#7ec49c', '#458762'] },
  { tier: 10, themeLabel: '그랜드 로열', startLevel: 176, endLevel: 200, costMult: 230, incomeMult: 95, popMult: 10, shopColors: ['#f5d78c', '#b58324'], houseColors: ['#f2dfba', '#a87d39'], natureColors: ['#96c989', '#528749'] },
];

// 상점 12종 아키타입 × 10 티어 = 120종
const SHOP_ARCHETYPES: ReadonlyArray<{
  key: string;
  suffix: string;
  icon: string;
  size: 1 | 2;
  costFactor: number;
  incomeFactor: number;
  workers: number;
}> = [
  { key: 'bakery', suffix: '빵집', icon: '🥐', size: 1, costFactor: 1.0, incomeFactor: 1.0, workers: 2 },
  { key: 'cafe', suffix: '카페', icon: '☕', size: 2, costFactor: 2.2, incomeFactor: 2.1, workers: 5 },
  { key: 'flower', suffix: '꽃집', icon: '💐', size: 1, costFactor: 1.15, incomeFactor: 1.12, workers: 2 },
  { key: 'book', suffix: '서점', icon: '📚', size: 1, costFactor: 1.3, incomeFactor: 1.25, workers: 3 },
  { key: 'dessert', suffix: '디저트 공방', icon: '🍰', size: 1, costFactor: 1.45, incomeFactor: 1.4, workers: 3 },
  { key: 'bistro', suffix: '비스트로', icon: '🍝', size: 2, costFactor: 2.5, incomeFactor: 2.45, workers: 5 },
  { key: 'craft', suffix: '공예 공방', icon: '🏺', size: 1, costFactor: 1.6, incomeFactor: 1.55, workers: 3 },
  { key: 'boutique', suffix: '부티크', icon: '👒', size: 2, costFactor: 2.75, incomeFactor: 2.7, workers: 6 },
  { key: 'music', suffix: '레코드 숍', icon: '🎵', size: 1, costFactor: 1.75, incomeFactor: 1.72, workers: 3 },
  { key: 'market', suffix: '마켓', icon: '🧺', size: 2, costFactor: 3.0, incomeFactor: 2.95, workers: 6 },
  { key: 'atelier', suffix: '아틀리에', icon: '🎨', size: 2, costFactor: 3.3, incomeFactor: 3.25, workers: 7 },
  { key: 'salon', suffix: '티 살롱', icon: '🫖', size: 2, costFactor: 3.6, incomeFactor: 3.55, workers: 7 },
];

// 주택 10종 아키타입 × 10 티어 = 100종
const HOUSE_ARCHETYPES: ReadonlyArray<{
  key: string;
  suffix: string;
  icon: string;
  size: 1 | 2;
  costFactor: number;
  incomeFactor: number;
  popBase: number;
}> = [
  { key: 'cottage', suffix: '코티지', icon: '🏠', size: 1, costFactor: 1.0, incomeFactor: 1.0, popBase: 4 },
  { key: 'townhouse', suffix: '타운하우스', icon: '🏘️', size: 2, costFactor: 2.5, incomeFactor: 2.25, popBase: 10 },
  { key: 'terrace', suffix: '테라스 하우스', icon: '🏡', size: 1, costFactor: 1.25, incomeFactor: 1.18, popBase: 5 },
  { key: 'attic', suffix: '다락방 주택', icon: '🛖', size: 1, costFactor: 1.45, incomeFactor: 1.35, popBase: 6 },
  { key: 'garden', suffix: '정원 주택', icon: '🌿', size: 2, costFactor: 2.8, incomeFactor: 2.55, popBase: 12 },
  { key: 'villa', suffix: '파스텔 빌라', icon: '🏛️', size: 2, costFactor: 3.2, incomeFactor: 2.9, popBase: 14 },
  { key: 'duplex', suffix: '복층 주택', icon: '🧱', size: 1, costFactor: 1.7, incomeFactor: 1.6, popBase: 7 },
  { key: 'lodge', suffix: '목조 별장', icon: '🪵', size: 2, costFactor: 3.6, incomeFactor: 3.25, popBase: 16 },
  { key: 'manor', suffix: '저택', icon: '🏰', size: 2, costFactor: 4.1, incomeFactor: 3.7, popBase: 18 },
  { key: 'penthouse', suffix: '스카이 레지던스', icon: '✨', size: 2, costFactor: 4.6, incomeFactor: 4.2, popBase: 21 },
];

// 꾸미기 3종 아키타입 × 10 티어 = 30종
const NATURE_ARCHETYPES: ReadonlyArray<{
  key: string;
  suffix: string;
  icon: string;
  costFactor: number;
}> = [
  { key: 'tree', suffix: '가로수', icon: '🌳', costFactor: 1.0 },
  { key: 'garden', suffix: '꽃 화단', icon: '🌷', costFactor: 1.8 },
  { key: 'monument', suffix: '광장 조형물', icon: '⛲', costFactor: 3.4 },
];

const TIER_ADJECTIVES: readonly string[] = [
  '햇살', '골목', '물빛', '고소한', '낭만',
  '포근한', '바닷바람', '클래식', '하늘빛', '로열',
];

function roundNice(value: number): number {
  if (value < 100) return Math.max(10, Math.round(value / 5) * 5);
  if (value < 1000) return Math.round(value / 10) * 10;
  if (value < 10000) return Math.round(value / 50) * 50;
  return Math.round(value / 100) * 100;
}

/** 250종(상점 120 + 주택 100 + 꾸미기 30) 전체 건축물 카탈로그를 생성합니다. */
export function buildFullBuildingCatalog(): BuildingDefinition[] {
  const baseList = baseBuildingsJson as Array<
    Omit<BuildingDefinition, 'tier' | 'themeLabel' | 'unlockLevel' | 'icon'>
  >;
  const baseMap = new Map(baseList.map((item) => [item.id, item]));

  const catalog: BuildingDefinition[] = [];

  // 1) 상점 120종 (10 티어 × 12 아키타입)
  for (const tm of TIER_METAS) {
    const adj = TIER_ADJECTIVES[tm.tier - 1];
    SHOP_ARCHETYPES.forEach((arch, idx) => {
      // Tier 1의 첫 2종은 기존 ID(shop_bakery, shop_cafe) 보존!
      if (tm.tier === 1 && idx === 0 && baseMap.has('shop_bakery')) {
        const b = baseMap.get('shop_bakery')!;
        catalog.push({
          ...b,
          tier: 1,
          themeLabel: tm.themeLabel,
          unlockLevel: 1,
          icon: '🥐',
        });
        return;
      }
      if (tm.tier === 1 && idx === 1 && baseMap.has('shop_cafe')) {
        const b = baseMap.get('shop_cafe')!;
        catalog.push({
          ...b,
          tier: 1,
          themeLabel: tm.themeLabel,
          unlockLevel: 1,
          icon: '☕',
        });
        return;
      }

      const id = `shop_t${tm.tier}_${arch.key}`;
      const span = Math.max(1, tm.endLevel - tm.startLevel);
      const unlockLevel = Math.min(
        200,
        tm.startLevel + Math.floor((idx / SHOP_ARCHETYPES.length) * span),
      );
      const buildCost = roundNice(150 * tm.costMult * arch.costFactor);
      const baseGoldPerHour = roundNice(600 * tm.incomeMult * arch.incomeFactor);
      const baseVaultCapacity = roundNice(baseGoldPerHour * 0.45);
      const baseWorkers = Math.max(1, Math.round(arch.workers + (tm.tier - 1) * 1.1));

      catalog.push({
        id,
        name: `${adj} ${arch.suffix}`,
        category: 'commercial',
        categoryLabel: '상점',
        description: `${tm.themeLabel} 테마의 ${arch.size}×${arch.size} ${arch.suffix}입니다.`,
        size: { width: arch.size, height: arch.size },
        assetPath: `/assets/buildings/${id}.png`,
        anchorOffsetY: 0,
        tier: tm.tier,
        themeLabel: tm.themeLabel,
        unlockLevel,
        icon: arch.icon,
        fallbackTint: tm.shopColors[0],
        buildCost,
        buildXp: Math.round(25 + tm.tier * 18 + idx * 3),
        maxLevel: 20,
        baseGoldPerHour,
        baseVaultCapacity,
        basePopulation: 0,
        populationPerLevel: 0,
        baseWorkers,
        workerLevelInterval: 2,
        goldGrowthPerLevel: 0.25,
        vaultGrowthPerLevel: 0.24,
        placeholder: {
          baseColor: tm.shopColors[0],
          accentColor: tm.shopColors[1],
          heightPx: arch.size === 2 ? 146 : 104,
          badge: `T${tm.tier} 상점`,
        },
      });
    });
  }

  // 2) 주택 100종 (10 티어 × 10 아키타입)
  for (const tm of TIER_METAS) {
    const adj = TIER_ADJECTIVES[tm.tier - 1];
    HOUSE_ARCHETYPES.forEach((arch, idx) => {
      if (tm.tier === 1 && idx === 0 && baseMap.has('house_cottage')) {
        const b = baseMap.get('house_cottage')!;
        catalog.push({
          ...b,
          tier: 1,
          themeLabel: tm.themeLabel,
          unlockLevel: 1,
          icon: '🏠',
        });
        return;
      }
      if (tm.tier === 1 && idx === 1 && baseMap.has('house_townhouse')) {
        const b = baseMap.get('house_townhouse')!;
        catalog.push({
          ...b,
          tier: 1,
          themeLabel: tm.themeLabel,
          unlockLevel: 1,
          icon: '🏘️',
        });
        return;
      }

      const id = `house_t${tm.tier}_${arch.key}`;
      const span = Math.max(1, tm.endLevel - tm.startLevel);
      const unlockLevel = Math.min(
        200,
        tm.startLevel + Math.floor((idx / HOUSE_ARCHETYPES.length) * span),
      );
      const buildCost = roundNice(100 * tm.costMult * arch.costFactor);
      const baseGoldPerHour = roundNice(240 * tm.incomeMult * arch.incomeFactor);
      const baseVaultCapacity = roundNice(baseGoldPerHour * 0.52);
      const basePopulation = Math.max(
        4,
        Math.round(arch.popBase * (1 + (tm.tier - 1) * 0.35)),
      );

      catalog.push({
        id,
        name: `${adj} ${arch.suffix}`,
        category: 'residential',
        categoryLabel: '주택',
        description: `${tm.themeLabel} 분위기의 ${arch.size}×${arch.size} 주거 공간입니다.`,
        size: { width: arch.size, height: arch.size },
        assetPath: `/assets/buildings/${id}.png`,
        anchorOffsetY: 0,
        tier: tm.tier,
        themeLabel: tm.themeLabel,
        unlockLevel,
        icon: arch.icon,
        fallbackTint: tm.houseColors[0],
        buildCost,
        buildXp: Math.round(18 + tm.tier * 14 + idx * 2),
        maxLevel: 20,
        baseGoldPerHour,
        baseVaultCapacity,
        basePopulation,
        populationPerLevel: arch.size === 2 ? 4 : 2,
        baseWorkers: 0,
        workerLevelInterval: 0,
        goldGrowthPerLevel: 0.22,
        vaultGrowthPerLevel: 0.2,
        placeholder: {
          baseColor: tm.houseColors[0],
          accentColor: tm.houseColors[1],
          heightPx: arch.size === 2 ? 150 : 98,
          badge: `T${tm.tier} 주택`,
        },
      });
    });
  }

  // 3) 꾸미기 30종 (10 티어 × 3 아키타입)
  for (const tm of TIER_METAS) {
    const adj = TIER_ADJECTIVES[tm.tier - 1];
    NATURE_ARCHETYPES.forEach((arch, idx) => {
      if (tm.tier === 1 && idx === 0 && baseMap.has('nature_oak')) {
        const b = baseMap.get('nature_oak')!;
        catalog.push({
          ...b,
          tier: 1,
          themeLabel: tm.themeLabel,
          unlockLevel: 1,
          icon: '🌳',
        });
        return;
      }

      const id = `nature_t${tm.tier}_${arch.key}`;
      const span = Math.max(1, tm.endLevel - tm.startLevel);
      const unlockLevel = Math.min(
        195,
        tm.startLevel + Math.floor((idx / NATURE_ARCHETYPES.length) * span),
      );
      const buildCost = roundNice(30 * tm.costMult * arch.costFactor);

      catalog.push({
        id,
        name: `${adj} ${arch.suffix}`,
        category: 'nature',
        categoryLabel: '꾸미기',
        description: `${tm.themeLabel} 거리를 아름답게 장식하는 1×1 소품입니다.`,
        size: { width: 1, height: 1 },
        assetPath: `/assets/nature/${id}.png`,
        anchorOffsetY: 0,
        tier: tm.tier,
        themeLabel: tm.themeLabel,
        unlockLevel,
        icon: arch.icon,
        fallbackTint: tm.natureColors[0],
        buildCost,
        buildXp: Math.round(10 + tm.tier * 8 + idx * 4),
        maxLevel: 1,
        baseGoldPerHour: 0,
        baseVaultCapacity: 0,
        basePopulation: 0,
        populationPerLevel: 0,
        baseWorkers: 0,
        workerLevelInterval: 0,
        goldGrowthPerLevel: 0,
        vaultGrowthPerLevel: 0,
        placeholder: {
          baseColor: tm.natureColors[0],
          accentColor: tm.natureColors[1],
          heightPx: 108,
          badge: `T${tm.tier} 꾸미기`,
        },
      });
    });
  }

  return catalog;
}
