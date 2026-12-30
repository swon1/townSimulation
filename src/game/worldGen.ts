import type { TileId, TownMapData, UnlockedBounds } from '../types/world';

/**
 * 100×100 초대형 월드 시드 기반 프로시저럴 지형 생성기 및 10단계 땅 확장 테이블
 */

export const WORLD_SIZE = 100;
export const DEFAULT_WORLD_SEED = 20261224;

/** 10단계 땅 확장 정의 (0단계: 초기 16×16 ~ 9단계: 전체 100×100) */
export interface ExpansionStageInfo {
  stage: number;
  size: number;
  requiredLevel: number;
  cost: number;
  xpReward: number;
  label: string;
}

export const EXPANSION_STAGES: readonly ExpansionStageInfo[] = [
  { stage: 0, size: 16, requiredLevel: 1, cost: 0, xpReward: 0, label: '초기 마을 (16×16)' },
  { stage: 1, size: 24, requiredLevel: 2, cost: 400, xpReward: 30, label: '1차 확장 (24×24)' },
  { stage: 2, size: 32, requiredLevel: 3, cost: 900, xpReward: 50, label: '2차 확장 (32×32)' },
  { stage: 3, size: 40, requiredLevel: 4, cost: 1600, xpReward: 75, label: '3차 확장 (40×40)' },
  { stage: 4, size: 48, requiredLevel: 5, cost: 2600, xpReward: 100, label: '4차 확장 (48×48)' },
  { stage: 5, size: 58, requiredLevel: 6, cost: 4000, xpReward: 130, label: '5차 확장 (58×58)' },
  { stage: 6, size: 68, requiredLevel: 7, cost: 5800, xpReward: 160, label: '6차 확장 (68×68)' },
  { stage: 7, size: 78, requiredLevel: 8, cost: 8000, xpReward: 200, label: '7차 확장 (78×78)' },
  { stage: 8, size: 88, requiredLevel: 9, cost: 11000, xpReward: 250, label: '8차 확장 (88×88)' },
  { stage: 9, size: 100, requiredLevel: 10, cost: 15000, xpReward: 350, label: '전체 해금 (100×100)' },
];

export const MAX_EXPANSION_STAGE = EXPANSION_STAGES.length - 1;

/** 현재 확장 단계에 해당하는 중앙 해금 사각형 경계를 반환합니다. */
export function getUnlockedBounds(
  mapWidth: number,
  mapHeight: number,
  expansionStage: number,
): UnlockedBounds {
  const safeStage = Math.max(
    0,
    Math.min(MAX_EXPANSION_STAGE, Math.floor(expansionStage)),
  );
  const desiredSize = EXPANSION_STAGES[safeStage].size;
  const sizeW = Math.min(mapWidth, desiredSize);
  const sizeH = Math.min(mapHeight, desiredSize);

  const minX = Math.floor((mapWidth - sizeW) / 2);
  const minY = Math.floor((mapHeight - sizeH) / 2);
  const maxX = minX + sizeW - 1;
  const maxY = minY + sizeH - 1;

  return { minX, maxX, minY, maxY, size: sizeW };
}

/** 다음 확장 단계 정보를 반환합니다. (이미 최대 단계면 null) */
export function getNextExpansionStage(
  currentStage: number,
): ExpansionStageInfo | null {
  const next = Math.floor(currentStage) + 1;
  if (next < 1 || next > MAX_EXPANSION_STAGE) {
    return null;
  }
  return EXPANSION_STAGES[next];
}

/** 좌표 (x, y)가 현재 해금된 구역 내부인지 검사합니다. */
export function isTileUnlocked(
  map: TownMapData,
  x: number,
  y: number,
): boolean {
  const b = getUnlockedBounds(map.width, map.height, map.expansionStage);
  return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
}

/** 결정론적 2D 정수 해시 (0 ~ 1) */
function hash2D(ix: number, iy: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** 부드러운 2D 밸류 노이즈 */
function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);

  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);

  const ab = a + (b - a) * fx;
  const cd = c + (d - c) * fx;
  return ab + (cd - ab) * fy;
}

