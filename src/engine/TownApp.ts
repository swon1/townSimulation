import { Application } from 'pixi.js';
import {
  BUILDING_DEFINITIONS,
  getBuildingDefinition,
  TILE_DEFINITIONS,
} from '../data/registry';
import {
  getBuildingLevelStats,
  isCoinBubbleReady,
} from '../game/economy';
import { useTownStore } from '../store/useTownStore';
import type { TownMapData, WorldPoint } from '../types/world';
import { AssetManager } from './AssetManager';
import { CameraController } from './CameraController';
import { isWithinMapBounds, worldToTile } from './IsometricMath';
import { IsoWorldRenderer } from './IsoWorldRenderer';

/**
 * 리치타운(Rich Town) PixiJS 월드 애플리케이션 생명주기 래퍼
 *
 * - React 컴포넌트와의 결합을 최소화하고 React StrictMode 이중 마운트에 안전합니다.
 * - Phase 2 확장:
 *   · app.ticker 기반 말풍선 부유 및 플로팅 텍스트 애니메이션
 *   · 건설/이동/수금/선택 클릭 라우팅 및 ESC·우클릭 모드 취소
 *   · mapStructureVersion 분리 구독으로 1초 수익 틱 시 스프라이트 재빌드 방지
 */

export class TownApp {
  private readonly hostElement: HTMLElement;
  private app: Application | null = null;
  private assetManager: AssetManager | null = null;
  private renderer: IsoWorldRenderer | null = null;
  private camera: CameraController | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private unsubscribeStore: (() => void) | null = null;

  private isDestroyed = false;
  private lastStructureVersion = -1;
  private lastCameraResetToken = 0;

  constructor(hostElement: HTMLElement) {
    this.hostElement = hostElement;
  }

  /** PixiJS 캔버스, 에셋, 렌더러, 카메라를 순차 초기화합니다. */
  async mount(): Promise<void> {
    const app = new Application();
    const deviceDpr = Math.min(window.devicePixelRatio || 1, 2);

    await app.init({
      resizeTo: this.hostElement,
      backgroundColor: 0xdbeaf0,
      antialias: true,
      resolution: deviceDpr,
      autoDensity: true,
      powerPreference: 'high-performance',
    });

    if (this.isDestroyed) {
      app.destroy(true, { children: true });
      return;
    }

    this.app = app;
    this.hostElement.innerHTML = '';
    app.canvas.style.display = 'block';
    app.canvas.style.width = '100%';
    app.canvas.style.height = '100%';
    this.hostElement.appendChild(app.canvas);

    // 1) 에셋 프리로드 (실제 PNG/WebP 우선, 누락 시 임시 플레이스홀더 생성)
    const assetManager = new AssetManager();
    const assetSummary = await assetManager.preloadAll(
      TILE_DEFINITIONS,
      BUILDING_DEFINITIONS,
    );

    if (this.isDestroyed) {
      assetManager.destroy();
      app.destroy(true, { children: true });
      return;
    }

    this.assetManager = assetManager;
    useTownStore.getState().setAssetSummary(assetSummary);

    // 2) 아이소메트릭 월드 렌더러 생성 및 스테이지 연결
    const renderer = new IsoWorldRenderer(assetManager);
    this.renderer = renderer;
    app.stage.addChild(renderer.rootContainer);

    const initialState = useTownStore.getState();
    const initialMap = initialState.town?.map ?? null;
    const mapWidth = initialMap?.width ?? 16;
    const mapHeight = initialMap?.height ?? 16;

    // 3) 카메라 컨트롤러 생성 (드래그 패닝 + 커서 기준 휠 줌 + 클릭/우클릭 분리)
    const camera = new CameraController({
      canvas: app.canvas,
      worldContainer: renderer.rootContainer,
      mapWidth,
      mapHeight,
      onCameraChange: (snapshot) => {
        useTownStore.getState().setCameraSnapshot(snapshot);
      },
      onPointerHoverWorld: (worldPoint) => {
        const hoverInfo = renderer.updateHoverAtWorldPoint(worldPoint);
        useTownStore.getState().setHoverInfo(hoverInfo);
      },
      onWorldClick: (worldPoint) => {
        this.handleWorldClick(worldPoint);
      },
      onRightClick: () => {
        this.handleCancelAction();
      },
    });
    this.camera = camera;

    // 4) 프레임 애니메이션 루프 (코인 말풍선 부유 & 플로팅 텍스트)
    app.ticker.add((ticker) => {
      this.renderer?.tick(ticker.deltaMS / 1000);
    });

    // 5) 초기 맵 렌더링
    if (initialMap) {
      this.lastStructureVersion = initialState.mapStructureVersion;
      renderer.setInteractionState(
        initialState.interactionMode,
        initialState.selectedObjectId,
        initialState.town?.resources.gold ?? 0,
      );
      this.applyMap(initialMap, true);
    } else {
      camera.centerOnMap();
    }

    // 6) 리사이즈 및 ESC 키보드 취소 리스너
    this.resizeObserver = new ResizeObserver(() => {
      this.camera?.handleResize();
    });
    this.resizeObserver.observe(this.hostElement);
    window.addEventListener('keydown', this.handleKeyDown);

    // 7) Zustand 스토어 구독
    this.lastCameraResetToken = initialState.cameraResetToken;
    this.unsubscribeStore = useTownStore.subscribe((state) => {
      if (!this.renderer) return;

      const gold = state.town?.resources.gold ?? 0;
      this.renderer.setInteractionState(
        state.interactionMode,
        state.selectedObjectId,
        gold,
      );

      if (state.town) {
        if (state.mapStructureVersion !== this.lastStructureVersion) {
          const isFirstRender = this.lastStructureVersion === -1;
          this.lastStructureVersion = state.mapStructureVersion;
          this.applyMap(state.town.map, isFirstRender);
        } else {
          this.renderer.syncEconomyUi(state.town.map, gold);
        }
      }

      if (state.cameraResetToken !== this.lastCameraResetToken) {
        this.lastCameraResetToken = state.cameraResetToken;
        this.camera?.centerOnMap();
      }

      if (state.floatingTextQueue.length > 0) {
        const events = state.consumeFloatingTexts();
        for (const ev of events) {
          this.renderer.spawnFloatingText(ev);
        }
      }
    });
  }

