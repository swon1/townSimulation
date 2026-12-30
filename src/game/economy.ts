import {
  getBuildingDefinition,
  getTileDefinition,
  isRoadOrBridgeTile,
} from '../data/registry';
import type {
  BuildingDefinition,
  PlacedObject,
  RoadTileId,
  TileSize,
  TownMapData,
} from '../types/world';
import { getUnlockedBounds } from './worldGen';

/**
 * townSimulation (리치타운) Phase 4-B 순수 게임 경제 · 무제한 초월 레벨 · 도로 등급 보너스 모듈
 */

export const INITIAL_TOWN_GOLD = 500;
export const MAX_BUILDING_LEVEL = 20;
/** 기본 해금 상한 레벨 (Lv.201부터 무제한 초월 레벨 진입) */
export const MAX_STANDARD_LEVEL = 200;
/** 초월 1레벨당 영구 수익 보너스 (+1.5%) */
export const TRANSCENDENCE_BONUS_PER_LEVEL = 0.015;
/** 오프라인 수익 최대 정산 시간 (12시간) */
export const MAX_OFFLINE_SECONDS = 12 * 60 * 60;
/** 오프라인 정산 모달 최소 경과 시간 (10초) */
export const MIN_OFFLINE_MODAL_SECONDS = 10;

export interface BuildingLevelStats {
  level: number;
  maxLevel: number;
  goldPerHour: number;
  vaultCapacity: number;
  population: number;
  requiredWorkers: number;
  upgradeCost: number | null;
  upgradeXp: number;
}

export interface TownWorkforceSummary {
  totalPopulation: number;
  totalRequiredWorkers: number;
  isShortage: boolean;
  workerEfficiency: number;
}

export interface BuildingEfficiencyInfo {
  multiplier: number;
  percent: number;
  isRoadConnected: boolean;
  /** 인접 도로 중 최고 등급이 부여하는 추가 보너스 (%) */
  roadBonusPercent: number;
  isWorkerShortage: boolean;
  penalties: string[];
}

export interface PlacementValidation {
  valid: boolean;
  reason: string | null;
  isBridge?: boolean;
  cost?: number;
}

/**
 * Lv.1 ~ Lv.200 완만한 경험치 곡선 + Lv.201+ 무제한 초월 경험치 요구량
 * - Lv.1→2: 180 XP, Lv.10: ~1,488 XP, Lv.50: ~13,600 XP, Lv.200: ~98,000 XP
 */
export function getXpRequiredForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel <= MAX_STANDARD_LEVEL) {
    return Math.round(
      180 + Math.pow(safeLevel - 1, 1.48) * 35 + (safeLevel - 1) * 45,
    );
  }
  const transcend = safeLevel - MAX_STANDARD_LEVEL;
  return Math.round(100_000 + transcend * 12_000);
}

/** Lv.201 이상 초월 레벨 수 반환 (Lv.200 이하는 0) */
export function getTranscendenceLevel(townLevel: number): number {
  return Math.max(0, Math.floor(townLevel) - MAX_STANDARD_LEVEL);
}

/** 초월 레벨 + 도감 수집률(%)을 합산한 마을 전체 영구 수익 배율 */
export function getGlobalIncomeMultiplier(
  townLevel: number,
  encyclopediaBonusRatio: number = 0,
): {
  multiplier: number;
  transcendencePercent: number;
  encyclopediaPercent: number;
  totalBonusPercent: number;
} {
  const transcendLv = getTranscendenceLevel(townLevel);
  const transcendRatio = transcendLv * TRANSCENDENCE_BONUS_PER_LEVEL;
  const safeEncRatio = Math.max(0, encyclopediaBonusRatio);
  const totalRatio = transcendRatio + safeEncRatio;

  return {
    multiplier: 1 + totalRatio,
    transcendencePercent: Number((transcendRatio * 100).toFixed(1)),
    encyclopediaPercent: Number((safeEncRatio * 100).toFixed(1)),
    totalBonusPercent: Number((totalRatio * 100).toFixed(1)),
  };
}

