import { Container, Graphics, Sprite } from 'pixi.js';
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
  SeasonType,
  TileSize,
  TimeOfDayMode,
  TownMapData,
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
import { WorldUiLayer } from './WorldUiLayer';

/**
 * 2:1 아이소메트릭 월드 렌더러 (IsoWorldRenderer)
 *
 * 씬 그래프 계층 구조 (Phase 1~2 구조 유지 + Phase 3-A 비주얼 확장):
 * 1. groundLayer         : 16×16 지형 타일 스프라이트 (계절 틴트 적용)
 * 2. terrainDetailLayer  : 도로 4방향 자동 연결 · 수변(물가) 자연 경계 · 겨울 서리 디테일
 * 3. highlightLayer      : 호버 타일 / 선택 건물 / 건설·이동 가능(연두)·불가(빨강) 하이라이트
 * 4. objectLayer         : 건물·나무 스프라이트 + 고스트 (sortableChildren = true, 발끝 Y-소팅, 탄성 스케일)
 * 5. atmosphereWorld     : 구름 그림자, 크리스마스 눈·전구, 건설/업그레이드 파티클, 밤 창문 글로우
 * 6. worldUiLayer        : 코인 말풍선 및 시간차 2줄 플로팅 텍스트 (+G / +XP)
 */

interface BounceAnimation {
  baseScale: number;
  elapsed: number;
  duration: number;
}

export class IsoWorldRenderer {
  readonly rootContainer: Container;
  readonly atmosphereLayer: AtmosphereLayer;
  readonly citizenManager: CitizenManager;

  private readonly groundLayer: Container;
  private readonly terrainDetailLayer: Container;
  private readonly terrainDetailGraphics: Graphics;
  private readonly highlightLayer: Container;
  private readonly selectedGraphics: Graphics;
  private readonly hoverGraphics: Graphics;
  private readonly objectLayer: Container;
  private readonly worldUiLayer: WorldUiLayer;
  private readonly assetManager: AssetManager;

  private currentMap: TownMapData | null = null;
  private currentGold = 0;
  private currentSeason: SeasonType = 'winter';
  private interactionMode: InteractionMode = { type: 'inspect' };
  private selectedObjectId: string | null = null;

  private occupancyMap = new Map<string, PlacedObject>();
  private objectSprites = new Map<string, Sprite>();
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

    this.groundLayer = new Container();
    this.groundLayer.label = 'GroundLayer';

