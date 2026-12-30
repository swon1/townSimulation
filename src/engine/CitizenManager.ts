import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import { getBuildingDefinition, isRoadOrBridgeTile } from '../data/registry';
import {
  ALL_AUTONOMOUS_EVENT_KINDS,
  AUTONOMOUS_EVENT_META,
} from '../game/citizenNames';
import { getUnlockedBounds } from '../game/worldGen';
import type {
  CitizenData,
  CitizenEventKind,
  GridCoord,
  SeasonType,
  TownMapData,
  ViewportWorldBounds,
  WeatherType,
  WorldPoint,
} from '../types/world';
import type { AssetManager } from './AssetManager';
import { tileToWorldCenter } from './IsometricMath';

/**
 * 한국인 SD 시민 렌더링 · 도로 우선 보행 AI · 계절/날씨 반응 · 자율 이벤트 매니저 (CitizenManager)
 *
 * - 모든 시민 컨테이너는 IsoWorldRenderer.objectLayer(sortableChildren = true)에 배치되어
 *   매 프레임 발끝 월드 Y 좌표 기준으로 건물·나무와 자연스럽게 Y-소팅됩니다.
 * - 도로 타일을 우선으로 걷고, 건물 앞 구경, 좌우 반전, 통통 튀는 걷기 모션,
 *   비 올 때 컬러 우산 / 겨울 목도리 파츠, 6종 시민 간 자율 이벤트를 처리합니다.
 */

type WalkerState = 'walking' | 'sightseeing' | 'interacting';

interface CitizenActor {
  id: string;
  data: CitizenData;
  root: Container;
  selectRing: Graphics;
  bodyHolder: Container;
  sprite: Sprite;
  baseScale: number;
  scarfGraphics: Graphics;
  umbrellaGraphics: Graphics;
  bubbleContainer: Container;
  bubbleBg: Graphics;
  bubbleText: Text;
  flashGraphics: Graphics;

  // 보행 AI 상태
  state: WalkerState;
  tileX: number;
  tileY: number;
  prevTileX: number;
  prevTileY: number;
  targetTileX: number;
  targetTileY: number;
  laneOffsetX: number;
  laneOffsetY: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  speed: number;
  facingLeft: boolean;
  walkPhase: number;
  stateTimer: number;
  eventCooldown: number;
  flashTimer: number;
}

const CITIZEN_LOGICAL_HEIGHT = 54;
const EVENT_PROXIMITY_PX = 58;
const INDIVIDUAL_EVENT_COOLDOWN_SEC = 18;
const GLOBAL_EVENT_INTERVAL_SEC = 5.5;

export interface CitizenManagerCallbacks {
  onAutonomousEvent?: (
    kind: CitizenEventKind,
    citizenAId: string,
    citizenBId: string,
  ) => void;
  onSightseeing?: (citizenId: string, buildingName: string) => void;
}

export class CitizenManager {
  private readonly objectLayer: Container;
  private readonly assetManager: AssetManager;
  private readonly callbacks: CitizenManagerCallbacks;

  private readonly actors = new Map<string, CitizenActor>();
  private currentMap: TownMapData | null = null;
  private occupiedCells = new Set<string>();
  private buildingByCell = new Map<string, string>();
  private roadTiles: GridCoord[] = [];
  private grassWalkTiles: GridCoord[] = [];

  private selectedCitizenId: string | null = null;
  private lastViewport: ViewportWorldBounds | null = null;
  private isRaining = false;
  private isWinter = true;
  private animTime = 0;
  private interactionScanTimer = 0;
  private globalEventCooldown = 2.5;

  constructor(
    objectLayer: Container,
    assetManager: AssetManager,
    callbacks: CitizenManagerCallbacks = {},
  ) {
    this.objectLayer = objectLayer;
    this.assetManager = assetManager;
    this.callbacks = callbacks;
  }