/** 경험치 획득 및 무제한 레벨업 계산 */
export function applyXpGain(
  currentLevel: number,
  currentXp: number,
  gainedXp: number,
): { level: number; xp: number; levelsGained: number } {
  let level = Math.max(1, Math.floor(currentLevel));
  let xp = Math.max(0, Math.floor(currentXp + Math.max(0, gainedXp)));
  let levelsGained = 0;

  while (xp >= getXpRequiredForLevel(level)) {
    xp -= getXpRequiredForLevel(level);
    level += 1;
    levelsGained += 1;
  }

  return { level, xp, levelsGained };
}

/** 건물의 특정 레벨 기준 수익·금고·인구·노동자·업그레이드 비용을 계산합니다. */
export function getBuildingLevelStats(
  def: BuildingDefinition,
  rawLevel: number,
): BuildingLevelStats {
  const maxLevel = Math.max(1, Math.min(MAX_BUILDING_LEVEL, def.maxLevel));
  const level = Math.max(1, Math.min(maxLevel, Math.floor(rawLevel)));
  const levelDelta = level - 1;

  const goldPerHour =
    def.baseGoldPerHour > 0
      ? Math.round(def.baseGoldPerHour * (1 + def.goldGrowthPerLevel * levelDelta))
      : 0;

  const vaultCapacity =
    def.baseVaultCapacity > 0
      ? Math.round(def.baseVaultCapacity * (1 + def.vaultGrowthPerLevel * levelDelta))
      : 0;

  const population =
    def.category === 'residential'
      ? def.basePopulation + def.populationPerLevel * levelDelta
      : 0;

  const requiredWorkers =
    def.category === 'commercial'
      ? def.baseWorkers +
        (def.workerLevelInterval > 0
          ? Math.floor(levelDelta / def.workerLevelInterval)
          : 0)
      : 0;

  const isUpgradeable = level < maxLevel && maxLevel > 1;
  const upgradeCost = isUpgradeable
    ? Math.max(
        40,
        Math.round((def.buildCost * 0.75 * Math.pow(1.32, levelDelta)) / 5) * 5,
      )
    : null;

  const upgradeXp = isUpgradeable ? Math.round(15 + level * 6) : 0;

  return {
    level,
    maxLevel,
    goldPerHour,
    vaultCapacity,
    population,
    requiredWorkers,
    upgradeCost,
    upgradeXp,
  };
}

/** 마을 전체의 주택 인구 합계와 상점 필요 노동자 합계를 계산합니다. */
export function getTownWorkforceSummary(map: TownMapData): TownWorkforceSummary {
  let totalPopulation = 0;
  let totalRequiredWorkers = 0;

  for (const obj of map.objects) {
    const def = getBuildingDefinition(obj.definitionId);
    if (!def) continue;
    const stats = getBuildingLevelStats(def, obj.level);
    totalPopulation += stats.population;
    totalRequiredWorkers += stats.requiredWorkers;
  }

  const isShortage =
    totalRequiredWorkers > 0 && totalPopulation < totalRequiredWorkers;

  const workerEfficiency =
    !isShortage || totalRequiredWorkers === 0
      ? 1
      : Math.max(0.3, totalPopulation / totalRequiredWorkers);

  return {
    totalPopulation,
    totalRequiredWorkers,
    isShortage,
    workerEfficiency,
  };
}

/**
 * 건물 점유 영역 4방향에 인접한 도로/다리 연결 여부와 최고 등급 도로 보너스(%)를 반환합니다.
 */