/** 2옥타브 프랙탈 노이즈 */
function fbm2D(x: number, y: number, seed: number): number {
  return (
    valueNoise2D(x, y, seed) * 0.68 +
    valueNoise2D(x * 2.1 + 17.3, y * 2.1 - 9.7, seed + 101) * 0.32
  );
}

/**
 * 시드 기반 100×100 프로시저럴 자연 지형(잔디 · 굽이치는 강 · 호수 · 완만한 언덕)을 생성합니다.
 * 중앙 16×16 스타터 구역(42..57)과 보호 버퍼는 건설이 편하도록 평탄한 잔디로 보장합니다.
 */
export function generateProceduralWorldTiles(
  seed: number = DEFAULT_WORLD_SEED,
  size: number = WORLD_SIZE,
): TileId[][] {
  const tiles: TileId[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 'grass' as TileId),
  );

  const starterMin = Math.floor((size - 16) / 2); // 42
  const starterMax = starterMin + 15; // 57
  const safeMin = starterMin - 1; // 41
  const safeMax = starterMax + 1; // 58

  // 1) 완만한 언덕 구릉지 배치 (중앙 보호 구역 바깥)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (x >= safeMin && x <= safeMax && y >= safeMin && y <= safeMax) {
        continue;
      }
      const n = fbm2D(x * 0.085, y * 0.085, seed + 19);
      if (n > 0.66) {
        tiles[y][x] = 'hill';
      }
    }
  }

  // 2) 외곽 4사분면 자연 호수 배치
  const lakes: ReadonlyArray<{ cx: number; cy: number; rx: number; ry: number }> = [
    { cx: 22, cy: 23, rx: 6.2, ry: 4.8 },
    { cx: 79, cy: 24, rx: 5.8, ry: 5.2 },
    { cx: 23, cy: 77, rx: 5.6, ry: 4.6 },
    { cx: 78, cy: 76, rx: 6.5, ry: 5.0 },
  ];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (x >= safeMin && x <= safeMax && y >= safeMin && y <= safeMax) {
        continue;
      }
      const wobble = (fbm2D(x * 0.14, y * 0.14, seed + 73) - 0.5) * 0.48;
      for (const lake of lakes) {
        const nx = (x - lake.cx) / lake.rx;
        const ny = (y - lake.cy) / lake.ry;
        if (nx * nx + ny * ny + wobble < 0.88) {
          tiles[y][x] = 'water';
          break;
        }
      }
    }
  }

  // 3) 동쪽 외곽을 우아하게 굽이쳐 흐르는 메인 강 (1~2차 확장 시 바로 만나 다리를 놓을 수 있음)
  for (let y = 0; y < size; y += 1) {
    const curve =
      61.5 +
      Math.sin(y * 0.075 + 0.5) * 7.5 +
      (valueNoise2D(y * 0.11, 3.7, seed + 307) - 0.5) * 4.5;
    const riverHalfWidth = 1.45 + valueNoise2D(y * 0.09, 8.2, seed + 409) * 0.85;

    for (let dx = -4; dx <= 4; dx += 1) {
      const rx = Math.round(curve + dx);
      if (rx < 0 || rx >= size) continue;
      if (rx >= safeMin && rx <= safeMax && y >= safeMin && y <= safeMax) {
        continue;
      }
      if (Math.abs(rx - curve) <= riverHalfWidth) {
        tiles[y][rx] = 'water';
      }
    }
  }

  // 4) 서쪽 외곽을 가로지르는 작은 지류 개울 (2~3차 확장 시 탐험 요소)
  for (let x = 0; x < 40; x += 1) {
    const curveY =
      46 +
      Math.sin(x * 0.12 + 1.1) * 6.0 +
      (valueNoise2D(x * 0.1, 12.1, seed + 521) - 0.5) * 3.2;
    const halfW = 1.2 + valueNoise2D(x * 0.08, 4.4, seed + 613) * 0.55;

    for (let dy = -3; dy <= 3; dy += 1) {
      const ry = Math.round(curveY + dy);
      if (ry < 0 || ry >= size) continue;
      if (x >= safeMin && x <= safeMax && ry >= safeMin && ry <= safeMax) {
        continue;
      }
      if (Math.abs(ry - curveY) <= halfW) {
        tiles[ry][x] = 'water';
      }
    }
  }

  return tiles;
}
