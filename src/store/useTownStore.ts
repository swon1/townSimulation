import { create } from 'zustand';
import { getBuildingDefinition, getTileDefinition } from '../data/registry';
import { getFootprintMetrics, tileToWorldCenter } from '../engine/IsometricMath';
import {
  advanceMapEconomy,
  applyXpGain,
  getBuildingLevelStats,
  getCollectableGold,
  getCollectionXp,
  getDemolishRefundGold,
  getTownWorkforceSummary,
  MAX_OFFLINE_SECONDS,
  MIN_OFFLINE_MODAL_SECONDS,
  validateBuildingPlacement,
  validateRoadPlacement,
} from '../game/economy';
import {
  playBuildSound,
  playClickSound,
  playCollectAllSound,
  playCollectSound,
  playDemolishSound,
  playLevelUpSound,
  playUpgradeSound,
} from '../game/sound';
import {
  exportTownSaveToJson,
  getTownStorageService,
  importTownSaveFromJson,
} from '../services/storage';
import { DEFAULT_LOCAL_TOWN_ID, type TownSaveData } from '../types/save';
import type {
  BuildingFxEvent,
  CameraSnapshot,
  CollectFeedbackBanner,
  FloatingTextEvent,
  HoverInfo,
  InteractionMode,
  OfflineSettlementSummary,
  PlacedObject,
  TownMapData,
} from '../types/world';

/** 에셋 로딩 집계 현황 (실제 스프라이트 vs 임시 플레이스홀더) */
export interface AssetLoadSummary {
  total: number;
  loadedSprites: number;
  placeholders: number;
}

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

let eventSeq = 0;
let hasInitializedTown = false;
let feedbackTimerId: number | null = null;

function nextEventId(prefix: string): string {
  eventSeq += 1;
  return `${prefix}-${Date.now()}-${eventSeq}`;
}

function createInstanceId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

interface TownStoreState {
  town: TownSaveData | null;
  isLoading: boolean;
  autoSaveStatus: AutoSaveStatus;
  lastSavedAt: string | null;
  statusMessage: string | null;
  /** 상단 중앙에 표시되는 수금·경험치·레벨업 피드백 배너 */
  collectFeedback: CollectFeedbackBanner | null;
  hoverInfo: HoverInfo | null;
  camera: CameraSnapshot;
  assetSummary: AssetLoadSummary;
  /** 증가 시 엔진에 카메라 중앙 복귀를 요청하는 신호 토큰 */
  cameraResetToken: number;
  /** 지형/건물 구조 변경 시에만 증가하여 불필요한 스프라이트 재구성을 방지 */
  mapStructureVersion: number;

  /** 현재 플레이어 조작 모드 */
  interactionMode: InteractionMode;
  /** 선택된 건물 ID (상세 팝업 표시용) */
  selectedObjectId: string | null;
  /** 재접속 시 표시되는 오프라인 정산 요약 모달 데이터 */
  offlineSummary: OfflineSettlementSummary | null;
  /** 설정 모달 열림 여부 */
  isSettingsOpen: boolean;
  /** PixiJS 월드로 전달할 플로팅 텍스트 연출 큐 */
  floatingTextQueue: FloatingTextEvent[];
  /** PixiJS 월드로 전달할 건설/업그레이드/철거 탄성·파티클 연출 큐 */
  buildingFxQueue: BuildingFxEvent[];

  // 생명주기 및 저장
  initializeTown: () => Promise<void>;
  tickEconomy: (elapsedSeconds: number) => void;
  autoSaveBackground: () => Promise<void>;
  resetCurrentTown: () => Promise<void>;
  exportTownJson: () => string;
  importTownJson: (rawJson: string) => Promise<void>;

  // 인터랙션 모드 & UI 제어
  enterBuildMode: (definitionId: string) => void;
  enterBuildRoadMode: () => void;
  enterMoveMode: (instanceId: string) => void;
  cancelInteractionMode: () => void;
  selectObject: (instanceId: string | null) => void;
  dismissOfflineSummary: () => void;
  setSettingsOpen: (open: boolean) => void;

  // 핵심 게임 액션
  placeBuildingAt: (definitionId: string, x: number, y: number) => boolean;
  placeRoadAt: (x: number, y: number) => boolean;
  moveObjectTo: (instanceId: string, x: number, y: number) => boolean;
  demolishObject: (instanceId: string) => boolean;
  upgradeObject: (instanceId: string) => boolean;
  collectFromObject: (instanceId: string) => number;
  collectAllGold: () => number;
  /** 시민 대화/간식 선물 보상 지급 (골드+XP 가산, 2줄 플로팅 텍스트, 중앙 배너, 효과음 통합) */
  grantCitizenReward: (params: {
    title: string;
    gold: number;
    xp: number;
    worldX: number;
    worldY: number;
    isGift?: boolean;
  }) => void;

