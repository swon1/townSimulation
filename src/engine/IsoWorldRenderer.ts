import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { getBuildingDefinition, getTileDefinition } from '../data/registry';
import {
  validateBuildingPlacement,
  validateRoadPlacement,
} from '../game/economy';
import type {
  BuildingDefinition,
  BuildingFxEvent,
  FloatingTextEvent,
  GridCoord,
  HoverInfo,
  InteractionMode,
  PlacedObject,
  RoadTileId,
  SeasonType,
  TileSize,
  TimeOfDayMode,
  TownMapData,
  ViewportWorldBounds,
  WeatherType,
  WorldPoint,
} from '../types/world';
import type { AssetManager } from './AssetManager';
import { AtmosphereLayer } from './AtmosphereLayer';
import {
  CitizenManager,
  type CitizenManagerCallbacks,
} from './CitizenManager';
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
import { TerrainChunkLayer } from './TerrainChunkLayer';
import { WorldUiLayer } from './WorldUiLayer';

/**
 * 2:1 아이소메트릭 초대형 월드 렌더러 (IsoWorldRenderer — Phase 4-A 60fps 최적화)
 *
 * 씬 그래프 계층 구조:
 * 1. terrainChunkLayer : 100×100 지형을 10×10 청크 지연 베이킹 + 잠긴 외곽 파스텔 안개
 * 2. highlightLayer    : 호버 타일 / 선택 건물 / 건설·이동 가능(연두)·불가(빨강) 하이라이트
 * 3. objectLayer       : 건물·나무·SD 시민 + 고스트 (sortableChildren = true, 발끝 Y-소팅 + 뷰포트 컬링)
 * 4. atmosphereWorld   : 구름 그림자, 크리스마스 눈·전구, 건설/업그레이드 파티클, 밤 글로우
 * 5. worldUiLayer      : 코인 말풍선 및 시간차 2줄 플로팅 텍스트 (+G / +XP)
 */

interface BounceAnimation {
  baseScale: number;
  elapsed: number;
  duration: number;
}

interface ObjectCullBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export class IsoWorldRenderer {
  readonly rootContainer: Container;
  readonly atmosphereLayer: AtmosphereLayer;
  readonly citizenManager: CitizenManager;

  private readonly terrainChunkLayer: TerrainChunkLayer;
  private readonly highlightLayer: Container;
  private readonly selectedGraphics: Graphics;
  private readonly hoverGraphics: Graphics;
  private readonly objectLayer: Container;
  private readonly worldUiLayer: WorldUiLayer;
  private readonly assetManager: AssetManager;

  private currentMap: TownMapData | null = null;
  private currentGold = 0;
  private currentTownLevel = 1;
  private visitMode: {
    active: boolean;
    helpedIds: Set<string>;
    remainingHelps: number;
  } = { active: false, helpedIds: new Set(), remainingHelps: 0 };
  private lastViewport: ViewportWorldBounds | null = null;
  private interactionMode: InteractionMode = { type: 'inspect' };
  private selectedObjectId: string | null = null;

  private occupancyMap = new Map<string, PlacedObject>();
  private objectSprites = new Map<string, Sprite>();
  private objectBounds = new Map<string, ObjectCullBounds>();
  private objectBaseScales = new Map<string, number>();
  private bounceAnims = new Map<string, BounceAnimation>();
  private ghostSprite: Sprite | null = null;
  private hoveredObjectId: string | null = null;

  constructor(
    assetManager: AssetManager,
    onSkyColorChange?: (hexColor: number) => void,
    citizenCallbacks?: CitizenManagerCallbacks,
  ) {
    this.assetManager = assetManager;

    this.rootContainer = new Container();
    this.rootContainer.label = 'IsoWorldRoot';

    this.terrainChunkLayer = new TerrainChunkLayer(assetManager);

    this.highlightLayer = new Container();
    this.highlightLayer.label = 'HighlightLayer';

    this.selectedGraphics = new Graphics();
    this.hoverGraphics = new Graphics();
    this.highlightLayer.addChild(this.selectedGraphics, this.hoverGraphics);

    this.objectLayer = new Container();
    this.objectLayer.label = 'ObjectLayer';
    this.objectLayer.sortableChildren = true;

    this.citizenManager = new CitizenManager(
      this.objectLayer,
      assetManager,
      citizenCallbacks,
    );

    this.atmosphereLayer = new AtmosphereLayer(onSkyColorChange);
    this.worldUiLayer = new WorldUiLayer();

    this.rootContainer.addChild(
      this.terrainChunkLayer.container,
      this.highlightLayer,
      this.objectLayer,
      this.atmosphereLayer.worldOverlayContainer,
      this.worldUiLayer.container,
    );
  }

