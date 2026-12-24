import { Texture } from 'pixi.js';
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
 * 3) 이후 해당 경로에 실제 이미지를 추가하고 새로고침하면 코드 변경 없이 자동 전환됩니다.
 */

export interface LoadedAssetEntry {
  texture: Texture;
  assetPath: string;
  isPlaceholder: boolean;
}

/** 플레이스홀더 캔버스 렌더링 배율 (확대 시 선명도 유지용 2x 해상도) */
const PLACEHOLDER_SCALE = 2;

export class AssetManager {
  private readonly tileEntries = new Map<string, LoadedAssetEntry>();
  private readonly buildingEntries = new Map<string, LoadedAssetEntry>();

  /** 지형 타일 및 건물·자연물 에셋을 일괄 프리로드합니다. */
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

    await Promise.all([...tileTasks, ...buildingTasks]);

    const allEntries = [
      ...this.tileEntries.values(),
      ...this.buildingEntries.values(),
    ];
    const placeholders = allEntries.filter((e) => e.isPlaceholder).length;
    const loadedSprites = allEntries.length - placeholders;

    return {
      total: allEntries.length,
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

  /**
   * public/assets 경로에서 실제 PNG/WebP 이미지인지 검증 후 텍스처로 변환합니다.
   * Vite 개발 서버의 SPA fallback(text/html 반환)을 안전하게 걸러냅니다.
   */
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
   * 이미지 파일이 없는 지형 타일용 임시 플레이스홀더 텍스처를 생성합니다.
   */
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

    // 2:1 마름모 외곽 경로
    ctx.beginPath();
    ctx.moveTo(hw, 1);
    ctx.lineTo(width - 1, hh);
    ctx.lineTo(hw, height - 1);
    ctx.lineTo(1, hh);
    ctx.closePath();

    // 은은한 상하 그라데이션 채우기
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, def.placeholder.accentColor);
    grad.addColorStop(1, def.placeholder.fillColor);
    ctx.fillStyle = grad;
    ctx.fill();

    // 타일 경계선
    ctx.strokeStyle = def.placeholder.strokeColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 지형 구분을 위한 최소한의 패턴 힌트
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

  /**
   * 이미지 파일이 없는 건물·자연물용 임시 플레이스홀더 텍스처를 생성합니다.
   * 실제 스프라이트와 동일하게 발끝(가로 중앙, 세로 최하단)이 (0.5, 1.0)에 맞도록 제작합니다.
   */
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

    // 2:1 점유 영역 바닥 마름모의 4개 꼭짓점 (최남단이 정확히 bottomY에 닿음)
    const eastX = logicalWidth;
    const westX = 0;
    const northX = tileH * HALF_TILE_WIDTH;
    const southX = tileW * HALF_TILE_WIDTH;

    const northY = bottomY - footHeight;
    const eastY = bottomY - tileH * HALF_TILE_HEIGHT;
    const westY = bottomY - tileW * HALF_TILE_HEIGHT;
    const southY = bottomY;

    // 1) 바닥 접지 그림자 / 점유 발판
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

    // 2) 임시 플레이스홀더 가이드 프레임 (실제 에셋 투입 전 부피 및 Y-소팅 확인용)
    const padX = tileW === 1 && tileH === 1 ? 10 : 26;
    const boxLeft = padX;
    const boxRight = logicalWidth - padX;
    const boxWidth = boxRight - boxLeft;
    const boxBottom = bottomY - footHeight * 0.32;
    const boxTop = Math.max(8, boxBottom - bodyHeight * 0.88);
    const boxHeight = boxBottom - boxTop;
    const radius = 12;

    // 반투명 가이드 카드
    this.drawRoundedRect(ctx, boxLeft, boxTop, boxWidth, boxHeight, radius);
    ctx.fillStyle = this.hexToRgba(def.placeholder.baseColor, 0.88);
    ctx.fill();

    // 상단 컬러 헤더 띠
    ctx.save();
    this.drawRoundedRect(ctx, boxLeft, boxTop, boxWidth, boxHeight, radius);
    ctx.clip();
    ctx.fillStyle = def.placeholder.accentColor;
    ctx.fillRect(boxLeft, boxTop, boxWidth, 24);
    ctx.restore();

    // 점선 외곽선 (임시 플레이스홀더임을 명확히 구분)
    this.drawRoundedRect(ctx, boxLeft, boxTop, boxWidth, boxHeight, radius);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 발끝 앵커 지시선
    ctx.beginPath();
    ctx.moveTo(centerX, boxBottom);
    ctx.lineTo(southX, southY - 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 발끝 기준점 마커
    ctx.beginPath();
    ctx.arc(southX, southY - 3, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // 텍스트 배지 (카테고리 · 크기)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText(
      `${def.placeholder.badge} · ${tileW}×${tileH}`,
      centerX,
      boxTop + 12,
    );

    // 건물 한국어 이름
    ctx.fillStyle = '#1f2933';
    ctx.font = tileW >= 2
      ? '700 15px "Pretendard", "Malgun Gothic", sans-serif'
      : '700 12px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText(def.name, centerX, boxTop + 24 + (boxHeight - 24) * 0.42);

    // 임시 플레이스홀더 안내 텍스트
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

  /** 생성된 모든 텍스처 리소스를 해제합니다. */
  destroy(): void {
    for (const entry of this.tileEntries.values()) {
      entry.texture.destroy(true);
    }
    for (const entry of this.buildingEntries.values()) {
      entry.texture.destroy(true);
    }
    this.tileEntries.clear();
    this.buildingEntries.clear();
  }
}