  /** 맵 구조가 변경될 때 도로·보행 가능 타일 및 건물 인접 인덱스를 갱신합니다. */
  syncMap(map: TownMapData): void {
    this.currentMap = map;
    this.occupiedCells.clear();
    this.buildingByCell.clear();
    this.roadTiles = [];
    this.grassWalkTiles = [];

    for (const obj of map.objects) {
      const def = getBuildingDefinition(obj.definitionId);
      if (!def) continue;
      for (let dy = 0; dy < def.size.height; dy += 1) {
        for (let dx = 0; dx < def.size.width; dx += 1) {
          const key = `${obj.x + dx},${obj.y + dy}`;
          this.occupiedCells.add(key);
          this.buildingByCell.set(key, def.name);
        }
      }
    }

    const unlocked = getUnlockedBounds(map.width, map.height, map.expansionStage);
    for (let y = unlocked.minY; y <= unlocked.maxY; y += 1) {
      for (let x = unlocked.minX; x <= unlocked.maxX; x += 1) {
        const tileId = map.tiles[y][x];
        const key = `${x},${y}`;
        if (this.occupiedCells.has(key)) continue;
        if (isRoadOrBridgeTile(tileId)) {
          this.roadTiles.push({ x, y });
        } else if (tileId === 'grass' || tileId === 'hill') {
          this.grassWalkTiles.push({ x, y });
        }
      }
    }

    // 기존 시민이 새 건물에 갇혔다면 가까운 보행 타일로 재배치
    for (const actor of this.actors.values()) {
      if (!this.isWalkableTile(actor.tileX, actor.tileY)) {
        const spawn = this.pickSpawnTile();
        actor.tileX = spawn.x;
        actor.tileY = spawn.y;
        actor.targetTileX = spawn.x;
        actor.targetTileY = spawn.y;
        const pt = tileToWorldCenter(spawn.x, spawn.y);
        actor.x = pt.x + actor.laneOffsetX;
        actor.y = pt.y + actor.laneOffsetY;
        actor.targetX = actor.x;
        actor.targetY = actor.y;
      }
      // objectLayer가 removeChildren()으로 초기화된 경우 다시 연결
      if (!actor.root.parent) {
        this.objectLayer.addChild(actor.root);
      }
    }
  }

  /** 스토어의 시민 명부 중 isWalking=true 인 시민을 맵 액터와 동기화합니다. */
  syncCitizens(citizens: CitizenData[]): void {
    const walkingList = citizens.filter((c) => c.isWalking);
    const activeIds = new Set(walkingList.map((c) => c.id));

    // 더 이상 보행 목록에 없는 액터 제거
    for (const [id, actor] of this.actors.entries()) {
      if (!activeIds.has(id)) {
        actor.root.destroy({ children: true });
        this.actors.delete(id);
      }
    }

    // 신규 보행 시민 생성 및 기존 데이터 갱신
    for (const citizen of walkingList) {
      const existing = this.actors.get(citizen.id);
      if (existing) {
        existing.data = citizen;
        existing.sprite.tint = citizen.outfitTint ?? 0xffffff;
        if (!existing.root.parent) {
          this.objectLayer.addChild(existing.root);
        }
      } else {
        const actor = this.createActor(citizen);
        this.actors.set(citizen.id, actor);
        this.objectLayer.addChild(actor.root);
      }
    }
  }

  /** 날씨와 계절 변화에 따라 우산(비) · 목도리(겨울) 표시를 즉시 반영합니다. */
  setAtmosphere(season: SeasonType, weather: WeatherType): void {
    this.isWinter = season === 'winter';
    this.isRaining = weather === 'drizzle' || weather === 'heavy_rain';

    for (const actor of this.actors.values()) {
      actor.scarfGraphics.visible = this.isWinter;
      actor.umbrellaGraphics.visible = this.isRaining;
    }
  }

  /** 선택된 시민의 바닥 강조 링을 갱신합니다. */
  setSelectedCitizen(citizenId: string | null): void {
    this.selectedCitizenId = citizenId;
    for (const actor of this.actors.values()) {
      actor.selectRing.visible = actor.id === citizenId;
    }
  }

  /** 뷰포트 밖 시민 스프라이트를 숨겨 60fps 성능을 유지합니다. */
  applyViewportCulling(bounds: ViewportWorldBounds): void {
    this.lastViewport = bounds;
    const pad = 140;
    const minX = bounds.minX - pad;
    const maxX = bounds.maxX + pad;
    const minY = bounds.minY - pad;
    const maxY = bounds.maxY + pad;

    for (const actor of this.actors.values()) {
      actor.root.visible =
        actor.x >= minX &&
        actor.x <= maxX &&
        actor.y >= minY &&
        actor.y <= maxY;
    }
  }