  // 엔진 브릿지
  setHoverInfo: (info: HoverInfo | null) => void;
  setCameraSnapshot: (snapshot: CameraSnapshot) => void;
  setAssetSummary: (summary: AssetLoadSummary) => void;
  requestCameraReset: () => void;
  consumeFloatingTexts: () => FloatingTextEvent[];
  consumeBuildingFx: () => BuildingFxEvent[];
}

/** 내부 헬퍼: 현재 town 데이터를 즉시 저장소에 영속화합니다. */
async function persistTownImmediately(
  townData: TownSaveData,
  set: (partial: Partial<TownStoreState>) => void,
): Promise<void> {
  set({ autoSaveStatus: 'saving' });
  try {
    const storage = getTownStorageService();
    const saved = await storage.saveTown(townData);
    set({
      autoSaveStatus: 'saved',
      lastSavedAt: saved.savedAt,
    });
  } catch {
    set({
      autoSaveStatus: 'error',
      statusMessage: '마을 데이터를 저장하지 못했습니다.',
    });
  }
}

/** 상단 중앙 수금·경험치 피드백 배너를 일정 시간 동안 표시합니다. */
function showCollectFeedback(
  banner: Omit<CollectFeedbackBanner, 'id'>,
  set: (partial: Partial<TownStoreState>) => void,
): void {
  const id = nextEventId('cf');
  set({ collectFeedback: { id, ...banner } });

  if (feedbackTimerId !== null) {
    window.clearTimeout(feedbackTimerId);
  }
  feedbackTimerId = window.setTimeout(() => {
    set({ collectFeedback: null });
    feedbackTimerId = null;
  }, 3000);
}

/** 오브젝트의 상단 중앙(플로팅 텍스트 시작점) 월드 좌표를 계산합니다. */
function getObjectFloatOrigin(obj: PlacedObject): { x: number; y: number } {
  const def = getBuildingDefinition(obj.definitionId);
  if (!def) {
    return tileToWorldCenter(obj.x, obj.y);
  }
  const metrics = getFootprintMetrics(obj.x, obj.y, def.size);
  return {
    x: metrics.anchorX,
    y: metrics.anchorY - Math.max(72, def.placeholder.heightPx * 0.72),
  };
}

/** 오브젝트의 바닥 발끝(파티클 시작점) 월드 좌표를 계산합니다. */
function getObjectFootOrigin(obj: PlacedObject): { x: number; y: number } {
  const def = getBuildingDefinition(obj.definitionId);
  if (!def) {
    return tileToWorldCenter(obj.x, obj.y);
  }
  const metrics = getFootprintMetrics(obj.x, obj.y, def.size);
  return { x: metrics.anchorX, y: metrics.anchorY - 12 };
}

