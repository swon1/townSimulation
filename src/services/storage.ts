import { createInitialMapData, getBuildingDefinition } from '../data/registry';
import {
  getBuildingLevelStats,
  getTownWorkforceSummary,
  INITIAL_TOWN_GOLD,
  MAX_BUILDING_LEVEL,
} from '../game/economy';
import {
  DEFAULT_WORLD_SEED,
  generateProceduralWorldTiles,
  MAX_EXPANSION_STAGE,
  WORLD_SIZE,
} from '../game/worldGen';
import {
  CURRENT_SAVE_VERSION,
  DEFAULT_LOCAL_TOWN_ID,
  type NeighborTownSummary,
  type TownSaveData,
} from '../types/save';
import type { PlacedObject, TileId, TownMapData } from '../types/world';

/**
 * 마을 데이터 영속성 추상화 인터페이스
 *
 * - Phase 4-A: saveVersion = 2 (100×100 확장 월드)
 * - 기존 Phase 1~3-B(saveVersion: 1, 16×16) 세이브를 자동 감지해
 *   중앙 해금 구역(42..57, 42..57)으로 무손실 마이그레이션합니다.
 * - 향후 Supabase/Firebase 어댑터로 교체하기 쉽게 순수 JSON 직렬화 포맷을 유지합니다.
 */
export interface TownStorageService {
  loadTown(townId?: string): Promise<TownSaveData | null>;
  loadOrCreateTown(townId?: string): Promise<TownSaveData>;
  saveTown(data: TownSaveData): Promise<TownSaveData>;
  resetTown(townId?: string): Promise<TownSaveData>;
  listNeighborTowns(): Promise<NeighborTownSummary[]>;
}

const VALID_TILES = new Set<TileId>([
  'grass',
  'water',
  'road',
  'road_cobble',
  'road_brick',
  'road_garden',
  'road_royal',
  'hill',
  'bridge',
]);

/** 초기 100×100 (중앙 16×16 해금) 마을 세이브 데이터를 생성합니다. */
export function createDefaultTownSaveData(
  townId: string = DEFAULT_LOCAL_TOWN_ID,
): TownSaveData {
  const map = createInitialMapData(DEFAULT_WORLD_SEED);
  const workforce = getTownWorkforceSummary(map);
  const nowIso = new Date().toISOString();

  return {
    saveVersion: CURRENT_SAVE_VERSION,
    townId,
    ownerId: 'local-player',
    townName: '햇살 리치타운',
    savedAt: nowIso,
    resources: {
      gold: INITIAL_TOWN_GOLD,
      level: 1,
      xp: 0,
      population: workforce.totalPopulation,
      assignedWorkers: workforce.totalRequiredWorkers,
    },
    map,
  };
}

/**
 * 외부 JSON 또는 구버전(Phase 1~3-B, saveVersion: 1) 로컬 데이터를
 * Phase 4-A TownSaveData(saveVersion: 2, 100×100) 규격으로 검증·마이그레이션합니다.
 */
