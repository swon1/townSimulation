import type { Container } from 'pixi.js';
import type {
  CameraSnapshot,
  UnlockedBounds,
  ViewportWorldBounds,
  WorldPoint,
} from '../types/world';
import {
  getMapWorldBounds,
  HALF_TILE_HEIGHT,
  HALF_TILE_WIDTH,
} from './IsometricMath';

/**
 * 카메라 컨트롤러 (CameraController)
 *
 * - 100×100 초대형 월드 지원 (줌 범위 0.25x ~ 2.5x)
 * - 초기 진입/시점 초기화 시 현재 해금된 중앙 구역에 보기 좋게 포커스
 * - 미니맵 클릭·드래그 연동을 위한 panToWorld(wx, wy) 및 실시간 뷰포트 경계 제공
 */

export interface CameraControllerOptions {
  canvas: HTMLCanvasElement;
  worldContainer: Container;
  mapWidth: number;
  mapHeight: number;
  onCameraChange?: (snapshot: CameraSnapshot) => void;
  onViewportChange?: (bounds: ViewportWorldBounds) => void;
  onPointerHoverWorld?: (worldPoint: WorldPoint | null) => void;
  onWorldClick?: (worldPoint: WorldPoint) => void;
  onRightClick?: () => void;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.5;
const DEFAULT_ZOOM = 0.85;
const DRAG_THRESHOLD_PX = 4;

export class CameraController {
  private readonly canvas: HTMLCanvasElement;
  private readonly worldContainer: Container;
  private readonly onCameraChange?: (snapshot: CameraSnapshot) => void;
  private readonly onViewportChange?: (bounds: ViewportWorldBounds) => void;
  private readonly onPointerHoverWorld?: (worldPoint: WorldPoint | null) => void;
  private readonly onWorldClick?: (worldPoint: WorldPoint) => void;
  private readonly onRightClick?: () => void;

  private mapWidth: number;
  private mapHeight: number;
  private zoom = DEFAULT_ZOOM;

  private isPointerDown = false;
  private isDragging = false;
  private activePointerId: number | null = null;
  private pointerDownButton = -1;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastClientX: number | null = null;
  private lastClientY: number | null = null;

  constructor(options: CameraControllerOptions) {
    this.canvas = options.canvas;
    this.worldContainer = options.worldContainer;
    this.mapWidth = options.mapWidth;
    this.mapHeight = options.mapHeight;
    this.onCameraChange = options.onCameraChange;
    this.onViewportChange = options.onViewportChange;
    this.onPointerHoverWorld = options.onPointerHoverWorld;
    this.onWorldClick = options.onWorldClick;
    this.onRightClick = options.onRightClick;

    this.canvas.style.cursor = 'grab';
    this.bindEvents();
  }

  setMapSize(mapWidth: number, mapHeight: number): void {
    this.mapWidth = mapWidth;
    this.mapHeight = mapHeight;
    this.clampPosition();
    this.emitCameraChange();
  }

  /** 현재 해금 구역(예: 초기 중앙 16×16) 정중앙으로 카메라를 맞춥니다. */
  centerOnUnlockedArea(unlocked?: UnlockedBounds, targetZoom?: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const viewWidth = rect.width || window.innerWidth;
    const viewHeight = rect.height || window.innerHeight;

    let centerX: number;
    let centerY: number;
    let spanW: number;
    let spanH: number;

    if (unlocked) {
      const midGx = (unlocked.minX + unlocked.maxX + 1) / 2;
      const midGy = (unlocked.minY + unlocked.maxY + 1) / 2;
      centerX = (midGx - midGy) * HALF_TILE_WIDTH;
      centerY = (midGx + midGy) * HALF_TILE_HEIGHT;
      // 너무 멀리 빠지지 않도록 초기 시점 기준 최대 24×24 비율로 쾌적하게 포커스
      const focusTiles = Math.min(unlocked.size, 24);
      spanW = focusTiles * 2 * HALF_TILE_WIDTH;
      spanH = focusTiles * 2 * HALF_TILE_HEIGHT;
    } else {
      const bounds = getMapWorldBounds(this.mapWidth, this.mapHeight);
      centerX = bounds.centerX;
      centerY = bounds.centerY;
      spanW = bounds.width;
      spanH = bounds.height;
    }

    const fitZoomX = (viewWidth * 0.84) / spanW;
    const fitZoomY = (viewHeight * 0.72) / spanH;
    const autoZoom = Math.min(Math.max(Math.min(fitZoomX, fitZoomY), 0.52), 1.0);

    this.zoom = this.clampZoom(targetZoom ?? autoZoom);
    this.worldContainer.scale.set(this.zoom);

    this.worldContainer.x = viewWidth / 2 - centerX * this.zoom;
    this.worldContainer.y = viewHeight / 2 - centerY * this.zoom - 10;

    this.clampPosition();
    this.emitCameraChange();
  }