  /** 특정 시민의 현재 월드 발끝 좌표를 반환합니다 (플로팅 텍스트 기준점용). */
  getCitizenWorldPosition(citizenId: string): WorldPoint | null {
    const actor = this.actors.get(citizenId);
    if (!actor) return null;
    return { x: actor.x, y: actor.y };
  }

  /** 월드 좌표 클릭 시 시민을 히트테스트합니다 (화면 앞쪽 시민 우선). */
  hitTestCitizen(worldPoint: WorldPoint): string | null {
    let pickedId: string | null = null;
    let bestY = -Infinity;

    for (const actor of this.actors.values()) {
      const dx = Math.abs(worldPoint.x - actor.x);
      const dy = actor.y - worldPoint.y;
      if (dx <= 22 && dy >= -6 && dy <= 58 && actor.y > bestY) {
        bestY = actor.y;
        pickedId = actor.id;
      }
    }

    return pickedId;
  }

  /** 매 프레임 보행 AI, 통통 튀는 모션, Y-소팅, 자율 상호작용을 갱신합니다. */
  tick(deltaSeconds: number): void {
    const dt = Math.min(deltaSeconds, 0.1);
    this.animTime += dt;

    if (this.globalEventCooldown > 0) {
      this.globalEventCooldown -= dt;
    }

    for (const actor of this.actors.values()) {
      if (actor.eventCooldown > 0) {
        actor.eventCooldown -= dt;
      }

      if (actor.flashTimer > 0) {
        actor.flashTimer -= dt;
        const p = Math.max(0, actor.flashTimer / 0.32);
        actor.flashGraphics.visible = p > 0;
        actor.flashGraphics.alpha = p;
        actor.flashGraphics.scale.set(0.6 + (1 - p) * 1.1);
      } else {
        actor.flashGraphics.visible = false;
      }

      if (actor.state === 'walking') {
        this.updateWalkingActor(actor, dt);
      } else {
        this.updatePausedActor(actor, dt);
      }

      // 발끝 월드 좌표 반영 및 Y-소팅 깊이 갱신
      actor.root.x = actor.x;
      actor.root.y = actor.y;
      actor.root.zIndex = actor.y + 0.2;

      if (this.lastViewport) {
        const pad = 140;
        actor.root.visible =
          actor.x >= this.lastViewport.minX - pad &&
          actor.x <= this.lastViewport.maxX + pad &&
          actor.y >= this.lastViewport.minY - pad &&
          actor.y <= this.lastViewport.maxY + pad;
      }

      // 말풍선 미세 부유
      if (actor.bubbleContainer.visible) {
        actor.bubbleContainer.y =
          -66 + Math.sin(this.animTime * 4.5 + actor.walkPhase) * 2.5;
      }
    }

    // 주기적으로 근접한 두 시민 간 자율 상호작용 체크
    this.interactionScanTimer += dt;
    if (this.interactionScanTimer >= 0.45) {
      this.interactionScanTimer = 0;
      this.tryTriggerAutonomousEvent();
    }

    this.objectLayer.sortChildren();
  }

  private updateWalkingActor(actor: CitizenActor, dt: number): void {
    const dx = actor.targetX - actor.x;
    const dy = actor.targetY - actor.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= actor.speed * dt + 1.5) {
      actor.x = actor.targetX;
      actor.y = actor.targetY;
      actor.prevTileX = actor.tileX;
      actor.prevTileY = actor.tileY;
      actor.tileX = actor.targetTileX;
      actor.tileY = actor.targetTileY;

      // 인접 건물 구경 체크 (18% 확률)
      const nearbyBuilding = this.findAdjacentBuildingName(
        actor.tileX,
        actor.tileY,
      );
      if (nearbyBuilding && Math.random() < 0.18) {
        actor.state = 'sightseeing';
        actor.stateTimer = 1.9 + Math.random() * 1.3;
        const icon = nearbyBuilding.includes('빵')
          ? '🥐'
          : nearbyBuilding.includes('카페')
            ? '☕'
            : '✨';
        this.showBubble(actor, icon);
        this.callbacks.onSightseeing?.(actor.id, nearbyBuilding);
        return;
      }

      this.chooseNextTile(actor);
    } else {
      const step = actor.speed * dt;
      actor.x += (dx / dist) * step;
      actor.y += (dy / dist) * step;

      if (Math.abs(dx) > 0.5) {
        actor.facingLeft = dx < 0;
        actor.sprite.scale.x = actor.facingLeft
          ? -actor.baseScale
          : actor.baseScale;
      }
    }

