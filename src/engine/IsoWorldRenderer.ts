import { Container, Graphics, Sprite } from 'pixi.js';
import { getBuildingDefinition, getTileDefinition } from '../data/registry';
import {
  validateBuildingPlacement,
  validateRoadPlacement,
} from '../game/economy';
import type {
  BuildingDefinition,
  FloatingTextEvent,
  GridCoord,
  HoverInfo,
  InteractionMode,
  PlacedObject,
  TileSize,
  TownMapData,
  WorldPoint,
} from '../types/world';
import type { AssetManager } from './AssetManager';
import {
  getFootprintMetrics,
  getTileDiamondPoints,
  HALF_TILE_HEIGHT,
  HALF_TILE_WIDTH,
  isWithinMapBounds,
  TILE_WIDTH,
  tileToWorldNorth,
  worldToTile,
} from './IsometricMath';
import { WorldUiLayer } from './WorldUiLayer';

/**
 * 2:1 아이소메트릭 월드 렌더러 (IsoWorldRenderer)
 *
 * 씬 그래프 계층 구조 (Phase 1 구조 유지 + Phase 2 월드 UI 확장):
 * 1. groundLayer    : 16×16 지형 타일 스프라이트
 * 2. highlightLayer : 호버 타일 / 선택 건물 / 건설·이동 가능(연두)·불가(빨강) 하이라이트
 * 3. objectLayer    : 건물·나무 스프라이트 + 반투명 고스트 (sortableChildren = true, 발끝 기준 Y-소팅)
 * 4. worldUiLayer   : 코인 말풍선 및 플로팅 텍스트 연출
 */

export class IsoWorldRenderer {
  readonly rootContainer: Container;

  private readonly groundLayer: Container;
  private readonly highlightLayer: Container;
  private readonly selectedGraphics: Graphics;
  private readonly hoverGraphics: Graphics;
  private readonly objectLayer: Container;
  private readonly worldUiLayer: WorldUiLayer;
  private readonly assetManager: AssetManager;

  private currentMap: TownMapData | null = null;
  private currentGold = 0;
  private interactionMode: InteractionMode = { type: 'inspect' };
  private selectedObjectId: string | null = null;

  private occupancyMap = new Map<string, PlacedObject>();
  private objectSprites = new Map<string, Sprite>();
  private ghostSprite: Sprite | null = null;
  private hoveredObjectId: string | null = null;

  constructor(assetManager: AssetManager) {
    this.assetManager = assetManager;

    this.rootContainer = new Container();
    this.rootContainer.label = 'IsoWorldRoot';

    this.groundLayer = new Container();
    this.groundLayer.label = 'GroundLayer';

    this.highlightLayer = new Container();
    this.highlightLayer.label = 'HighlightLayer';

    this.selectedGraphics = new Graphics();
    this.hoverGraphics = new Graphics();
    this.highlightLayer.addChild(this.selectedGraphics, this.hoverGraphics);

    this.objectLayer = new Container();
    this.objectLayer.label = 'ObjectLayer';
    this.objectLayer.sortableChildren = true;

    this.worldUiLayer = new WorldUiLayer();

    this.rootContainer.addChild(
      this.groundLayer,
      this.highlightLayer,
      this.objectLayer,
      this.worldUiLayer.container,
    );
  }

  /** 지형과 오브젝트 전체를 다시 배치합니다. (구조 변경 시에만 호출) */
  renderMap(map: TownMapData): void {
    this.currentMap = map;
    this.removeGhostSprite();
    this.hoveredObjectId = null;
    this.hoverGraphics.clear();

    this.renderGroundTiles(map);
    this.renderObjects(map);
    this.applyMoveSourceDimming();
    this.drawSelectedHighlight();
    this.worldUiLayer.syncCoinBubbles(map);
  }

  /** 1초 수익 틱 등 구조 변경 없는 경제 데이터만 가볍게 반영합니다. */
  syncEconomyUi(map: TownMapData, gold: number): void {
    this.currentMap = map;
    this.currentGold = gold;
    this.worldUiLayer.syncCoinBubbles(map);
  }