  /** 지정한 월드 좌표 (worldX, worldY)가 화면 중앙에 오도록 즉시 이동합니다 (미니맵 연동). */
  panToWorld(worldX: number, worldY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const viewWidth = rect.width || window.innerWidth;
    const viewHeight = rect.height || window.innerHeight;

    this.worldContainer.x = viewWidth / 2 - worldX * this.zoom;
    this.worldContainer.y = viewHeight / 2 - worldY * this.zoom;
    this.clampPosition();
    this.emitCameraChange();
  }

  /** 현재 카메라 화면이 비추는 월드 공간 사각형 경계를 반환합니다. */
  getViewportWorldBounds(): ViewportWorldBounds {
    const rect = this.canvas.getBoundingClientRect();
    const viewWidth = rect.width || window.innerWidth;
    const viewHeight = rect.height || window.innerHeight;

    const minX = (0 - this.worldContainer.x) / this.zoom;
    const maxX = (viewWidth - this.worldContainer.x) / this.zoom;
    const minY = (0 - this.worldContainer.y) / this.zoom;
    const maxY = (viewHeight - this.worldContainer.y) / this.zoom;

    return { minX, maxX, minY, maxY };
  }

  handleResize(): void {
    this.clampPosition();
    this.emitCameraChange();
  }

  refreshHoverAtLastPointer(): void {
    if (
      this.lastClientX === null ||
      this.lastClientY === null ||
      this.isDragging
    ) {
      return;
    }
    this.onPointerHoverWorld?.(
      this.clientToWorld(this.lastClientX, this.lastClientY),
    );
  }

  clientToWorld(clientX: number, clientY: number): WorldPoint {
    const rect = this.canvas.getBoundingClientRect();
    const screenX = clientX - rect.left;
    const screenY = clientY - rect.top;
    return {
      x: (screenX - this.worldContainer.x) / this.zoom,
      y: (screenY - this.worldContainer.y) / this.zoom,
    };
  }

  getSnapshot(): CameraSnapshot {
    return {
      x: Math.round(this.worldContainer.x),
      y: Math.round(this.worldContainer.y),
      zoom: Number(this.zoom.toFixed(2)),
    };
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  private readonly handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.button !== 1 && event.button !== 2) {
      return;
    }

    this.isPointerDown = true;
    this.isDragging = false;
    this.activePointerId = event.pointerId;
    this.pointerDownButton = event.button;
    this.pointerDownX = event.clientX;
    this.pointerDownY = event.clientY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    this.lastClientX = event.clientX;
    this.lastClientY = event.clientY;

    this.canvas.setPointerCapture?.(event.pointerId);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.isPointerDown && event.pointerId === this.activePointerId) {
      const totalDx = event.clientX - this.pointerDownX;
      const totalDy = event.clientY - this.pointerDownY;

      if (!this.isDragging && Math.hypot(totalDx, totalDy) >= DRAG_THRESHOLD_PX) {
        this.isDragging = true;
        this.canvas.style.cursor = 'grabbing';
        this.onPointerHoverWorld?.(null);
      }

      if (this.isDragging) {
        const dx = event.clientX - this.lastPointerX;
        const dy = event.clientY - this.lastPointerY;
        this.worldContainer.x += dx;
        this.worldContainer.y += dy;
        this.clampPosition();
        this.emitCameraChange();
      }

      this.lastPointerX = event.clientX;
      this.lastPointerY = event.clientY;
      this.lastClientX = event.clientX;
      this.lastClientY = event.clientY;
      return;
    }

