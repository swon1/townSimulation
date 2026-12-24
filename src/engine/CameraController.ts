import type { Container } from 'pixi.js';
import type { CameraSnapshot, WorldPoint } from '../types/world';
import { getMapWorldBounds } from './IsometricMath';

/**
 * 카메라 컨트롤러 (CameraController)
 *
 * - 마우스 드래그로 월드 이동 (클릭 오작동 방지를 위한 드래그 임계값 4px 적용)
 * - 마우스 커서 위치를 기준점으로 삼는 부드러운 휠 줌 (0.5x ~ 2.5x)
 * - 맵 영역을 벗어나지 않도록 경계 클램핑 수행
 * - Phase 2 확장: 짧은 좌클릭(onWorldClick) 및 짧은 우클릭(onRightClick) 분리 전달
 */

export interface CameraControllerOptions {
  canvas: HTMLCanvasElement;
  worldContainer: Container;
  mapWidth: number;
  mapHeight: number;
  onCameraChange?: (snapshot: CameraSnapshot) => void;
  onPointerHoverWorld?: (worldPoint: WorldPoint | null) => void;
  onWorldClick?: (worldPoint: WorldPoint) => void;
  onRightClick?: () => void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const DEFAULT_ZOOM = 0.95;
const DRAG_THRESHOLD_PX = 4;

export class CameraController {
  private readonly canvas: HTMLCanvasElement;
  private readonly worldContainer: Container;
  private readonly onCameraChange?: (snapshot: CameraSnapshot) => void;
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
    this.onPointerHoverWorld = options.onPointerHoverWorld;
    this.onWorldClick = options.onWorldClick;
    this.onRightClick = options.onRightClick;

    this.canvas.style.cursor = 'grab';
    this.bindEvents();
  }

  /** 맵 크기가 변경되었을 때 경계 계산 기준을 갱신합니다. */
  setMapSize(mapWidth: number, mapHeight: number): void {
    this.mapWidth = mapWidth;
    this.mapHeight = mapHeight;
    this.clampPosition();
    this.emitCameraChange();
  }

  /** 맵 정중앙을 화면 중앙에 맞추고 기본 줌 배율로 초기화합니다. */
  centerOnMap(targetZoom?: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const viewWidth = rect.width || window.innerWidth;
    const viewHeight = rect.height || window.innerHeight;
    const bounds = getMapWorldBounds(this.mapWidth, this.mapHeight);

    const fitZoomX = (viewWidth * 0.84) / bounds.width;
    const fitZoomY = (viewHeight * 0.7) / bounds.height;
    const autoZoom = Math.min(Math.max(Math.min(fitZoomX, fitZoomY), 0.65), 1.05);

    this.zoom = this.clampZoom(targetZoom ?? autoZoom);
    this.worldContainer.scale.set(this.zoom);

    this.worldContainer.x = viewWidth / 2 - bounds.centerX * this.zoom;
    this.worldContainer.y = viewHeight / 2 - bounds.centerY * this.zoom - 10;

    this.clampPosition();
    this.emitCameraChange();
  }

  /** 화면 크기 변경 시 카메라 위치를 안전 범위로 보정합니다. */
  handleResize(): void {
    this.clampPosition();
    this.emitCameraChange();
  }

  /** 현재 커서 위치를 기준으로 호버 상태를 다시 계산하도록 트리거합니다. */
  refreshHoverAtLastPointer(): void {
    if (this.lastClientX === null || this.lastClientY === null || this.isDragging) {
      return;
    }
    this.onPointerHoverWorld?.(this.clientToWorld(this.lastClientX, this.lastClientY));
  }

  /** 클라이언트(뷰포트) 좌표를 월드 논리 좌표로 변환합니다. */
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

    // 드래그가 아닌 짧은 클릭만 게임 액션으로 전달
    if (!wasDragging) {
      if (button === 0) {
        const worldPt = this.clientToWorld(event.clientX, event.clientY);
        this.onWorldClick?.(worldPt);
      } else if (button === 2) {
        this.onRightClick?.();
      }
    } else if (event.target === this.canvas) {
      this.onPointerHoverWorld?.(this.clientToWorld(event.clientX, event.clientY));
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
    this.onPointerHoverWorld?.(this.clientToWorld(event.clientX, event.clientY));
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
