/**
 * townSimulation (리치타운) 월드 및 Phase 1~3-B 도메인 타입 정의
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

/** 시민 기분 상태 */
export type CitizenMood = 'happy' | 'excited' | 'relaxed' | 'cozy';

/** 시민 간 자율 상호작용 6종 */
export type CitizenEventKind =
  | 'greet'
  | 'chat'
  | 'highfive'
  | 'coffee'
  | 'photo'
  | 'heart_walk';

/** 마을에 거주하는 개별 한국인 SD 시민 데이터 */
export interface CitizenData {
  id: string;
  /** 중복 없는 한국인 이름 (외자 포함: 김민수, 최 민, 한 솔 등) */
  name: string;
  /** 시민 직업 (동네 제빵사, 바리스타 등) */
  job: string;
  /** 사용할 SD 스프라이트 변형 인덱스 (0 ~ 5) */
  spriteVariant: number;
  /** 비 올 때 쓰는 파스텔 우산 색상 (Hex) */
  umbrellaColor: number;
  /** 겨울에 두르는 파스텔 목도리 색상 (Hex) */
  scarfColor: number;
  /** 현재 기분 상태 */
  mood: CitizenMood;
  /** 현재/최근 활동 요약 (주민 명부 및 상세 팝업 표시) */
  recentActivity: string;
  /** 마지막 대화하기 시각 (epoch ms, 쿨타임 관리) */
  lastTalkAt: number;
  /** 마지막 간식 선물 시각 (epoch ms, 쿨타임 관리) */
  lastGiftAt: number;
  /** 현재 맵 위에서 산책 중인지 여부 */
  isWalking: boolean;
}

/** 좌측 하단 '실시간 마을 소식' 티커 항목 */
export interface TownNewsItem {
  id: string;
  icon: string;
  message: string;
  createdAt: string;
  citizenIds: string[];
}

/** 지형 타일 정의 (src/data/tiles.json 스키마) */
export interface TileDefinition {
  id: TileId;
  name: string;
  description: string;
  assetPath: string;
  buildable: boolean;
  walkable: boolean;
  buildCost?: number;
  buildXp?: number;
  placeholder: {
    fillColor: string;
    strokeColor: string;
    accentColor: string;
  };
}

/** 건물·자연물 정의 (src/data/buildings.json 스키마) */
export interface BuildingDefinition {
  id: string;
  name: string;
  category: BuildingCategory;
  categoryLabel: string;
  description: string;
  size: TileSize;
  assetPath: string;
  anchorOffsetY: number;
  buildCost: number;
  buildXp: number;
  maxLevel: number;
  baseGoldPerHour: number;
  baseVaultCapacity: number;
  basePopulation: number;
  populationPerLevel: number;
  baseWorkers: number;
  workerLevelInterval: number;
  goldGrowthPerLevel: number;
  vaultGrowthPerLevel: number;
  placeholder: {
    baseColor: string;
    accentColor: string;
    heightPx: number;
    badge: string;
  };
}

/** 맵 위에 실제로 배치된 오브젝트 인스턴스 */
export interface PlacedObject {
  instanceId: string;
  definitionId: string;
  x: number;
  y: number;
  level: number;
  storedGold: number;
  lastCollectedAt: string;
  placedAt?: string;
}

/** 2차원 지형 및 오브젝트로 구성된 마을 맵 데이터 */
export interface TownMapData {
  width: number;
  height: number;
  tiles: TileId[][];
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

/** 상단 중앙 수금·보상·경험치 피드백 배너 데이터 */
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
  placementValid?: boolean;
  placementReason?: string | null;
}

/** 카메라 상태 스냅샷 */
export interface CameraSnapshot {
  x: number;
  y: number;
  zoom: number;
}