    // 통통 튀는 걷기 애니메이션 (상하 바운스 + 귀여운 좌우 기울임)
    actor.walkPhase += dt * 10.5;
    const bounce = Math.abs(Math.sin(actor.walkPhase)) * 5.2;
    actor.bodyHolder.y = -bounce;
    actor.bodyHolder.rotation = Math.sin(actor.walkPhase) * 0.055;
  }

  private updatePausedActor(actor: CitizenActor, dt: number): void {
    actor.stateTimer -= dt;
    // 멈춰 있을 때 부드러운 숨쉬기
    const breathe = Math.sin(this.animTime * 3.4 + actor.walkPhase) * 1.2;
    actor.bodyHolder.y = -Math.max(0, breathe);
    actor.bodyHolder.rotation = 0;

    if (actor.stateTimer <= 0) {
      actor.state = 'walking';
      actor.bubbleContainer.visible = false;
      this.chooseNextTile(actor);
    }
  }

  private tryTriggerAutonomousEvent(): void {
    if (this.globalEventCooldown > 0) return;

    const candidates = [...this.actors.values()].filter(
      (a) => a.state === 'walking' && a.eventCooldown <= 0,
    );
    if (candidates.length < 2) return;

    for (let i = 0; i < candidates.length; i += 1) {
      const a = candidates[i];
      for (let j = i + 1; j < candidates.length; j += 1) {
        const b = candidates[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist <= EVENT_PROXIMITY_PX && Math.random() < 0.45) {
          const kind =
            ALL_AUTONOMOUS_EVENT_KINDS[
              Math.floor(Math.random() * ALL_AUTONOMOUS_EVENT_KINDS.length)
            ];
          this.startAutonomousEvent(kind, a, b);
          return;
        }
      }
    }
  }

  private startAutonomousEvent(
    kind: CitizenEventKind,
    a: CitizenActor,
    b: CitizenActor,
  ): void {
    const meta = AUTONOMOUS_EVENT_META[kind];
    const duration = 2.8;

    a.state = 'interacting';
    b.state = 'interacting';
    a.stateTimer = duration;
    b.stateTimer = duration;
    a.eventCooldown = INDIVIDUAL_EVENT_COOLDOWN_SEC;
    b.eventCooldown = INDIVIDUAL_EVENT_COOLDOWN_SEC;
    this.globalEventCooldown = GLOBAL_EVENT_INTERVAL_SEC;

    // 서로 마주 보도록 좌우 방향 정렬
    a.facingLeft = b.x < a.x;
    a.sprite.scale.x = a.facingLeft ? -a.baseScale : a.baseScale;
    b.facingLeft = a.x < b.x;
    b.sprite.scale.x = b.facingLeft ? -b.baseScale : b.baseScale;

    this.showBubble(a, meta.bubbleA);
    this.showBubble(b, meta.bubbleB);

    if (meta.hasFlash) {
      a.flashTimer = 0.32;
      a.flashGraphics.visible = true;
    }

    this.callbacks.onAutonomousEvent?.(kind, a.id, b.id);
  }

  private showBubble(actor: CitizenActor, emoji: string): void {
    actor.bubbleText.text = emoji;
    actor.bubbleContainer.visible = true;
  }

  private chooseNextTile(actor: CitizenActor): void {
    const dirs: ReadonlyArray<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    const options: Array<{ x: number; y: number; weight: number }> = [];

    for (const [dx, dy] of dirs) {
      const nx = actor.tileX + dx;
      const ny = actor.tileY + dy;
      if (!this.isWalkableTile(nx, ny)) continue;

      const tileId = this.currentMap?.tiles[ny][nx];
      const isRoad = tileId ? isRoadOrBridgeTile(tileId) : false;
      const isBacktrack = nx === actor.prevTileX && ny === actor.prevTileY;

      let weight = isRoad ? 12 : 1.2;
      if (isBacktrack) {
        weight *= 0.28;
      }

      options.push({ x: nx, y: ny, weight });
    }

    if (options.length === 0) {
      actor.targetTileX = actor.tileX;
      actor.targetTileY = actor.tileY;
      return;
    }

    const totalWeight = options.reduce((sum, o) => sum + o.weight, 0);
    let pick = Math.random() * totalWeight;
    let chosen = options[0];
    for (const opt of options) {
      pick -= opt.weight;
      if (pick <= 0) {
        chosen = opt;
        break;
      }
    }

    actor.targetTileX = chosen.x;
    actor.targetTileY = chosen.y;
    const center = tileToWorldCenter(chosen.x, chosen.y);
    actor.targetX = center.x + actor.laneOffsetX;
    actor.targetY = center.y + actor.laneOffsetY;
  }

  private isWalkableTile(x: number, y: number): boolean {
    if (!this.currentMap) return false;
    const u = getUnlockedBounds(
      this.currentMap.width,
      this.currentMap.height,
      this.currentMap.expansionStage,
    );
    if (x < u.minX || y < u.minY || x > u.maxX || y > u.maxY) {
      return false;
    }
    const tileId = this.currentMap.tiles[y][x];
    if (tileId === 'water') return false;
    return !this.occupiedCells.has(`${x},${y}`);
  }

  private findAdjacentBuildingName(x: number, y: number): string | null {
    const dirs: ReadonlyArray<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of dirs) {
      const name = this.buildingByCell.get(`${x + dx},${y + dy}`);
      if (name && !name.includes('참나무')) {
        return name;
      }
    }
    return null;
  }

  private pickSpawnTile(): GridCoord {
    if (this.roadTiles.length > 0) {
      return this.roadTiles[Math.floor(Math.random() * this.roadTiles.length)];
    }
    if (this.grassWalkTiles.length > 0) {
      return this.grassWalkTiles[
        Math.floor(Math.random() * this.grassWalkTiles.length)
      ];
    }
    const u = this.currentMap
      ? getUnlockedBounds(
          this.currentMap.width,
          this.currentMap.height,
          this.currentMap.expansionStage,
        )
      : { minX: 42, maxX: 57, minY: 42, maxY: 57, size: 16 };
    return {
      x: Math.floor((u.minX + u.maxX) / 2),
      y: Math.floor((u.minY + u.maxY) / 2),
    };
  }

  private createActor(citizen: CitizenData): CitizenActor {
    const root = new Container();
    root.label = `Citizen-${citizen.id}`;

    // 1) 바닥 그림자
    const shadow = new Graphics();
    shadow.ellipse(0, 0, 12, 5.5);
    shadow.fill({ color: 0x3b2c1e, alpha: 0.22 });

    // 2) 선택 강조 링
    const selectRing = new Graphics();
    selectRing.ellipse(0, 0, 18, 9);
    selectRing.stroke({ color: 0xf4a236, width: 2.5, alpha: 0.95 });
    selectRing.fill({ color: 0xffe082, alpha: 0.22 });
    selectRing.visible = citizen.id === this.selectedCitizenId;

    // 3) 바디 홀더 (걷기 바운스 & 기울기)
    const bodyHolder = new Container();

    const asset = this.assetManager.getCitizenEntry(citizen.spriteVariant);
    const sprite = new Sprite(asset.texture);
    sprite.anchor.set(0.5, 1.0);
    const baseScale =
      asset.texture.height > 0
        ? CITIZEN_LOGICAL_HEIGHT / asset.texture.height
        : 0.4;
    sprite.scale.set(baseScale);
    sprite.tint = citizen.outfitTint ?? 0xffffff;

    // 4) 겨울 목도리 파츠
    const scarfGraphics = this.createScarfGraphic(citizen.scarfColor);
    scarfGraphics.visible = this.isWinter;

    // 5) 비 올 때 파스텔 컬러 우산 파츠
    const umbrellaGraphics = this.createUmbrellaGraphic(citizen.umbrellaColor);
    umbrellaGraphics.visible = this.isRaining;

    bodyHolder.addChild(sprite, scarfGraphics, umbrellaGraphics);

    // 6) 머리 위 자율 이벤트/구경 말풍선
    const bubbleContainer = new Container();
    bubbleContainer.y = -66;
    bubbleContainer.visible = false;

    const bubbleBg = new Graphics();
    bubbleBg.roundRect(-16, -15, 32, 26, 12);
    bubbleBg.fill({ color: 0xfffaf0, alpha: 0.96 });
    bubbleBg.stroke({ color: 0xd9b88c, width: 1.8 });
    bubbleBg.poly([-4, 10, 4, 10, 0, 16]);
    bubbleBg.fill({ color: 0xfffaf0, alpha: 0.96 });

    const bubbleText = new Text({
      text: '👋',
      style: new TextStyle({
        fontSize: 15,
        fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", sans-serif',
      }),
      resolution: 2,
    });
    bubbleText.anchor.set(0.5, 0.5);
    bubbleText.y = -2;
    bubbleContainer.addChild(bubbleBg, bubbleText);

    // 7) 함께 사진 찍기 카메라 플래시 효과
    const flashGraphics = new Graphics();
    flashGraphics.star(0, 0, 6, 20, 6);
    flashGraphics.fill({ color: 0xfffbe6, alpha: 0.95 });
    flashGraphics.circle(0, 0, 10);
    flashGraphics.fill({ color: 0xffffff, alpha: 0.9 });
    flashGraphics.y = -38;
    flashGraphics.visible = false;

    root.addChild(
      shadow,
      selectRing,
      bodyHolder,
      bubbleContainer,
      flashGraphics,
    );

    const spawn = this.pickSpawnTile();
    const center = tileToWorldCenter(spawn.x, spawn.y);
    const laneOffsetX = (Math.random() - 0.5) * 20;
    const laneOffsetY = (Math.random() - 0.5) * 10;

    const actor: CitizenActor = {
      id: citizen.id,
      data: citizen,
      root,
      selectRing,
      bodyHolder,
      sprite,
      baseScale,
      scarfGraphics,
      umbrellaGraphics,
      bubbleContainer,
      bubbleBg,
      bubbleText,
      flashGraphics,
      state: 'walking',
      tileX: spawn.x,
      tileY: spawn.y,
      prevTileX: spawn.x,
      prevTileY: spawn.y,
      targetTileX: spawn.x,
      targetTileY: spawn.y,
      laneOffsetX,
      laneOffsetY,
      x: center.x + laneOffsetX,
      y: center.y + laneOffsetY,
      targetX: center.x + laneOffsetX,
      targetY: center.y + laneOffsetY,
      speed: 32 + Math.random() * 14,
      facingLeft: false,
      walkPhase: Math.random() * Math.PI * 2,
      stateTimer: 0,
      eventCooldown: 4 + Math.random() * 8,
      flashTimer: 0,
    };

    root.x = actor.x;
    root.y = actor.y;
    root.zIndex = actor.y + 0.2;
    this.chooseNextTile(actor);
    return actor;
  }

  /** 겨울 계절에 목에 둘러지는 귀여운 니트 목도리 */
  private createScarfGraphic(color: number): Graphics {
    const g = new Graphics();
    // 목 감싸는 부분
    g.roundRect(-9.5, -24.5, 19, 6.2, 3.2);
    g.fill({ color });
    g.stroke({ color: 0x5c4030, width: 1.3 });
    // 앞으로 내려온 목도리 자락
    g.roundRect(2.5, -21, 5.2, 10.5, 2.4);
    g.fill({ color });
    g.stroke({ color: 0x5c4030, width: 1.2 });
    return g;
  }

  /** 비 오는 날 머리 위에 펼쳐지는 파스텔 컬러 우산 */
  private createUmbrellaGraphic(color: number): Graphics {
    const g = new Graphics();
    // 우산 손잡이 대
    g.moveTo(7, -26);
    g.lineTo(5, -56);
    g.stroke({ color: 0x6e4e37, width: 2.2, cap: 'round' });

    // 반원 돔 캐노피
    g.moveTo(-20, -49);
    g.quadraticCurveTo(2, -72, 24, -49);
    g.quadraticCurveTo(13, -53, 2, -49);
    g.quadraticCurveTo(-9, -53, -20, -49);
    g.closePath();
    g.fill({ color });
    g.stroke({ color: 0x5c4030, width: 1.8 });

    // 우산 위 은은한 광택
    g.ellipse(-3, -58, 7, 2.6);
    g.fill({ color: 0xffffff, alpha: 0.35 });

    // 꼭지
    g.circle(2, -62, 2.2);
    g.fill({ color: 0x6e4e37 });
    return g;
  }

  destroy(): void {
    for (const actor of this.actors.values()) {
      actor.root.destroy({ children: true });
    }
    this.actors.clear();
  }
}
