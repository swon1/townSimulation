/**
 * townSimulation (리치타운) 월드 및 Phase 1~3-A 도메인 타입 정의
 */

/** 그리드(타일) 정수 좌표 */
export interface GridCoord {
  x: number;
  y: number;
}

/** 월드 2D 픽셀 좌표 (카메라 변환 이전 논리 공간) */
export interface WorldPoint {
  x: number;
  y: number;
}

/** 오브젝트가 차지하는 타일 크기 (가로 × 세로 타일 수) */
export interface TileSize {
  width: number;
  height: number;
}

/** 지형 타일 ID */
export type TileId = 'grass' | 'water' | 'road';

/** 건물·자연물 분류 */
export type BuildingCategory = 'residential' | 'commercial' | 'nature';

/** 시간대 모드 */
export type TimeOfDayMode = 'auto' | 'day' | 'sunset' | 'night';

/** 4계절 테마 */
export type SeasonType = 'spring' | 'summer' | 'autumn' | 'winter';

/** 8종 다이나믹 날씨 */
export type WeatherType =
  | 'clear'
  | 'breeze'
  | 'drizzle'
  | 'heavy_rain'
  | 'snow'
  | 'heavy_snow'
  | 'fog'
  | 'clouds';

/** 지형 타일 정의 (src/data/tiles.json 스키마) */
export interface TileDefinition {
  id: TileId;
  /** 화면에 표시되는 한국어 지형 이름 */
  name: string;
  /** 지형 설명 */
  description: string;
  /** public/assets 기준 스프라이트 경로 (PNG 또는 WebP) */
  assetPath: string;
  /** 건물 배치 가능 여부 */
  buildable: boolean;
  /** 보행 가능 여부 (향후 주민 AI 이동용) */
  walkable: boolean;
  /** 도로 등 건설 가능한 타일의 건설 비용 (골드) */
  buildCost?: number;
  /** 타일 건설 시 획득 경험치 */
  buildXp?: number;
  /** 에셋 누락 시 임시 플레이스홀더에 사용하는 색상 정보 */
  placeholder: {
    fillColor: string;
    strokeColor: string;
    accentColor: string;
  };
}

/** 건물·자연물 정의 (src/data/buildings.json 스키마) */
export interface BuildingDefinition {
  id: string;
  /** 화면에 표시되는 한국어 명칭 */
  name: string;
  /** 카테고리 (주택 / 상점 / 자연물) */
  category: BuildingCategory;
  /** 카테고리 한국어 라벨 */
  categoryLabel: string;
  /** 간단한 설명 */
  description: string;
  /** 점유 타일 크기 (예: 1×1, 2×2) */
  size: TileSize;
  /** public/assets 기준 스프라이트 경로 (PNG 또는 WebP) */
  assetPath: string;
  /**
   * 스프라이트 발끝(Anchor Bottom) 미세 보정값(논리 px)
   * 그림자 여백 등으로 인해 발끝을 살짝 내리거나 올려야 할 때 사용
   */
  anchorOffsetY: number;
  /** 건설 비용 (골드) */
  buildCost: number;
  /** 건설 시 획득 경험치 */
  buildXp: number;
  /** 최대 업그레이드 레벨 (주택/상점 20, 자연물 1) */
  maxLevel: number;
  /** Lv.1 기준 시간당 기본 수익 (골드/시간) */
  baseGoldPerHour: number;
  /** Lv.1 기준 금고 최대 용량 (골드) */
  baseVaultCapacity: number;
  /** Lv.1 기준 주택 제공 인구수 */
  basePopulation: number;
  /** 레벨업당 추가 제공 인구수 (주택) */
  populationPerLevel: number;
  /** Lv.1 기준 상점 필요 노동자 수 */
  baseWorkers: number;
  /** 상점 필요 노동자 1명 증가 주기 (예: 2면 2레벨마다 +1명, 0이면 증가 없음) */
  workerLevelInterval: number;
  /** 레벨당 시간당 수익 증가율 (예: 0.22 = +22%) */
  goldGrowthPerLevel: number;
  /** 레벨당 금고 용량 증가율 (예: 0.20 = +20%) */
  vaultGrowthPerLevel: number;
  /**
   * 에셋 누락 시 임시 플레이스홀더 표시를 위한 메타 정보
   * (실제 PNG/WebP 이미지가 존재하면 무시됨)
   */
  placeholder: {
    baseColor: string;
    accentColor: string;
    heightPx: number;
    badge: string;
  };
}

/** 맵 위에 실제로 배치된 오브젝트 인스턴스 */
export interface PlacedObject {
  /** 인스턴스 고유 ID (향후 멀티플레이 동기화/수정용) */
  instanceId: string;
  /** buildings.json 의 정의 ID */
  definitionId: string;
  /** 오브젝트 점유 영역의 북서쪽(기준) 타일 좌표 */
  x: number;
  y: number;
  /** 현재 건물 레벨 (1 ~ 20) */
  level: number;
  /** 건물 내부 금고에 누적된 골드 (최대 용량까지 누적) */
  storedGold: number;
  /** 마지막 정산/수금 시각 (ISO 8601) */
  lastCollectedAt: string;
  /** 배치 시각 (ISO 8601) */
  placedAt?: string;
}

/** 2차원 지형 및 오브젝트로 구성된 마을 맵 데이터 */
export interface TownMapData {
  width: number;
  height: number;
  /** [y][x] 순서의 2차원 지형 ID 배열 */
  tiles: TileId[][];
  /** 배치된 건물 및 자연물 목록 */
  objects: PlacedObject[];
}

/** 현재 플레이어 인터랙션 모드 */
export type InteractionMode =
  | { type: 'inspect' }
  | { type: 'build'; definitionId: string }
  | { type: 'build_road' }
  | { type: 'move'; instanceId: string };

/** PixiJS 월드 플로팅 텍스트 연출 이벤트 */
export interface FloatingTextEvent {
  id: string;
  worldX: number;
  worldY: number;
  text: string;
  tone: 'gold' | 'xp' | 'cost' | 'levelup';
  /** 등장 전 시간차 지연(초) — 골드와 경험치가 겹치지 않게 연출 */
  delaySec?: number;
}

/** 건설·업그레이드·철거 손맛(탄성 스케일 & 파티클) 연출 이벤트 */
export interface BuildingFxEvent {
  id: string;
  instanceId?: string;
  worldX: number;
  worldY: number;
  kind: 'build' | 'upgrade' | 'demolish';
}

/** 상단 중앙 수금·경험치 피드백 배너 데이터 */
export interface CollectFeedbackBanner {
  id: string;
  title: string;
  gold: number;
  xp: number;
  leveledUpTo: number | null;
}

/** 오프라인 재접속 시 수익 정산 요약 */
export interface OfflineSettlementSummary {
  elapsedSeconds: number;
  cappedAtMaxHours: boolean;
  totalAddedGold: number;
  affectedBuildings: number;
}

/** 마우스 호버 시 HUD 인스펙터에 전달되는 타일·오브젝트 정보 */
export interface HoverInfo {
  tileX: number;
  tileY: number;
  tileDef: TileDefinition;
  tileAssetIsPlaceholder: boolean;
  object: PlacedObject | null;
  objectDef: BuildingDefinition | null;
  objectAssetIsPlaceholder: boolean | null;
  /** 건설·이동 모드에서의 배치 가능 여부 */
  placementValid?: boolean;
  /** 배치 불가 시 한국어 안내 사유 */
  placementReason?: string | null;
}

/** 카메라 상태 스냅샷 */
export interface CameraSnapshot {
  x: number;
  y: number;
  zoom: number;
}
