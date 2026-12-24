import type { GridCoord, TileSize, WorldPoint } from '../types/world';

/**
 * 2:1 아이소메트릭 좌표계 수학 유틸리티
 *
 * 논리 타일 규격: 128 × 64 (정확한 2:1 마름모 비율)
 * 좌표 축 방향:
 * - gx 증가 → 화면 남동쪽 (+x, +y)
 * - gy 증가 → 화면 남서쪽 (-x, +y)
 */

export const TILE_WIDTH = 128;
export const TILE_HEIGHT = 64;
export const HALF_TILE_WIDTH = TILE_WIDTH / 2;
export const HALF_TILE_HEIGHT = TILE_HEIGHT / 2;

/** 다중 타일 점유 영역의 발끝 배치 및 크기 정보 */
export interface FootprintMetrics {
  /** 발끝 기준점 X (스프라이트 anchorX = 0.5 기준 가로 중앙) */
  anchorX: number;
  /** 발끝 기준점 Y (스프라이트 anchorY = 1.0 기준 최남단 바닥 꼭짓점) */
  anchorY: number;
  /** 점유 영역 전체의 논리 가로 폭 (px) */
  footprintWidth: number;
  /** 점유 영역 전체의 논리 세로 폭 (px) */
  footprintHeight: number;
  /** Y-소팅(화간 깊이 정렬)에 사용하는 기준 깊이 값 */
  sortDepth: number;
}

/** 타일 (gx, gy)의 북쪽(상단) 꼭짓점 월드 좌표를 반환합니다. */
export function tileToWorldNorth(gx: number, gy: number): WorldPoint {
  return {
    x: (gx - gy) * HALF_TILE_WIDTH,
    y: (gx + gy) * HALF_TILE_HEIGHT,
  };
}

/** 타일 (gx, gy)의 정중앙 월드 좌표를 반환합니다. */
export function tileToWorldCenter(gx: number, gy: number): WorldPoint {
  return {
    x: (gx - gy) * HALF_TILE_WIDTH,
    y: (gx + gy + 1) * HALF_TILE_HEIGHT,
  };
}

/** 타일 (gx, gy)의 최남단(발끝) 꼭짓점 월드 좌표를 반환합니다. */
export function tileToWorldBottom(gx: number, gy: number): WorldPoint {
  return {
    x: (gx - gy) * HALF_TILE_WIDTH,
    y: (gx + gy + 2) * HALF_TILE_HEIGHT,
  };
}

/**
 * 월드 픽셀 좌표를 가장 가까운 정수 타일 좌표 (gx, gy)로 역변환합니다.
 */
export function worldToTile(wx: number, wy: number): GridCoord {
  const normX = wx / HALF_TILE_WIDTH;
  const normY = wy / HALF_TILE_HEIGHT;
  return {
    x: Math.floor((normX + normY) / 2),
    y: Math.floor((normY - normX) / 2),
  };
}

/**
 * 타일 (gx, gy)의 2:1 마름모 4개 꼭짓점 [북, 동, 남, 서] 월드 좌표를 반환합니다.
 */
export function getTileDiamondPoints(gx: number, gy: number): WorldPoint[] {
  const north = tileToWorldNorth(gx, gy);
  return [
    north,
    { x: north.x + HALF_TILE_WIDTH, y: north.y + HALF_TILE_HEIGHT },
    { x: north.x, y: north.y + TILE_HEIGHT },
    { x: north.x - HALF_TILE_WIDTH, y: north.y + HALF_TILE_HEIGHT },
  ];
}

/**
 * 단일/다중 타일(w × h) 오브젝트의 발끝(Anchor Bottom) 배치 좌표와 Y-소팅 깊이를 계산합니다.
 *
 * - 스프라이트는 anchor(0.5, 1.0)을 사용해 (anchorX, anchorY)에 배치됩니다.
 * - 깊이 정렬(sortDepth)은 점유 영역 중심의 화면 Y 좌표를 주 키로 사용하여
 *   1×1 오브젝트뿐 아니라 2×2 건물 전면(남동·남서 외벽)에 인접한 소형 오브젝트까지
 *   앞뒤 가림이 정확히 처리되도록 합니다.
 */
export function getFootprintMetrics(
  gx: number,
  gy: number,
  size: TileSize,
): FootprintMetrics {
  const { width: w, height: h } = size;

  const eastX = (gx + w - gy) * HALF_TILE_WIDTH;
  const westX = (gx - (gy + h)) * HALF_TILE_WIDTH;
  const anchorX = (eastX + westX) / 2;
  const anchorY = (gx + w + gy + h) * HALF_TILE_HEIGHT;

  const footprintWidth = (w + h) * HALF_TILE_WIDTH;
  const footprintHeight = (w + h) * HALF_TILE_HEIGHT;

  // 점유 영역 중심의 Y 좌표 + 결정적(deterministic) 타이브레이커
  const centerIsoDepth = (gx + gy + (w + h) / 2) * HALF_TILE_HEIGHT;
  const tieBreaker = (gx + w) * 0.001;

  return {
    anchorX,
    anchorY,
    footprintWidth,
    footprintHeight,
    sortDepth: centerIsoDepth + tieBreaker,
  };
}

/** 좌표가 맵 범위(0 <= x < width, 0 <= y < height) 내부인지 검사합니다. */
export function isWithinMapBounds(
  gx: number,
  gy: number,
  mapWidth: number,
  mapHeight: number,
): boolean {
  return gx >= 0 && gx < mapWidth && gy >= 0 && gy < mapHeight;
}

/** 전체 맵의 월드 공간 경계 사각형을 계산합니다. */
export function getMapWorldBounds(mapWidth: number, mapHeight: number) {
  const minX = -mapHeight * HALF_TILE_WIDTH;
  const maxX = mapWidth * HALF_TILE_WIDTH;
  const minY = 0;
  const maxY = (mapWidth + mapHeight) * HALF_TILE_HEIGHT;

  return {
    minX,
    maxX,
    minY,
    maxY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    width: maxX - minX,
    height: maxY - minY,
  };
}
