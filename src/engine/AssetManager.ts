import { Texture } from 'pixi.js';
import { CITIZEN_SPRITE_COUNT } from '../game/citizenNames';
import type { BuildingDefinition, TileDefinition } from '../types/world';
import {
  HALF_TILE_HEIGHT,
  HALF_TILE_WIDTH,
  TILE_HEIGHT,
  TILE_WIDTH,
} from './IsometricMath';

/**
 * 에셋 매니저 (AssetManager)
 *
 * 1) public/assets/ 경로에서 투명 PNG 또는 WebP 스프라이트를 우선 로드합니다.
 * 2) 실제 이미지 파일이 존재하지 않거나 로드에 실패한 경우에만
 *    2배 해상도(HiDPI) 임시 플레이스홀더 텍스처를 1회 생성하여 캐싱합니다.
 * 3) Phase 3-B 확장: public/assets/citizens/citizen_01.png ~ citizen_06.png 로드 + SD 치비 폴백 지원.
 */

export interface LoadedAssetEntry {
  texture: Texture;
  assetPath: string;
  isPlaceholder: boolean;
}

const PLACEHOLDER_SCALE = 2;

const CITIZEN_FALLBACK_PALETTES: ReadonlyArray<{
  hair: string;
  outfit: string;
  accent: string;
  shoes: string;
  hat?: string;
}> = [
  { hair: '#6b4938', outfit: '#fff5e4', accent: '#c96f4b', shoes: '#7a523c' }, // 제빵사
  { hair: '#4a372c', outfit: '#fdf6e9', accent: '#6fa68a', shoes: '#6d503d' }, // 바리스타
  { hair: '#4e382b', outfit: '#f7df8b', accent: '#8cbbe0', shoes: '#7b533e' }, // 가디건 소녀
  { hair: '#3c312b', outfit: '#89a8c9', accent: '#f5ebd8', shoes: '#9c7150' }, // 후드 청년
  { hair: '#845d3f', outfit: '#f2a488', accent: '#8bc2a1', shoes: '#7a523b', hat: '#ebd199' }, // 정원사
  { hair: '#4a382e', outfit: '#e8dcc6', accent: '#7f9668', shoes: '#6e4b36', hat: '#b87a4b' }, // 베레모 작가
];

/** SD 시민 변형 인덱스(0~5)에 대응하는 정적 에셋 경로를 반환합니다. */
export function getCitizenAssetPath(variant: number): string {
  const safeIdx =
    ((Math.floor(variant) % CITIZEN_SPRITE_COUNT) + CITIZEN_SPRITE_COUNT) %
    CITIZEN_SPRITE_COUNT;
  return `/assets/citizens/citizen_0${safeIdx + 1}.png`;
}

export class AssetManager {
  private readonly tileEntries = new Map<string, LoadedAssetEntry>();
  private readonly buildingEntries = new Map<string, LoadedAssetEntry>();
  private readonly citizenEntries = new Map<number, LoadedAssetEntry>();

  /** 지형 타일, 건물·자연물, SD 시민 에셋을 일괄 프리로드합니다. */
  async preloadAll(
    tiles: readonly TileDefinition[],
    buildings: readonly BuildingDefinition[],
  ): Promise<{ total: number; loadedSprites: number; placeholders: number }> {
    const tileTasks = tiles.map(async (def) => {
      const texture = await this.tryLoadSpriteTexture(def.assetPath);
      if (texture) {
        this.tileEntries.set(def.id, {
          texture,
          assetPath: def.assetPath,
          isPlaceholder: false,
        });
      } else {
        this.tileEntries.set(def.id, {
          texture: this.createTilePlaceholderTexture(def),
          assetPath: def.assetPath,
          isPlaceholder: true,
        });
      }
    });

    const buildingTasks = buildings.map(async (def) => {
      const texture = await this.tryLoadSpriteTexture(def.assetPath);
      if (texture) {
        this.buildingEntries.set(def.id, {
          texture,
          assetPath: def.assetPath,
          isPlaceholder: false,
        });
      } else {
        this.buildingEntries.set(def.id, {
          texture: this.createBuildingPlaceholderTexture(def),
          assetPath: def.assetPath,
          isPlaceholder: true,
        });
      }
    });

    const citizenTasks = Array.from({ length: CITIZEN_SPRITE_COUNT }, async (_, idx) => {
      const assetPath = getCitizenAssetPath(idx);
      const texture = await this.tryLoadSpriteTexture(assetPath);
      if (texture) {
        this.citizenEntries.set(idx, {
          texture,
          assetPath,
          isPlaceholder: false,
        });
      } else {
        this.citizenEntries.set(idx, {
          texture: this.createCitizenFallbackTexture(idx),
          assetPath,
          isPlaceholder: true,
        });
      }
    });

    await Promise.all([...tileTasks, ...buildingTasks, ...citizenTasks]);

    const coreEntries = [
      ...this.tileEntries.values(),
      ...this.buildingEntries.values(),
    ];
    const placeholders = coreEntries.filter((e) => e.isPlaceholder).length;
    const loadedSprites = coreEntries.length - placeholders;

    return {
      total: coreEntries.length,
      loadedSprites,
      placeholders,
    };
  }