export function getAdjacentRoadInfo(
  map: TownMapData,
  x: number,
  y: number,
  size: TileSize,
): { isConnected: boolean; bestRoadBonusPercent: number } {
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let isConnected = false;
  let bestBonus = 0;

  for (let dy = 0; dy < size.height; dy += 1) {
    for (let dx = 0; dx < size.width; dx += 1) {
      const cx = x + dx;
      const cy = y + dy;
      for (const [ox, oy] of dirs) {
        const nx = cx + ox;
        const ny = cy + oy;
        if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) {
          continue;
        }
        if (
          nx >= x &&
          nx < x + size.width &&
          ny >= y &&
          ny < y + size.height
        ) {
          continue;
        }
        const neighborTile = map.tiles[ny][nx];
        if (isRoadOrBridgeTile(neighborTile)) {
          isConnected = true;
          const tileDef = getTileDefinition(neighborTile);
          bestBonus = Math.max(bestBonus, tileDef.roadBonusPercent ?? 0);
        }
      }
    }
  }

  return { isConnected, bestRoadBonusPercent: bestBonus };
}

/** 건물의 현재 수익 효율(도로 등급 보너스 + 페널티)을 계산합니다. */
export function getBuildingEfficiency(
  map: TownMapData,
  obj: PlacedObject,
  def: BuildingDefinition,
  workforce?: TownWorkforceSummary,
): BuildingEfficiencyInfo {
  if (def.category === 'nature' || def.baseGoldPerHour <= 0) {
    return {
      multiplier: 0,
      percent: 0,
      isRoadConnected: true,
      roadBonusPercent: 0,
      isWorkerShortage: false,
      penalties: [],
    };
  }

  if (def.category === 'residential') {
    return {
      multiplier: 1,
      percent: 100,
      isRoadConnected: true,
      roadBonusPercent: 0,
      isWorkerShortage: false,
      penalties: [],
    };
  }

  const wf = workforce ?? getTownWorkforceSummary(map);
  const roadInfo = getAdjacentRoadInfo(map, obj.x, obj.y, def.size);
  const penalties: string[] = [];
  let multiplier = 1;

  if (!roadInfo.isConnected) {
    multiplier *= 0.6;
    penalties.push('도로와 인접하지 않아 손님 접근성이 떨어집니다 (-40%)');
  } else if (roadInfo.bestRoadBonusPercent > 0) {
    multiplier *= 1 + roadInfo.bestRoadBonusPercent / 100;
  }

  if (wf.isShortage) {
    multiplier *= wf.workerEfficiency;
    const penaltyPct = Math.round((1 - wf.workerEfficiency) * 100);
    penalties.push(
      `인구 부족으로 일손이 모자랍니다 (${wf.totalPopulation}/${wf.totalRequiredWorkers}명, -${penaltyPct}%)`,
    );
  }

  return {
    multiplier,
    percent: Math.round(multiplier * 100),
    isRoadConnected: roadInfo.isConnected,
    roadBonusPercent: roadInfo.bestRoadBonusPercent,
    isWorkerShortage: wf.isShortage,
    penalties,
  };
}

export function isCoinBubbleReady(
  storedGold: number,
  vaultCapacity: number,
): boolean {
  if (vaultCapacity <= 0 || storedGold < 1) {
    return false;
  }
  const threshold = Math.min(vaultCapacity, Math.max(10, vaultCapacity * 0.1));
  return storedGold >= threshold;
}

export function getCollectableGold(obj: PlacedObject): number {
  return Math.max(0, Math.floor(obj.storedGold));
}

export function getCollectionXp(collectedGold: number): number {
  if (collectedGold <= 0) return 0;
  return Math.max(2, Math.round(collectedGold * 0.12));
}

export function getDemolishRefundGold(def: BuildingDefinition): number {
  return Math.floor(def.buildCost * 0.5);
}

function buildOccupancySet(
  map: TownMapData,
  ignoreInstanceId?: string,
): Set<string> {
  const occupied = new Set<string>();
  for (const obj of map.objects) {
    if (ignoreInstanceId && obj.instanceId === ignoreInstanceId) {
      continue;
    }
    const def = getBuildingDefinition(obj.definitionId);
    if (!def) continue;
    for (let dy = 0; dy < def.size.height; dy += 1) {
      for (let dx = 0; dx < def.size.width; dx += 1) {
        occupied.add(`${obj.x + dx},${obj.y + dy}`);
      }
    }
  }
  return occupied;
}