  /**
   * 맵 구조 변경을 반영합니다.
   * - changedTile이 주어지면 전체 100×100 재베이크 대신 해당 타일 주변 청크만 초고속 부분 갱신합니다.
   */
  renderMap(map: TownMapData, changedTile: GridCoord | null = null): void {
    const isInitialOrResize =
      !this.currentMap ||
      this.currentMap.width !== map.width ||
      this.currentMap.height !== map.height ||
      this.currentMap.seed !== map.seed;

    const expansionChanged =
      this.currentMap !== null &&
      this.currentMap.expansionStage !== map.expansionStage;

    this.currentMap = map;
    this.removeGhostSprite();
    this.hoveredObjectId = null;
    this.hoverGraphics.clear();

    if (isInitialOrResize) {
      this.terrainChunkLayer.setMap(map, true);
    } else if (changedTile) {
      this.terrainChunkLayer.invalidateTile(map, changedTile.x, changedTile.y);
    } else if (expansionChanged) {
      this.terrainChunkLayer.refreshUnlockedOverlay(map);
    } else {
      // 건물 건설/이동/철거 등은 지형 청크를 다시 베이크할 필요 없이 안개 경계만 최신 유지
      this.terrainChunkLayer.setMap(map, false);
    }

    this.renderObjects(map);
    this.citizenManager.syncMap(map);
    this.applyMoveSourceDimming();
    this.drawSelectedHighlight();
    this.atmosphereLayer.syncMap(map);
    if (this.visitMode.active) {
      this.worldUiLayer.syncHelpBubbles(
        map,
        this.visitMode.helpedIds,
        this.visitMode.remainingHelps,
      );
    } else {
      this.worldUiLayer.syncCoinBubbles(map);
    }

    if (this.lastViewport) {
      this.applyViewportCulling(this.lastViewport);
    }
  }

  /** 읽기 전용 방문 모드 활성화/해제 및 일손 돕기 하트 말풍선 갱신 */
  setVisitMode(
    active: boolean,
    helpedBuildingIds: string[] = [],
    remainingHelps: number = 0,
  ): void {
    this.visitMode = {
      active,
      helpedIds: new Set(helpedBuildingIds),
      remainingHelps: Math.max(0, remainingHelps),
    };

    if (active) {
      this.removeGhostSprite();
      this.selectedGraphics.clear();
    }

    if (this.currentMap) {
      if (active) {
        this.worldUiLayer.syncHelpBubbles(
          this.currentMap,
          this.visitMode.helpedIds,
          this.visitMode.remainingHelps,
        );
      } else {
        this.worldUiLayer.syncCoinBubbles(this.currentMap);
      }
    }
  }

  /** 1초 수익 틱 등 구조 변경 없는 경제 데이터만 가볍게 반영합니다. */
  syncEconomyUi(map: TownMapData, gold: number): void {
    if (this.visitMode.active) {
      return;
    }
    this.currentMap = map;
    this.currentGold = gold;
    this.worldUiLayer.syncCoinBubbles(map);
  }

  /** 카메라 뷰포트가 바뀔 때 지형 청크·건물·시민·말풍선·조명 전체를 컬링합니다. */
  applyViewportCulling(bounds: ViewportWorldBounds): void {
    this.lastViewport = bounds;

    this.terrainChunkLayer.updateViewport(bounds);
    this.citizenManager.applyViewportCulling(bounds);
    this.worldUiLayer.applyViewportCulling(bounds);
    this.atmosphereLayer.applyViewportCulling(bounds);

    const pad = 220;
    const minX = bounds.minX - pad;
    const maxX = bounds.maxX + pad;
    const minY = bounds.minY - pad;
    const maxY = bounds.maxY + pad;

    for (const [id, sprite] of this.objectSprites.entries()) {
      const box = this.objectBounds.get(id);
      if (!box) continue;
      sprite.visible =
        box.maxX >= minX &&
        box.minX <= maxX &&
        box.maxY >= minY &&
        box.minY <= maxY;
    }
  }

  /** 시간대 · 계절 · 날씨 · 크리스마스 설정을 반영합니다. */
  setAtmosphereConfig(config: {
    timeMode: TimeOfDayMode;
    season: SeasonType;
    weather: WeatherType;
    christmasDecor: boolean;
  }): void {
    this.atmosphereLayer.setConfig(config);
    this.citizenManager.setAtmosphere(config.season, config.weather);
    this.terrainChunkLayer.setSeason(config.season);
  }