  getTileEntry(tileId: string): LoadedAssetEntry {
    const entry = this.tileEntries.get(tileId);
    if (!entry) {
      throw new Error(`지형 타일 에셋이 로드되지 않았습니다: ${tileId}`);
    }
    return entry;
  }

  getBuildingEntry(buildingId: string): LoadedAssetEntry {
    const entry = this.buildingEntries.get(buildingId);
    if (!entry) {
      throw new Error(`건물/자연물 에셋이 로드되지 않았습니다: ${buildingId}`);
    }
    return entry;
  }

  getCitizenEntry(variant: number): LoadedAssetEntry {
    const safeIdx =
      ((Math.floor(variant) % CITIZEN_SPRITE_COUNT) + CITIZEN_SPRITE_COUNT) %
      CITIZEN_SPRITE_COUNT;
    const entry = this.citizenEntries.get(safeIdx);
    if (!entry) {
      throw new Error(`SD 시민 에셋이 로드되지 않았습니다: ${safeIdx}`);
    }
    return entry;
  }

  private async tryLoadSpriteTexture(assetPath: string): Promise<Texture | null> {
    try {
      const response = await fetch(assetPath, { cache: 'no-cache' });
      if (!response.ok) {
        return null;
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.startsWith('image/')) {
        return null;
      }

      const blob = await response.blob();
      if (blob.size === 0) {
        return null;
      }

      const bitmap = await createImageBitmap(blob);
      const texture = Texture.from(bitmap);
      texture.source.scaleMode = 'linear';
      return texture;
    } catch {
      return null;
    }
  }

  /**
   * SD 시민 이미지 파일이 없을 때 사용하는 고디테일 파스텔 2.2등신 SD 치비 폴백 텍스처
   * 발끝(가로 중앙, 세로 최하단)이 정확히 (0.5, 1.0)에 맞도록 렌더링합니다.
   */
  private createCitizenFallbackTexture(variant: number): Texture {
    const pal =
      CITIZEN_FALLBACK_PALETTES[variant % CITIZEN_FALLBACK_PALETTES.length];
    const w = 128;
    const h = 160;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Texture.EMPTY;

    const cx = w / 2;
    const outline = '#5c4030';

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1) 신발 (발끝이 y = h - 4 에 닿음)
    ctx.fillStyle = pal.shoes;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(cx - 12, h - 10, 10, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx + 12, h - 10, 10, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 2) 몸통 (파스텔 코트/원피스)
    ctx.fillStyle = pal.outfit;
    ctx.beginPath();
    ctx.moveTo(cx - 18, 92);
    ctx.quadraticCurveTo(cx - 26, 126, cx - 22, 146);
    ctx.lineTo(cx + 22, 146);
    ctx.quadraticCurveTo(cx + 26, 126, cx + 18, 92);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 앞치마/포인트 배색
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.roundRect(cx - 14, 104, 28, 38, 8);
    ctx.fill();
    ctx.stroke();

    // 3) 뒷머리 볼륨
    ctx.fillStyle = pal.hair;
    ctx.beginPath();
    ctx.arc(cx, 58, 37, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 4) 얼굴 (2.2등신 둥근 볼)
    ctx.fillStyle = '#ffeedd';
    ctx.beginPath();
    ctx.ellipse(cx + 2, 66, 28, 25, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 5) 앞머리
    ctx.fillStyle = pal.hair;
    ctx.beginPath();
    ctx.arc(cx, 55, 33, Math.PI * 1.05, Math.PI * 1.98);
    ctx.quadraticCurveTo(cx + 18, 58, cx + 6, 52);
    ctx.quadraticCurveTo(cx - 8, 60, cx - 30, 56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 6) 눈 (따뜻한 브라운 + 하이라이트) & 발그레한 볼
    ctx.fillStyle = '#4a3225';
    ctx.beginPath();
    ctx.ellipse(cx - 7, 68, 4.2, 5.2, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 14, 68, 4.2, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - 8.5, 66, 1.8, 0, Math.PI * 2);
    ctx.arc(cx + 12.5, 66, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // 볼터치
    ctx.fillStyle = 'rgba(244, 146, 134, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx - 15, 74, 5.5, 3.2, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 20, 74, 5.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // 미소
    ctx.strokeStyle = '#754b38';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx + 4, 74, 5, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    // 모자/베레모 옵션
    if (pal.hat) {
      ctx.fillStyle = pal.hat;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(cx, 32, 34, 13, -0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const texture = Texture.from(canvas);
    texture.source.scaleMode = 'linear';
    return texture;
  }

  private createTilePlaceholderTexture(def: TileDefinition): Texture {
    const width = TILE_WIDTH * PLACEHOLDER_SCALE;
    const height = TILE_HEIGHT * PLACEHOLDER_SCALE;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return Texture.EMPTY;
    }

    const hw = width / 2;
    const hh = height / 2;

    ctx.beginPath();
    ctx.moveTo(hw, 1);
    ctx.lineTo(width - 1, hh);
    ctx.lineTo(hw, height - 1);
    ctx.lineTo(1, hh);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, def.placeholder.accentColor);
    grad.addColorStop(1, def.placeholder.fillColor);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = def.placeholder.strokeColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    ctx.clip();
    if (def.id === 'water') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(hw - 36, hh - 8);
      ctx.quadraticCurveTo(hw - 12, hh - 16, hw + 12, hh - 8);
      ctx.moveTo(hw - 16, hh + 12);
      ctx.quadraticCurveTo(hw + 10, hh + 4, hw + 34, hh + 12);
      ctx.stroke();
    } else if (def.id === 'road') {
      ctx.strokeStyle = 'rgba(255, 250, 238, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(hw - 42, hh);
      ctx.lineTo(hw + 42, hh);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    const texture = Texture.from(canvas);
    texture.source.scaleMode = 'linear';
    return texture;
  }

