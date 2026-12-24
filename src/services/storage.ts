import { createInitialMapData, getBuildingDefinition } from '../data/registry';
import {
  getBuildingLevelStats,
  getTownWorkforceSummary,
  INITIAL_TOWN_GOLD,
  MAX_BUILDING_LEVEL,
} from '../game/economy';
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
 * Phase 2에서는 브라우저 localStorage 어댑터(LocalTownStorage)를 완성하며,
 * 향후 온라인 멀티플레이(서로이웃 방문, Supabase/Firebase 연동) 시
 * 이 인터페이스의 원격 어댑터로 교체하기 쉽도록 순수 JSON 직렬화 포맷을 유지합니다.
 */
export interface TownStorageService {
  /** 지정한 ID의 마을 데이터를 불러옵니다. 저장된 데이터가 없으면 null을 반환합니다. */
  loadTown(townId?: string): Promise<TownSaveData | null>;

  /** 저장된 마을을 불러오거나, 없을 경우 초기 16×16 테스트 마을을 생성해 저장 후 반환합니다. */
  loadOrCreateTown(townId?: string): Promise<TownSaveData>;

  /** 마을 데이터를 저장합니다. (saveVersion: 1, savedAt 자동 갱신) */
  saveTown(data: TownSaveData): Promise<TownSaveData>;

  /** 마을 데이터를 초기 16×16 테스트 상태로 되돌립니다. */
  resetTown(townId?: string): Promise<TownSaveData>;

  /**
   * 방문 가능한 서로이웃 마을 목록을 조회합니다.
   * (향후 Supabase/Firebase 온라인 연동 시 구현)
   */
  listNeighborTowns(): Promise<NeighborTownSummary[]>;
}

const VALID_TILES = new Set<TileId>(['grass', 'water', 'road']);

/** 초기 테스트용 16×16 마을 세이브 데이터를 생성합니다. (초기 골드 500G) */
export function createDefaultTownSaveData(
  townId: string = DEFAULT_LOCAL_TOWN_ID,
): TownSaveData {
  const map = createInitialMapData();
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
 * 외부 JSON 또는 구버전(Phase 1) 로컬 데이터를 Phase 2 TownSaveData 규격으로 검증·정규화합니다.
 * 유효하지 않은 구조이면 명확한 한국어 오류를 발생시킵니다.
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

  if (version !== CURRENT_SAVE_VERSION) {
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

  const width = Math.floor(rawMap.width);
  const height = Math.floor(rawMap.height);
  if (width < 4 || height < 4 || width > 64 || height > 64) {
    throw new Error('맵 크기가 허용 범위(4×4 ~ 64×64)를 벗어났습니다.');
  }

  if (rawMap.tiles.length !== height) {
    throw new Error('지형 타일 행 개수가 맵 높이와 일치하지 않습니다.');
  }

  const tiles: TileId[][] = rawMap.tiles.map((row: unknown) => {
    if (!Array.isArray(row) || row.length !== width) {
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

    objects.push({
      instanceId: obj.instanceId,
      definitionId: obj.definitionId,
      x: Math.floor(obj.x),
      y: Math.floor(obj.y),
      level,
      storedGold,
      lastCollectedAt,
      placedAt: typeof obj.placedAt === 'string' ? obj.placedAt : savedAt,
    });
  }

  const normalizedMap: TownMapData = { width, height, tiles, objects };
  const workforce = getTownWorkforceSummary(normalizedMap);

  const rawRes = (raw.resources ?? {}) as Record<string, unknown>;
  // Phase 1 구버전 마이그레이션: level 필드가 없으면 초기 골드를 500G로 보정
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

/** 문자열 JSON을 파싱하고 검증된 TownSaveData로 변환합니다. */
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
 * Phase 2 완성형 로컬 저장소 어댑터: 브라우저 localStorage 사용
 */
export class LocalTownStorage implements TownStorageService {
  private readonly keyPrefix = 'townSimulation:save:v1:';
  private readonly legacyKeyPrefix = 'rich-town:save:v1:';

  private buildKey(townId: string): string {
    return `${this.keyPrefix}${townId}`;
  }

  async loadTown(
    townId: string = DEFAULT_LOCAL_TOWN_ID,
  ): Promise<TownSaveData | null> {
    try {
      const raw =
        window.localStorage.getItem(this.buildKey(townId)) ??
        window.localStorage.getItem(`${this.legacyKeyPrefix}${townId}`);
      if (!raw) {
        return null;
      }

      const parsed: unknown = JSON.parse(raw);
      return parseAndNormalizeTownSave(parsed, townId);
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
        this.buildKey(payload.townId),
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
    // 향후 Supabase/Firebase 구현체에서 서로이웃 목록을 반환합니다.
    return [];
  }
}

let activeStorageService: TownStorageService = new LocalTownStorage();

/** 현재 활성화된 저장소 서비스 인스턴스를 반환합니다. */
export function getTownStorageService(): TownStorageService {
  return activeStorageService;
}

/**
 * 저장소 어댑터를 교체합니다.
 * 예: 온라인 연동 시 setTownStorageService(new SupabaseTownStorage()) 호출
 */
export function setTownStorageService(service: TownStorageService): void {
  activeStorageService = service;
}
