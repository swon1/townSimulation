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
import type { CloudExtraData, CloudSyncStatus } from '../types/auth';
import type { PlacedObject, TileId, TownMapData } from '../types/world';
import {
  fetchCloudTown,
  fetchNeighborProfiles,
  upsertCloudTown,
} from './supabase';

export interface SaveTownOptions {
  /** 'immediate': 건설/업그레이드/철거/땅 확장 등 주요 액션 직후 즉시 클라우드 동기화 */
  syncMode?: 'debounced' | 'immediate';
}

/**
 * 마을 데이터 영속성 추상화 인터페이스
 *
 * - Phase 4-A: saveVersion = 2 (100×100 확장 월드)
 * - Phase 5-A: 게스트(LocalTownStorage)와 로그인 유저(HybridCloudTownStorage)를
 *   동일 인터페이스로 투명하게 전환합니다.
 */
export interface TownStorageService {
  loadTown(townId?: string): Promise<TownSaveData | null>;
  loadOrCreateTown(townId?: string): Promise<TownSaveData>;
  saveTown(data: TownSaveData, options?: SaveTownOptions): Promise<TownSaveData>;
  resetTown(townId?: string): Promise<TownSaveData>;
  listNeighborTowns(): Promise<NeighborTownSummary[]>;
  flushCloudSync?(): Promise<void>;
  dispose?(): void;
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

