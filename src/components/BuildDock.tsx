import { useMemo, useState } from 'react';
import {
  BUILDING_DEFINITIONS,
  getBuildingDefinition,
  getTileDefinition,
  ROAD_TILE_DEFINITIONS,
} from '../data/registry';
import { playClickSound } from '../game/sound';
import { useTownStore } from '../store/useTownStore';
import type { BuildingDefinition, RoadTileId } from '../types/world';
import styles from './BuildDock.module.css';

type DockTab = 'residential' | 'commercial' | 'road' | 'nature';
type DockFilter = 'unlocked' | 'all' | 'affordable';
type DockSort = 'unlock' | 'cost' | 'income' | 'name';

const DOCK_TABS: ReadonlyArray<{ id: DockTab; label: string }> = [
  { id: 'residential', label: '주택' },
  { id: 'commercial', label: '상점' },
  { id: 'road', label: '도로' },
  { id: 'nature', label: '꾸미기' },
];

const CORE_SPRITE_IDS = new Set<string>([
  'house_cottage',
  'house_townhouse',
  'shop_bakery',
  'shop_cafe',
  'nature_oak',
]);

/**
 * 실제 PNG가 존재하는 핵심 건물만 <img>로 로드하고,
 * 250종 확장 카탈로그는 404 네트워크 부하 없이 아이콘 + 파스텔 배지 썸네일로 즉시 표시합니다.
 */
function AssetThumbnail({
  id,
  src,
  alt,
  fallbackColor,
  icon,
  fallbackLabel,
}: {
  id: string;
  src: string;
  alt: string;
  fallbackColor: string;
  icon?: string;
  fallbackLabel: string;
}) {
  const [failed, setFailed] = useState(false);
  const tryImage = CORE_SPRITE_IDS.has(id) && !failed;

  return (
    <div className={styles.thumbBox}>
      {tryImage ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className={styles.thumbImg}
          onError={() => setFailed(true)}
        />
      ) : (
        <div
          className={styles.thumbFallback}
          style={{ backgroundColor: fallbackColor }}
        >
          <span className={styles.thumbEmoji}>{icon ?? fallbackLabel}</span>
        </div>
      )}
    </div>
  );
}

function summarizeBuildingStat(def: BuildingDefinition): string {
  if (def.category === 'residential') {
    return `${def.baseGoldPerHour.toLocaleString()}G/h · 인구 +${def.basePopulation}명`;
  }
  if (def.category === 'commercial') {
    return `${def.baseGoldPerHour.toLocaleString()}G/h · 노동 ${def.baseWorkers}명`;
  }
  return `꾸미기 · +${def.buildXp} XP`;
}

/**
 * Phase 4-B 검색·필터·정렬 지원 하단 파스텔 건설 도크
 * - 250종 건물 카탈로그(상점 120 / 주택 100 / 꾸미기 30) + 5종 도로 등급 지원
 * - 건물 이름·테마 검색창, 해금됨 / 전체 / 건설 가능 필터, 정렬(해금순·가격순·수익순·이름순)
 */
