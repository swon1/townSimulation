import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { getBuildingDefinition } from '../data/registry';
import { getUnlockedBounds } from '../game/worldGen';
import type {
  BuildingFxEvent,
  SeasonType,
  TimeOfDayMode,
  TownMapData,
  ViewportWorldBounds,
  WeatherType,
} from '../types/world';
import {
  getFootprintMetrics,
  getMapWorldBounds,
  tileToWorldCenter,
} from './IsometricMath';

/**
 * PixiJS 분위기 · 조명 · 날씨 · 계절 · 크리스마스 · 버스트 파티클 레이어 (AtmosphereLayer)
 *
 * - worldOverlayContainer : 월드 공간에 배치 (구름 그림자, 크리스마스 눈·전구, 밤 글로우, 건설/업그레이드 파티클)
 * - screenOverlayContainer: 뷰포트 공간에 배치 (시간대 틴트, 안개 띠, 8종 날씨 파티클)
 */

interface GlowEntry {
  sprite: Sprite;
  baseScale: number;
  phase: number;
}

interface ChristmasLightDot {
  dot: Graphics;
  phase: number;
}

interface BurstParticle {
  graphic: Graphics;
  vx: number;
  vy: number;
  gravity: number;
  elapsed: number;
  duration: number;
  startScale: number;
}

interface WeatherParticle {
  graphic: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  spin: number;
}

interface CloudShadowItem {
  sprite: Sprite;
  speed: number;
  minX: number;
  maxX: number;
}

interface FogBandItem {
  sprite: Sprite;
  speed: number;
  baseYRatio: number;
}

interface LightingTarget {
  tintColor: number;
  tintAlpha: number;
  glowStrength: number;
  skyColor: number;
}

const SEASON_SKY_DAY: Record<SeasonType, number> = {
  spring: 0xdff0ec,
  summer: 0xd4ebf5,
  autumn: 0xece3d5,
  winter: 0xdcebf4,
};

const SEASON_GROUND_TINT: Record<SeasonType, number> = {
  spring: 0xf7fff4,
  summer: 0xffffff,
  autumn: 0xffe9cf,
  winter: 0xeaf4ff,
};

const AUTO_CYCLE_DURATION_SEC = 75;

export class AtmosphereLayer {
  readonly worldOverlayContainer: Container;
  readonly screenOverlayContainer: Container;

  // 월드 공간 서브 레이어
  private readonly cloudShadowLayer: Container;
  private readonly christmasLayer: Container;
  private readonly burstLayer: Container;
  private readonly nightGlowLayer: Container;

  // 스크린 공간 서브 레이어
  private readonly lightingRect: Graphics;
  private readonly fogLayer: Container;
  private readonly weatherLayer: Container;

  // 캐시 텍스처
  private readonly glowTexture: Texture;
  private readonly cloudTexture: Texture;
  private readonly fogTexture: Texture;

  // 동적 항목
  private readonly glows: GlowEntry[] = [];
  private readonly christmasDots: ChristmasLightDot[] = [];
  private readonly bursts: BurstParticle[] = [];
  private readonly weatherParticles: WeatherParticle[] = [];
  private readonly cloudShadows: CloudShadowItem[] = [];
  private readonly fogBands: FogBandItem[] = [];

  private currentMap: TownMapData | null = null;
  private lastViewport: ViewportWorldBounds | null = null;
  private timeMode: TimeOfDayMode = 'day';
  private season: SeasonType = 'winter';
  private weather: WeatherType = 'snow';
  private christmasDecor = true;

  private viewWidth = 1280;
  private viewHeight = 720;
  private animTime = 0;
  private autoClock = 0;

  // 현재 보간된 조명 상태
  private currentTintAlpha = 0;
  private currentGlowStrength = 0;
  private currentSkyColor = SEASON_SKY_DAY.winter;
  private onSkyColorChange?: (hexColor: number) => void;

