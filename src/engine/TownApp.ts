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
import { getUnlockedBounds } from '../game/worldGen';
import { MAX_DAILY_HELPS_PER_NEIGHBOR } from '../services/social';
import { useAtmosphereStore } from '../store/useAtmosphereStore';
import { useAuthStore } from '../store/useAuthStore';
import { useCitizenStore } from '../store/useCitizenStore';
import { useEncyclopediaStore } from '../store/useEncyclopediaStore';
import { useMissionStore } from '../store/useMissionStore';
import { useSocialStore } from '../store/useSocialStore';
import { useTownStore } from '../store/useTownStore';
import type { TownMapData, WorldPoint } from '../types/world';
import { AssetManager } from './AssetManager';
import { CameraController } from './CameraController';
import { isWithinMapBounds, worldToTile } from './IsometricMath';
import { IsoWorldRenderer } from './IsoWorldRenderer';

/**
 * townSimulation (리치타운) PixiJS 월드 애플리케이션 생명주기 래퍼
 *
 * - React 컴포넌트와의 결합을 최소화하고 React StrictMode 이중 마운트에 안전합니다.
 * - Phase 3-A 확장:
 *   · useAtmosphereStore 구독 (낮/노을/밤 조명, 4계절, 8종 날씨, 크리스마스 장식)
 *   · 스크린 공간 오버레이(날씨 파티클·시간대 틴트) 스테이지 최상단 배치
 *   · buildingFxQueue 소비 (건설·업그레이드 탄성 스쿼시&스트레치 + 먼지/반짝임 파티클)
 */

export class TownApp {
  private readonly hostElement: HTMLElement;
  private app: Application | null = null;
  private assetManager: AssetManager | null = null;
  private renderer: IsoWorldRenderer | null = null;
  private camera: CameraController | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private unsubscribeTownStore: (() => void) | null = null;
  private unsubscribeAtmosphereStore: (() => void) | null = null;
  private unsubscribeCitizenStore: (() => void) | null = null;
  private unsubscribeSocialStore: (() => void) | null = null;

  private isDestroyed = false;
  private lastStructureVersion = -1;
  private lastCameraResetToken = 0;
  private lastCameraFocusId = 0;
  private lastVisitRevision = -1;
  private lastVisitingTargetId: string | null = null;

  constructor(hostElement: HTMLElement) {
    this.hostElement = hostElement;
  }