export const useTownStore = create<TownStoreState>((set, get) => ({
  town: null,
  isLoading: true,
  autoSaveStatus: 'idle',
  lastSavedAt: null,
  statusMessage: null,
  collectFeedback: null,
  hoverInfo: null,
  camera: { x: 0, y: 0, zoom: 1 },
  assetSummary: { total: 0, loadedSprites: 0, placeholders: 0 },
  cameraResetToken: 0,
  mapStructureVersion: 0,

  interactionMode: { type: 'inspect' },
  selectedObjectId: null,
  offlineSummary: null,
  isSettingsOpen: false,
  floatingTextQueue: [],
  buildingFxQueue: [],

  initializeTown: async () => {
    if (hasInitializedTown) {
      return;
    }
    hasInitializedTown = true;

    set({ isLoading: true, statusMessage: '마을 데이터를 불러오는 중...' });
    try {
      const storage = getTownStorageService();
      const existing = await storage.loadTown(DEFAULT_LOCAL_TOWN_ID);
      const loaded = existing ?? (await storage.loadOrCreateTown(DEFAULT_LOCAL_TOWN_ID));

      let finalTown = loaded;
      let offlineSummary: OfflineSettlementSummary | null = null;

      if (existing) {
        const savedMs = Date.parse(existing.savedAt);
        const nowMs = Date.now();
        if (!Number.isNaN(savedMs) && nowMs > savedMs) {
          const rawElapsedSec = Math.floor((nowMs - savedMs) / 1000);
          const cappedElapsedSec = Math.min(MAX_OFFLINE_SECONDS, rawElapsedSec);
          const settlement = advanceMapEconomy(existing.map, cappedElapsedSec);

          if (settlement.changed) {
            finalTown = {
              ...existing,
              savedAt: new Date(nowMs).toISOString(),
              map: settlement.nextMap,
            };
          }

          if (
            rawElapsedSec >= MIN_OFFLINE_MODAL_SECONDS &&
            Math.floor(settlement.totalAddedGold) >= 1
          ) {
            offlineSummary = {
              elapsedSeconds: cappedElapsedSec,
              cappedAtMaxHours: rawElapsedSec > MAX_OFFLINE_SECONDS,
              totalAddedGold: Math.floor(settlement.totalAddedGold),
              affectedBuildings: settlement.affectedBuildings,
            };
          }
        }
      }

      const saved = await storage.saveTown(finalTown);
      set((state) => ({
        town: saved,
        isLoading: false,
        autoSaveStatus: 'saved',
        lastSavedAt: saved.savedAt,
        offlineSummary,
        statusMessage: offlineSummary
          ? `오프라인 동안 ${offlineSummary.totalAddedGold.toLocaleString()}G가 금고에 쌓였습니다!`
          : '마을을 불러왔습니다.',
        mapStructureVersion: state.mapStructureVersion + 1,
      }));
    } catch (error) {
      console.error('[스토어] 마을 초기화 실패:', error);
      set({
        isLoading: false,
        autoSaveStatus: 'error',
        statusMessage: '마을 데이터를 불러오지 못했습니다.',
      });
    }
  },

  tickEconomy: (elapsedSeconds) => {
    const current = get().town;
    if (!current || elapsedSeconds <= 0) {
      return;
    }

    const result = advanceMapEconomy(current.map, elapsedSeconds);
    if (!result.changed) {
      return;
    }

    set({
      town: {
        ...current,
        map: result.nextMap,
      },
    });
  },

  autoSaveBackground: async () => {
    const { town, isLoading, autoSaveStatus } = get();
    if (!town || isLoading || autoSaveStatus === 'saving') {
      return;
    }
    await persistTownImmediately(town, set);
  },

  resetCurrentTown: async () => {
    playClickSound();
    set({ autoSaveStatus: 'saving', statusMessage: '초기 테스트 마을로 복원하는 중...' });
    try {
      const storage = getTownStorageService();
      const fresh = await storage.resetTown(DEFAULT_LOCAL_TOWN_ID);
      set((state) => ({
        town: fresh,
        autoSaveStatus: 'saved',
        lastSavedAt: fresh.savedAt,
        selectedObjectId: null,
        offlineSummary: null,
        collectFeedback: null,
        isSettingsOpen: false,
        interactionMode: { type: 'inspect' },
        hoverInfo: null,
        statusMessage: '16×16 초기 마을(500G)로 복원했습니다.',
        mapStructureVersion: state.mapStructureVersion + 1,
        cameraResetToken: state.cameraResetToken + 1,
      }));
    } catch {
      set({
        autoSaveStatus: 'error',
        statusMessage: '마을 초기화에 실패했습니다.',
      });
    }
  },

  exportTownJson: () => {
    const current = get().town;
    if (!current) {
      return '';
    }
    return exportTownSaveToJson(current);
  },

  importTownJson: async (rawJson) => {
    const parsed = importTownSaveFromJson(rawJson);
    const savedMs = Date.parse(parsed.savedAt);
    const nowMs = Date.now();
    let finalTown = parsed;
    let offlineSummary: OfflineSettlementSummary | null = null;

    if (!Number.isNaN(savedMs) && nowMs > savedMs) {
      const rawElapsedSec = Math.floor((nowMs - savedMs) / 1000);
      const cappedElapsedSec = Math.min(MAX_OFFLINE_SECONDS, rawElapsedSec);
      const settlement = advanceMapEconomy(parsed.map, cappedElapsedSec);

      if (settlement.changed) {
        finalTown = {
          ...parsed,
          savedAt: new Date(nowMs).toISOString(),
          map: settlement.nextMap,
        };
      }

      if (
        rawElapsedSec >= MIN_OFFLINE_MODAL_SECONDS &&
        Math.floor(settlement.totalAddedGold) >= 1
      ) {
        offlineSummary = {
          elapsedSeconds: cappedElapsedSec,
          cappedAtMaxHours: rawElapsedSec > MAX_OFFLINE_SECONDS,
          totalAddedGold: Math.floor(settlement.totalAddedGold),
          affectedBuildings: settlement.affectedBuildings,
        };
      }
    }

    const storage = getTownStorageService();
    const saved = await storage.saveTown(finalTown);
    playClickSound();
    set((state) => ({
      town: saved,
      autoSaveStatus: 'saved',
      lastSavedAt: saved.savedAt,
      selectedObjectId: null,
      offlineSummary,
      interactionMode: { type: 'inspect' },
      isSettingsOpen: false,
      statusMessage: offlineSummary
        ? `세이브를 불러왔으며 오프라인 수익 +${offlineSummary.totalAddedGold.toLocaleString()}G가 정산되었습니다!`
        : '세이브 JSON을 성공적으로 불러왔습니다.',
      mapStructureVersion: state.mapStructureVersion + 1,
      cameraResetToken: state.cameraResetToken + 1,
    }));
  },

  enterBuildMode: (definitionId) => {
    playClickSound();
    set({
      interactionMode: { type: 'build', definitionId },
      selectedObjectId: null,
    });
  },

  enterBuildRoadMode: () => {
    playClickSound();
    set({
      interactionMode: { type: 'build_road' },
      selectedObjectId: null,
    });
  },

  enterMoveMode: (instanceId) => {
    playClickSound();
    set({
      interactionMode: { type: 'move', instanceId },
      selectedObjectId: null,
      statusMessage: '이동할 빈 잔디 타일을 클릭하세요. (ESC 또는 우클릭 취소)',
    });
  },

  cancelInteractionMode: () => {
    playClickSound();
    set({
      interactionMode: { type: 'inspect' },
    });
  },

  selectObject: (instanceId) => {
    if (instanceId !== null) {
      playClickSound();
    }
    set({
      selectedObjectId: instanceId,
      interactionMode: { type: 'inspect' },
    });
  },

  dismissOfflineSummary: () => {
    playClickSound();
    set({ offlineSummary: null });
  },

  setSettingsOpen: (isSettingsOpen) => {
    playClickSound();
    set({ isSettingsOpen });
  },

  placeBuildingAt: (definitionId, x, y) => {
    const current = get().town;
    if (!current) return false;

    const def = getBuildingDefinition(definitionId);
    if (!def) return false;

    const validation = validateBuildingPlacement(
      current.map,
      x,
      y,
      def.size,
      current.resources.gold,
      def.buildCost,
    );

    if (!validation.valid) {
      set({ statusMessage: validation.reason ?? '이 위치에는 건설할 수 없습니다.' });
      return false;
    }

    const nowIso = new Date().toISOString();
    const newObject: PlacedObject = {
      instanceId: createInstanceId(def.id),
      definitionId: def.id,
      x,
      y,
      level: 1,
      storedGold: 0,
      lastCollectedAt: nowIso,
      placedAt: nowIso,
    };

    const nextMap: TownMapData = {
      ...current.map,
      objects: [...current.map.objects, newObject],
    };
    const workforce = getTownWorkforceSummary(nextMap);
    const xpResult = applyXpGain(
      current.resources.level,
      current.resources.xp,
      def.buildXp,
    );

    const nextTown: TownSaveData = {
      ...current,
      savedAt: nowIso,
      resources: {
        gold: current.resources.gold - def.buildCost,
        level: xpResult.level,
        xp: xpResult.xp,
        population: workforce.totalPopulation,
        assignedWorkers: workforce.totalRequiredWorkers,
      },
      map: nextMap,
    };

    const origin = getObjectFloatOrigin(newObject);
    const foot = getObjectFootOrigin(newObject);
    const floatEvents: FloatingTextEvent[] = [
      {
        id: nextEventId('ft'),
        worldX: origin.x,
        worldY: origin.y,
        text: `-${def.buildCost.toLocaleString()}G`,
        tone: 'cost',
      },
      {
        id: nextEventId('ft'),
        worldX: origin.x,
        worldY: origin.y - 26,
        text: `+${def.buildXp} XP`,
        tone: 'xp',
        delaySec: 0.12,
      },
    ];

    if (xpResult.levelsGained > 0) {
      floatEvents.push({
        id: nextEventId('ft'),
        worldX: origin.x,
        worldY: origin.y - 54,
        text: `마을 Lv.${xpResult.level} 달성!`,
        tone: 'levelup',
        delaySec: 0.24,
      });
      playLevelUpSound();
    } else {
      playBuildSound();
    }

    const fxEvent: BuildingFxEvent = {
      id: nextEventId('fx'),
      instanceId: newObject.instanceId,
      worldX: foot.x,
      worldY: foot.y,
      kind: 'build',
    };

    set((state) => ({
      town: nextTown,
      mapStructureVersion: state.mapStructureVersion + 1,
      floatingTextQueue: [...state.floatingTextQueue, ...floatEvents],
      buildingFxQueue: [...state.buildingFxQueue, fxEvent],
      statusMessage: `${def.name}을(를) 건설했습니다! (+${def.buildXp} XP)`,
    }));

    void persistTownImmediately(nextTown, set);
    return true;
  },

  placeRoadAt: (x, y) => {
    const current = get().town;
    if (!current) return false;

    const validation = validateRoadPlacement(
      current.map,
      x,
      y,
      current.resources.gold,
    );

    if (!validation.valid) {
      set({ statusMessage: validation.reason ?? '이 위치에는 도로를 깔 수 없습니다.' });
      return false;
    }

    const roadDef = getTileDefinition('road');
    const roadCost = roadDef.buildCost ?? 20;
    const roadXp = roadDef.buildXp ?? 5;
    const nowIso = new Date().toISOString();

    const nextTiles = current.map.tiles.map((row, ry) =>
      ry === y ? row.map((cell, rx) => (rx === x ? 'road' : cell)) : row,
    );

    const nextMap: TownMapData = {
      ...current.map,
      tiles: nextTiles,
    };
    const xpResult = applyXpGain(
      current.resources.level,
      current.resources.xp,
      roadXp,
    );

    const nextTown: TownSaveData = {
      ...current,
      savedAt: nowIso,
      resources: {
        ...current.resources,
        gold: current.resources.gold - roadCost,
        level: xpResult.level,
        xp: xpResult.xp,
      },
      map: nextMap,
    };

    const center = tileToWorldCenter(x, y);
    const floatEvents: FloatingTextEvent[] = [
      {
        id: nextEventId('ft'),
        worldX: center.x,
        worldY: center.y - 18,
        text: `-${roadCost}G`,
        tone: 'cost',
      },
      {
        id: nextEventId('ft'),
        worldX: center.x,
        worldY: center.y - 42,
        text: `+${roadXp} XP`,
        tone: 'xp',
        delaySec: 0.12,
      },
    ];

    if (xpResult.levelsGained > 0) {
      floatEvents.push({
        id: nextEventId('ft'),
        worldX: center.x,
        worldY: center.y - 68,
        text: `마을 Lv.${xpResult.level} 달성!`,
        tone: 'levelup',
        delaySec: 0.24,
      });
      playLevelUpSound();
    } else {
      playBuildSound();
    }

    const fxEvent: BuildingFxEvent = {
      id: nextEventId('fx'),
      worldX: center.x,
      worldY: center.y,
      kind: 'build',
    };

    set((state) => ({
      town: nextTown,
      mapStructureVersion: state.mapStructureVersion + 1,
      floatingTextQueue: [...state.floatingTextQueue, ...floatEvents],
      buildingFxQueue: [...state.buildingFxQueue, fxEvent],
      statusMessage: `포장 도로를 설치했습니다 (-${roadCost}G · +${roadXp} XP)`,
    }));

    void persistTownImmediately(nextTown, set);
    return true;
  },

  moveObjectTo: (instanceId, x, y) => {
    const current = get().town;
    if (!current) return false;

    const target = current.map.objects.find((o) => o.instanceId === instanceId);
    if (!target) return false;

    const def = getBuildingDefinition(target.definitionId);
    if (!def) return false;

    if (target.x === x && target.y === y) {
      playClickSound();
      set({
        interactionMode: { type: 'inspect' },
        selectedObjectId: instanceId,
        statusMessage: '이동이 취소되었습니다.',
      });
      return true;
    }

    const validation = validateBuildingPlacement(
      current.map,
      x,
      y,
      def.size,
      current.resources.gold,
      0,
      instanceId,
    );

    if (!validation.valid) {
      set({ statusMessage: validation.reason ?? '이 위치로는 이동할 수 없습니다.' });
      return false;
    }

    const nowIso = new Date().toISOString();
    const movedObj: PlacedObject = { ...target, x, y };
    const nextObjects = current.map.objects.map((o) =>
      o.instanceId === instanceId ? movedObj : o,
    );

    const nextTown: TownSaveData = {
      ...current,
      savedAt: nowIso,
      map: {
        ...current.map,
        objects: nextObjects,
      },
    };

    const foot = getObjectFootOrigin(movedObj);
    const fxEvent: BuildingFxEvent = {
      id: nextEventId('fx'),
      instanceId,
      worldX: foot.x,
      worldY: foot.y,
      kind: 'build',
    };

    playBuildSound();

    set((state) => ({
      town: nextTown,
      interactionMode: { type: 'inspect' },
      selectedObjectId: instanceId,
      mapStructureVersion: state.mapStructureVersion + 1,
      buildingFxQueue: [...state.buildingFxQueue, fxEvent],
      statusMessage: `${def.name}을(를) 새 위치로 이동했습니다. (레벨·금고 유지)`,
    }));

    void persistTownImmediately(nextTown, set);
    return true;
  },

  demolishObject: (instanceId) => {
    const current = get().town;
    if (!current) return false;

    const target = current.map.objects.find((o) => o.instanceId === instanceId);
    if (!target) return false;

    const def = getBuildingDefinition(target.definitionId);
    if (!def) return false;

    const refund = getDemolishRefundGold(def);
    const nowIso = new Date().toISOString();
    const nextMap: TownMapData = {
      ...current.map,
      objects: current.map.objects.filter((o) => o.instanceId !== instanceId),
    };
    const workforce = getTownWorkforceSummary(nextMap);

    const nextTown: TownSaveData = {
      ...current,
      savedAt: nowIso,
      resources: {
        ...current.resources,
        gold: current.resources.gold + refund,
        population: workforce.totalPopulation,
        assignedWorkers: workforce.totalRequiredWorkers,
      },
      map: nextMap,
    };

    const origin = getObjectFloatOrigin(target);
    const foot = getObjectFootOrigin(target);
    const floatEvent: FloatingTextEvent = {
      id: nextEventId('ft'),
      worldX: origin.x,
      worldY: origin.y,
      text: `+${refund.toLocaleString()}G 환급`,
      tone: 'gold',
    };
    const fxEvent: BuildingFxEvent = {
      id: nextEventId('fx'),
      worldX: foot.x,
      worldY: foot.y,
      kind: 'demolish',
    };

    playDemolishSound();

    set((state) => ({
      town: nextTown,
      selectedObjectId:
        state.selectedObjectId === instanceId ? null : state.selectedObjectId,
      interactionMode: { type: 'inspect' },
      mapStructureVersion: state.mapStructureVersion + 1,
      floatingTextQueue: [...state.floatingTextQueue, floatEvent],
      buildingFxQueue: [...state.buildingFxQueue, fxEvent],
      statusMessage: `${def.name}을(를) 철거하고 ${refund.toLocaleString()}G를 환급받았습니다.`,
    }));

    void persistTownImmediately(nextTown, set);
    return true;
  },

  upgradeObject: (instanceId) => {
    const current = get().town;
    if (!current) return false;

    const target = current.map.objects.find((o) => o.instanceId === instanceId);
    if (!target) return false;

    const def = getBuildingDefinition(target.definitionId);
    if (!def) return false;

    const stats = getBuildingLevelStats(def, target.level);
    if (stats.upgradeCost === null) {
      set({ statusMessage: '이미 최대 레벨(Lv.20)에 도달했습니다.' });
      return false;
    }

    if (current.resources.gold < stats.upgradeCost) {
      set({
        statusMessage: `업그레이드 골드가 부족합니다 (필요: ${stats.upgradeCost.toLocaleString()}G)`,
      });
      return false;
    }

    const nextLevel = target.level + 1;
    const nowIso = new Date().toISOString();
    const nextMap: TownMapData = {
      ...current.map,
      objects: current.map.objects.map((o) =>
        o.instanceId === instanceId ? { ...o, level: nextLevel } : o,
      ),
    };
    const workforce = getTownWorkforceSummary(nextMap);
    const xpResult = applyXpGain(
      current.resources.level,
      current.resources.xp,
      stats.upgradeXp,
    );

    const nextTown: TownSaveData = {
      ...current,
      savedAt: nowIso,
      resources: {
        gold: current.resources.gold - stats.upgradeCost,
        level: xpResult.level,
        xp: xpResult.xp,
        population: workforce.totalPopulation,
        assignedWorkers: workforce.totalRequiredWorkers,
      },
      map: nextMap,
    };

    const origin = getObjectFloatOrigin(target);
    const foot = getObjectFootOrigin(target);
    const floatEvents: FloatingTextEvent[] = [
      {
        id: nextEventId('ft'),
        worldX: origin.x,
        worldY: origin.y,
        text: `Lv.${nextLevel} 업그레이드!`,
        tone: 'levelup',
      },
      {
        id: nextEventId('ft'),
        worldX: origin.x,
        worldY: origin.y - 28,
        text: `+${stats.upgradeXp} XP`,
        tone: 'xp',
        delaySec: 0.14,
      },
    ];

    if (xpResult.levelsGained > 0) {
      floatEvents.push({
        id: nextEventId('ft'),
        worldX: origin.x,
        worldY: origin.y - 56,
        text: `마을 Lv.${xpResult.level} 달성!`,
        tone: 'levelup',
        delaySec: 0.28,
      });
      playLevelUpSound();
    } else {
      playUpgradeSound();
    }

    const fxEvent: BuildingFxEvent = {
      id: nextEventId('fx'),
      instanceId,
      worldX: foot.x,
      worldY: foot.y,
      kind: 'upgrade',
    };

    set((state) => ({
      town: nextTown,
      floatingTextQueue: [...state.floatingTextQueue, ...floatEvents],
      buildingFxQueue: [...state.buildingFxQueue, fxEvent],
      statusMessage: `${def.name}이(가) Lv.${nextLevel}(으)로 업그레이드되었습니다! (+${stats.upgradeXp} XP)`,
    }));

    void persistTownImmediately(nextTown, set);
    return true;
  },

  collectFromObject: (instanceId) => {
    const current = get().town;
    if (!current) return 0;

    const target = current.map.objects.find((o) => o.instanceId === instanceId);
    if (!target) return 0;

    const collected = getCollectableGold(target);
    if (collected <= 0) {
      return 0;
    }

    const def = getBuildingDefinition(target.definitionId);
    const gainedXp = getCollectionXp(collected);
    const xpResult = applyXpGain(
      current.resources.level,
      current.resources.xp,
      gainedXp,
    );
    const nowIso = new Date().toISOString();

    const nextMap: TownMapData = {
      ...current.map,
      objects: current.map.objects.map((o) =>
        o.instanceId === instanceId
          ? {
              ...o,
              storedGold: Math.max(0, Number((o.storedGold - collected).toFixed(3))),
              lastCollectedAt: nowIso,
            }
          : o,
      ),
    };

    const nextTown: TownSaveData = {
      ...current,
      savedAt: nowIso,
      resources: {
        ...current.resources,
        gold: current.resources.gold + collected,
        level: xpResult.level,
        xp: xpResult.xp,
      },
      map: nextMap,
    };

    // 버그 수정: 골드(+G)와 경험치(+XP)가 겹치지 않게 두 줄/시간차로 함께 표시
    const origin = getObjectFloatOrigin(target);
    const floatEvents: FloatingTextEvent[] = [
      {
        id: nextEventId('ft'),
        worldX: origin.x,
        worldY: origin.y,
        text: `+${collected.toLocaleString()}G`,
        tone: 'gold',
        delaySec: 0,
      },
      {
        id: nextEventId('ft'),
        worldX: origin.x,
        worldY: origin.y - 26,
        text: `+${gainedXp.toLocaleString()} XP`,
        tone: 'xp',
        delaySec: 0.14,
      },
    ];

    if (xpResult.levelsGained > 0) {
      floatEvents.push({
        id: nextEventId('ft'),
        worldX: origin.x,
        worldY: origin.y - 54,
        text: `마을 Lv.${xpResult.level} 달성!`,
        tone: 'levelup',
        delaySec: 0.28,
      });
      playLevelUpSound();
    } else {
      playCollectSound();
    }

    set((state) => ({
      town: nextTown,
      floatingTextQueue: [...state.floatingTextQueue, ...floatEvents],
      statusMessage: `${def?.name ?? '건물'} 수금: +${collected.toLocaleString()}G / +${gainedXp} XP`,
    }));

    showCollectFeedback(
      {
        title: `${def?.name ?? '건물'} 수금 완료`,
        gold: collected,
        xp: gainedXp,
        leveledUpTo: xpResult.levelsGained > 0 ? xpResult.level : null,
      },
      set,
    );

    void persistTownImmediately(nextTown, set);
    return collected;
  },

  collectAllGold: () => {
    const current = get().town;
    if (!current) return 0;

    let totalCollected = 0;
    let totalGainedXp = 0;
    let collectedBuildings = 0;
    const floatEvents: FloatingTextEvent[] = [];
    const nowIso = new Date().toISOString();

    // 건물별 수금량 및 경험치를 일관되게 합산하고 각 건물 위에 골드+XP를 시간차로 연출
    const nextObjects = current.map.objects.map((o) => {
      const amount = getCollectableGold(o);
      if (amount <= 0) return o;

      const buildingXp = getCollectionXp(amount);
      totalCollected += amount;
      totalGainedXp += buildingXp;
      collectedBuildings += 1;

      const origin = getObjectFloatOrigin(o);
      floatEvents.push(
        {
          id: nextEventId('ft'),
          worldX: origin.x,
          worldY: origin.y,
          text: `+${amount.toLocaleString()}G`,
          tone: 'gold',
          delaySec: 0,
        },
        {
          id: nextEventId('ft'),
          worldX: origin.x,
          worldY: origin.y - 26,
          text: `+${buildingXp.toLocaleString()} XP`,
          tone: 'xp',
          delaySec: 0.14,
        },
      );

      return {
        ...o,
        storedGold: Math.max(0, Number((o.storedGold - amount).toFixed(3))),
        lastCollectedAt: nowIso,
      };
    });

    if (totalCollected <= 0) {
      set({ statusMessage: '현재 수금할 수익이 없습니다.' });
      return 0;
    }

    const xpResult = applyXpGain(
      current.resources.level,
      current.resources.xp,
      totalGainedXp,
    );

    if (xpResult.levelsGained > 0 && floatEvents.length > 0) {
      floatEvents.push({
        id: nextEventId('ft'),
        worldX: floatEvents[0].worldX,
        worldY: floatEvents[0].worldY - 56,
        text: `마을 Lv.${xpResult.level} 달성!`,
        tone: 'levelup',
        delaySec: 0.28,
      });
      playLevelUpSound();
    } else {
      playCollectAllSound();
    }

    const nextTown: TownSaveData = {
      ...current,
      savedAt: nowIso,
      resources: {
        ...current.resources,
        gold: current.resources.gold + totalCollected,
        level: xpResult.level,
        xp: xpResult.xp,
      },
      map: {
        ...current.map,
        objects: nextObjects,
      },
    };

    set((state) => ({
      town: nextTown,
      floatingTextQueue: [...state.floatingTextQueue, ...floatEvents],
      statusMessage: `${collectedBuildings}채 전체 수금: +${totalCollected.toLocaleString()}G / +${totalGainedXp.toLocaleString()} XP`,
    }));

    showCollectFeedback(
      {
        title: `전체 수금 (${collectedBuildings}채)`,
        gold: totalCollected,
        xp: totalGainedXp,
        leveledUpTo: xpResult.levelsGained > 0 ? xpResult.level : null,
      },
      set,
    );

    void persistTownImmediately(nextTown, set);
    return totalCollected;
  },

  grantCitizenReward: ({ title, gold, xp, worldX, worldY, isGift }) => {
    const current = get().town;
    if (!current) return;

    const safeGold = Math.max(0, Math.floor(gold));
    const safeXp = Math.max(0, Math.floor(xp));
    const xpResult = applyXpGain(
      current.resources.level,
      current.resources.xp,
      safeXp,
    );
    const nowIso = new Date().toISOString();

    const nextTown: TownSaveData = {
      ...current,
      savedAt: nowIso,
      resources: {
        ...current.resources,
        gold: current.resources.gold + safeGold,
        level: xpResult.level,
        xp: xpResult.xp,
      },
    };

    const floatEvents: FloatingTextEvent[] = [];
    if (safeGold > 0) {
      floatEvents.push({
        id: nextEventId('ft'),
        worldX,
        worldY: worldY - 48,
        text: `+${safeGold.toLocaleString()}G`,
        tone: 'gold',
        delaySec: 0,
      });
    }
    if (safeXp > 0) {
      floatEvents.push({
        id: nextEventId('ft'),
        worldX,
        worldY: worldY - 74,
        text: `+${safeXp.toLocaleString()} XP`,
        tone: 'xp',
        delaySec: 0.14,
      });
    }
    if (xpResult.levelsGained > 0) {
      floatEvents.push({
        id: nextEventId('ft'),
        worldX,
        worldY: worldY - 102,
        text: `마을 Lv.${xpResult.level} 달성!`,
        tone: 'levelup',
        delaySec: 0.28,
      });
      playLevelUpSound();
    } else if (isGift) {
      playUpgradeSound();
    } else {
      playCollectSound();
    }

    set((state) => ({
      town: nextTown,
      floatingTextQueue: [...state.floatingTextQueue, ...floatEvents],
      statusMessage: `${title}: +${safeGold.toLocaleString()}G / +${safeXp.toLocaleString()} XP`,
    }));

    showCollectFeedback(
      {
        title,
        gold: safeGold,
        xp: safeXp,
        leveledUpTo: xpResult.levelsGained > 0 ? xpResult.level : null,
      },
      set,
    );

    void persistTownImmediately(nextTown, set);
  },

  setHoverInfo: (hoverInfo) => set({ hoverInfo }),
  setCameraSnapshot: (camera) => set({ camera }),
  setAssetSummary: (assetSummary) => set({ assetSummary }),
  requestCameraReset: () => {
    playClickSound();
    set((state) => ({ cameraResetToken: state.cameraResetToken + 1 }));
  },

  consumeFloatingTexts: () => {
    const queued = get().floatingTextQueue;
    if (queued.length === 0) {
      return [];
    }
    set({ floatingTextQueue: [] });
    return queued;
  },

  consumeBuildingFx: () => {
    const queued = get().buildingFxQueue;
    if (queued.length === 0) {
      return [];
    }
    set({ buildingFxQueue: [] });
    return queued;
  },
}));