  /** 현재 조작 모드와 선택 건물, 보유 골드 상태를 반영합니다. */
  setInteractionState(
    mode: InteractionMode,
    selectedObjectId: string | null,
    gold: number,
  ): void {
    const modeChanged =
      this.interactionMode.type !== mode.type ||
      JSON.stringify(this.interactionMode) !== JSON.stringify(mode);

    this.interactionMode = mode;
    this.selectedObjectId = selectedObjectId;
    this.currentGold = gold;

    if (modeChanged) {
      this.removeGhostSprite();
      this.hoverGraphics.clear();
      this.applyMoveSourceDimming();
    }

    this.drawSelectedHighlight();
  }

  /** 플로팅 텍스트 연출을 월드 UI 레이어에 추가합니다. */
  spawnFloatingText(event: FloatingTextEvent): void {
    this.worldUiLayer.spawnFloatingText(event);
  }

  /** 매 프레임 애니메이션(코인 말풍선 부유, 플로팅 텍스트 상승)을 갱신합니다. */
  tick(deltaSeconds: number): void {
    this.worldUiLayer.tick(deltaSeconds);
  }

  /** 월드 좌표에서 코인 말풍선 클릭 여부를 검사합니다. */
  hitTestCoinBubble(worldPoint: WorldPoint): string | null {
    return this.worldUiLayer.hitTestBubble(worldPoint);
  }

  /**
   * 월드 좌표에 위치한 배치 오브젝트를 찾습니다.
   * 1) 타일 점유 영역 우선 검사
   * 2) 지붕 등 상단 돌출부 클릭을 위해 전면 오브젝트 스프라이트 영역 보조 검사
   */
  pickObjectAtWorldPoint(worldPoint: WorldPoint): PlacedObject | null {
    if (!this.currentMap) return null;

    const tile = worldToTile(worldPoint.x, worldPoint.y);
    if (
      isWithinMapBounds(tile.x, tile.y, this.currentMap.width, this.currentMap.height)
    ) {
      const byCell = this.occupancyMap.get(this.makeCellKey(tile.x, tile.y));
      if (byCell) {
        return byCell;
      }
    }

    // 스프라이트 zIndex 내림차순(앞쪽 건물 우선) 바운딩 체크
    let picked: PlacedObject | null = null;
    let bestZ = -Infinity;

    for (const obj of this.currentMap.objects) {
      const sprite = this.objectSprites.get(obj.instanceId);
      if (!sprite) continue;
      const halfW = (sprite.width * 0.78) / 2;
      const top = sprite.y - sprite.height * 0.94;
      const bottom = sprite.y;
      if (
        worldPoint.x >= sprite.x - halfW &&
        worldPoint.x <= sprite.x + halfW &&
        worldPoint.y >= top &&
        worldPoint.y <= bottom &&
        sprite.zIndex > bestZ
      ) {
        bestZ = sprite.zIndex;
        picked = obj;
      }
    }

    return picked;
  }