  async saveTown(
    data: TownSaveData,
    _options?: SaveTownOptions,
  ): Promise<TownSaveData> {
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

export const CLOUD_SYNC_DEBOUNCE_MS = 15_000;

export interface HybridCloudStorageConfig {
  userId: string;
  localStorageAdapter: LocalTownStorage;
  getExtraData: () => CloudExtraData;
  onSyncStatusChange?: (
    status: CloudSyncStatus,
    syncedAt?: string,
    errorMessage?: string,
  ) => void;
}

/**
 * Phase 5-A 하이브리드 클라우드 저장소 어댑터 (Supabase + localStorage 이중 안전망)
 *
 * - 모든 저장 요청은 localStorage에 0ms 즉시 기록해 오프라인 안전성과 반응성을 유지합니다.
 * - 일반 저장(5초 백그라운드/수금 등)은 15초 디바운스로 묶어 Supabase에 업로드합니다.
 * - 주요 액션(건설/업그레이드/철거/땅 확장/수동 동기화)은 즉시 Supabase towns·profiles에 반영합니다.
 */
export class HybridCloudTownStorage implements TownStorageService {
  private readonly userId: string;
  private readonly localAdapter: LocalTownStorage;
  private readonly getExtraData: () => CloudExtraData;
  private readonly onSyncStatusChange?: HybridCloudStorageConfig['onSyncStatusChange'];

  private debounceTimerId: number | null = null;
  private pendingTownData: TownSaveData | null = null;
  private isUploading = false;
  private isDisposed = false;

  constructor(config: HybridCloudStorageConfig) {
    this.userId = config.userId;
    this.localAdapter = config.localStorageAdapter;
    this.getExtraData = config.getExtraData;
    this.onSyncStatusChange = config.onSyncStatusChange;
  }

  async loadTown(
    townId: string = DEFAULT_LOCAL_TOWN_ID,
  ): Promise<TownSaveData | null> {
    try {
      const cloud = await fetchCloudTown(this.userId);
      if (cloud) {
        await this.localAdapter.saveTown({
          ...cloud.town,
          townId: DEFAULT_LOCAL_TOWN_ID,
          ownerId: this.userId,
        });
        return {
          ...cloud.town,
          townId: DEFAULT_LOCAL_TOWN_ID,
          ownerId: this.userId,
        };
      }
    } catch (err) {
      console.warn('[클라우드 저장소] 원격 조회 실패, 로컬 캐시 폴백:', err);
    }
    return this.localAdapter.loadTown(townId);
  }

  async loadOrCreateTown(
    townId: string = DEFAULT_LOCAL_TOWN_ID,
  ): Promise<TownSaveData> {
    const existing = await this.loadTown(townId);
    if (existing) {
      return existing;
    }
    const created = createDefaultTownSaveData(townId);
    return this.saveTown(
      { ...created, ownerId: this.userId },
      { syncMode: 'immediate' },
    );
  }

  async saveTown(
    data: TownSaveData,
    options?: SaveTownOptions,
  ): Promise<TownSaveData> {
    const localSaved = await this.localAdapter.saveTown({
      ...data,
      townId: DEFAULT_LOCAL_TOWN_ID,
      ownerId: this.userId,
    });

    if (this.isDisposed) {
      return localSaved;
    }

    this.pendingTownData = localSaved;

    if (options?.syncMode === 'immediate') {
      this.clearDebounceTimer();
      void this.uploadPendingToCloud();
    } else {
      this.onSyncStatusChange?.('pending');
      if (this.debounceTimerId === null) {
        this.debounceTimerId = window.setTimeout(() => {
          this.debounceTimerId = null;
          void this.uploadPendingToCloud();
        }, CLOUD_SYNC_DEBOUNCE_MS);
      }
    }

    return localSaved;
  }

  async resetTown(
    townId: string = DEFAULT_LOCAL_TOWN_ID,
  ): Promise<TownSaveData> {
    const fresh = createDefaultTownSaveData(townId);
    return this.saveTown(
      { ...fresh, ownerId: this.userId },
      { syncMode: 'immediate' },
    );
  }

  async listNeighborTowns(): Promise<NeighborTownSummary[]> {
    return fetchNeighborProfiles(30);
  }

  async flushCloudSync(): Promise<void> {
    this.clearDebounceTimer();
    await this.uploadPendingToCloud();
  }

  dispose(): void {
    this.isDisposed = true;
    this.clearDebounceTimer();
    this.pendingTownData = null;
  }

  private clearDebounceTimer(): void {
    if (this.debounceTimerId !== null) {
      window.clearTimeout(this.debounceTimerId);
      this.debounceTimerId = null;
    }
  }

  private async uploadPendingToCloud(): Promise<void> {
    if (this.isDisposed || this.isUploading || !this.pendingTownData) {
      return;
    }

    const payload = this.pendingTownData;
    this.pendingTownData = null;
    this.isUploading = true;
    this.onSyncStatusChange?.('syncing');

    try {
      const { updatedAt } = await upsertCloudTown({
        userId: this.userId,
        town: payload,
        extra: this.getExtraData(),
      });
      if (!this.isDisposed) {
        this.onSyncStatusChange?.('synced', updatedAt);
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : '클라우드 동기화 중 오류가 발생했습니다.';
      console.warn('[클라우드 저장소] 동기화 오류:', message);
      // 다음 동기화 시도에서 유실되지 않도록 보관
      if (!this.pendingTownData) {
        this.pendingTownData = payload;
      }
      if (!this.isDisposed) {
        this.onSyncStatusChange?.('error', undefined, message);
      }
    } finally {
      this.isUploading = false;
      // 업로드 도중 새 변경 사항이 쌓였다면 추가 디바운스 예약
      if (!this.isDisposed && this.pendingTownData && this.debounceTimerId === null) {
        this.debounceTimerId = window.setTimeout(() => {
          this.debounceTimerId = null;
          void this.uploadPendingToCloud();
        }, CLOUD_SYNC_DEBOUNCE_MS);
      }
    }
  }
}

export const localTownStorage = new LocalTownStorage();

let activeStorageService: TownStorageService = localTownStorage;

export function getTownStorageService(): TownStorageService {
  return activeStorageService;
}

export function setTownStorageService(service: TownStorageService): void {
  if (activeStorageService !== service) {
    activeStorageService.dispose?.();
  }
  activeStorageService = service;
}