export function parseAndNormalizeTownSave(
  candidate: unknown,
  fallbackTownId: string = DEFAULT_LOCAL_TOWN_ID,
): TownSaveData {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('올바른 세이브 JSON 객체 형식이 아닙니다.');
  }

  const raw = candidate as Record<string, unknown>;
  const version =
    typeof raw.saveVersion === 'number'
      ? raw.saveVersion
      : typeof raw.schemaVersion === 'number'
        ? raw.schemaVersion
        : null;

  if (version !== 1 && version !== CURRENT_SAVE_VERSION) {
    throw new Error(
      `지원하지 않는 세이브 버전입니다 (saveVersion: ${String(version)}).`,
    );
  }

  const rawMap = raw.map as Record<string, unknown> | undefined;
  if (
    !rawMap ||
    typeof rawMap.width !== 'number' ||
    typeof rawMap.height !== 'number' ||
    !Array.isArray(rawMap.tiles) ||
    !Array.isArray(rawMap.objects)
  ) {
    throw new Error('세이브 데이터의 맵(map) 정보가 손상되었습니다.');
  }

  const srcWidth = Math.floor(rawMap.width);
  const srcHeight = Math.floor(rawMap.height);
  if (srcWidth < 4 || srcHeight < 4 || srcWidth > 200 || srcHeight > 200) {
    throw new Error('맵 크기가 허용 범위를 벗어났습니다.');
  }

  if (rawMap.tiles.length !== srcHeight) {
    throw new Error('지형 타일 행 개수가 맵 높이와 일치하지 않습니다.');
  }

  const parsedSourceTiles: TileId[][] = rawMap.tiles.map((row: unknown) => {
    if (!Array.isArray(row) || row.length !== srcWidth) {
      throw new Error('지형 타일 열 개수가 맵 너비와 일치하지 않습니다.');
    }
    return row.map((cell) => {
      if (typeof cell === 'string' && VALID_TILES.has(cell as TileId)) {
        return cell as TileId;
      }
      return 'grass';
    });
  });

  const nowIso = new Date().toISOString();
  const savedAtRaw =
    typeof raw.savedAt === 'string'
      ? raw.savedAt
      : typeof raw.updatedAt === 'string'
        ? raw.updatedAt
        : nowIso;
  const savedAt = Number.isNaN(Date.parse(savedAtRaw)) ? nowIso : savedAtRaw;

  const seed =
    typeof rawMap.seed === 'number' && Number.isFinite(rawMap.seed)
      ? Math.floor(rawMap.seed)
      : DEFAULT_WORLD_SEED;

  // v1 (16×16) → v2 (100×100) 중앙 이전 마이그레이션 여부 판정
  const needsWorldMigration = srcWidth < WORLD_SIZE || srcHeight < WORLD_SIZE;
  const finalWidth = needsWorldMigration ? WORLD_SIZE : srcWidth;
  const finalHeight = needsWorldMigration ? WORLD_SIZE : srcHeight;
  const offsetX = needsWorldMigration
    ? Math.floor((finalWidth - srcWidth) / 2)
    : 0;
  const offsetY = needsWorldMigration
    ? Math.floor((finalHeight - srcHeight) / 2)
    : 0;

  let finalTiles: TileId[][];
  if (needsWorldMigration) {
    // 100×100 시드 외곽 자연 지형을 생성한 뒤 기존 16×16 타일을 정중앙에 그대로 이식
    finalTiles = generateProceduralWorldTiles(seed, WORLD_SIZE);
    for (let y = 0; y < srcHeight; y += 1) {
      for (let x = 0; x < srcWidth; x += 1) {
        finalTiles[offsetY + y][offsetX + x] = parsedSourceTiles[y][x];
      }
    }
  } else {
    finalTiles = parsedSourceTiles;
  }

  const expansionStage =
    typeof rawMap.expansionStage === 'number' &&
    Number.isFinite(rawMap.expansionStage)
      ? Math.max(0, Math.min(MAX_EXPANSION_STAGE, Math.floor(rawMap.expansionStage)))
      : 0;

  const objects: PlacedObject[] = [];
  for (const item of rawMap.objects) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.instanceId !== 'string' ||
      typeof obj.definitionId !== 'string' ||
      typeof obj.x !== 'number' ||
      typeof obj.y !== 'number'
    ) {
      continue;
    }

    const def = getBuildingDefinition(obj.definitionId);
    if (!def) continue;

    const maxLv = Math.min(MAX_BUILDING_LEVEL, def.maxLevel);
    const level =
      typeof obj.level === 'number' && Number.isFinite(obj.level)
        ? Math.max(1, Math.min(maxLv, Math.floor(obj.level)))
        : 1;

    const stats = getBuildingLevelStats(def, level);
    const storedGold =
      typeof obj.storedGold === 'number' && Number.isFinite(obj.storedGold)
        ? Math.max(0, Math.min(stats.vaultCapacity, obj.storedGold))
        : 0;

    const lastCollectedAt =
      typeof obj.lastCollectedAt === 'string' &&
      !Number.isNaN(Date.parse(obj.lastCollectedAt))
        ? obj.lastCollectedAt
        : savedAt;

    const migratedX = Math.floor(obj.x) + offsetX;
    const migratedY = Math.floor(obj.y) + offsetY;
    if (
      migratedX < 0 ||
      migratedY < 0 ||
      migratedX + def.size.width > finalWidth ||
      migratedY + def.size.height > finalHeight
    ) {
      continue;
    }

    objects.push({
      instanceId: obj.instanceId,
      definitionId: obj.definitionId,
      x: migratedX,
      y: migratedY,
      level,
      storedGold,
      lastCollectedAt,
      placedAt: typeof obj.placedAt === 'string' ? obj.placedAt : savedAt,
    });
  }

  const normalizedMap: TownMapData = {
    width: finalWidth,
    height: finalHeight,
    seed,
    expansionStage,
    tiles: finalTiles,
    objects,
  };
  const workforce = getTownWorkforceSummary(normalizedMap);

  const rawRes = (raw.resources ?? {}) as Record<string, unknown>;
  const isLegacyPhase1 = typeof raw.saveVersion !== 'number';
  const gold =
    !isLegacyPhase1 &&
    typeof rawRes.gold === 'number' &&
    Number.isFinite(rawRes.gold)
      ? Math.max(0, Math.floor(rawRes.gold))
      : INITIAL_TOWN_GOLD;

  const level =
    typeof rawRes.level === 'number' && Number.isFinite(rawRes.level)
      ? Math.max(1, Math.floor(rawRes.level))
      : 1;

  const xp =
    typeof rawRes.xp === 'number' && Number.isFinite(rawRes.xp)
      ? Math.max(0, Math.floor(rawRes.xp))
      : 0;

  return {
    saveVersion: CURRENT_SAVE_VERSION,
    townId: typeof raw.townId === 'string' ? raw.townId : fallbackTownId,
    ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : 'local-player',
    townName:
      typeof raw.townName === 'string' && raw.townName.trim().length > 0
        ? raw.townName.trim()
        : '햇살 리치타운',
    savedAt,
    resources: {
      gold,
      level,
      xp,
      population: workforce.totalPopulation,
      assignedWorkers: workforce.totalRequiredWorkers,
    },
    map: normalizedMap,
  };
}