  /**
   * 월드 포인터 좌표를 받아 호버 하이라이트 및 건설·이동 고스트를 갱신합니다.
   */
  updateHoverAtWorldPoint(worldPoint: WorldPoint | null): HoverInfo | null {
    if (!this.currentMap || !worldPoint) {
      this.clearHover();
      return null;
    }

    const tileCoord = worldToTile(worldPoint.x, worldPoint.y);
    if (
      !isWithinMapBounds(
        tileCoord.x,
        tileCoord.y,
        this.currentMap.width,
        this.currentMap.height,
      )
    ) {
      this.clearHover();
      return null;
    }

    const tileId = this.currentMap.tiles[tileCoord.y][tileCoord.x];
    const tileDef = getTileDefinition(tileId);
    const tileAsset = this.assetManager.getTileEntry(tileId);

    const occupiedObj =
      this.occupancyMap.get(this.makeCellKey(tileCoord.x, tileCoord.y)) ?? null;
    const objDef: BuildingDefinition | null = occupiedObj
      ? (getBuildingDefinition(occupiedObj.definitionId) ?? null)
      : null;
    const objAsset = objDef
      ? this.assetManager.getBuildingEntry(objDef.id)
      : null;

    let placementValid: boolean | undefined;
    let placementReason: string | null | undefined;

    if (this.interactionMode.type === 'build') {
      const buildDef = getBuildingDefinition(this.interactionMode.definitionId);
      if (buildDef) {
        const check = validateBuildingPlacement(
          this.currentMap,
          tileCoord.x,
          tileCoord.y,
          buildDef.size,
          this.currentGold,
          buildDef.buildCost,
        );
        placementValid = check.valid;
        placementReason = check.reason;
        this.drawPlacementHighlight(tileCoord, buildDef.size, check.valid);
        this.updateBuildingGhost(tileCoord, buildDef, check.valid);
        this.updateHoveredObjectEmphasis(null);
      }
    } else if (this.interactionMode.type === 'build_road') {
      const check = validateRoadPlacement(
        this.currentMap,
        tileCoord.x,
        tileCoord.y,
        this.currentGold,
      );
      placementValid = check.valid;
      placementReason = check.reason;
      this.drawPlacementHighlight(tileCoord, { width: 1, height: 1 }, check.valid);
      this.updateRoadGhost(tileCoord, check.valid);
      this.updateHoveredObjectEmphasis(null);
    } else if (this.interactionMode.type === 'move') {
      const movingObj = this.currentMap.objects.find(
        (o) =>
          this.interactionMode.type === 'move' &&
          o.instanceId === this.interactionMode.instanceId,
      );
      const movingDef = movingObj
        ? getBuildingDefinition(movingObj.definitionId)
        : undefined;
      if (movingObj && movingDef) {
        const check = validateBuildingPlacement(
          this.currentMap,
          tileCoord.x,
          tileCoord.y,
          movingDef.size,
          this.currentGold,
          0,
          movingObj.instanceId,
        );
        placementValid = check.valid;
        placementReason = check.reason;
        this.drawPlacementHighlight(tileCoord, movingDef.size, check.valid);
        this.updateBuildingGhost(tileCoord, movingDef, check.valid);
        this.updateHoveredObjectEmphasis(null);
      }
    } else {
      // 일반(inspect) 모드
      this.removeGhostSprite();
      this.drawInspectHoverHighlight(tileCoord, tileDef.buildable, occupiedObj, objDef);
      this.updateHoveredObjectEmphasis(occupiedObj?.instanceId ?? null);
    }

    return {
      tileX: tileCoord.x,
      tileY: tileCoord.y,
      tileDef,
      tileAssetIsPlaceholder: tileAsset.isPlaceholder,
      object: occupiedObj,
      objectDef: objDef,
      objectAssetIsPlaceholder: objAsset ? objAsset.isPlaceholder : null,
      placementValid,
      placementReason,
    };
  }

  /** 호버 하이라이트, 고스트, 강조 효과를 초기화합니다. */
  clearHover(): void {
    this.hoverGraphics.clear();
    this.removeGhostSprite();
    this.updateHoveredObjectEmphasis(null);
  }

  /** 지형 타일 레이어를 페인터 순서(북→남)로 배치합니다. */
  private renderGroundTiles(map: TownMapData): void {
    this.groundLayer.removeChildren();

    for (let gy = 0; gy < map.height; gy += 1) {
      for (let gx = 0; gx < map.width; gx += 1) {
        const tileId = map.tiles[gy][gx];
        const assetEntry = this.assetManager.getTileEntry(tileId);
        const sprite = new Sprite(assetEntry.texture);

        const north = tileToWorldNorth(gx, gy);
        sprite.anchor.set(0.5, 0);
        sprite.x = north.x;
        sprite.y = north.y;

        if (assetEntry.texture.width > 0) {
          const scale = TILE_WIDTH / assetEntry.texture.width;
          sprite.scale.set(scale);
        }

        this.groundLayer.addChild(sprite);
      }
    }
  }

  /** 건물 및 자연물 스프라이트를 발끝(anchor bottom) 기준 좌표와 Y-소팅으로 배치합니다. */
  private renderObjects(map: TownMapData): void {
    this.objectLayer.removeChildren();
    this.occupancyMap.clear();
    this.objectSprites.clear();

    for (const obj of map.objects) {
      const def = getBuildingDefinition(obj.definitionId);
      if (!def) {
        console.warn(`[렌더러] 알 수 없는 건물 정의 ID를 건너뜁니다: ${obj.definitionId}`);
        continue;
      }

      for (let dy = 0; dy < def.size.height; dy += 1) {
        for (let dx = 0; dx < def.size.width; dx += 1) {
          this.occupancyMap.set(this.makeCellKey(obj.x + dx, obj.y + dy), obj);
        }
      }

      const assetEntry = this.assetManager.getBuildingEntry(def.id);
      const metrics = getFootprintMetrics(obj.x, obj.y, def.size);
      const sprite = new Sprite(assetEntry.texture);

      sprite.anchor.set(0.5, 1.0);
      sprite.x = metrics.anchorX;
      sprite.y = metrics.anchorY + def.anchorOffsetY;

      if (assetEntry.texture.width > 0) {
        const scale = metrics.footprintWidth / assetEntry.texture.width;
        sprite.scale.set(scale);
      }

      sprite.zIndex = metrics.sortDepth;

      this.objectSprites.set(obj.instanceId, sprite);
      this.objectLayer.addChild(sprite);
    }

    this.objectLayer.sortChildren();
  }