  setInteractionState(
    mode: InteractionMode,
    selectedObjectId: string | null,
    gold: number,
    townLevel: number = 1,
  ): void {
    const modeChanged =
      this.interactionMode.type !== mode.type ||
      JSON.stringify(this.interactionMode) !== JSON.stringify(mode);

    this.interactionMode = mode;
    this.selectedObjectId = selectedObjectId;
    this.currentGold = gold;
    this.currentTownLevel = townLevel;

    if (modeChanged) {
      this.removeGhostSprite();
      this.hoverGraphics.clear();
      this.applyMoveSourceDimming();
    }

    this.drawSelectedHighlight();
  }

  /** 지연 로드된 실제 건물 PNG 스프라이트가 준비되면 배치된 스프라이트에 즉시 핫스왑합니다. */
  hotSwapBuildingTexture(buildingId: string, texture: Texture): void {
    if (!this.currentMap || texture.width <= 0) return;
    const def = getBuildingDefinition(buildingId);
    if (!def) return;

    for (const obj of this.currentMap.objects) {
      if (obj.definitionId !== buildingId) continue;
      const sprite = this.objectSprites.get(obj.instanceId);
      if (!sprite) continue;
      const metrics = getFootprintMetrics(obj.x, obj.y, def.size);
      sprite.texture = texture;
      const baseScale = metrics.footprintWidth / texture.width;
      sprite.scale.set(baseScale);
      this.objectBaseScales.set(obj.instanceId, baseScale);
    }
  }

  spawnFloatingText(event: FloatingTextEvent): void {
    this.worldUiLayer.spawnFloatingText(event);
  }

  triggerBuildingFx(event: BuildingFxEvent): void {
    this.atmosphereLayer.spawnBuildingBurst(event);

    if (
      event.instanceId &&
      (event.kind === 'build' || event.kind === 'upgrade')
    ) {
      const baseScale = this.objectBaseScales.get(event.instanceId);
      if (baseScale !== undefined) {
        this.bounceAnims.set(event.instanceId, {
          baseScale,
          elapsed: 0,
          duration: event.kind === 'upgrade' ? 0.48 : 0.42,
        });
      }
    }
  }

  tick(deltaSeconds: number): void {
    const dt = Math.min(deltaSeconds, 0.1);
    this.updateBounceAnimations(dt);
    this.citizenManager.tick(dt);
    this.worldUiLayer.tick(dt);
    this.atmosphereLayer.tick(dt);
  }

  hitTestCoinBubble(worldPoint: WorldPoint): string | null {
    return this.worldUiLayer.hitTestBubble(worldPoint);
  }

  hitTestCitizen(worldPoint: WorldPoint): string | null {
    return this.citizenManager.hitTestCitizen(worldPoint);
  }