/** 세이브 데이터를 보기 좋은 JSON 문자열로 직렬화합니다. */
export function exportTownSaveToJson(data: TownSaveData): string {
  const payload: TownSaveData = {
    ...data,
    saveVersion: CURRENT_SAVE_VERSION,
    savedAt: data.savedAt || new Date().toISOString(),
  };
  return JSON.stringify(payload, null, 2);
}

/** 문자열 JSON을 파싱하고 검증·마이그레이션된 TownSaveData로 변환합니다. */
export function importTownSaveFromJson(rawJson: string): TownSaveData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('JSON 문법이 올바르지 않습니다. 복사한 내용을 다시 확인해 주세요.');
  }
  return parseAndNormalizeTownSave(parsed);
}

/**
 * 로컬 저장소 어댑터 (v2 우선 조회, v1 및 구 rich-town 키 자동 마이그레이션 폴백 지원)
 */
export class LocalTownStorage implements TownStorageService {
  private readonly keyPrefixV2 = 'townSimulation:save:v2:';
  private readonly keyPrefixV1 = 'townSimulation:save:v1:';
  private readonly legacyKeyPrefix = 'rich-town:save:v1:';

  private buildKeyV2(townId: string): string {
    return `${this.keyPrefixV2}${townId}`;
  }

  async loadTown(
    townId: string = DEFAULT_LOCAL_TOWN_ID,
  ): Promise<TownSaveData | null> {
    try {
      const rawV2 = window.localStorage.getItem(this.buildKeyV2(townId));
      const rawLegacy =
        rawV2 ??
        window.localStorage.getItem(`${this.keyPrefixV1}${townId}`) ??
        window.localStorage.getItem(`${this.legacyKeyPrefix}${townId}`);

      if (!rawLegacy) {
        return null;
      }

      const parsed: unknown = JSON.parse(rawLegacy);
      const normalized = parseAndNormalizeTownSave(parsed, townId);

      // 구버전(v1)에서 마이그레이션된 경우 즉시 v2 키에 안전 백업 저장
      if (!rawV2) {
        window.localStorage.setItem(
          this.buildKeyV2(normalized.townId),
          JSON.stringify(normalized),
        );
      }

      return normalized;
    } catch (error) {
      console.warn('[저장소] 로컬 마을 데이터를 불러오는 중 오류가 발생했습니다.', error);
      return null;
    }
  }

  async loadOrCreateTown(
    townId: string = DEFAULT_LOCAL_TOWN_ID,
  ): Promise<TownSaveData> {
    const existing = await this.loadTown(townId);
    if (existing) {
      return existing;
    }

    const created = createDefaultTownSaveData(townId);
    return this.saveTown(created);
  }

  async saveTown(data: TownSaveData): Promise<TownSaveData> {
    const workforce = getTownWorkforceSummary(data.map);
    const payload: TownSaveData = {
      ...data,
      saveVersion: CURRENT_SAVE_VERSION,
      savedAt: new Date().toISOString(),
      resources: {
        ...data.resources,
        population: workforce.totalPopulation,
        assignedWorkers: workforce.totalRequiredWorkers,
      },
    };

    try {
      window.localStorage.setItem(
        this.buildKeyV2(payload.townId),
        JSON.stringify(payload),
      );
      return payload;
    } catch (error) {
      console.error('[저장소] 로컬 마을 데이터를 저장하지 못했습니다.', error);
      throw new Error('마을 데이터를 저장하는 중 오류가 발생했습니다.');
    }
  }

  async resetTown(
    townId: string = DEFAULT_LOCAL_TOWN_ID,
  ): Promise<TownSaveData> {
    const fresh = createDefaultTownSaveData(townId);
    return this.saveTown(fresh);
  }

  async listNeighborTowns(): Promise<NeighborTownSummary[]> {
    return [];
  }
}

let activeStorageService: TownStorageService = new LocalTownStorage();

export function getTownStorageService(): TownStorageService {
  return activeStorageService;
}

export function setTownStorageService(service: TownStorageService): void {
  activeStorageService = service;
}