/** 건물 배치 또는 이동 가능 여부를 검증합니다 (해금 구역 + 레벨 해금 포함). */
export function validateBuildingPlacement(
  map: TownMapData,
  x: number,
  y: number,
  size: TileSize,
  currentGold: number,
  requiredCost: number,
  ignoreInstanceId?: string,
  townLevel?: number,
  unlockLevel?: number,
): PlacementValidation {
  if (
    townLevel !== undefined &&
    unlockLevel !== undefined &&
    townLevel < unlockLevel
  ) {
    return {
      valid: false,
      reason: `마을 Lv.${unlockLevel} 달성 시 해금되는 건물입니다.`,
    };
  }

  if (
    x < 0 ||
    y < 0 ||
    x + size.width > map.width ||
    y + size.height > map.height
  ) {
    return { valid: false, reason: '맵 경계 밖에는 배치할 수 없습니다.' };
  }

  const unlocked = getUnlockedBounds(map.width, map.height, map.expansionStage);
  if (
    x < unlocked.minX ||
    y < unlocked.minY ||
    x + size.width - 1 > unlocked.maxX ||
    y + size.height - 1 > unlocked.maxY
  ) {
    return {
      valid: false,
      reason: '잠긴 외곽 구역입니다. 상단의 [땅 확장]으로 먼저 해금해 주세요.',
    };
  }

  const occupied = buildOccupancySet(map, ignoreInstanceId);

  for (let dy = 0; dy < size.height; dy += 1) {
    for (let dx = 0; dx < size.width; dx += 1) {
      const cx = x + dx;
      const cy = y + dy;
      const tileId = map.tiles[cy][cx];
      const tileDef = getTileDefinition(tileId);

      if (!tileDef.buildable) {
        return {
          valid: false,
          reason: `${tileDef.name} 위에는 건설할 수 없습니다.`,
        };
      }

      if (occupied.has(`${cx},${cy}`)) {
        return {
          valid: false,
          reason: '이미 다른 건물이 자리하고 있습니다.',
        };
      }
    }
  }

  if (requiredCost > 0 && currentGold < requiredCost) {
    return {
      valid: false,
      reason: `골드가 부족합니다 (필요: ${requiredCost.toLocaleString()}G)`,
    };
  }

  return { valid: true, reason: null, cost: requiredCost };
}

/**
 * 5종 도로 등급 설치 · 기존 도로 업그레이드 덮어쓰기 · 물 위 자동 다리 검증
 */
export function validateRoadPlacement(
  map: TownMapData,
  x: number,
  y: number,
  currentGold: number,
  roadTileId: RoadTileId = 'road',
  townLevel: number = 1,
): PlacementValidation {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) {
    return { valid: false, reason: '맵 경계 밖에는 도로를 깔 수 없습니다.' };
  }

  const unlocked = getUnlockedBounds(map.width, map.height, map.expansionStage);
  if (
    x < unlocked.minX ||
    x > unlocked.maxX ||
    y < unlocked.minY ||
    y > unlocked.maxY
  ) {
    return {
      valid: false,
      reason: '잠긴 외곽 구역입니다. 상단의 [땅 확장]으로 먼저 해금해 주세요.',
    };
  }

  const occupied = buildOccupancySet(map);
  if (occupied.has(`${x},${y}`)) {
    return { valid: false, reason: '건물이 있는 자리에는 도로를 깔 수 없습니다.' };
  }

  const currentTile = map.tiles[y][x];
  const isBridge = currentTile === 'water';

  if (currentTile === 'bridge') {
    return { valid: false, reason: '이미 아치 다리가 설치되어 있습니다.' };
  }

  if (!isBridge) {
    const selectedRoadDef = getTileDefinition(roadTileId);
    const unlockLv = selectedRoadDef.unlockLevel ?? 1;
    if (townLevel < unlockLv) {
      return {
        valid: false,
        reason: `${selectedRoadDef.name}은(는) 마을 Lv.${unlockLv}에 해금됩니다.`,
      };
    }

    if (currentTile === roadTileId) {
      return { valid: false, reason: `이미 ${selectedRoadDef.name}가 설치되어 있습니다.` };
    }
  }

  const targetDef = getTileDefinition(isBridge ? 'bridge' : roadTileId);
  const cost = targetDef.buildCost ?? (isBridge ? 40 : 20);

  if (currentGold < cost) {
    return {
      valid: false,
      reason: isBridge
        ? `다리 건설 골드가 부족합니다 (필요: ${cost.toLocaleString()}G)`
        : `골드가 부족합니다 (필요: ${cost.toLocaleString()}G)`,
      isBridge,
      cost,
    };
  }

  return {
    valid: true,
    reason: null,
    isBridge,
    cost,
  };
}