  constructor(onSkyColorChange?: (hexColor: number) => void) {
    this.onSkyColorChange = onSkyColorChange;

    this.glowTexture = this.createRadialSoftTexture(128, 'rgba(255, 224, 130, 0.95)', 'rgba(255, 190, 80, 0)');
    this.cloudTexture = this.createRadialSoftTexture(160, 'rgba(42, 62, 86, 0.22)', 'rgba(42, 62, 86, 0)');
    this.fogTexture = this.createRadialSoftTexture(220, 'rgba(244, 249, 255, 0.42)', 'rgba(244, 249, 255, 0)');

    this.worldOverlayContainer = new Container();
    this.worldOverlayContainer.label = 'AtmosphereWorldOverlay';

    this.cloudShadowLayer = new Container();
    this.christmasLayer = new Container();
    this.burstLayer = new Container();
    this.nightGlowLayer = new Container();
    this.nightGlowLayer.blendMode = 'add';

    this.worldOverlayContainer.addChild(
      this.cloudShadowLayer,
      this.christmasLayer,
      this.burstLayer,
      this.nightGlowLayer,
    );

    this.screenOverlayContainer = new Container();
    this.screenOverlayContainer.label = 'AtmosphereScreenOverlay';

    this.lightingRect = new Graphics();
    this.fogLayer = new Container();
    this.weatherLayer = new Container();

    this.screenOverlayContainer.addChild(
      this.lightingRect,
      this.fogLayer,
      this.weatherLayer,
    );

    this.rebuildFogBands();
  }

  /** 계절에 맞는 지형 레이어 틴트 색상을 반환합니다. */
  getSeasonGroundTint(): number {
    return SEASON_GROUND_TINT[this.season];
  }

  /** 뷰포트 크기가 변경될 때 스크린 레이어를 갱신합니다. */
  setViewportSize(width: number, height: number): void {
    this.viewWidth = Math.max(1, width);
    this.viewHeight = Math.max(1, height);
    this.rebuildWeatherParticles();
    this.rebuildFogBands();
  }

  /** 시간대·계절·날씨·크리스마스 설정을 반영합니다. */
  setConfig(config: {
    timeMode: TimeOfDayMode;
    season: SeasonType;
    weather: WeatherType;
    christmasDecor: boolean;
  }): void {
    const weatherOrSeasonChanged =
      this.weather !== config.weather || this.season !== config.season;
    const christmasChanged = this.christmasDecor !== config.christmasDecor;

    this.timeMode = config.timeMode;
    this.season = config.season;
    this.weather = config.weather;
    this.christmasDecor = config.christmasDecor;

    if (weatherOrSeasonChanged) {
      this.rebuildWeatherParticles();
      this.rebuildCloudShadows();
    }

    if (christmasChanged || weatherOrSeasonChanged) {
      this.rebuildWorldDecorations();
    }
  }

  /** 맵 구조가 변경되었을 때 밤 글로우·크리스마스 장식·구름 그림자를 재구성합니다. */
  syncMap(map: TownMapData): void {
    this.currentMap = map;
    this.rebuildWorldDecorations();
    this.rebuildCloudShadows();
    if (this.lastViewport) {
      this.applyViewportCulling(this.lastViewport);
    }
  }

  /** 뷰포트 밖 밤 글로우와 크리스마스 전구를 컬링합니다. */
  applyViewportCulling(bounds: ViewportWorldBounds): void {
    this.lastViewport = bounds;
    const pad = 220;
    const minX = bounds.minX - pad;
    const maxX = bounds.maxX + pad;
    const minY = bounds.minY - pad;
    const maxY = bounds.maxY + pad;

    for (const entry of this.glows) {
      entry.sprite.visible =
        entry.sprite.x >= minX &&
        entry.sprite.x <= maxX &&
        entry.sprite.y >= minY &&
        entry.sprite.y <= maxY;
    }

    for (const item of this.christmasDots) {
      item.dot.visible =
        item.dot.x >= minX &&
        item.dot.x <= maxX &&
        item.dot.y >= minY &&
        item.dot.y <= maxY;
    }
  }