  /** 이동 모드에서 원래 위치의 건물을 반투명 대기 상태로 표시합니다. */
  private applyMoveSourceDimming(): void {
    const movingId =
      this.interactionMode.type === 'move'
        ? this.interactionMode.instanceId
        : null;

    for (const [id, sprite] of this.objectSprites.entries()) {
      sprite.alpha = id === movingId ? 0.35 : 1;
    }
  }

  /** 선택된 건물의 점유 영역을 부드러운 황금 윤곽으로 표시합니다. */
  private drawSelectedHighlight(): void {
    const g = this.selectedGraphics;
    g.clear();

    if (!this.currentMap || !this.selectedObjectId) {
      return;
    }

    const obj = this.currentMap.objects.find(
      (o) => o.instanceId === this.selectedObjectId,
    );
    if (!obj) return;

    const def = getBuildingDefinition(obj.definitionId);
    if (!def) return;

    const pts = this.getFootprintDiamondFlatPoints(obj.x, obj.y, def.size);
    g.poly(pts);
    g.fill({ color: 0xffe082, alpha: 0.25 });
    g.stroke({ color: 0xf4a236, width: 3, alpha: 0.98 });
  }

  /** 건설·이동 모드에서 가능(연두) / 불가(빨강) 바닥 마름모 하이라이트를 그립니다. */
  private drawPlacementHighlight(
    tile: GridCoord,
    size: TileSize,
    isValid: boolean,
  ): void {
    const g = this.hoverGraphics;
    g.clear();

    const fillColor = isValid ? 0x66bb6a : 0xef5350;
    const strokeColor = isValid ? 0x2e7d32 : 0xc62828;

    // 점유되는 개별 타일마다 연두/빨강 채우기
    for (let dy = 0; dy < size.height; dy += 1) {
      for (let dx = 0; dx < size.width; dx += 1) {
        const pts = getTileDiamondPoints(tile.x + dx, tile.y + dy).flatMap((p) => [
          p.x,
          p.y,
        ]);
        g.poly(pts);
        g.fill({ color: fillColor, alpha: 0.38 });
        g.stroke({ color: strokeColor, width: 1.5, alpha: 0.65 });
      }
    }

    // 전체 점유 영역 외곽 강조선
    const outer = this.getFootprintDiamondFlatPoints(tile.x, tile.y, size);
    g.poly(outer);
    g.stroke({ color: strokeColor, width: 3, alpha: 0.95 });
  }

  /** 건설·이동 모드에서 커서를 따라다니는 반투명 건물 고스트 스프라이트를 갱신합니다. */
  private updateBuildingGhost(
    tile: GridCoord,
    def: BuildingDefinition,
    isValid: boolean,
  ): void {
    const entry = this.assetManager.getBuildingEntry(def.id);
    const metrics = getFootprintMetrics(tile.x, tile.y, def.size);

    if (!this.ghostSprite || this.ghostSprite.texture !== entry.texture) {
      this.removeGhostSprite();
      const ghost = new Sprite(entry.texture);
      ghost.anchor.set(0.5, 1.0);
      this.ghostSprite = ghost;
      this.objectLayer.addChild(ghost);
    }

    this.ghostSprite.anchor.set(0.5, 1.0);
    this.ghostSprite.x = metrics.anchorX;
    this.ghostSprite.y = metrics.anchorY + def.anchorOffsetY;

    if (entry.texture.width > 0) {
      const scale = metrics.footprintWidth / entry.texture.width;
      this.ghostSprite.scale.set(scale);
    }

    this.ghostSprite.alpha = isValid ? 0.72 : 0.56;
    this.ghostSprite.tint = isValid ? 0xd8ffdc : 0xffb3b3;
    this.ghostSprite.zIndex = metrics.sortDepth + 0.5;
    this.objectLayer.sortChildren();
  }

