import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { getTileDefinition, isRoadOrBridgeTile } from '../data/registry';
import { getUnlockedBounds } from '../game/worldGen';
import type {
  SeasonType,
  TileId,
  TownMapData,
  ViewportWorldBounds,
  WorldPoint,
} from '../types/world';
import type { AssetManager } from './AssetManager';
import {
  HALF_TILE_HEIGHT,
  HALF_TILE_WIDTH,
  TILE_HEIGHT,
  TILE_WIDTH,
  tileToWorldNorth,
} from './IsometricMath';

/**
 * 100×100 초대형 맵 60fps 유지를 위한 청크 기반 지형 베이킹 레이어 (TerrainChunkLayer)
 *
 * - 10,000개 타일을 10×10 단위 청크(최대 100개)로 분할합니다.
 * - 카메라 뷰포트에 실제로 들어온 청크만 지연(Lazy) 베이킹하여 초기 로딩과 VRAM을 최소화합니다.
 * - 각 청크는 지형 타일 + 도로/다리 4방향 연결 + 수변 경계 + 완만한 언덕 + 겨울 서리를
 *   단 1개의 Sprite 텍스처로 캐싱해 줌 아웃 시에도 안정적인 60fps를 유지합니다.
 * - 도로·다리 건설 시 변경된 타일 주변 청크만 부분 재베이크(< 3ms)합니다.
 */

const CHUNK_TILES = 10;
const VIEWPORT_MARGIN_PX = 240;

const SEASON_TINT: Record<SeasonType, number> = {
  spring: 0xf7fff4,
  summer: 0xffffff,
  autumn: 0xffe9cf,
  winter: 0xeaf4ff,
};

interface TerrainChunk {
  cx: number;
  cy: number;
  startX: number;
  endX: number;
  startY: number;
  endY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  sprite: Sprite | null;
  texture: Texture | null;
  dirty: boolean;
}

export class TerrainChunkLayer {
  readonly container: Container;

  private readonly chunkContainer: Container;
  private readonly lockedOverlay: Graphics;
  private readonly assetManager: AssetManager;

  private chunks: TerrainChunk[] = [];
  private chunkMap = new Map<string, TerrainChunk>();
  private currentMap: TownMapData | null = null;
  private currentSeason: SeasonType = 'winter';
  private lastViewport: ViewportWorldBounds | null = null;

  constructor(assetManager: AssetManager) {
    this.assetManager = assetManager;

    this.container = new Container();
    this.container.label = 'TerrainChunkLayer';

    this.chunkContainer = new Container();
    this.chunkContainer.label = 'BakedChunks';

    this.lockedOverlay = new Graphics();
    this.lockedOverlay.label = 'LockedZoneFog';

    this.container.addChild(this.chunkContainer, this.lockedOverlay);
  }

  /** 전체 맵이 새로 로드되거나 크기가 바뀌었을 때 청크 그리드를 초기화합니다. */
  setMap(map: TownMapData, fullRebuild: boolean = true): void {
    const sizeChanged =
      !this.currentMap ||
      this.currentMap.width !== map.width ||
      this.currentMap.height !== map.height;

    this.currentMap = map;

    if (sizeChanged || this.chunks.length === 0) {
      this.clearAllChunks();
      const cols = Math.ceil(map.width / CHUNK_TILES);
      const rows = Math.ceil(map.height / CHUNK_TILES);

      for (let cy = 0; cy < rows; cy += 1) {
        for (let cx = 0; cx < cols; cx += 1) {
          const startX = cx * CHUNK_TILES;
          const endX = Math.min(map.width - 1, startX + CHUNK_TILES - 1);
          const startY = cy * CHUNK_TILES;
          const endY = Math.min(map.height - 1, startY + CHUNK_TILES - 1);

          const minX = (startX - (endY + 1)) * HALF_TILE_WIDTH - 8;
          const maxX = (endX + 1 - startY) * HALF_TILE_WIDTH + 8;
          const minY = (startX + startY) * HALF_TILE_HEIGHT - 8;
          const maxY = (endX + 1 + endY + 1) * HALF_TILE_HEIGHT + 8;

          const chunk: TerrainChunk = {
            cx,
            cy,
            startX,
            endX,
            startY,
            endY,
            minX,
            maxX,
            minY,
            maxY,
            sprite: null,
            texture: null,
            dirty: true,
          };
          this.chunks.push(chunk);
          this.chunkMap.set(`${cx},${cy}`, chunk);
        }
      }
    } else if (fullRebuild) {
      for (const chunk of this.chunks) {
        chunk.dirty = true;
      }
    }

    this.chunkContainer.tint = SEASON_TINT[this.currentSeason];
    this.drawLockedZoneOverlay(map);

    if (this.lastViewport) {
      this.updateViewport(this.lastViewport);
    }
  }