  /** 건설 먼지 · 업그레이드 반짝임 · 철거 먼지 파티클 버스트를 생성합니다. */
  spawnBuildingBurst(event: BuildingFxEvent): void {
    const count = event.kind === 'upgrade' ? 16 : 12;

    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed =
        event.kind === 'upgrade'
          ? 42 + Math.random() * 68
          : 34 + Math.random() * 52;

      const g = new Graphics();
      if (event.kind === 'upgrade') {
        const starColor = i % 2 === 0 ? 0xffe07d : 0xa5f3fc;
        g.star(0, 0, 4, 6.5, 2.8);
        g.fill({ color: starColor, alpha: 0.95 });
      } else {
        const puffColor = event.kind === 'demolish' ? 0xd9c5b2 : 0xfff8eb;
        g.circle(0, 0, 5 + Math.random() * 5);
        g.fill({ color: puffColor, alpha: 0.85 });
      }

      g.x = event.worldX + (Math.random() - 0.5) * 24;
      g.y =
        event.kind === 'upgrade'
          ? event.worldY - 38 + (Math.random() - 0.5) * 26
          : event.worldY + (Math.random() - 0.5) * 10;

      this.burstLayer.addChild(g);
      this.bursts.push({
        graphic: g,
        vx: Math.cos(angle) * speed,
        vy:
          event.kind === 'upgrade'
            ? Math.sin(angle) * speed - 48
            : Math.sin(angle) * speed * 0.45 - 24,
        gravity: event.kind === 'upgrade' ? 40 : 65,
        elapsed: 0,
        duration: event.kind === 'upgrade' ? 0.72 : 0.56,
        startScale: 0.75 + Math.random() * 0.45,
      });
    }
  }

  /** 매 프레임 조명 전환, 밤 글로우 일렁임, 크리스마스 전구, 날씨, 버스트 파티클을 갱신합니다. */
  tick(deltaSeconds: number): void {
    const dt = Math.min(deltaSeconds, 0.1);
    this.animTime += dt;

    if (this.timeMode === 'auto') {
      this.autoClock = (this.autoClock + dt) % AUTO_CYCLE_DURATION_SEC;
    }

    this.updateLighting(dt);
    this.updateNightGlows();
    this.updateChristmasLights();
    this.updateCloudShadows(dt);
    this.updateFogBands(dt);
    this.updateWeatherParticles(dt);
    this.updateBurstParticles(dt);
  }

  private getTargetLighting(): LightingTarget {
    const baseDaySky = SEASON_SKY_DAY[this.season];
    const extraOvercast =
      this.weather === 'heavy_rain'
        ? 0.11
        : this.weather === 'drizzle' || this.weather === 'fog'
          ? 0.05
          : 0;

    if (this.timeMode === 'day') {
      return {
        tintColor: extraOvercast > 0 ? 0x627c96 : 0xffffff,
        tintAlpha: extraOvercast,
        glowStrength: 0,
        skyColor: this.weather === 'heavy_rain' ? 0xa5bac9 : baseDaySky,
      };
    }

    if (this.timeMode === 'sunset') {
      return {
        tintColor: 0xff8f4d,
        tintAlpha: 0.22 + extraOvercast * 0.4,
        glowStrength: 0.46,
        skyColor: 0xf1c7ae,
      };
    }

    if (this.timeMode === 'night') {
      return {
        tintColor: 0x152247,
        tintAlpha: 0.45,
        glowStrength: 1.0,
        skyColor: 0x1c2b4a,
      };
    }

    // 자동 흐름: 낮(0~0.42) → 노을(0.42~0.62) → 밤(0.62~0.88) → 새벽/낮(0.88~1.0)
    const p = this.autoClock / AUTO_CYCLE_DURATION_SEC;
    if (p < 0.38) {
      return {
        tintColor: 0xffffff,
        tintAlpha: extraOvercast,
        glowStrength: 0,
        skyColor: baseDaySky,
      };
    }
    if (p < 0.58) {
      const t = (p - 0.38) / 0.2;
      return {
        tintColor: 0xff8f4d,
        tintAlpha: t * 0.22,
        glowStrength: t * 0.48,
        skyColor: this.lerpColor(baseDaySky, 0xf1c7ae, t),
      };
    }
    if (p < 0.84) {
      const t = Math.min(1, (p - 0.58) / 0.14);
      return {
        tintColor: this.lerpColor(0xff8f4d, 0x152247, t),
        tintAlpha: 0.22 + t * 0.23,
        glowStrength: 0.48 + t * 0.52,
        skyColor: this.lerpColor(0xf1c7ae, 0x1c2b4a, t),
      };
    }
    const t = (p - 0.84) / 0.16;
    return {
      tintColor: 0x152247,
      tintAlpha: 0.45 * (1 - t) + extraOvercast * t,
      glowStrength: 1 - t,
      skyColor: this.lerpColor(0x1c2b4a, baseDaySky, t),
    };
  }

  private updateLighting(dt: number): void {
    const target = this.getTargetLighting();
    const smooth = Math.min(1, dt * 3.5);

    this.currentTintAlpha += (target.tintAlpha - this.currentTintAlpha) * smooth;
    this.currentGlowStrength +=
      (target.glowStrength - this.currentGlowStrength) * smooth;

    const nextSky = this.lerpColor(this.currentSkyColor, target.skyColor, smooth);
    if (nextSky !== this.currentSkyColor) {
      this.currentSkyColor = nextSky;
      this.onSkyColorChange?.(nextSky);
    }

    this.lightingRect.clear();
    if (this.currentTintAlpha > 0.004) {
      this.lightingRect.rect(0, 0, this.viewWidth, this.viewHeight);
      this.lightingRect.fill({
        color: target.tintColor,
        alpha: this.currentTintAlpha,
      });
    }
  }

  private updateNightGlows(): void {
    const visible = this.currentGlowStrength > 0.02;
    this.nightGlowLayer.visible = visible;
    if (!visible) return;

    for (const entry of this.glows) {
      const flicker = 0.92 + Math.sin(this.animTime * 2.6 + entry.phase) * 0.08;
      entry.sprite.alpha = this.currentGlowStrength * 0.72 * flicker;
      const scalePulse = entry.baseScale * (0.97 + Math.sin(this.animTime * 1.9 + entry.phase) * 0.03);
      entry.sprite.scale.set(scalePulse);
    }
  }

  private updateChristmasLights(): void {
    this.christmasLayer.visible = this.christmasDecor;
    if (!this.christmasDecor) return;

    for (const item of this.christmasDots) {
      const twinkle = 0.45 + 0.55 * Math.sin(this.animTime * 3.6 + item.phase);
      item.dot.alpha = twinkle;
    }
  }

  private rebuildWorldDecorations(): void {
    this.nightGlowLayer.removeChildren();
    this.glows.length = 0;

    this.christmasLayer.removeChildren();
    this.christmasDots.length = 0;

    if (!this.currentMap) return;

    const festiveColors = [0xff6b6b, 0xffe066, 0x69db7c, 0x74c0fc];

    for (const obj of this.currentMap.objects) {
      const def = getBuildingDefinition(obj.definitionId);
      if (!def) continue;

      const metrics = getFootprintMetrics(obj.x, obj.y, def.size);
      const isLarge = def.size.width >= 2;
      const roofY =
        metrics.anchorY - (isLarge ? Math.max(122, def.placeholder.heightPx * 0.8) : Math.max(76, def.placeholder.heightPx * 0.78));

      // 1) 주택·상점 밤/노을 창문 글로우 배치
      if (def.category === 'residential' || def.category === 'commercial') {
        const glowSprite = new Sprite(this.glowTexture);
        glowSprite.anchor.set(0.5, 0.5);
        glowSprite.x = metrics.anchorX;
        glowSprite.y = metrics.anchorY - (isLarge ? 68 : 42);
        const baseScale = isLarge ? 1.85 : 1.25;
        glowSprite.scale.set(baseScale);
        this.nightGlowLayer.addChild(glowSprite);
        this.glows.push({
          sprite: glowSprite,
          baseScale,
          phase: obj.x * 1.3 + obj.y * 0.9,
        });
      }

      // 2) 크리스마스 장식 (지붕 눈 얹힘 + 반짝 전구 포인트)
      if (this.christmasDecor) {
        if (def.category === 'residential' || def.category === 'commercial') {
          // 지붕 위 포근한 눈 얹힘 하이라이트
          const snowCap = new Graphics();
          const capW = isLarge ? 86 : 46;
          snowCap.roundRect(metrics.anchorX - capW / 2, roofY - 12, capW, 8, 4);
          snowCap.fill({ color: 0xffffff, alpha: 0.78 });
          this.christmasLayer.addChild(snowCap);

          // 처마/지붕 라인 반짝 전구 포인트
          const lightCount = isLarge ? 6 : 4;
          for (let i = 0; i < lightCount; i += 1) {
            const t = i / (lightCount - 1);
            const lx = metrics.anchorX - capW * 0.48 + t * capW * 0.96;
            const ly = roofY - 3 + Math.sin(t * Math.PI) * 5;
            const dot = new Graphics();
            const color = festiveColors[(i + obj.x + obj.y) % festiveColors.length];
            dot.circle(0, 0, 3.2);
            dot.fill({ color });
            dot.circle(0, 0, 6);
            dot.fill({ color, alpha: 0.28 });
            dot.x = lx;
            dot.y = ly;
            this.christmasLayer.addChild(dot);
            this.christmasDots.push({
              dot,
              phase: i * 1.15 + obj.x * 0.7 + obj.y * 0.5,
            });
          }
        } else if (def.category === 'nature') {
          // 참나무에 아기자기한 작은 전구 포인트 3개
          const offsets: ReadonlyArray<[number, number]> = [
            [-14, -56],
            [12, -46],
            [0, -70],
          ];
          offsets.forEach(([ox, oy], idx) => {
            const dot = new Graphics();
            const color = festiveColors[(idx + obj.x) % festiveColors.length];
            dot.circle(0, 0, 2.8);
            dot.fill({ color });
            dot.x = metrics.anchorX + ox;
            dot.y = metrics.anchorY + oy;
            this.christmasLayer.addChild(dot);
            this.christmasDots.push({
              dot,
              phase: idx * 1.6 + obj.y,
            });
          });
        }
      }
    }

    // 해금 구역 내 도로·다리 주요 교차점에 은은한 가로등 글로우 추가
    const unlocked = getUnlockedBounds(
      this.currentMap.width,
      this.currentMap.height,
      this.currentMap.expansionStage,
    );
    for (let y = unlocked.minY; y <= unlocked.maxY; y += 3) {
      for (let x = unlocked.minX; x <= unlocked.maxX; x += 3) {
        const t = this.currentMap.tiles[y][x];
        if (t !== 'road' && t !== 'bridge') continue;
        const pt = tileToWorldCenter(x, y);
        const lamp = new Sprite(this.glowTexture);
        lamp.anchor.set(0.5, 0.5);
        lamp.x = pt.x;
        lamp.y = pt.y - 6;
        lamp.scale.set(0.95);
        this.nightGlowLayer.addChild(lamp);
        this.glows.push({
          sprite: lamp,
          baseScale: 0.95,
          phase: x * 0.8 + y * 1.1,
        });
      }
    }
  }

  private rebuildCloudShadows(): void {
    this.cloudShadowLayer.removeChildren();
    this.cloudShadows.length = 0;

    if (!this.currentMap) return;
    if (this.weather !== 'clouds' && this.weather !== 'breeze') {
      return;
    }

    const bounds = getMapWorldBounds(this.currentMap.width, this.currentMap.height);
    const count = this.weather === 'clouds' ? 7 : 3;

    for (let i = 0; i < count; i += 1) {
      const sprite = new Sprite(this.cloudTexture);
      sprite.anchor.set(0.5, 0.5);
      sprite.scale.set(2.4 + (i % 3) * 0.9, 1.3 + (i % 2) * 0.45);
      sprite.alpha = this.weather === 'clouds' ? 0.55 : 0.25;
      sprite.x =
        bounds.minX - 240 + ((bounds.width + 480) * i) / count + Math.random() * 90;
      sprite.y = bounds.minY + 110 + ((bounds.height - 200) * ((i * 37) % 100)) / 100;

      this.cloudShadowLayer.addChild(sprite);
      this.cloudShadows.push({
        sprite,
        speed: 18 + (i % 3) * 9,
        minX: bounds.minX - 300,
        maxX: bounds.maxX + 300,
      });
    }
  }

  private updateCloudShadows(dt: number): void {
    for (const item of this.cloudShadows) {
      item.sprite.x += item.speed * dt;
      if (item.sprite.x > item.maxX) {
        item.sprite.x = item.minX;
      }
    }
  }

  private rebuildFogBands(): void {
    this.fogLayer.removeChildren();
    this.fogBands.length = 0;

    const bandCount = 5;
    for (let i = 0; i < bandCount; i += 1) {
      const sprite = new Sprite(this.fogTexture);
      sprite.anchor.set(0.5, 0.5);
      sprite.scale.set(3.8 + (i % 2) * 1.4, 1.4 + (i % 3) * 0.3);
      sprite.x = (this.viewWidth / bandCount) * i;
      sprite.y = this.viewHeight * (0.18 + i * 0.16);
      this.fogLayer.addChild(sprite);
      this.fogBands.push({
        sprite,
        speed: 14 + (i % 3) * 8,
        baseYRatio: 0.18 + i * 0.16,
      });
    }
  }

  private updateFogBands(dt: number): void {
    const showFog = this.weather === 'fog' || this.weather === 'heavy_snow';
    this.fogLayer.visible = showFog;
    if (!showFog) return;

    const targetAlpha = this.weather === 'fog' ? 0.72 : 0.24;
    for (const band of this.fogBands) {
      band.sprite.alpha = targetAlpha;
      band.sprite.x += band.speed * dt;
      band.sprite.y = this.viewHeight * band.baseYRatio;
      if (band.sprite.x > this.viewWidth + 320) {
        band.sprite.x = -320;
      }
    }
  }

  private rebuildWeatherParticles(): void {
    this.weatherLayer.removeChildren();
    this.weatherParticles.length = 0;

    let count = 0;
    switch (this.weather) {
      case 'breeze':
        count = 28;
        break;
      case 'drizzle':
        count = 72;
        break;
      case 'heavy_rain':
        count = 175;
        break;
      case 'snow':
        count = 68;
        break;
      case 'heavy_snow':
        count = 155;
        break;
      case 'fog':
        count = 18;
        break;
      default:
        count = 0;
        break;
    }

    for (let i = 0; i < count; i += 1) {
      const g = new Graphics();
      let vx = 0;
      let vy = 0;
      let swayAmp = 0;
      let swayFreq = 1;
      let spin = 0;

      if (this.weather === 'drizzle' || this.weather === 'heavy_rain') {
        const isHeavy = this.weather === 'heavy_rain';
        const len = isHeavy ? 20 + Math.random() * 14 : 11 + Math.random() * 8;
        g.moveTo(0, 0);
        g.lineTo(-len * 0.25, len);
        g.stroke({
          color: isHeavy ? 0xc8e4ff : 0xdbf0ff,
          width: isHeavy ? 1.8 : 1.1,
          alpha: isHeavy ? 0.65 : 0.45,
        });
        vx = isHeavy ? -130 - Math.random() * 50 : -55 - Math.random() * 25;
        vy = isHeavy ? 520 + Math.random() * 220 : 280 + Math.random() * 120;
      } else if (this.weather === 'snow' || this.weather === 'heavy_snow') {
        const isHeavy = this.weather === 'heavy_snow';
        const radius = isHeavy ? 2.4 + Math.random() * 3.8 : 1.8 + Math.random() * 2.4;
        g.circle(0, 0, radius);
        g.fill({ color: 0xffffff, alpha: isHeavy ? 0.88 : 0.78 });
        vx = isHeavy ? -38 + Math.random() * 18 : -10 + Math.random() * 16;
        vy = isHeavy ? 72 + Math.random() * 56 : 36 + Math.random() * 32;
        swayAmp = isHeavy ? 32 : 18;
        swayFreq = 1.2 + Math.random() * 1.2;
      } else if (this.weather === 'breeze') {
        const palette = this.getSeasonBreezePalette();
        const color = palette[i % palette.length];
        g.ellipse(0, 0, 5.2, 2.8);
        g.fill({ color, alpha: 0.85 });
        vx = 52 + Math.random() * 44;
        vy = 24 + Math.random() * 26;
        swayAmp = 24;
        swayFreq = 1.8 + Math.random() * 1.4;
        spin = (Math.random() - 0.5) * 3.5;
      } else if (this.weather === 'fog') {
        g.circle(0, 0, 2 + Math.random() * 2);
        g.fill({ color: 0xf4f9ff, alpha: 0.35 });
        vx = 12 + Math.random() * 14;
        vy = -4 + Math.random() * 8;
        swayAmp = 8;
        swayFreq = 0.8;
      }

      const px = Math.random() * this.viewWidth;
      const py = Math.random() * this.viewHeight;
      g.x = px;
      g.y = py;

      this.weatherLayer.addChild(g);
      this.weatherParticles.push({
        graphic: g,
        x: px,
        y: py,
        vx,
        vy,
        swayAmp,
        swayFreq,
        phase: Math.random() * Math.PI * 2,
        spin,
      });
    }
  }

  private getSeasonBreezePalette(): number[] {
    switch (this.season) {
      case 'spring':
        return [0xffb7c5, 0xffd6e0, 0xfff0f5];
      case 'summer':
        return [0x8ce08a, 0xb8f09c, 0xfff5b8];
      case 'autumn':
        return [0xe68443, 0xf2b84b, 0xd45d4c];
      case 'winter':
        return [0xffffff, 0xdaf0ff, 0xffe5ec];
    }
  }

  private updateWeatherParticles(dt: number): void {
    const pad = 30;
    for (const p of this.weatherParticles) {
      p.x += (p.vx + Math.sin(this.animTime * p.swayFreq + p.phase) * p.swayAmp) * dt;
      p.y += p.vy * dt;

      if (p.spin !== 0) {
        p.graphic.rotation += p.spin * dt;
      }

      if (p.y > this.viewHeight + pad) {
        p.y = -pad;
        p.x = Math.random() * this.viewWidth;
      } else if (p.y < -pad) {
        p.y = this.viewHeight + pad;
      }

      if (p.x > this.viewWidth + pad) {
        p.x = -pad;
      } else if (p.x < -pad) {
        p.x = this.viewWidth + pad;
      }

      p.graphic.x = p.x;
      p.graphic.y = p.y;
    }
  }

  private updateBurstParticles(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i -= 1) {
      const b = this.bursts[i];
      b.elapsed += dt;
      const progress = Math.min(1, b.elapsed / b.duration);

      b.vy += b.gravity * dt;
      b.graphic.x += b.vx * dt;
      b.graphic.y += b.vy * dt;
      b.graphic.alpha = Math.max(0, 1 - progress);
      b.graphic.scale.set(b.startScale * (1 + progress * 0.4));

      if (progress >= 1) {
        b.graphic.destroy();
        this.bursts.splice(i, 1);
      }
    }
  }

  private createRadialSoftTexture(
    size: number,
    innerColor: string,
    outerColor: string,
  ): Texture {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Texture.EMPTY;

    const r = size / 2;
    const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(0.55, innerColor.replace(/[\d.]+\)$/, '0.32)'));
    grad.addColorStop(1, outerColor);

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const texture = Texture.from(canvas);
    texture.source.scaleMode = 'linear';
    return texture;
  }

  private lerpColor(a: number, b: number, t: number): number {
    const clamped = Math.max(0, Math.min(1, t));
    const ar = (a >> 16) & 255;
    const ag = (a >> 8) & 255;
    const ab = a & 255;
    const br = (b >> 16) & 255;
    const bg = (b >> 8) & 255;
    const bb = b & 255;
    const r = Math.round(ar + (br - ar) * clamped);
    const g = Math.round(ag + (bg - ag) * clamped);
    const bl = Math.round(ab + (bb - ab) * clamped);
    return (r << 16) | (g << 8) | bl;
  }

  destroy(): void {
    this.glowTexture.destroy(true);
    this.cloudTexture.destroy(true);
    this.fogTexture.destroy(true);
    this.worldOverlayContainer.destroy({ children: true });
    this.screenOverlayContainer.destroy({ children: true });
  }
}