  /** 도로 건설 모드에서 반투명 도로 타일 고스트를 갱신합니다. */
  private updateRoadGhost(tile: GridCoord, isValid: boolean): void {
    const entry = this.assetManager.getTileEntry('road');
    const north = tileToWorldNorth(tile.x, tile.y);

    if (!this.ghostSprite || this.ghostSprite.texture !== entry.texture) {
      this.removeGhostSprite();
      const ghost = new Sprite(entry.texture);
      ghost.anchor.set(0.5, 0);
      this.ghostSprite = ghost;
      this.objectLayer.addChild(ghost);
    }

    this.ghostSprite.anchor.set(0.5, 0);
    this.ghostSprite.x = north.x;
    this.ghostSprite.y = north.y;
    if (entry.texture.width > 0) {
      this.ghostSprite.scale.set(TILE_WIDTH / entry.texture.width);
    }

    this.ghostSprite.alpha = isValid ? 0.78 : 0.52;
    this.ghostSprite.tint = isValid ? 0xd8ffdc : 0xffb3b3;
    this.ghostSprite.zIndex = 1;
    this.objectLayer.sortChildren();
  }

  private removeGhostSprite(): void {
    if (this.ghostSprite) {
      this.ghostSprite.destroy();
      this.ghostSprite = null;
    }
  }

  /** 일반 탐색 모드 호버 타일 마름모와 점유 오브젝트 바닥 윤곽선을 그립니다. */
  private drawInspectHoverHighlight(
    tile: GridCoord,
    isBuildable: boolean,
    occupiedObj: PlacedObject | null,
    objDef: BuildingDefinition | null,
  ): void {
    const g = this.hoverGraphics;
    g.clear();

    if (occupiedObj && objDef) {
      const outer = this.getFootprintDiamondFlatPoints(
        occupiedObj.x,
        occupiedObj.y,
        objDef.size,
      );
      g.poly(outer);
      g.fill({ color: 0xffd166, alpha: 0.22 });
      g.stroke({ color: 0xfff3b0, width: 2.5, alpha: 0.95 });
    }

    const pts = getTileDiamondPoints(tile.x, tile.y).flatMap((p) => [p.x, p.y]);
    const fillColor = occupiedObj
      ? 0xffd166
      : isBuildable
        ? 0xffffff
        : 0x7bdff2;
    const strokeColor = occupiedObj
      ? 0xffb703
      : isBuildable
        ? 0xffffff
        : 0xb8f2e6;

    g.poly(pts);
    g.fill({ color: fillColor, alpha: occupiedObj ? 0.16 : 0.28 });
    g.stroke({ color: strokeColor, width: 2.5, alpha: 0.95 });
  }

  private getFootprintDiamondFlatPoints(
    x: number,
    y: number,
    size: TileSize,
  ): number[] {
    const north = tileToWorldNorth(x, y);
    const w = size.width;
    const h = size.height;

    const east = {
      x: north.x + w * HALF_TILE_WIDTH,
      y: north.y + w * HALF_TILE_HEIGHT,
    };
    const south = {
      x: north.x + (w - h) * HALF_TILE_WIDTH,
      y: north.y + (w + h) * HALF_TILE_HEIGHT,
    };
    const west = {
      x: north.x - h * HALF_TILE_WIDTH,
      y: north.y + h * HALF_TILE_HEIGHT,
    };

    return [north.x, north.y, east.x, east.y, south.x, south.y, west.x, west.y];
  }

  private updateHoveredObjectEmphasis(nextObjectId: string | null): void {
    if (this.hoveredObjectId === nextObjectId) {
      return;
    }

    if (this.hoveredObjectId) {
      const prevSprite = this.objectSprites.get(this.hoveredObjectId);
      if (prevSprite) {
        prevSprite.tint = 0xffffff;
      }
    }

    this.hoveredObjectId = nextObjectId;

    if (nextObjectId) {
      const nextSprite = this.objectSprites.get(nextObjectId);
      if (nextSprite) {
        nextSprite.tint = 0xfff4d2;
      }
    }
  }

  private makeCellKey(x: number, y: number): string {
    return `${x},${y}`;
  }

  destroy(): void {
    this.removeGhostSprite();
    this.selectedGraphics.destroy();
    this.hoverGraphics.destroy();
    this.worldUiLayer.destroy();
    this.rootContainer.destroy({ children: true });
    this.occupancyMap.clear();
    this.objectSprites.clear();
  }
}