export function BuildDock() {
  const [activeTab, setActiveTab] = useState<DockTab>('residential');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<DockFilter>('unlocked');
  const [sortMode, setSortMode] = useState<DockSort>('unlock');

  const town = useTownStore((s) => s.town);
  const interactionMode = useTownStore((s) => s.interactionMode);
  const hoverInfo = useTownStore((s) => s.hoverInfo);
  const statusMessage = useTownStore((s) => s.statusMessage);
  const camera = useTownStore((s) => s.camera);
  const enterBuildMode = useTownStore((s) => s.enterBuildMode);
  const enterBuildRoadMode = useTownStore((s) => s.enterBuildRoadMode);
  const cancelInteractionMode = useTownStore((s) => s.cancelInteractionMode);

  const gold = town?.resources.gold ?? 0;
  const townLevel = town?.resources.level ?? 1;
  const trimmedQuery = searchQuery.trim().toLowerCase();

  const filteredBuildings = useMemo(() => {
    if (activeTab === 'road') return [];

    const list = BUILDING_DEFINITIONS.filter((b) => {
      if (b.category !== activeTab) return false;
      const unlockLv = b.unlockLevel ?? 1;
      const isUnlocked = townLevel >= unlockLv;

      if (filterMode === 'unlocked' && !isUnlocked) return false;
      if (filterMode === 'affordable' && (!isUnlocked || gold < b.buildCost)) {
        return false;
      }

      if (trimmedQuery.length > 0) {
        const matchName = b.name.toLowerCase().includes(trimmedQuery);
        const matchTheme = (b.themeLabel ?? '')
          .toLowerCase()
          .includes(trimmedQuery);
        if (!matchName && !matchTheme) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'cost') return a.buildCost - b.buildCost;
      if (sortMode === 'income') return b.baseGoldPerHour - a.baseGoldPerHour;
      if (sortMode === 'name') return a.name.localeCompare(b.name, 'ko');
      return (a.unlockLevel ?? 1) - (b.unlockLevel ?? 1) || a.buildCost - b.buildCost;
    });
  }, [activeTab, filterMode, sortMode, trimmedQuery, townLevel, gold]);

  const filteredRoads = useMemo(() => {
    return ROAD_TILE_DEFINITIONS.filter((r) => {
      const unlockLv = r.unlockLevel ?? 1;
      const isUnlocked = townLevel >= unlockLv;
      const cost = r.buildCost ?? 20;

      if (filterMode === 'unlocked' && !isUnlocked) return false;
      if (filterMode === 'affordable' && (!isUnlocked || gold < cost)) {
        return false;
      }
      if (trimmedQuery.length > 0) {
        return r.name.toLowerCase().includes(trimmedQuery);
      }
      return true;
    });
  }, [filterMode, trimmedQuery, townLevel, gold]);

  // 현재 활성 모드 안내 문구 계산
  let modeBannerText: string | null = null;
  if (interactionMode.type === 'build') {
    const def = getBuildingDefinition(interactionMode.definitionId);
    if (def) {
      modeBannerText = `건설 모드: ${def.name} (${def.buildCost.toLocaleString()}G) — 빈 잔디 클릭으로 배치 · ESC/우클릭 취소`;
    }
  } else if (interactionMode.type === 'build_road') {
    const activeRoad = getTileDefinition(interactionMode.roadTileId);
    const activeRoadCost = activeRoad.buildCost ?? 20;
    const bonusText =
      (activeRoad.roadBonusPercent ?? 0) > 0
        ? ` · 인접 상점 +${activeRoad.roadBonusPercent}%`
        : '';
    modeBannerText = hoverInfo?.isAutoBridge
      ? `물 위 자동 아치 다리 건설 (40G · +10 XP) — 클릭해 다리 설치 · ESC/우클릭 취소`
      : `도로 설치 모드: ${activeRoad.name} (${activeRoadCost}G${bonusText} / 물 위 자동 다리 40G) — ESC/우클릭 취소`;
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
      {modeBannerText ? (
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
      ) : statusMessage ? (
        <div className={styles.toastPill}>{statusMessage}</div>
      ) : null}

      <div className={styles.dockRow}>
        {/* 좌측 공간은 실시간 마을 소식 티커(TownNewsTicker)에 양보 */}
        <div aria-hidden="true" />

        {/* 중앙: 카테고리 탭 + 검색/필터/정렬 + 건설 도크 */}
        <div className={styles.dockCard}>
          <div className={styles.toolbarRow}>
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

            <div className={styles.controlsRight}>
              <input
                type="text"
                className={styles.searchInput}
                placeholder="🔍 이름·테마 검색"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="건물 이름 검색"
              />

              <div className={styles.filterGroup} role="group" aria-label="건설 필터">
                {(
                  [
                    { id: 'unlocked', label: '해금됨' },
                    { id: 'all', label: '전체' },
                    { id: 'affordable', label: '건설 가능' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`${styles.filterBtn} ${
                      filterMode === f.id ? styles.filterBtnActive : ''
                    }`}
                    onClick={() => {
                      playClickSound();
                      setFilterMode(f.id);
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {activeTab !== 'road' && (
                <select
                  className={styles.sortSelect}
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as DockSort)}
                  aria-label="정렬 기준"
                >
                  <option value="unlock">해금순</option>
                  <option value="cost">가격순</option>
                  <option value="income">수익순</option>
                  <option value="name">이름순</option>
                </select>
              )}
            </div>
          </div>

          <div className={styles.itemGrid}>
            {activeTab === 'road' ? (
              filteredRoads.length === 0 ? (
                <div className={styles.emptyHint}>
                  조건에 맞는 도로가 없습니다. [전체] 필터를 눌러 상위 등급 도로를 확인해 보세요.
                </div>
              ) : (
                filteredRoads.map((roadDef) => {
                  const roadId = roadDef.id as RoadTileId;
                  const roadCost = roadDef.buildCost ?? 20;
                  const unlockLv = roadDef.unlockLevel ?? 1;
                  const locked = townLevel < unlockLv;
                  const isSelected =
                    interactionMode.type === 'build_road' &&
                    interactionMode.roadTileId === roadId;
                  const bonusPct = roadDef.roadBonusPercent ?? 0;

                  return (
                    <button
                      key={roadDef.id}
                      type="button"
                      disabled={locked}
                      className={`${styles.itemCard} ${
                        isSelected ? styles.itemSelected : ''
                      } ${locked ? styles.itemLocked : gold < roadCost ? styles.itemUnaffordable : ''}`}
                      onClick={() =>
                        isSelected
                          ? cancelInteractionMode()
                          : enterBuildRoadMode(roadId)
                      }
                    >
                      <AssetThumbnail
                        id={roadDef.id}
                        src={roadDef.assetPath}
                        alt={roadDef.name}
                        fallbackColor={roadDef.placeholder.fillColor}
                        icon={
                          roadId === 'road_royal'
                            ? '👑'
                            : roadId === 'road_garden'
                              ? '🌸'
                              : roadId === 'road_brick'
                                ? '🧱'
                                : roadId === 'road_cobble'
                                  ? '🪨'
                                  : '🛤️'
                        }
                        fallbackLabel="도로"
                      />
                      <div className={styles.itemInfo}>
                        <div className={styles.itemNameRow}>
                          <span className={styles.itemName}>{roadDef.name}</span>
                          {locked ? (
                            <span className={styles.lockTag}>🔒 Lv.{unlockLv}</span>
                          ) : (
                            <span className={styles.sizeTag}>1×1</span>
                          )}
                        </div>
                        <span
                          className={`${styles.costText} ${
                            gold < roadCost ? styles.costShort : ''
                          }`}
                        >
                          <span className="coinIcon" aria-hidden="true">G</span>{' '}
                          {roadCost.toLocaleString()}G
                        </span>
                        <span className={styles.itemStat}>
                          {bonusPct > 0
                            ? `인접 상점 수익 +${bonusPct}%`
                            : '기본 도로 · 물 위 자동 다리 40G'}
                        </span>
                      </div>
                    </button>
                  );
                })
              )
            ) : filteredBuildings.length === 0 ? (
              <div className={styles.emptyHint}>
                조건에 맞는 건물이 없습니다. 검색어를 비우거나 [전체] 필터를 확인해 보세요.
              </div>
            ) : (
              filteredBuildings.map((def) => {
                const unlockLv = def.unlockLevel ?? 1;
                const locked = townLevel < unlockLv;
                const isSelected =
                  interactionMode.type === 'build' &&
                  interactionMode.definitionId === def.id;
                const unaffordable = gold < def.buildCost;

                return (
                  <button
                    key={def.id}
                    type="button"
                    disabled={locked}
                    className={`${styles.itemCard} ${
                      isSelected ? styles.itemSelected : ''
                    } ${locked ? styles.itemLocked : unaffordable ? styles.itemUnaffordable : ''}`}
                    onClick={() =>
                      isSelected ? cancelInteractionMode() : enterBuildMode(def.id)
                    }
                  >
                    <AssetThumbnail
                      id={def.id}
                      src={def.assetPath}
                      alt={def.name}
                      fallbackColor={def.placeholder.baseColor}
                      icon={def.icon}
                      fallbackLabel={def.placeholder.badge}
                    />
                    <div className={styles.itemInfo}>
                      <div className={styles.itemNameRow}>
                        <span className={styles.itemName}>{def.name}</span>
                        {locked ? (
                          <span className={styles.lockTag}>🔒 Lv.{unlockLv}</span>
                        ) : (
                          <span className={styles.sizeTag}>
                            {def.size.width}×{def.size.height}
                          </span>
                        )}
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

        {/* 우측: 확대 배율 */}
        <div className={styles.rightInfoStack}>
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