    if (event.target === this.canvas) {
      this.lastClientX = event.clientX;
      this.lastClientY = event.clientY;
      const worldPt = this.clientToWorld(event.clientX, event.clientY);
      this.onPointerHoverWorld?.(worldPt);
    }
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.activePointerId) {
      return;
    }

    const wasDragging = this.isDragging;
    const button = this.pointerDownButton;

    this.isPointerDown = false;
    this.isDragging = false;
    this.activePointerId = null;
    this.pointerDownButton = -1;
    this.canvas.style.cursor = 'grab';

    if (this.canvas.hasPointerCapture?.(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }

    if (!wasDragging) {
      if (button === 0) {
        const worldPt = this.clientToWorld(event.clientX, event.clientY);
        this.onWorldClick?.(worldPt);
      } else if (button === 2) {
        this.onRightClick?.();
      }
    } else if (event.target === this.canvas) {
      this.onPointerHoverWorld?.(
        this.clientToWorld(event.clientX, event.clientY),
      );
    }
  };

  private readonly handlePointerLeave = (): void => {
    this.lastClientX = null;
    this.lastClientY = null;
    if (!this.isDragging) {
      this.onPointerHoverWorld?.(null);
    }
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    event.preventDefault();

    const rect = this.canvas.getBoundingClientRect();
    const screenX = event.clientX - rect.left;
    const screenY = event.clientY - rect.top;

    const worldBeforeX = (screenX - this.worldContainer.x) / this.zoom;
    const worldBeforeY = (screenY - this.worldContainer.y) / this.zoom;

    const delta = Math.max(-180, Math.min(180, event.deltaY));
    const zoomFactor = Math.exp(-delta * 0.0014);
    const nextZoom = this.clampZoom(this.zoom * zoomFactor);

    if (Math.abs(nextZoom - this.zoom) < 0.0005) {
      return;
    }

    this.zoom = nextZoom;
    this.worldContainer.scale.set(this.zoom);

    this.worldContainer.x = screenX - worldBeforeX * this.zoom;
    this.worldContainer.y = screenY - worldBeforeY * this.zoom;

    this.clampPosition();
    this.emitCameraChange();

    this.lastClientX = event.clientX;
    this.lastClientY = event.clientY;
    this.onPointerHoverWorld?.(
      this.clientToWorld(event.clientX, event.clientY),
    );
  };

  private clampZoom(value: number): number {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  }

  private clampPosition(): void {
    const rect = this.canvas.getBoundingClientRect();
    const viewWidth = rect.width || window.innerWidth;
    const viewHeight = rect.height || window.innerHeight;
    const bounds = getMapWorldBounds(this.mapWidth, this.mapHeight);

    const marginX = viewWidth * 0.35;
    const marginY = viewHeight * 0.35;

    const minWorldScreenX = marginX - bounds.maxX * this.zoom;
    const maxWorldScreenX = viewWidth - marginX - bounds.minX * this.zoom;
    const minWorldScreenY = marginY - bounds.maxY * this.zoom;
    const maxWorldScreenY = viewHeight - marginY - bounds.minY * this.zoom;

    if (minWorldScreenX <= maxWorldScreenX) {
      this.worldContainer.x = Math.min(
        maxWorldScreenX,
        Math.max(minWorldScreenX, this.worldContainer.x),
      );
    }

    if (minWorldScreenY <= maxWorldScreenY) {
      this.worldContainer.y = Math.min(
        maxWorldScreenY,
        Math.max(minWorldScreenY, this.worldContainer.y),
      );
    }
  }

  private emitCameraChange(): void {
    this.onCameraChange?.(this.getSnapshot());
    this.onViewportChange?.(this.getViewportWorldBounds());
  }

  destroy(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
  }
}