  /** 단일 타일(도로·다리) 변경 시 해당 타일과 인접 경계 청크만 빠르게 재베이크합니다. */
  invalidateTile(map: TownMapData, gx: number, gy: number): void {
    this.currentMap = map;
    const touched = new Set<string>();
    const dirs: ReadonlyArray<[number, number]> = [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    for (const [dx, dy] of dirs) {
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      const cx = Math.floor(nx / CHUNK_TILES);
      const cy = Math.floor(ny / CHUNK_TILES);
      touched.add(`${cx},${cy}`);
    }

    for (const key of touched) {
      const chunk = this.chunkMap.get(key);
      if (chunk) {
        chunk.dirty = true;
      }
    }

    if (this.lastViewport) {
      this.updateViewport(this.lastViewport);
    }
  }

  /** 해금 구역(땅 확장) 변경 시 잠긴 외곽 안개 오버레이만 즉시 갱신합니다. */
  refreshUnlockedOverlay(map: TownMapData): void {
    this.currentMap = map;
    this.drawLockedZoneOverlay(map);
  }

  /** 계절 변경 시 지형 색감 틴트와 겨울 서리 표현을 갱신합니다. */
  setSeason(season: SeasonType): void {
    const changed = this.currentSeason !== season;
    this.currentSeason = season;
    this.chunkContainer.tint = SEASON_TINT[season];

    if (changed && this.currentMap) {
      for (const chunk of this.chunks) {
        chunk.dirty = true;
      }
      if (this.lastViewport) {
        this.updateViewport(this.lastViewport);
      }
    }
  }

  /**
   * 엄격한 뷰포트 컬링 + 가시 청크 지연 베이킹
   * 화면 밖 청크는 visible = false로 즉시 제외하고, 새로 보이는 dirty 청크만 베이크합니다.
   */
  updateViewport(bounds: ViewportWorldBounds): void {
    this.lastViewport = bounds;
    if (!this.currentMap) return;

    const minX = bounds.minX - VIEWPORT_MARGIN_PX;
    const maxX = bounds.maxX + VIEWPORT_MARGIN_PX;
    const minY = bounds.minY - VIEWPORT_MARGIN_PX;
    const maxY = bounds.maxY + VIEWPORT_MARGIN_PX;

    for (const chunk of this.chunks) {
      const visible =
        chunk.maxX >= minX &&
        chunk.minX <= maxX &&
        chunk.maxY >= minY &&
        chunk.minY <= maxY;

      if (visible) {
        if (chunk.dirty || !chunk.sprite) {
          this.bakeChunk(chunk, this.currentMap);
        }
        if (chunk.sprite) {
          chunk.sprite.visible = true;
        }
      } else if (chunk.sprite) {
        chunk.sprite.visible = false;
      }
    }
  }

  /** 단일 10×10 청크를 오프스크린 캔버스 텍스처로 베이크합니다. */
  private bakeChunk(chunk: TerrainChunk, map: TownMapData): void {
    const width = Math.ceil(chunk.maxX - chunk.minX);
    const height = Math.ceil(chunk.maxY - chunk.minY);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ox = -chunk.minX;
    const oy = -chunk.minY;

    const isRoadLike = (x: number, y: number): boolean => {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
      return isRoadOrBridgeTile(map.tiles[y][x]);
    };

    const isWaterLike = (x: number, y: number): boolean => {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
      const t = map.tiles[y][x];
      return t === 'water' || t === 'bridge';
    };

    // 1단계: 기본 지형 타일 (실제 스프라이트 우선, 없으면 파스텔 아이소메트릭 마름모)
    for (let gy = chunk.startY; gy <= chunk.endY; gy += 1) {
      for (let gx = chunk.startX; gx <= chunk.endX; gx += 1) {
        const tileId = map.tiles[gy][gx];
        const north = tileToWorldNorth(gx, gy);
        const nx = north.x + ox;
        const ny = north.y + oy;

        const assetEntry = this.assetManager.getTileEntry(tileId);
        const resource = assetEntry.texture.source.resource as
          | CanvasImageSource
          | undefined;

        if (!assetEntry.isPlaceholder && resource && assetEntry.texture.width > 0) {
          const drawH =
            (assetEntry.texture.height * TILE_WIDTH) / assetEntry.texture.width;
          ctx.drawImage(resource, nx - HALF_TILE_WIDTH, ny, TILE_WIDTH, drawH);
        } else {
          this.drawTileDiamond(ctx, tileId, nx, ny, gx, gy);
        }
      }
    }

    // 2단계: 4방향 도로 연결, 물 위 아치 다리, 수변 경계, 겨울 서리 디테일
    for (let gy = chunk.startY; gy <= chunk.endY; gy += 1) {
      for (let gx = chunk.startX; gx <= chunk.endX; gx += 1) {
        const tileId = map.tiles[gy][gx];
        const north = tileToWorldNorth(gx, gy);
        const vN = { x: north.x + ox, y: north.y + oy };
        const vE = { x: vN.x + HALF_TILE_WIDTH, y: vN.y + HALF_TILE_HEIGHT };
        const vS = { x: vN.x, y: vN.y + TILE_HEIGHT };
        const vW = { x: vN.x - HALF_TILE_WIDTH, y: vN.y + HALF_TILE_HEIGHT };
        const cx = vN.x;
        const cy = vN.y + HALF_TILE_HEIGHT;

        if (tileId === 'bridge') {
          this.drawBridgeTile(
            ctx,
            cx,
            cy,
            vN,
            vE,
            vS,
            vW,
            isRoadLike(gx, gy - 1),
            isRoadLike(gx + 1, gy),
            isRoadLike(gx, gy + 1),
            isRoadLike(gx - 1, gy),
          );
        } else if (isRoadOrBridgeTile(tileId)) {
          this.drawRoadConnections(
            ctx,
            tileId,
            cx,
            cy,
            vN,
            vE,
            vS,
            vW,
            isRoadLike(gx, gy - 1),
            isRoadLike(gx + 1, gy),
            isRoadLike(gx, gy + 1),
            isRoadLike(gx - 1, gy),
          );
        } else if (tileId === 'water') {
          this.drawWaterShoreline(
            ctx,
            cx,
            cy,
            vN,
            vE,
            vS,
            vW,
            isWaterLike(gx, gy - 1),
            isWaterLike(gx + 1, gy),
            isWaterLike(gx, gy + 1),
            isWaterLike(gx - 1, gy),
          );
        } else if ((tileId === 'grass' || tileId === 'hill') && this.currentSeason === 'winter') {
          // 겨울 설원 서리 포인트
          ctx.beginPath();
          ctx.moveTo(vN.x, vN.y);
          ctx.lineTo(vE.x, vE.y);
          ctx.lineTo(vS.x, vS.y);
          ctx.lineTo(vW.x, vW.y);
          ctx.closePath();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.fill();

          if ((gx * 7 + gy * 13) % 3 === 0) {
            ctx.beginPath();
            ctx.ellipse(cx - 10, cy + 4, 9, 4, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
            ctx.fill();
          }
        }
      }
    }

    const nextTexture = Texture.from(canvas);
    nextTexture.source.scaleMode = 'linear';

    if (chunk.sprite) {
      chunk.sprite.texture = nextTexture;
      chunk.texture?.destroy(true);
      chunk.texture = nextTexture;
    } else {
      const sprite = new Sprite(nextTexture);
      sprite.x = chunk.minX;
      sprite.y = chunk.minY;
      this.chunkContainer.addChild(sprite);
      chunk.sprite = sprite;
      chunk.texture = nextTexture;
    }

    chunk.dirty = false;
  }

  private drawTileDiamond(
    ctx: CanvasRenderingContext2D,
    tileId: TileId,
    nx: number,
    ny: number,
    gx: number,
    gy: number,
  ): void {
    // bridge 아래에는 맑은 물을 먼저 그려 강/연못이 끊기지 않게 처리
    const baseDef = getTileDefinition(tileId === 'bridge' ? 'water' : tileId);
    const hw = HALF_TILE_WIDTH;
    const hh = HALF_TILE_HEIGHT;

    ctx.beginPath();
    ctx.moveTo(nx, ny);
    ctx.lineTo(nx + hw, ny + hh);
    ctx.lineTo(nx, ny + TILE_HEIGHT);
    ctx.lineTo(nx - hw, ny + hh);
    ctx.closePath();

    const grad = ctx.createLinearGradient(nx, ny, nx, ny + TILE_HEIGHT);
    grad.addColorStop(0, baseDef.placeholder.accentColor);
    grad.addColorStop(1, baseDef.placeholder.fillColor);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = baseDef.placeholder.strokeColor;
    ctx.lineWidth = 1;
    ctx.stroke();

    // 완만한 언덕(hill): 부드러운 파스텔 등고선 볼륨감 표현
    if (tileId === 'hill') {
      ctx.save();
      ctx.clip();
      ctx.beginPath();
      ctx.ellipse(nx, ny + hh - 3, 40, 17, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(205, 240, 162, 0.45)';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(nx + 4, ny + hh + 9, 36, 12, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(72, 120, 52, 0.16)';
      ctx.fill();
      ctx.restore();
    } else if (tileId === 'water' || tileId === 'bridge') {
      if ((gx + gy) % 2 === 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(nx - 18, ny + hh - 4);
        ctx.quadraticCurveTo(nx - 4, ny + hh - 9, nx + 10, ny + hh - 4);
        ctx.stroke();
      }
    }
  }

  /** 5종 도로 등급(마을/조약돌/벽돌/꽃길/로열)별 4방향 자동 연결 렌더링 */
  private drawRoadConnections(
    ctx: CanvasRenderingContext2D,
    tileId: TileId,
    cx: number,
    cy: number,
    vN: WorldPoint,
    vE: WorldPoint,
    vS: WorldPoint,
    vW: WorldPoint,
    up: boolean,
    right: boolean,
    down: boolean,
    left: boolean,
  ): void {
    const palette: Record<
      string,
      { curb: string; surface: string; stripe: string }
    > = {
      road: {
        curb: 'rgba(183, 164, 135, 0.82)',
        surface: 'rgba(227, 214, 191, 0.97)',
        stripe: 'rgba(255, 250, 240, 0.68)',
      },
      road_cobble: {
        curb: 'rgba(146, 142, 132, 0.86)',
        surface: 'rgba(212, 209, 200, 0.98)',
        stripe: 'rgba(248, 246, 240, 0.62)',
      },
      road_brick: {
        curb: 'rgba(164, 96, 76, 0.88)',
        surface: 'rgba(222, 152, 130, 0.98)',
        stripe: 'rgba(255, 232, 218, 0.72)',
      },
      road_garden: {
        curb: 'rgba(114, 174, 96, 0.9)',
        surface: 'rgba(234, 224, 198, 0.98)',
        stripe: 'rgba(255, 248, 232, 0.72)',
      },
      road_royal: {
        curb: 'rgba(218, 168, 62, 0.94)',
        surface: 'rgba(249, 243, 230, 0.99)',
        stripe: 'rgba(228, 184, 78, 0.88)',
      },
    };
    const style = palette[tileId] ?? palette.road;

    const arms: WorldPoint[] = [];
    if (up) arms.push({ x: (vN.x + vE.x) / 2, y: (vN.y + vE.y) / 2 });
    if (right) arms.push({ x: (vE.x + vS.x) / 2, y: (vE.y + vS.y) / 2 });
    if (down) arms.push({ x: (vS.x + vW.x) / 2, y: (vS.y + vW.y) / 2 });
    if (left) arms.push({ x: (vW.x + vN.x) / 2, y: (vW.y + vN.y) / 2 });

    ctx.lineCap = 'round';
    for (const arm of arms) {
      ctx.strokeStyle = style.curb;
      ctx.lineWidth = tileId === 'road_royal' ? 25 : 22;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(arm.x, arm.y);
      ctx.stroke();

      ctx.strokeStyle = style.surface;
      ctx.lineWidth = 17;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(arm.x, arm.y);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.ellipse(cx, cy, 13.5, 7.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = style.surface;
    ctx.fill();

    if (tileId === 'road_royal') {
      ctx.beginPath();
      ctx.ellipse(cx, cy, 6, 3.2, 0, 0, Math.PI * 2);
      ctx.strokeStyle = style.curb;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else if (tileId === 'road_cobble') {
      ctx.fillStyle = 'rgba(130, 126, 118, 0.35)';
      ctx.beginPath();
      ctx.arc(cx - 5, cy - 1, 2, 0, Math.PI * 2);
      ctx.arc(cx + 4, cy + 1.5, 2, 0, Math.PI * 2);
      ctx.arc(cx, cy - 3, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (tileId === 'road_garden') {
      const petals = [
        { dx: -16, dy: -6, c: '#f6a5c0' },
        { dx: 15, dy: 5, c: '#ffe082' },
        { dx: -12, dy: 7, c: '#b8e0d2' },
        { dx: 14, dy: -5, c: '#f8b4b4' },
      ];
      for (const p of petals) {
        ctx.fillStyle = p.c;
        ctx.beginPath();
        ctx.arc(cx + p.dx, cy + p.dy, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.strokeStyle = style.stripe;
    ctx.lineWidth = tileId === 'road_royal' ? 2.4 : 2;
    for (const arm of arms) {
      ctx.beginPath();
      ctx.moveTo(cx + (arm.x - cx) * 0.28, cy + (arm.y - cy) * 0.28);
      ctx.lineTo(cx + (arm.x - cx) * 0.78, cy + (arm.y - cy) * 0.78);
      ctx.stroke();
    }
  }

  /** 물 위 나무·돌 아치 다리 렌더링 (연결 방향에 맞춰 난간과 나무판 자동 정렬) */
  private drawBridgeTile(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    vN: WorldPoint,
    vE: WorldPoint,
    vS: WorldPoint,
    vW: WorldPoint,
    up: boolean,
    right: boolean,
    down: boolean,
    left: boolean,
  ): void {
    const midNE = { x: (vN.x + vE.x) / 2, y: (vN.y + vE.y) / 2 };
    const midSE = { x: (vE.x + vS.x) / 2, y: (vE.y + vS.y) / 2 };
    const midSW = { x: (vS.x + vW.x) / 2, y: (vS.y + vW.y) / 2 };
    const midNW = { x: (vW.x + vN.x) / 2, y: (vW.y + vN.y) / 2 };

    // 주 횡단 축 결정 (좌-우 연결이 있으면 NW↔SE, 아니면 NE↔SW 기본)
    const alongXAxis = left || right || (!up && !down);
    const pA = alongXAxis ? midNW : midNE;
    const pB = alongXAxis ? midSE : midSW;

    // 다리 아래 수면 그림자
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(26, 62, 86, 0.28)';
    ctx.lineWidth = 28;
    ctx.beginPath();
    ctx.moveTo(pA.x, pA.y + 4);
    ctx.quadraticCurveTo(cx, cy + 1, pB.x, pB.y + 4);
    ctx.stroke();

    // 따뜻한 돌·목재 아치 외곽
    ctx.strokeStyle = '#7d5636';
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.moveTo(pA.x, pA.y);
    ctx.quadraticCurveTo(cx, cy - 6, pB.x, pB.y);
    ctx.stroke();

    // 나무판 상판
    ctx.strokeStyle = '#d3a576';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(pA.x, pA.y);
    ctx.quadraticCurveTo(cx, cy - 6, pB.x, pB.y);
    ctx.stroke();

    // 추가 교차 연결이 있으면 보조 데크 연결
    const extraArms: WorldPoint[] = [];
    if (alongXAxis && up) extraArms.push(midNE);
    if (alongXAxis && down) extraArms.push(midSW);
    if (!alongXAxis && left) extraArms.push(midNW);
    if (!alongXAxis && right) extraArms.push(midSE);

    for (const arm of extraArms) {
      ctx.strokeStyle = '#d3a576';
      ctx.lineWidth = 17;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 3);
      ctx.lineTo(arm.x, arm.y);
      ctx.stroke();
    }

    // 나무 판자 결 + 좌우 난간 기둥
    ctx.strokeStyle = 'rgba(116, 76, 44, 0.55)';
    ctx.lineWidth = 1.6;
    for (let i = 1; i <= 5; i += 1) {
      const t = i / 6;
      const px = pA.x + (pB.x - pA.x) * t;
      const py = pA.y + (pB.y - pA.y) * t - Math.sin(t * Math.PI) * 3;
      const nx = alongXAxis ? 6 : -6;
      const ny = 3.5;
      ctx.beginPath();
      ctx.moveTo(px - nx, py - ny);
      ctx.lineTo(px + nx, py + ny);
      ctx.stroke();
    }

    // 양쪽 난간 상단 라인
    const railOffX = alongXAxis ? 9 : -9;
    const railOffY = 5.5;
    ctx.strokeStyle = '#f2dec0';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pA.x - railOffX, pA.y - railOffY - 4);
    ctx.quadraticCurveTo(cx - railOffX, cy - railOffY - 10, pB.x - railOffX, pB.y - railOffY - 4);
    ctx.moveTo(pA.x + railOffX, pA.y + railOffY - 4);
    ctx.quadraticCurveTo(cx + railOffX, cy + railOffY - 10, pB.x + railOffX, pB.y + railOffY - 4);
    ctx.stroke();
  }

  private drawWaterShoreline(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    vN: WorldPoint,
    vE: WorldPoint,
    vS: WorldPoint,
    vW: WorldPoint,
    up: boolean,
    right: boolean,
    down: boolean,
    left: boolean,
  ): void {
    const edges = [
      { connected: up, a: vN, b: vE },
      { connected: right, a: vE, b: vS },
      { connected: down, a: vS, b: vW },
      { connected: left, a: vW, b: vN },
    ];

    ctx.lineCap = 'round';
    for (const edge of edges) {
      if (edge.connected) {
        ctx.strokeStyle = 'rgba(110, 195, 226, 0.85)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(edge.a.x, edge.a.y);
        ctx.lineTo(edge.b.x, edge.b.y);
        ctx.stroke();
      } else {
        ctx.strokeStyle =
          this.currentSeason === 'winter'
            ? 'rgba(234, 246, 255, 0.86)'
            : 'rgba(222, 213, 184, 0.85)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(edge.a.x, edge.a.y);
        ctx.lineTo(edge.b.x, edge.b.y);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(edge.a.x + (cx - edge.a.x) * 0.12, edge.a.y + (cy - edge.a.y) * 0.12);
        ctx.lineTo(edge.b.x + (cx - edge.b.x) * 0.12, edge.b.y + (cy - edge.b.y) * 0.12);
        ctx.stroke();
      }
    }
  }

  /**
   * 잠긴 외곽 구역에 부드러운 파스텔 안개 4면 띠와 해금 경계 테두리를 그립니다.
   */
  private drawLockedZoneOverlay(map: TownMapData): void {
    const g = this.lockedOverlay;
    g.clear();

    const u = getUnlockedBounds(map.width, map.height, map.expansionStage);
    const isFullyUnlocked =
      u.minX === 0 &&
      u.minY === 0 &&
      u.maxX === map.width - 1 &&
      u.maxY === map.height - 1;

    if (isFullyUnlocked) {
      return;
    }

    const quad = (x0: number, y0: number, x1: number, y1: number): number[] => {
      const pN = tileToWorldNorth(x0, y0);
      const pE = tileToWorldNorth(x1, y0);
      const pS = tileToWorldNorth(x1, y1);
      const pW = tileToWorldNorth(x0, y1);
      return [pN.x, pN.y, pE.x, pE.y, pS.x, pS.y, pW.x, pW.y];
    };

    const ux0 = u.minX;
    const uy0 = u.minY;
    const ux1 = u.maxX + 1;
    const uy1 = u.maxY + 1;
    const W = map.width;
    const H = map.height;

    const fogColor = 0xeaf2f7;
    const fogAlpha = 0.56;

    // 4개 외곽 잠금 띠 (북 / 남 / 서 / 동)
    if (uy0 > 0) {
      g.poly(quad(0, 0, W, uy0));
      g.fill({ color: fogColor, alpha: fogAlpha });
    }
    if (uy1 < H) {
      g.poly(quad(0, uy1, W, H));
      g.fill({ color: fogColor, alpha: fogAlpha });
    }
    if (ux0 > 0) {
      g.poly(quad(0, uy0, ux0, uy1));
      g.fill({ color: fogColor, alpha: fogAlpha });
    }
    if (ux1 < W) {
      g.poly(quad(ux1, uy0, W, uy1));
      g.fill({ color: fogColor, alpha: fogAlpha });
    }

    // 현재 해금 구역 외곽 파스텔 골드-크림 경계선
    const border = quad(ux0, uy0, ux1, uy1);
    g.poly(border);
    g.stroke({ color: 0xffffff, width: 5, alpha: 0.72 });
    g.poly(border);
    g.stroke({ color: 0xe5a93b, width: 2.5, alpha: 0.92 });
  }

  private clearAllChunks(): void {
    for (const chunk of this.chunks) {
      chunk.sprite?.destroy();
      chunk.texture?.destroy(true);
    }
    this.chunks = [];
    this.chunkMap.clear();
    this.chunkContainer.removeChildren();
  }

  destroy(): void {
    this.clearAllChunks();
    this.lockedOverlay.destroy();
    this.container.destroy({ children: true });
  }
}