/**
 * 경과 시간(초)만큼 모든 주택·상점의 금고에 수익을 누적합니다.
 * - 초월 레벨 영구 보너스 + 도감 수집 보너스 + 도로 등급 인접 보너스 모두 반영
 */
export function advanceMapEconomy(
  map: TownMapData,
  elapsedSeconds: number,
  globalMultiplier: number = 1,
): {
  nextMap: TownMapData;
  totalAddedGold: number;
  affectedBuildings: number;
  changed: boolean;
} {
  if (elapsedSeconds <= 0) {
    return {
      nextMap: map,
      totalAddedGold: 0,
      affectedBuildings: 0,
      changed: false,
    };
  }

  const workforce = getTownWorkforceSummary(map);
  let totalAddedGold = 0;
  let affectedBuildings = 0;
  let changed = false;

  const nextObjects = map.objects.map((obj) => {
    const def = getBuildingDefinition(obj.definitionId);
    if (!def || def.baseGoldPerHour <= 0) {
      return obj;
    }

    const stats = getBuildingLevelStats(def, obj.level);
    if (stats.vaultCapacity <= 0 || obj.storedGold >= stats.vaultCapacity) {
      return obj;
    }

    const efficiency = getBuildingEfficiency(map, obj, def, workforce);
    const effectiveGoldPerSec =
      (stats.goldPerHour * efficiency.multiplier * globalMultiplier) / 3600;
    if (effectiveGoldPerSec <= 0) {
      return obj;
    }

    const earned = effectiveGoldPerSec * elapsedSeconds;
    const nextStored = Math.min(stats.vaultCapacity, obj.storedGold + earned);
    const actualDelta = nextStored - obj.storedGold;

    if (actualDelta <= 0.0001) {
      return obj;
    }

    changed = true;
    totalAddedGold += actualDelta;
    affectedBuildings += 1;

    return {
      ...obj,
      storedGold: Number(nextStored.toFixed(3)),
    };
  });

  if (!changed) {
    return {
      nextMap: map,
      totalAddedGold: 0,
      affectedBuildings: 0,
      changed: false,
    };
  }

  return {
    nextMap: {
      ...map,
      objects: nextObjects,
    },
    totalAddedGold,
    affectedBuildings,
    changed: true,
  };
}

export function getTotalCollectableSummary(map: TownMapData): {
  totalGold: number;
  readyCount: number;
} {
  let totalGold = 0;
  let readyCount = 0;

  for (const obj of map.objects) {
    const collectable = getCollectableGold(obj);
    if (collectable > 0) {
      totalGold += collectable;
      readyCount += 1;
    }
  }

  return { totalGold, readyCount };
}

export function formatElapsedKorean(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  if (hours > 0) {
    return mins > 0 ? `${hours}시간 ${mins}분` : `${hours}시간`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}분 ${secs}초` : `${mins}분`;
  }
  return `${secs}초`;
}