  pickObjectAtWorldPoint(worldPoint: WorldPoint): PlacedObject | null {
    if (!this.currentMap) return null;

    const tile = worldToTile(worldPoint.x, worldPoint.y);
    if (
      isWithinMapBounds(
        tile.x,
        tile.y,
        this.currentMap.width,
        this.currentMap.height,
      )
    ) {
      const byCell = this.occupancyMap.get(this.makeCellKey(tile.x, tile.y));
      if (byCell) {
        return byCell;
      }
    }

    let picked: PlacedObject | null = null;
    let bestZ = -Infinity;

    for (const obj of this.currentMap.objects) {
      const sprite = this.objectSprites.get(obj.instanceId);
      if (!sprite || !sprite.visible) continue;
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
    let isAutoBridge = false;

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
          undefined,
          this.currentTownLevel,
          buildDef.unlockLevel,
        );
        placementValid = check.valid;
        placementReason = check.reason;
        this.drawPlacementHighlight(tileCoord, buildDef.size, check.valid);
        this.updateBuildingGhost(tileCoord, buildDef, check.valid);
        this.updateHoveredObjectEmphasis(null);
      }
    } else if (this.interactionMode.type === 'build_road') {
      const roadTileId = this.interactionMode.roadTileId;
      const check = validateRoadPlacement(
        this.currentMap,
        tileCoord.x,
        tileCoord.y,
        this.currentGold,
        roadTileId,
        this.currentTownLevel,
      );
      placementValid = check.valid;
      placementReason = check.reason;
      isAutoBridge = Boolean(check.isBridge);
      this.drawPlacementHighlight(
        tileCoord,
        { width: 1, height: 1 },
        check.valid,
      );
      this.updateRoadGhost(tileCoord, check.valid, isAutoBridge, roadTileId);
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
      this.removeGhostSprite();
      this.drawInspectHoverHighlight(
        tileCoord,
        tileDef.buildable,
        occupiedObj,
        objDef,
      );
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
      isAutoBridge,
    };
  }

  clearHover(): void {
    this.hoverGraphics.clear();
    this.removeGhostSprite();
    this.updateHoveredObjectEmphasis(null);
  }

  private renderObjects(map: TownMapData): void {
    this.objectLayer.removeChildren();
    this.occupancyMap.clear();
    this.objectSprites.clear();
    this.objectBounds.clear();
    this.objectBaseScales.clear();

    for (const obj of map.objects) {
      const def = getBuildingDefinition(obj.definitionId);
      if (!def) continue;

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

      let baseScale = 1;
      if (assetEntry.texture.width > 0) {
        baseScale = metrics.footprintWidth / assetEntry.texture.width;
        sprite.scale.set(baseScale);
      }

      sprite.zIndex = metrics.sortDepth;

      const halfW = metrics.footprintWidth / 2 + 24;
      const estH = Math.max(160, assetEntry.texture.height * baseScale + 24);
      this.objectBounds.set(obj.instanceId, {
        minX: sprite.x - halfW,
        maxX: sprite.x + halfW,
        minY: sprite.y - estH,
        maxY: sprite.y + 16,
      });

      this.objectSprites.set(obj.instanceId, sprite);
      this.objectBaseScales.set(obj.instanceId, baseScale);
      this.objectLayer.addChild(sprite);
    }

    this.objectLayer.sortChildren();
  }

  private updateBounceAnimations(dt: number): void {
    for (const [instanceId, anim] of this.bounceAnims.entries()) {
      const sprite = this.objectSprites.get(instanceId);
      if (!sprite) {
        this.bounceAnims.delete(instanceId);
        continue;
      }

      anim.elapsed += dt;
      const t = Math.min(1, anim.elapsed / anim.duration);

      if (t >= 1) {
        sprite.scale.set(anim.baseScale, anim.baseScale);
        this.bounceAnims.delete(instanceId);
        continue;
      }

      const damping = Math.exp(-t * 5.2);
      const wave = -Math.cos(t * Math.PI * 2.5) * 0.28 * damping;
      const sy = Math.max(0.65, 1 + wave);
      const sx = 1 / Math.sqrt(sy);

      sprite.scale.set(anim.baseScale * sx, anim.baseScale * sy);
    }
  }

  private applyMoveSourceDimming(): void {
    const movingId =
      this.interactionMode.type === 'move'
        ? this.interactionMode.instanceId
        : null;

    for (const [id, sprite] of this.objectSprites.entries()) {
      sprite.alpha = id === movingId ? 0.35 : 1;
    }
  }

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

  private drawPlacementHighlight(
    tile: GridCoord,
    size: TileSize,
    isValid: boolean,
  ): void {
    const g = this.hoverGraphics;
    g.clear();

    const fillColor = isValid ? 0x66bb6a : 0xef5350;
    const strokeColor = isValid ? 0x2e7d32 : 0xc62828;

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

    const outer = this.getFootprintDiamondFlatPoints(tile.x, tile.y, size);
    g.poly(outer);
    g.stroke({ color: strokeColor, width: 3, alpha: 0.95 });
  }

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

  private updateRoadGhost(
    tile: GridCoord,
    isValid: boolean,
    isBridge: boolean,
    roadTileId: RoadTileId = 'road',
  ): void {
    const entry = this.assetManager.getTileEntry(isBridge ? 'bridge' : roadTileId);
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

    this.ghostSprite.alpha = isValid ? 0.8 : 0.52;
    this.ghostSprite.tint = isValid
      ? isBridge
        ? 0xfff0c8
        : 0xd8ffdc
      : 0xffb3b3;
    this.ghostSprite.zIndex = 1;
    this.objectLayer.sortChildren();
  }

  private removeGhostSprite(): void {
    if (this.ghostSprite) {
      this.ghostSprite.destroy();
      this.ghostSprite = null;
    }
  }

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
    this.citizenManager.destroy();
    this.terrainChunkLayer.destroy();
    this.selectedGraphics.destroy();
    this.hoverGraphics.destroy();
    this.atmosphereLayer.destroy();
    this.worldUiLayer.destroy();
    this.rootContainer.destroy({ children: true });
    this.occupancyMap.clear();
    this.objectSprites.clear();
    this.objectBounds.clear();
    this.objectBaseScales.clear();
    this.bounceAnims.clear();
  }
}