  private createBuildingPlaceholderTexture(def: BuildingDefinition): Texture {
    const { width: tileW, height: tileH } = def.size;
    const logicalWidth = (tileW + tileH) * HALF_TILE_WIDTH;
    const footHeight = (tileW + tileH) * HALF_TILE_HEIGHT;
    const bodyHeight = def.placeholder.heightPx;
    const topMargin = 20;
    const logicalHeight = bodyHeight + footHeight + topMargin;

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(logicalWidth * PLACEHOLDER_SCALE);
    canvas.height = Math.ceil(logicalHeight * PLACEHOLDER_SCALE);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return Texture.EMPTY;
    }

    ctx.scale(PLACEHOLDER_SCALE, PLACEHOLDER_SCALE);

    const bottomY = logicalHeight;
    const centerX = logicalWidth / 2;

    const eastX = logicalWidth;
    const westX = 0;
    const northX = tileH * HALF_TILE_WIDTH;
    const southX = tileW * HALF_TILE_WIDTH;

    const northY = bottomY - footHeight;
    const eastY = bottomY - tileH * HALF_TILE_HEIGHT;
    const westY = bottomY - tileW * HALF_TILE_HEIGHT;
    const southY = bottomY;

    ctx.beginPath();
    ctx.moveTo(northX, northY);
    ctx.lineTo(eastX, eastY);
    ctx.lineTo(southX, southY);
    ctx.lineTo(westX, westY);
    ctx.closePath();
    ctx.fillStyle = 'rgba(28, 36, 44, 0.22)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const padX = tileW === 1 && tileH === 1 ? 10 : 26;
    const boxLeft = padX;
    const boxRight = logicalWidth - padX;
    const boxWidth = boxRight - boxLeft;
    const boxBottom = bottomY - footHeight * 0.32;
    const boxTop = Math.max(8, boxBottom - bodyHeight * 0.88);
    const boxHeight = boxBottom - boxTop;
    const radius = 12;

    this.drawRoundedRect(ctx, boxLeft, boxTop, boxWidth, boxHeight, radius);
    ctx.fillStyle = this.hexToRgba(def.placeholder.baseColor, 0.88);
    ctx.fill();

    ctx.save();
    this.drawRoundedRect(ctx, boxLeft, boxTop, boxWidth, boxHeight, radius);
    ctx.clip();
    ctx.fillStyle = def.placeholder.accentColor;
    ctx.fillRect(boxLeft, boxTop, boxWidth, 24);
    ctx.restore();

    this.drawRoundedRect(ctx, boxLeft, boxTop, boxWidth, boxHeight, radius);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(centerX, boxBottom);
    ctx.lineTo(southX, southY - 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(southX, southY - 3, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText(
      `${def.placeholder.badge} · ${tileW}×${tileH}`,
      centerX,
      boxTop + 12,
    );

    ctx.fillStyle = '#1f2933';
    ctx.font =
      tileW >= 2
        ? '700 15px "Pretendard", "Malgun Gothic", sans-serif'
        : '700 12px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText(def.name, centerX, boxTop + 24 + (boxHeight - 24) * 0.42);

    ctx.fillStyle = 'rgba(31, 41, 51, 0.72)';
    ctx.font = '600 10px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText(
      tileW >= 2 ? '임시 에셋 (PNG 대기)' : 'PNG 대기',
      centerX,
      boxBottom - 13,
    );

    const texture = Texture.from(canvas);
    texture.source.scaleMode = 'linear';
    return texture;
  }

  private drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  private hexToRgba(hex: string, alpha: number): string {
    const clean = hex.replace('#', '');
    const parsed = Number.parseInt(clean, 16);
    const r = (parsed >> 16) & 255;
    const g = (parsed >> 8) & 255;
    const b = parsed & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  destroy(): void {
    for (const entry of this.tileEntries.values()) {
      entry.texture.destroy(true);
    }
    for (const entry of this.buildingEntries.values()) {
      entry.texture.destroy(true);
    }
    for (const entry of this.citizenEntries.values()) {
      entry.texture.destroy(true);
    }
    this.tileEntries.clear();
    this.buildingEntries.clear();
    this.citizenEntries.clear();
  }
}
