import { getBuildingDefinition, getTileDefinition } from '../data/registry';
import type {
  BuildingDefinition,
  PlacedObject,
  TileSize,
  TownMapData,
} from '../types/world';

/**
 * 리치타운(Rich Town) Phase 2 순수 게임 경제 · 밸런스 · 배치 규칙 모듈
 * React 및 PixiJS에 대한 의존성이 없는 순수 함수로 구성됩니다.
 */

export const INITIAL_TOWN_GOLD = 500;
export const MAX_BUILDING_LEVEL = 20;
/** 오프라인 수익 최대 정산 시간 (12시간) */
export const MAX_OFFLINE_SECONDS = 12 * 60 * 60;
/** 오프라인 정산 모달을 띄우기 위한 최소 경과 시간 (10초) */
export const MIN_OFFLINE_MODAL_SECONDS = 10;

/** 레벨별 건물 계산 스탯 */
export interface BuildingLevelStats {
  level: number;
  maxLevel: number;
  goldPerHour: number;
  vaultCapacity: number;
  population: number;
  requiredWorkers: number;
  /** 다음 레벨 업그레이드 비용 (최대 레벨이면 null) */
  upgradeCost: number | null;
  /** 업그레이드 시 획득 경험치 */
  upgradeXp: number;
}

/** 마을 전체 인구 · 노동자 요약 */
export interface TownWorkforceSummary {
  totalPopulation: number;
  totalRequiredWorkers: number;
  isShortage: boolean;
  /** 인력 충족률 (0.3 ~ 1.0) */
  workerEfficiency: number;
}

/** 건물별 수익 효율 및 페널티 정보 */
export interface BuildingEfficiencyInfo {
  multiplier: number;
  percent: number;
  isRoadConnected: boolean;
  isWorkerShortage: boolean;
  penalties: string[];
}

/** 배치/이동 가능 여부 검증 결과 */
export interface PlacementValidation {
  valid: boolean;
  reason: string | null;
}

/** 다음 마을 레벨 달성에 필요한 경험치 */
export function getXpRequiredForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return 100 + (safeLevel - 1) * 60;
}

/** 경험치 획득 및 레벨업 계산 */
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

/** 건물의 점유 영역 상하좌우 4방향에 도로 타일이 1칸 이상 인접해 있는지 검사합니다. */
export function isBuildingAdjacentToRoad(
  map: TownMapData,
  x: number,
  y: number,
  size: TileSize,
): boolean {
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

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
        // 자기 점유 영역 내부는 제외하고 외부 인접 타일만 검사
        if (
          nx >= x &&
          nx < x + size.width &&
          ny >= y &&
          ny < y + size.height
        ) {
          continue;
        }
        if (map.tiles[ny][nx] === 'road') {
          return true;
        }
      }
    }
  }

  return false;
}

/** 건물의 현재 수익 효율과 페널티 사유 목록을 계산합니다. */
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
      isWorkerShortage: false,
      penalties: [],
    };
  }

  if (def.category === 'residential') {
    return {
      multiplier: 1,
      percent: 100,
      isRoadConnected: true,
      isWorkerShortage: false,
      penalties: [],
    };
  }

  // 상점(commercial): 도로 인접 여부 및 마을 인력 충족 여부 검사
  const wf = workforce ?? getTownWorkforceSummary(map);
  const isRoadConnected = isBuildingAdjacentToRoad(map, obj.x, obj.y, def.size);
  const penalties: string[] = [];
  let multiplier = 1;

  if (!isRoadConnected) {
    multiplier *= 0.6;
    penalties.push('도로와 인접하지 않아 손님 접근성이 떨어집니다 (-40%)');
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
    isRoadConnected,
    isWorkerShortage: wf.isShortage,
    penalties,
  };
}

/** 코인 말풍선을 표시할 기준(금고 10% 이상 또는 최소 10G 이상)을 충족하는지 판정합니다. */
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

/** 수금 시 실제 회수 가능한 정수 골드 */
export function getCollectableGold(obj: PlacedObject): number {
  return Math.max(0, Math.floor(obj.storedGold));
}

/** 수금 골드량에 비례한 획득 경험치 계산 */
export function getCollectionXp(collectedGold: number): number {
  if (collectedGold <= 0) return 0;
  return Math.max(2, Math.round(collectedGold * 0.12));
}

/** 건물 철거 시 환급되는 골드 (건설 비용의 50%) */
export function getDemolishRefundGold(def: BuildingDefinition): number {
  return Math.floor(def.buildCost * 0.5);
}

/** 맵 점유 셀 맵을 생성합니다 (특정 instanceId 제외 가능). */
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

/** 건물 배치 또는 이동 가능 여부를 검증합니다. */
export function validateBuildingPlacement(
  map: TownMapData,
  x: number,
  y: number,
  size: TileSize,
  currentGold: number,
  requiredCost: number,
  ignoreInstanceId?: string,
): PlacementValidation {
  if (
    x < 0 ||
    y < 0 ||
    x + size.width > map.width ||
    y + size.height > map.height
  ) {
    return { valid: false, reason: '맵 경계 밖에는 배치할 수 없습니다.' };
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

  return { valid: true, reason: null };
}

/** 포장 도로 타일 설치 가능 여부를 검증합니다. */
export function validateRoadPlacement(
  map: TownMapData,
  x: number,
  y: number,
  currentGold: number,
): PlacementValidation {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) {
    return { valid: false, reason: '맵 경계 밖에는 도로를 깔 수 없습니다.' };
  }

  const tileId = map.tiles[y][x];
  if (tileId === 'road') {
    return { valid: false, reason: '이미 도로가 설치되어 있습니다.' };
  }
  if (tileId !== 'grass') {
    const tileDef = getTileDefinition(tileId);
    return {
      valid: false,
      reason: `${tileDef.name} 위에는 도로를 깔 수 없습니다.`,
    };
  }

  const occupied = buildOccupancySet(map);
  if (occupied.has(`${x},${y}`)) {
    return { valid: false, reason: '건물이 있는 자리에는 도로를 깔 수 없습니다.' };
  }

  const roadDef = getTileDefinition('road');
  const roadCost = roadDef.buildCost ?? 20;
  if (currentGold < roadCost) {
    return {
      valid: false,
      reason: `골드가 부족합니다 (필요: ${roadCost.toLocaleString()}G)`,
    };
  }

  return { valid: true, reason: null };
}

/**
 * 경과 시간(초)만큼 모든 주택·상점의 금고에 수익을 누적합니다.
 * 1초 실시간 게임 루프와 최대 12시간 오프라인 정산 모두 동일한 로직을 사용합니다.
 */
export function advanceMapEconomy(
  map: TownMapData,
  elapsedSeconds: number,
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
    const effectiveGoldPerSec = (stats.goldPerHour * efficiency.multiplier) / 3600;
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

/** 현재 마을 전체에서 수금 가능한 총 골드와 대상 건물 수를 계산합니다. */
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

/** 초 단위 오프라인 경과 시간을 한국어 문자열로 포맷합니다. */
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
