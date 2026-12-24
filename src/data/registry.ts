import tilesJson from './tiles.json';
import buildingsJson from './buildings.json';
import initialMapJson from './initialMap.json';
import type {
  BuildingDefinition,
  PlacedObject,
  TileDefinition,
  TileId,
  TownMapData,
} from '../types/world';

/**
 * JSON 데이터 레지스트리
 * 지형 타일, 건물/자연물 정의, 초기 맵을 타입 안전하게 조회합니다.
 */

export const TILE_DEFINITIONS: readonly TileDefinition[] =
  tilesJson as TileDefinition[];

export const BUILDING_DEFINITIONS: readonly BuildingDefinition[] =
  buildingsJson as BuildingDefinition[];

const tileDefinitionMap = new Map<TileId, TileDefinition>(
  TILE_DEFINITIONS.map((def) => [def.id, def]),
);

const buildingDefinitionMap = new Map<string, BuildingDefinition>(
  BUILDING_DEFINITIONS.map((def) => [def.id, def]),
);

/** 타일 ID로 지형 정의 조회 */
export function getTileDefinition(id: TileId): TileDefinition {
  const def = tileDefinitionMap.get(id);
  if (!def) {
    throw new Error(`알 수 없는 지형 타일 ID입니다: ${id}`);
  }
  return def;
}

/** 건물/자연물 ID로 정의 조회 */
export function getBuildingDefinition(id: string): BuildingDefinition | undefined {
  return buildingDefinitionMap.get(id);
}

/** 초기 테스트용 16×16 맵의 깊은 복사본 생성 (Phase 2 건물 상태 필드 포함) */
export function createInitialMapData(): TownMapData {
  const raw = initialMapJson as {
    width: number;
    height: number;
    tiles: TileId[][];
    objects: Array<Partial<PlacedObject> & Pick<PlacedObject, 'instanceId' | 'definitionId' | 'x' | 'y'>>;
  };

  const nowIso = new Date().toISOString();

  return {
    width: raw.width,
    height: raw.height,
    tiles: raw.tiles.map((row) => [...row]),
    objects: raw.objects.map((obj) => ({
      instanceId: obj.instanceId,
      definitionId: obj.definitionId,
      x: obj.x,
      y: obj.y,
      level: typeof obj.level === 'number' && obj.level >= 1 ? obj.level : 1,
      storedGold: typeof obj.storedGold === 'number' && obj.storedGold >= 0 ? obj.storedGold : 0,
      lastCollectedAt: obj.lastCollectedAt ?? nowIso,
      placedAt: obj.placedAt ?? nowIso,
    })),
  };
}
