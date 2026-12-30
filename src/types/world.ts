/**
 * townSimulation (리치타운) 월드 및 Phase 1~4-B 도메인 타입 정의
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

/** 현재 카메라가 비추는 월드 공간 사각형 경계 */
export interface ViewportWorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** 미니맵 클릭/드래그로 메인 카메라 이동을 요청할 때 사용하는 타겟 */
export interface CameraFocusTarget {
  id: number;
  worldX: number;
  worldY: number;
}

/** 현재 해금된 타일 사각형 경계 */
export interface UnlockedBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  size: number;
}

/** 오브젝트가 차지하는 타일 크기 */
export interface TileSize {
  width: number;
  height: number;
}

/** 5종 등급 도로 타일 ID */
export type RoadTileId =
  | 'road'
  | 'road_cobble'
  | 'road_brick'
  | 'road_garden'
  | 'road_royal';

/** 전체 지형 타일 ID */
export type TileId = 'grass' | 'water' | 'hill' | 'bridge' | RoadTileId;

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

/** 100종 시민 직업 정의 (src/data/citizenJobs.json) */
export interface CitizenJobDefinition {
  id: string;
  name: string;
  theme: string;
  icon: string;
  /** 기본 SD 스프라이트에 은은하게 적용할 의상/분위기 틴트 (Hex) */
  outfitTint: number;
}

/** 마을에 거주하는 개별 한국인 SD 시민 데이터 */
export interface CitizenData {
  id: string;
  name: string;
  jobId: string;
  job: string;
  jobTheme: string;
  jobIcon: string;
  spriteVariant: number;
  outfitTint: number;
  umbrellaColor: number;
  scarfColor: number;
  mood: CitizenMood;
  recentActivity: string;
  lastTalkAt: number;
  lastGiftAt: number;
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
  /** 도로 등급 해금 레벨 (1 ~ 200) */
  unlockLevel?: number;
  /** 도로 등급 (1 ~ 5) */
  roadTier?: number;
  /** 인접 상점에 부여하는 수익 보너스 (%) */
  roadBonusPercent?: number;
  placeholder: {
    fillColor: string;
    strokeColor: string;
    accentColor: string;
  };
}

/** 건물·자연물 정의 (Phase 4-B: 250종 티어·해금 레벨·스마트 폴백 지원) */
export interface BuildingDefinition {
  id: string;
  name: string;
  category: BuildingCategory;
  categoryLabel: string;
  description: string;
  size: TileSize;
  assetPath: string;
  anchorOffsetY: number;
  /** 소속 티어 (1 ~ 10) */
  tier: number;
  /** 테마 라벨 (예: 시골 마을, 베이커리 거리, 스카이 가든 등) */
  themeLabel: string;
  /** 건설 해금 필요 마을 레벨 (1 ~ 200) */
  unlockLevel: number;
  /** UI 및 폴백용 대표 이모지 아이콘 */
  icon: string;
  /** 실제 PNG 부재 시 기준 파스텔 스프라이트에 입히는 스마트 폴백 틴트 */
  fallbackTint?: string;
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
  seed: number;
  expansionStage: number;
  tiles: TileId[][];
  objects: PlacedObject[];
}

/** 현재 플레이어 인터랙션 모드 */
export type InteractionMode =
  | { type: 'inspect' }
  | { type: 'build'; definitionId: string }
  | { type: 'build_road'; roadTileId: RoadTileId }
  | { type: 'move'; instanceId: string };

/** 미션 탭 종류 */
export type MissionTab = 'repeatable' | 'daily' | 'weekly' | 'rpg';

/** 미션 추적 지표 종류 */
export type MissionMetric =
  | 'collect_gold'
  | 'collect_count'
  | 'build_any'
  | 'build_house'
  | 'build_shop'
  | 'build_road'
  | 'build_bridge'
  | 'build_nature'
  | 'upgrade_building'
  | 'talk_citizen'
  | 'gift_citizen'
  | 'expand_land'
  | 'town_level'
  | 'town_population'
  | 'current_gold'
  | 'total_buildings'
  | 'max_building_level'
  | 'expansion_stage'
  | 'encyclopedia_buildings'
  | 'encyclopedia_citizens';

/** 미션 정의 */
export interface MissionDefinition {
  id: string;
  tab: MissionTab;
  branch?: string;
  title: string;
  description: string;
  icon: string;
  metric: MissionMetric;
  /** 스냅샷 지표 여부 (true면 누적 카운터가 아니라 현재 마을 상태에서 직접 조회) */
  isSnapshot?: boolean;
  baseTarget: number;
  rewardGold: number;
  rewardXp: number;
  /** 반복 미션용 티어당 목표/보상 증가 계수 */
  targetGrowth?: number;
  rewardGrowth?: number;
}

/** 일일/주간 보너스 상자 정의 */
export interface MissionChestDefinition {
  id: string;
  tab: 'daily' | 'weekly';
  requiredCompleted: number;
  label: string;
  icon: string;
  rewardGold: number;
  rewardXp: number;
}

/** PixiJS 월드 플로팅 텍스트 연출 이벤트 */
export interface FloatingTextEvent {
  id: string;
  worldX: number;
  worldY: number;
  text: string;
  tone: 'gold' | 'xp' | 'cost' | 'levelup';
  delaySec?: number;
}

/** 건설·업그레이드·철거 손맛 연출 이벤트 */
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
  isAutoBridge?: boolean;
}

/** 카메라 상태 스냅샷 */
export interface CameraSnapshot {
  x: number;
  y: number;
  zoom: number;
}
