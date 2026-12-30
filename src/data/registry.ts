import { buildFullBuildingCatalog } from './catalogBuilder';
import citizenJobsJson from './citizenJobs.json';
import initialMapJson from './initialMap.json';
import tilesJson from './tiles.json';
import {
  DEFAULT_WORLD_SEED,
  generateProceduralWorldTiles,
  WORLD_SIZE,
} from '../game/worldGen';
import type {
  BuildingDefinition,
  CitizenJobDefinition,
  PlacedObject,
  RoadTileId,
  TileDefinition,
  TileId,
  TownMapData,
} from '../types/world';

/**
 * JSON 데이터 레지스트리 (Phase 4-B)
 * - 지형 타일 9종 (도로 5등급 + 다리 + 잔디 + 언덕 + 물)
 * - 건축물 250종 (상점 120 + 주택 100 + 꾸미기 30)
 * - 한국인 시민 직업 100종
 */

export const TILE_DEFINITIONS: readonly TileDefinition[] =
  tilesJson as TileDefinition[];

export const ROAD_TILE_IDS: readonly RoadTileId[] = [
  'road',
  'road_cobble',
  'road_brick',
  'road_garden',
  'road_royal',
];

export const ROAD_TILE_DEFINITIONS: readonly TileDefinition[] =
  TILE_DEFINITIONS.filter((t) =>
    ROAD_TILE_IDS.includes(t.id as RoadTileId),
  );

export const BUILDING_DEFINITIONS: readonly BuildingDefinition[] =
  buildFullBuildingCatalog();

export const CITIZEN_JOB_DEFINITIONS: readonly CitizenJobDefinition[] =
  citizenJobsJson as CitizenJobDefinition[];

const tileDefinitionMap = new Map<TileId, TileDefinition>(
  TILE_DEFINITIONS.map((def) => [def.id, def]),
);

const buildingDefinitionMap = new Map<string, BuildingDefinition>(
  BUILDING_DEFINITIONS.map((def) => [def.id, def]),
);

const citizenJobMap = new Map<string, CitizenJobDefinition>(
  CITIZEN_JOB_DEFINITIONS.map((job) => [job.id, job]),
);

/** 해당 타일 ID가 도로 계열(5종 도로 또는 다리)인지 판별합니다. */
export function isRoadOrBridgeTile(id: TileId): boolean {
  return id === 'bridge' || ROAD_TILE_IDS.includes(id as RoadTileId);
}

/** 타일 ID로 지형 정의 조회 */
export function getTileDefinition(id: TileId): TileDefinition {
  const def = tileDefinitionMap.get(id);
  if (!def) {
    throw new Error(`알 수 없는 지형 타일 ID입니다: ${id}`);
  }
  return def;
}

/** 건물/자연물 ID로 정의 조회 */
export function getBuildingDefinition(
  id: string,
): BuildingDefinition | undefined {
  return buildingDefinitionMap.get(id);
}

/** 시민 직업 ID로 정의 조회 */
export function getCitizenJobDefinition(
  id: string,
): CitizenJobDefinition | undefined {
  return citizenJobMap.get(id);
}

/**
 * 초기 100×100 초대형 월드 데이터를 생성합니다.
 */
export function createInitialMapData(
  seed: number = DEFAULT_WORLD_SEED,
): TownMapData {
  const raw = initialMapJson as {
    width: number;
    height: number;
    tiles: TileId[][];
    objects: Array<
      Partial<PlacedObject> &
        Pick<PlacedObject, 'instanceId' | 'definitionId' | 'x' | 'y'>
    >;
  };

  const nowIso = new Date().toISOString();
  const worldTiles = generateProceduralWorldTiles(seed, WORLD_SIZE);
  const offsetX = Math.floor((WORLD_SIZE - raw.width) / 2);
  const offsetY = Math.floor((WORLD_SIZE - raw.height) / 2);

  for (let y = 0; y < raw.height; y += 1) {
    for (let x = 0; x < raw.width; x += 1) {
      worldTiles[offsetY + y][offsetX + x] = raw.tiles[y][x];
    }
  }

  return {
    width: WORLD_SIZE,
    height: WORLD_SIZE,
    seed,
    expansionStage: 0,
    tiles: worldTiles,
    objects: raw.objects.map((obj) => ({
      instanceId: obj.instanceId,
      definitionId: obj.definitionId,
      x: obj.x + offsetX,
      y: obj.y + offsetY,
      level: typeof obj.level === 'number' && obj.level >= 1 ? obj.level : 1,
      storedGold:
        typeof obj.storedGold === 'number' && obj.storedGold >= 0
          ? obj.storedGold
          : 0,
      lastCollectedAt: obj.lastCollectedAt ?? nowIso,
      placedAt: obj.placedAt ?? nowIso,
    })),
  };
}