  /** PixiJS 캔버스, 에셋, 렌더러, 대기 오버레이, 카메라를 순차 초기화합니다. */
  async mount(): Promise<void> {
    const app = new Application();
    const deviceDpr = Math.min(window.devicePixelRatio || 1, 2);

    await app.init({
      resizeTo: this.hostElement,
      backgroundColor: 0xdcebf4,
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

    // 2) 아이소메트릭 월드 렌더러 + 스크린 대기 오버레이 연결
    const renderer = new IsoWorldRenderer(
      assetManager,
      (skyHex) => {
        if (this.app && !this.isDestroyed) {
          this.app.renderer.background.color = skyHex;
        }
      },
      {
        onAutonomousEvent: (kind, aId, bId) => {
          useCitizenStore.getState().recordAutonomousEvent(kind, aId, bId);
        },
        onSightseeing: (citizenId, buildingName) => {
          useCitizenStore.getState().recordSightseeing(citizenId, buildingName);
        },
      },
    );
    this.renderer = renderer;
    assetManager.setOnLazyAssetLoaded((buildingId, texture) => {
      this.renderer?.hotSwapBuildingTexture(buildingId, texture);
    });

    useCitizenStore
      .getState()
      .setWorldPositionResolver((id) =>
        this.renderer?.citizenManager.getCitizenWorldPosition(id) ?? null,
      );

    app.stage.addChild(
      renderer.rootContainer,
      renderer.atmosphereLayer.screenOverlayContainer,
    );

    const rect = this.hostElement.getBoundingClientRect();
    renderer.atmosphereLayer.setViewportSize(
      rect.width || window.innerWidth,
      rect.height || window.innerHeight,
    );

    // 초기 환경 설정 적용
    const initialAtmo = useAtmosphereStore.getState();
    renderer.setAtmosphereConfig({
      timeMode: initialAtmo.timeMode,
      season: initialAtmo.season,
      weather: initialAtmo.weather,
      christmasDecor: initialAtmo.christmasDecor,
    });

    const initialState = useTownStore.getState();
    const initialMap = initialState.town?.map ?? null;
    const mapWidth = initialMap?.width ?? 100;
    const mapHeight = initialMap?.height ?? 100;

    // 3) 카메라 컨트롤러 생성 (뷰포트 컬링 + 미니맵 뷰포트 실시간 동기화)
    const camera = new CameraController({
      canvas: app.canvas,
      worldContainer: renderer.rootContainer,
      mapWidth,
      mapHeight,
      onCameraChange: (snapshot) => {
        useTownStore.getState().setCameraSnapshot(snapshot);
      },
      onViewportChange: (bounds) => {
        renderer.applyViewportCulling(bounds);
        useTownStore.getState().setViewportWorldBounds(bounds);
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

    // 4) 프레임 애니메이션 루프
    app.ticker.add((ticker) => {
      this.renderer?.tick(ticker.deltaMS / 1000);
    });

    // 5) 초기 맵 렌더링 및 중앙 해금 구역 포커스
    if (initialMap) {
      this.lastStructureVersion = initialState.mapStructureVersion;
      renderer.setInteractionState(
        initialState.interactionMode,
        initialState.selectedObjectId,
        initialState.town?.resources.gold ?? 0,
        initialState.town?.resources.level ?? 1,
      );
      this.applyMap(initialMap, true, null);
    } else {
      camera.centerOnUnlockedArea();
    }

    // 6) 리사이즈 및 ESC 취소 리스너
    this.resizeObserver = new ResizeObserver((entries) => {
      this.camera?.handleResize();
      const box = entries[0]?.contentRect;
      if (box) {
        this.renderer?.atmosphereLayer.setViewportSize(box.width, box.height);
      }
    });
    this.resizeObserver.observe(this.hostElement);
    window.addEventListener('keydown', this.handleKeyDown);

    // 7) 마을 상태 스토어 구독
    this.lastCameraResetToken = initialState.cameraResetToken;
    this.unsubscribeTownStore = useTownStore.subscribe((state) => {
      if (!this.renderer) return;

      const isVisiting = Boolean(useSocialStore.getState().visitingSession);
      const gold = state.town?.resources.gold ?? 0;
      const level = state.town?.resources.level ?? 1;

      if (!isVisiting) {
        this.renderer.setInteractionState(
          state.interactionMode,
          state.selectedObjectId,
          gold,
          level,
        );

        if (state.town) {
          if (state.mapStructureVersion !== this.lastStructureVersion) {
            const isFirstRender = this.lastStructureVersion === -1;
            this.lastStructureVersion = state.mapStructureVersion;
            this.applyMap(state.town.map, isFirstRender, state.lastChangedTile);
          } else {
            this.renderer.syncEconomyUi(state.town.map, gold);
          }
        }
      }

      if (state.cameraResetToken !== this.lastCameraResetToken) {
        this.lastCameraResetToken = state.cameraResetToken;
        const activeMap =
          useSocialStore.getState().visitingSession?.town.map ?? state.town?.map;
        const unlocked = activeMap
          ? getUnlockedBounds(
              activeMap.width,
              activeMap.height,
              activeMap.expansionStage,
            )
          : undefined;
        this.camera?.centerOnUnlockedArea(unlocked);
      }

      if (
        state.cameraFocusTarget &&
        state.cameraFocusTarget.id !== this.lastCameraFocusId
      ) {
        this.lastCameraFocusId = state.cameraFocusTarget.id;
        this.camera?.panToWorld(
          state.cameraFocusTarget.worldX,
          state.cameraFocusTarget.worldY,
        );
      }

      if (state.floatingTextQueue.length > 0) {
        const events = state.consumeFloatingTexts();
        for (const ev of events) {
          this.renderer.spawnFloatingText(ev);
        }
      }

      if (state.buildingFxQueue.length > 0) {
        const fxEvents = state.consumeBuildingFx();
        for (const fx of fxEvents) {
          this.renderer.triggerBuildingFx(fx);
        }
      }
    });

    // 7-B) Phase 5-B 소셜 방문 모드 구독 (이웃 도시 읽기 전용 렌더링 & 복귀)
    this.lastVisitRevision = useSocialStore.getState().visitRevision;
    this.unsubscribeSocialStore = useSocialStore.subscribe((social) => {
      if (!this.renderer) return;
      if (social.visitRevision === this.lastVisitRevision) return;
      this.lastVisitRevision = social.visitRevision;

      const session = social.visitingSession;
      if (session) {
        const remaining = Math.max(
          0,
          MAX_DAILY_HELPS_PER_NEIGHBOR - session.helpCountToday,
        );
        const switchedTarget =
          this.lastVisitingTargetId !== session.targetProfile.id;
        this.lastVisitingTargetId = session.targetProfile.id;

        this.renderer.setInteractionState({ type: 'inspect' }, null, 0, 1);
        this.renderer.setVisitMode(true, session.helpedBuildingIds, remaining);
        if (switchedTarget) {
          this.applyMap(session.town.map, true, null);
        }
      } else if (this.lastVisitingTargetId !== null) {
        this.lastVisitingTargetId = null;
        this.renderer.setVisitMode(false);
        const myTown = useTownStore.getState().town;
        if (myTown) {
          this.lastStructureVersion = useTownStore.getState().mapStructureVersion;
          this.applyMap(myTown.map, true, null);
        }
      }
    });

    // 8) 환경(시간대·계절·날씨·크리스마스) 스토어 구독
    this.unsubscribeAtmosphereStore = useAtmosphereStore.subscribe((atmo) => {
      this.renderer?.setAtmosphereConfig({
        timeMode: atmo.timeMode,
        season: atmo.season,
        weather: atmo.weather,
        christmasDecor: atmo.christmasDecor,
      });
    });

    // 9) 시민 스토어 초기 동기화 및 구독
    const initialCitizens = useCitizenStore.getState();
    renderer.citizenManager.syncCitizens(initialCitizens.citizens);
    renderer.citizenManager.setSelectedCitizen(initialCitizens.selectedCitizenId);
    this.unsubscribeCitizenStore = useCitizenStore.subscribe((citState) => {
      this.renderer?.citizenManager.syncCitizens(citState.citizens);
      this.renderer?.citizenManager.setSelectedCitizen(citState.selectedCitizenId);
    });
  }

  private handleWorldClick(worldPoint: WorldPoint): void {
    const renderer = this.renderer;
    if (!renderer) return;

    // Phase 5-B: 읽기 전용 방문 모드에서는 오직 '일손 돕기' 클릭만 허용 (편집 완전 차단)
    const socialState = useSocialStore.getState();
    if (socialState.visitingSession) {
      const bubbleObjectId = renderer.hitTestCoinBubble(worldPoint);
      if (bubbleObjectId) {
        void socialState.helpVisitingBuilding(
          bubbleObjectId,
          worldPoint.x,
          worldPoint.y,
        );
        return;
      }

      const pickedNeighborObj = renderer.pickObjectAtWorldPoint(worldPoint);
      if (pickedNeighborObj) {
        const def = getBuildingDefinition(pickedNeighborObj.definitionId);
        if (def && def.category !== 'nature') {
          void socialState.helpVisitingBuilding(
            pickedNeighborObj.instanceId,
            worldPoint.x,
            worldPoint.y,
          );
        }
      }
      return;
    }

    const state = useTownStore.getState();
    const town = state.town;
    if (!town) return;

    const tile = worldToTile(worldPoint.x, worldPoint.y);
    const inBounds = isWithinMapBounds(
      tile.x,
      tile.y,
      town.map.width,
      town.map.height,
    );

    if (state.interactionMode.type === 'build') {
      if (inBounds) {
        state.placeBuildingAt(state.interactionMode.definitionId, tile.x, tile.y);
        this.camera?.refreshHoverAtLastPointer();
      }
      return;
    }

    if (state.interactionMode.type === 'build_road') {
      if (inBounds) {
        state.placeRoadAt(tile.x, tile.y, state.interactionMode.roadTileId);
        this.camera?.refreshHoverAtLastPointer();
      }
      return;
    }

    if (state.interactionMode.type === 'move') {
      if (inBounds) {
        state.moveObjectTo(state.interactionMode.instanceId, tile.x, tile.y);
        this.camera?.refreshHoverAtLastPointer();
      }
      return;
    }

    const bubbleObjectId = renderer.hitTestCoinBubble(worldPoint);
    if (bubbleObjectId) {
      state.collectFromObject(bubbleObjectId);
      return;
    }

    // 산책 중인 SD 시민 클릭 시 시민 상세 카드 표시
    const clickedCitizenId = renderer.hitTestCitizen(worldPoint);
    if (clickedCitizenId) {
      useCitizenStore.getState().selectCitizen(clickedCitizenId);
      return;
    }

    const pickedObj = renderer.pickObjectAtWorldPoint(worldPoint);
    if (pickedObj) {
      useCitizenStore.getState().selectCitizen(null);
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

    if (state.selectedObjectId) {
      state.selectObject(null);
    }
    if (useCitizenStore.getState().selectedCitizenId) {
      useCitizenStore.getState().selectCitizen(null);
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
    const social = useSocialStore.getState();
    if (social.isGuestbookModalOpen) {
      social.closeGuestbook();
      return;
    }
    if (social.isRankingModalOpen) {
      social.setRankingModalOpen(false);
      return;
    }
    if (social.isNeighborsModalOpen) {
      social.setNeighborsModalOpen(false);
      return;
    }
    if (social.isHelpBonusModalOpen) {
      social.setHelpBonusModalOpen(false);
      return;
    }
    if (useAuthStore.getState().isAuthModalOpen) {
      useAuthStore.getState().closeAuthModal();
      return;
    }
    if (useMissionStore.getState().isMissionCenterOpen) {
      useMissionStore.getState().setMissionCenterOpen(false);
      return;
    }
    if (useEncyclopediaStore.getState().isEncyclopediaOpen) {
      useEncyclopediaStore.getState().setEncyclopediaOpen(false);
      return;
    }
    if (state.isExpansionModalOpen) {
      state.setExpansionModalOpen(false);
      return;
    }
    if (state.isSettingsOpen) {
      state.setSettingsOpen(false);
      return;
    }
    const citState = useCitizenStore.getState();
    if (citState.isRosterOpen) {
      citState.setRosterOpen(false);
      return;
    }
    if (citState.selectedCitizenId) {
      citState.selectCitizen(null);
      return;
    }
    if (state.selectedObjectId) {
      state.selectObject(null);
    }
  }

  private applyMap(
    map: TownMapData,
    shouldCenter: boolean,
    changedTile: { x: number; y: number } | null,
  ): void {
    this.renderer?.renderMap(map, changedTile);
    this.camera?.setMapSize(map.width, map.height);
    if (shouldCenter) {
      const unlocked = getUnlockedBounds(
        map.width,
        map.height,
        map.expansionStage,
      );
      this.camera?.centerOnUnlockedArea(unlocked);
    } else if (this.camera) {
      this.renderer?.applyViewportCulling(this.camera.getViewportWorldBounds());
    }
  }

  destroy(): void {
    this.isDestroyed = true;

    window.removeEventListener('keydown', this.handleKeyDown);

    this.unsubscribeTownStore?.();
    this.unsubscribeTownStore = null;

    this.unsubscribeAtmosphereStore?.();
    this.unsubscribeAtmosphereStore = null;

    this.unsubscribeCitizenStore?.();
    this.unsubscribeCitizenStore = null;
    useCitizenStore.getState().setWorldPositionResolver(null);

    this.unsubscribeSocialStore?.();
    this.unsubscribeSocialStore = null;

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
