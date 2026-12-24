import { useState } from 'react';
import {
  BUILDING_DEFINITIONS,
  getBuildingDefinition,
  getTileDefinition,
} from '../data/registry';
import { playClickSound } from '../game/sound';
import { useTownStore } from '../store/useTownStore';
import type { BuildingDefinition } from '../types/world';
import styles from './BuildDock.module.css';

type DockTab = 'residential' | 'commercial' | 'road' | 'nature';

const DOCK_TABS: ReadonlyArray<{ id: DockTab; label: string }> = [
  { id: 'residential', label: '주택' },
  { id: 'commercial', label: '상점' },
  { id: 'road', label: '도로' },
  { id: 'nature', label: '꾸미기' },
];

/** 실제 PNG/WebP 썸네일을 우선 표시하고, 파일이 없을 때만 파스텔 배지 폴백을 렌더합니다. */
function AssetThumbnail({
  src,
  alt,
  fallbackColor,
  fallbackLabel,
}: {
  src: string;
  alt: string;
  fallbackColor: string;
  fallbackLabel: string;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className={styles.thumbBox}>
      {!failed ? (
        <img
          src={src}
          alt={alt}
          className={styles.thumbImg}
          onError={() => setFailed(true)}
        />
      ) : (
        <div
          className={styles.thumbFallback}
          style={{ backgroundColor: fallbackColor }}
        >
          {fallbackLabel}
        </div>
      )}
    </div>
  );
}

function summarizeBuildingStat(def: BuildingDefinition): string {
  if (def.category === 'residential') {
    return `${def.baseGoldPerHour}G/h · 인구 +${def.basePopulation}명`;
  }
  if (def.category === 'commercial') {
    return `${def.baseGoldPerHour}G/h · 노동 ${def.baseWorkers}명`;
  }
  return `꾸미기 · +${def.buildXp} XP`;
}

/**
 * 리치타운 Phase 2 하단 파스텔 건설 도크
 * - 카테고리 탭(주택 / 상점 / 도로 / 꾸미기), 썸네일, 비용, 기본 스탯 표시
 * - 건설/이동 모드 안내 배너 및 좌/우측 미니 타일·카메라 보조 배지 포함
 */