  /** 월드 내 좌클릭을 현재 인터랙션 모드에 따라 처리합니다. */
  private handleWorldClick(worldPoint: WorldPoint): void {
    const renderer = this.renderer;
    const state = useTownStore.getState();
    const town = state.town;
    if (!renderer || !town) return;

    const tile = worldToTile(worldPoint.x, worldPoint.y);
    const inBounds = isWithinMapBounds(
      tile.x,
      tile.y,
      town.map.width,
      town.map.height,
    );

    // 1) 건설 모드
    if (state.interactionMode.type === 'build') {
      if (inBounds) {
        state.placeBuildingAt(state.interactionMode.definitionId, tile.x, tile.y);
        this.camera?.refreshHoverAtLastPointer();
      }
      return;
    }

    // 2) 도로 건설 모드
    if (state.interactionMode.type === 'build_road') {
      if (inBounds) {
        state.placeRoadAt(tile.x, tile.y);
        this.camera?.refreshHoverAtLastPointer();
      }
      return;
    }

    // 3) 이동 모드
    if (state.interactionMode.type === 'move') {
      if (inBounds) {
        state.moveObjectTo(state.interactionMode.instanceId, tile.x, tile.y);
        this.camera?.refreshHoverAtLastPointer();
      }
      return;
    }

    // 4) 일반(inspect) 모드: 코인 말풍선 클릭 최우선 처리 (팝업 없이 빠른 수금)
    const bubbleObjectId = renderer.hitTestCoinBubble(worldPoint);
    if (bubbleObjectId) {
      state.collectFromObject(bubbleObjectId);
      return;
    }

    // 5) 건물 본체 클릭: 코인 말풍선이 떠 있으면 즉시 수금 + 상세 팝업 표시
    const pickedObj = renderer.pickObjectAtWorldPoint(worldPoint);
    if (pickedObj) {
      const def = getBuildingDefinition(pickedObj.definitionId);
      if (def && def.baseGoldPerHour > 0) {
        const stats = getBuildingLevelStats(def, pickedObj.level);
        if (isCoinBubbleReady(pickedObj.storedGold, stats.vaultCapacity)) {
          state.collectFromObject(pickedObj.instanceId);
        }
      }
      state.selectObject(pickedObj.instanceId);
      return;
    }

    // 6) 빈 타일 클릭 시 열려 있는 건물 상세 팝업 닫기
    if (state.selectedObjectId) {
      state.selectObject(null);
    }
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    this.handleCancelAction();
  };

  private handleCancelAction(): void {
    const state = useTownStore.getState();
    if (state.interactionMode.type !== 'inspect') {
      state.cancelInteractionMode();
      this.camera?.refreshHoverAtLastPointer();
      return;
    }
    if (state.isSettingsOpen) {
      state.setSettingsOpen(false);
      return;
    }
    if (state.selectedObjectId) {
      state.selectObject(null);
    }
  }

  private applyMap(map: TownMapData, shouldCenter: boolean): void {
    this.renderer?.renderMap(map);
    this.camera?.setMapSize(map.width, map.height);
    if (shouldCenter) {
      this.camera?.centerOnMap();
    }
  }

  /** 모든 이벤트 리스너, 스토어 구독, Pixi 리소스를 안전하게 해제합니다. */
  destroy(): void {
    this.isDestroyed = true;

    window.removeEventListener('keydown', this.handleKeyDown);

    this.unsubscribeStore?.();
    this.unsubscribeStore = null;

    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    this.camera?.destroy();
    this.camera = null;

    this.renderer?.destroy();
    this.renderer = null;

    this.assetManager?.destroy();
    this.assetManager = null;

    if (this.app) {
      this.app.destroy(true, { children: true });
      this.app = null;
    }

    useTownStore.getState().setHoverInfo(null);
  }
}