    this.terrainDetailLayer = new Container();
    this.terrainDetailLayer.label = 'TerrainDetailLayer';
    this.terrainDetailGraphics = new Graphics();
    this.terrainDetailLayer.addChild(this.terrainDetailGraphics);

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
      this.groundLayer,
      this.terrainDetailLayer,
      this.highlightLayer,
      this.objectLayer,
      this.atmosphereLayer.worldOverlayContainer,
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
    this.renderTerrainConnections(map);
    this.renderObjects(map);
    this.citizenManager.syncMap(map);
    this.applyMoveSourceDimming();
    this.drawSelectedHighlight();
    this.atmosphereLayer.syncMap(map);
    this.worldUiLayer.syncCoinBubbles(map);
  }

  /** 1초 수익 틱 등 구조 변경 없는 경제 데이터만 가볍게 반영합니다. */
  syncEconomyUi(map: TownMapData, gold: number): void {
    this.currentMap = map;
    this.currentGold = gold;
    this.worldUiLayer.syncCoinBubbles(map);
  }

  /** 시간대 · 계절 · 날씨 · 크리스마스 설정을 반영합니다. */
  setAtmosphereConfig(config: {
    timeMode: TimeOfDayMode;
    season: SeasonType;
    weather: WeatherType;
    christmasDecor: boolean;
  }): void {
    const seasonChanged = this.currentSeason !== config.season;
    this.currentSeason = config.season;
    this.atmosphereLayer.setConfig(config);
    this.citizenManager.setAtmosphere(config.season, config.weather);

    // 계절 변경 시 지형 색감 틴트 및 겨울 서리 디테일 즉시 갱신
    this.groundLayer.tint = this.atmosphereLayer.getSeasonGroundTint();
    if (seasonChanged && this.currentMap) {
      this.renderTerrainConnections(this.currentMap);
    }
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

  /** 건설·업그레이드·철거 시 탄성 스쿼시&스트레치 애니메이션과 파티클을 재생합니다. */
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

  /** 매 프레임 애니메이션(탄성 스케일, 말풍선, 플로팅 텍스트, 날씨·조명)을 갱신합니다. */
  tick(deltaSeconds: number): void {
    const dt = Math.min(deltaSeconds, 0.1);
    this.updateBounceAnimations(dt);
    this.citizenManager.tick(dt);
    this.worldUiLayer.tick(dt);
    this.atmosphereLayer.tick(dt);
  }

  /** 월드 좌표에서 산책 중인 SD 시민 클릭 여부를 검사합니다. */
  hitTestCitizen(worldPoint: WorldPoint): string | null {
    return this.citizenManager.hitTestCitizen(worldPoint);
  }

  /** 월드 좌표에서 코인 말풍선 클릭 여부를 검사합니다. */
  hitTestCoinBubble(worldPoint: WorldPoint): string | null {
    return this.worldUiLayer.hitTestBubble(worldPoint);
  }

  /** 월드 좌표에 위치한 배치 오브젝트를 찾습니다. */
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

  /** 월드 포인터 좌표를 받아 호버 하이라이트 및 건설·이동 고스트를 갱신합니다. */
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
      this.drawPlacementHighlight(
        tileCoord,
        { width: 1, height: 1 },
        check.valid,
      );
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
    this.groundLayer.tint = this.atmosphereLayer.getSeasonGroundTint();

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

  /**
   * 4방향 인접 타일을 감지해 도로 자동 연결(직선·코너·T자·교차로),
   * 수변(물가) 자연 경계, 겨울 설원 서리 포인트를 렌더링합니다.
   */
  private renderTerrainConnections(map: TownMapData): void {
    const g = this.terrainDetailGraphics;
    g.clear();

    const isSame = (x: number, y: number, id: string): boolean =>
      x >= 0 && y >= 0 && x < map.width && y < map.height && map.tiles[y][x] === id;

    for (let gy = 0; gy < map.height; gy += 1) {
      for (let gx = 0; gx < map.width; gx += 1) {
        const tileId = map.tiles[gy][gx];
        const north = tileToWorldNorth(gx, gy);
        const cx = north.x;
        const cy = north.y + HALF_TILE_HEIGHT;

        const vN = north;
        const vE = { x: north.x + HALF_TILE_WIDTH, y: north.y + HALF_TILE_HEIGHT };
        const vS = { x: north.x, y: north.y + HALF_TILE_HEIGHT * 2 };
        const vW = { x: north.x - HALF_TILE_WIDTH, y: north.y + HALF_TILE_HEIGHT };

        // 1) 도로 4방향 자동 연결
        if (tileId === 'road') {
          const hasUp = isSame(gx, gy - 1, 'road'); // NE 변 (vN-vE)
          const hasRight = isSame(gx + 1, gy, 'road'); // SE 변 (vE-vS)
          const hasDown = isSame(gx, gy + 1, 'road'); // SW 변 (vS-vW)
          const hasLeft = isSame(gx - 1, gy, 'road'); // NW 변 (vW-vN)

          const midNE = { x: (vN.x + vE.x) / 2, y: (vN.y + vE.y) / 2 };
          const midSE = { x: (vE.x + vS.x) / 2, y: (vE.y + vS.y) / 2 };
          const midSW = { x: (vS.x + vW.x) / 2, y: (vS.y + vW.y) / 2 };
          const midNW = { x: (vW.x + vN.x) / 2, y: (vW.y + vN.y) / 2 };

          const arms: WorldPoint[] = [];
          if (hasUp) arms.push(midNE);
          if (hasRight) arms.push(midSE);
          if (hasDown) arms.push(midSW);
          if (hasLeft) arms.push(midNW);

          // 도로 외곽 연석 띠 + 포장 노면 띠
          for (const arm of arms) {
            g.moveTo(cx, cy);
            g.lineTo(arm.x, arm.y);
            g.stroke({
              color: 0xb7a487,
              width: 24,
              cap: 'round',
              alpha: 0.72,
            });

            g.moveTo(cx, cy);
            g.lineTo(arm.x, arm.y);
            g.stroke({
              color: 0xe3d6bf,
              width: 18,
              cap: 'round',
              alpha: 0.92,
            });
          }

          // 중앙 광장/교차점 부드러운 허브
          g.ellipse(cx, cy, 14, 7.5);
          g.fill({ color: 0xe3d6bf, alpha: 0.95 });

          // 연결 방향별 중앙 가이드 점선
          for (const arm of arms) {
            const p1x = cx + (arm.x - cx) * 0.28;
            const p1y = cy + (arm.y - cy) * 0.28;
            const p2x = cx + (arm.x - cx) * 0.78;
            const p2y = cy + (arm.y - cy) * 0.78;
            g.moveTo(p1x, p1y);
            g.lineTo(p2x, p2y);
            g.stroke({
              color: 0xfffaf0,
              width: 2.2,
              cap: 'round',
              alpha: 0.65,
            });
          }
        }

        // 2) 수변(물가) 자연 연결 및 연못 가장자리 처리
        if (tileId === 'water') {
          const edges: Array<{
            connected: boolean;
            a: WorldPoint;
            b: WorldPoint;
          }> = [
            { connected: isSame(gx, gy - 1, 'water'), a: vN, b: vE },
            { connected: isSame(gx + 1, gy, 'water'), a: vE, b: vS },
            { connected: isSame(gx, gy + 1, 'water'), a: vS, b: vW },
            { connected: isSame(gx - 1, gy, 'water'), a: vW, b: vN },
          ];

          for (const edge of edges) {
            if (edge.connected) {
              // 인접한 물 타일 경계를 부드럽게 이어 하나의 연못으로 표현
              g.moveTo(edge.a.x, edge.a.y);
              g.lineTo(edge.b.x, edge.b.y);
              g.stroke({
                color: 0x6ec3e2,
                width: 4.5,
                cap: 'round',
                alpha: 0.85,
              });
            } else {
              // 육지와 닿는 변에 부드러운 모래·물거품 수변 경계 표시
              g.moveTo(edge.a.x, edge.a.y);
              g.lineTo(edge.b.x, edge.b.y);
              g.stroke({
                color: this.currentSeason === 'winter' ? 0xeaf6ff : 0xded5b8,
                width: 5.5,
                cap: 'round',
                alpha: 0.85,
              });
              g.moveTo(
                edge.a.x + (cx - edge.a.x) * 0.12,
                edge.a.y + (cy - edge.a.y) * 0.12,
              );
              g.lineTo(
                edge.b.x + (cx - edge.b.x) * 0.12,
                edge.b.y + (cy - edge.b.y) * 0.12,
              );
              g.stroke({
                color: 0xffffff,
                width: 1.8,
                cap: 'round',
                alpha: 0.55,
              });
            }
          }
        }

        // 3) 겨울 계절일 때 잔디 위에 포근한 눈 서리 포인트 추가
        if (tileId === 'grass' && this.currentSeason === 'winter') {
          g.poly([vN.x, vN.y, vE.x, vE.y, vS.x, vS.y, vW.x, vW.y]);
          g.fill({ color: 0xffffff, alpha: 0.24 });

          if ((gx * 7 + gy * 13) % 3 === 0) {
            g.ellipse(cx - 12, cy + 4, 9, 4.2);
            g.fill({ color: 0xffffff, alpha: 0.36 });
          }
        }
      }
    }
  }

  /** 건물 및 자연물 스프라이트를 발끝(anchor bottom) 기준 좌표와 Y-소팅으로 배치합니다. */
  private renderObjects(map: TownMapData): void {
    this.objectLayer.removeChildren();
    this.occupancyMap.clear();
    this.objectSprites.clear();
    this.objectBaseScales.clear();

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

      let baseScale = 1;
      if (assetEntry.texture.width > 0) {
        baseScale = metrics.footprintWidth / assetEntry.texture.width;
        sprite.scale.set(baseScale);
      }

      sprite.zIndex = metrics.sortDepth;

      this.objectSprites.set(obj.instanceId, sprite);
      this.objectBaseScales.set(obj.instanceId, baseScale);
      this.objectLayer.addChild(sprite);
    }

    this.objectLayer.sortChildren();
  }

  /** 건설·업그레이드 완료 시 발끝 고정 스쿼시&스트레치 스프링 애니메이션 갱신 */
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

      // 0초: 납작 눌림(1.24, 0.72) → 0.3초: 쭉 늘어남(0.90, 1.15) → 부드럽게 1.0 안착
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
    this.terrainDetailGraphics.destroy();
    this.selectedGraphics.destroy();
    this.hoverGraphics.destroy();
    this.atmosphereLayer.destroy();
    this.worldUiLayer.destroy();
    this.rootContainer.destroy({ children: true });
    this.occupancyMap.clear();
    this.objectSprites.clear();
    this.objectBaseScales.clear();
    this.bounceAnims.clear();
  }
}