export function BuildDock() {
  const [activeTab, setActiveTab] = useState<DockTab>('residential');

  const town = useTownStore((s) => s.town);
  const interactionMode = useTownStore((s) => s.interactionMode);
  const hoverInfo = useTownStore((s) => s.hoverInfo);
  const statusMessage = useTownStore((s) => s.statusMessage);
  const camera = useTownStore((s) => s.camera);
  const enterBuildMode = useTownStore((s) => s.enterBuildMode);
  const enterBuildRoadMode = useTownStore((s) => s.enterBuildRoadMode);
  const cancelInteractionMode = useTownStore((s) => s.cancelInteractionMode);

  const gold = town?.resources.gold ?? 0;
  const roadDef = getTileDefinition('road');
  const roadCost = roadDef.buildCost ?? 20;

  const filteredBuildings = BUILDING_DEFINITIONS.filter(
    (b) => b.category === activeTab,
  );

  // 현재 활성 모드 안내 문구 계산
  let modeBannerText: string | null = null;
  if (interactionMode.type === 'build') {
    const def = getBuildingDefinition(interactionMode.definitionId);
    if (def) {
      modeBannerText = `건설 모드: ${def.name} (${def.buildCost.toLocaleString()}G) — 빈 잔디 클릭으로 배치 · ESC/우클릭 취소`;
    }
  } else if (interactionMode.type === 'build_road') {
    modeBannerText = `도로 설치 모드 (${roadCost}G) — 빈 잔디 클릭으로 포장 도로 설치 · ESC/우클릭 취소`;
  } else if (interactionMode.type === 'move') {
    const targetObj = town?.map.objects.find(
      (o) => o.instanceId === interactionMode.instanceId,
    );
    const def = targetObj
      ? getBuildingDefinition(targetObj.definitionId)
      : undefined;
    modeBannerText = `이동 모드: ${def?.name ?? '건물'} — 새 빈 잔디 클릭으로 재배치 (레벨·금고 유지) · ESC/우클릭 취소`;
  }

  const showInvalidReason =
    interactionMode.type !== 'inspect' &&
    hoverInfo?.placementValid === false &&
    hoverInfo.placementReason;

  return (
    <section className={styles.bottomArea} aria-label="건설 및 도구 영역">
      {/* 건설 · 이동 모드 안내 배너 */}
      {modeBannerText && (
        <div
          className={`${styles.modeBanner} ${
            showInvalidReason ? styles.modeBannerInvalid : ''
          }`}
        >
          <span>{showInvalidReason ? hoverInfo.placementReason : modeBannerText}</span>
          <button
            type="button"
            className={styles.cancelBtn}
            onClick={cancelInteractionMode}
          >
            취소 (ESC)
          </button>
        </div>
      )}

      <div className={styles.dockRow}>
        {/* 좌측: 호버 타일 미니 정보 카드 */}
        <div className={styles.hoverMiniCard}>
          <div className={styles.hoverTitle}>
            <span>
              {hoverInfo?.objectDef
                ? `${hoverInfo.objectDef.name} (Lv.${hoverInfo.object?.level ?? 1})`
                : hoverInfo
                  ? hoverInfo.tileDef.name
                  : '마을 탐색 중'}
            </span>
            <span className={styles.hoverCoord}>
              {hoverInfo ? `(${hoverInfo.tileX}, ${hoverInfo.tileY})` : '드래그/휠'}
            </span>
          </div>
          <div>
            {hoverInfo?.objectDef
              ? '클릭해 수금하거나 상세 정보를 확인하세요.'
              : hoverInfo
                ? hoverInfo.tileDef.buildable
                  ? '빈 잔디 · 건설 가능'
                  : `${hoverInfo.tileDef.name} · 건설 불가`
                : '건물을 클릭해 수금·업그레이드·이동할 수 있어요.'}
          </div>
        </div>

        {/* 중앙: 카테고리 탭 + 건물 건설 도크 */}
        <div className={styles.dockCard}>
          <div className={styles.tabs} role="tablist" aria-label="건설 카테고리">
            {DOCK_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`${styles.tabBtn} ${
                  activeTab === tab.id ? styles.tabActive : ''
                }`}
                onClick={() => {
                  playClickSound();
                  setActiveTab(tab.id);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className={styles.itemGrid}>
            {activeTab === 'road' ? (
              <button
                type="button"
                className={`${styles.itemCard} ${
                  interactionMode.type === 'build_road' ? styles.itemSelected : ''
                } ${gold < roadCost ? styles.itemUnaffordable : ''}`}
                onClick={() =>
                  interactionMode.type === 'build_road'
                    ? cancelInteractionMode()
                    : enterBuildRoadMode()
                }
              >
                <AssetThumbnail
                  src={roadDef.assetPath}
                  alt={roadDef.name}
                  fallbackColor={roadDef.placeholder.fillColor}
                  fallbackLabel="도로"
                />
                <div className={styles.itemInfo}>
                  <div className={styles.itemNameRow}>
                    <span className={styles.itemName}>{roadDef.name}</span>
                    <span className={styles.sizeTag}>1×1</span>
                  </div>
                  <span
                    className={`${styles.costText} ${
                      gold < roadCost ? styles.costShort : ''
                    }`}
                  >
                    <span className="coinIcon" aria-hidden="true">G</span>{' '}
                    {roadCost.toLocaleString()}G
                  </span>
                  <span className={styles.itemStat}>상점 인접 시 수익 페널티 해제</span>
                </div>
              </button>
            ) : (
              filteredBuildings.map((def) => {
                const isSelected =
                  interactionMode.type === 'build' &&
                  interactionMode.definitionId === def.id;
                const unaffordable = gold < def.buildCost;

                return (
                  <button
                    key={def.id}
                    type="button"
                    className={`${styles.itemCard} ${
                      isSelected ? styles.itemSelected : ''
                    } ${unaffordable ? styles.itemUnaffordable : ''}`}
                    onClick={() =>
                      isSelected ? cancelInteractionMode() : enterBuildMode(def.id)
                    }
                  >
                    <AssetThumbnail
                      src={def.assetPath}
                      alt={def.name}
                      fallbackColor={def.placeholder.baseColor}
                      fallbackLabel={def.placeholder.badge}
                    />
                    <div className={styles.itemInfo}>
                      <div className={styles.itemNameRow}>
                        <span className={styles.itemName}>{def.name}</span>
                        <span className={styles.sizeTag}>
                          {def.size.width}×{def.size.height}
                        </span>
                      </div>
                      <span
                        className={`${styles.costText} ${
                          unaffordable ? styles.costShort : ''
                        }`}
                      >
                        <span className="coinIcon" aria-hidden="true">G</span>{' '}
                        {def.buildCost.toLocaleString()}G
                      </span>
                      <span className={styles.itemStat}>
                        {summarizeBuildingStat(def)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* 우측: 상태 알림 토스트 + 확대 배율 */}
        <div className={styles.rightInfoStack}>
          {statusMessage && <div className={styles.toastPill}>{statusMessage}</div>}
          <div className={styles.cameraPill}>
            <span>확대 {Math.round(camera.zoom * 100)}%</span>
            <span>·</span>
            <span>2:1 아이소메트릭</span>
          </div>
        </div>
      </div>
    </section>
  );
}
