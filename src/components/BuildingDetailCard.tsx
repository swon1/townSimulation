import { useEffect, useState } from 'react';
import { getBuildingDefinition } from '../data/registry';
import {
  getBuildingEfficiency,
  getBuildingLevelStats,
  getCollectableGold,
  getCollectionXp,
  getDemolishRefundGold,
  getGlobalIncomeMultiplier,
  getTownWorkforceSummary,
} from '../game/economy';
import { playClickSound } from '../game/sound';
import { useEncyclopediaStore } from '../store/useEncyclopediaStore';
import { useTownStore } from '../store/useTownStore';
import styles from './BuildingDetailCard.module.css';

/**
 * 배치된 건물을 클릭했을 때 표시되는 파스텔 상세 팝업 카드
 * - 레벨(1~20), 금고 누적량/최대 용량, 효율·페널티 사유, 수금, 업그레이드, 이동, 철거(50% 환급) 제공
 */
export function BuildingDetailCard() {
  const town = useTownStore((s) => s.town);
  const selectedObjectId = useTownStore((s) => s.selectedObjectId);
  const selectObject = useTownStore((s) => s.selectObject);
  const collectFromObject = useTownStore((s) => s.collectFromObject);
  const upgradeObject = useTownStore((s) => s.upgradeObject);
  const enterMoveMode = useTownStore((s) => s.enterMoveMode);
  const demolishObject = useTownStore((s) => s.demolishObject);

  const [confirmDemolish, setConfirmDemolish] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);

  // 선택 건물이 바뀔 때마다 철거 확인 및 썸네일 폴백 상태 초기화
  useEffect(() => {
    setConfirmDemolish(false);
    setThumbFailed(false);
  }, [selectedObjectId]);

  if (!town || !selectedObjectId) {
    return null;
  }

  const obj = town.map.objects.find((o) => o.instanceId === selectedObjectId);
  if (!obj) {
    return null;
  }

  const def = getBuildingDefinition(obj.definitionId);
  if (!def) {
    return null;
  }

  const stats = getBuildingLevelStats(def, obj.level);
  const nextStats =
    stats.level < stats.maxLevel
      ? getBuildingLevelStats(def, stats.level + 1)
      : null;

  const workforce = getTownWorkforceSummary(town.map);
  const efficiency = getBuildingEfficiency(town.map, obj, def, workforce);
  const encSummary = useEncyclopediaStore.getState().getBonusSummary();
  const globalIncome = getGlobalIncomeMultiplier(
    town.resources.level,
    encSummary.totalBonusRatio,
  );
  const globalBonusPct = Number(
    ((globalIncome.multiplier - 1) * 100).toFixed(1),
  );
  const collectable = getCollectableGold(obj);
  const expectedXp = getCollectionXp(collectable);
  const vaultPercent =
    stats.vaultCapacity > 0
      ? Math.min(100, Math.round((obj.storedGold / stats.vaultCapacity) * 100))
      : 0;
  const effectiveGoldPerHour = Math.round(
    stats.goldPerHour * efficiency.multiplier * globalIncome.multiplier,
  );
  const refundGold = getDemolishRefundGold(def);
  const canAffordUpgrade =
    stats.upgradeCost !== null && town.resources.gold >= stats.upgradeCost;

  const isProductive = def.baseGoldPerHour > 0;

  return (
    <aside className={styles.card} aria-label="건물 상세 정보">
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <div className={styles.thumb}>
            {!thumbFailed ? (
              <img
                src={def.assetPath}
                alt={def.name}
                className={styles.thumbImg}
                onError={() => setThumbFailed(true)}
              />
            ) : (
              <div
                className={styles.thumbFallback}
                style={{ backgroundColor: def.placeholder.baseColor }}
              >
                {def.placeholder.badge}
              </div>
            )}
          </div>
          <div className={styles.titleBlock}>
            <div className={styles.titleRow}>
              <h2 className={styles.name}>{def.name}</h2>
              {stats.maxLevel > 1 && (
                <span className={styles.levelPill}>
                  Lv.{stats.level}/{stats.maxLevel}
                </span>
              )}
            </div>
            <span className={styles.metaSub}>
              {def.categoryLabel} · {def.size.width}×{def.size.height} · 좌표 ({obj.x},{' '}
              {obj.y})
            </span>
          </div>
        </div>

        <button
          type="button"
          className={styles.closeBtn}
          aria-label="상세 정보 닫기"
          onClick={() => selectObject(null)}
        >
          ✕
        </button>
      </div>

      {/* 상점 도로 미인접 / 인구 부족 페널티 사유 안내 */}
      {efficiency.penalties.length > 0 && (
        <div className={styles.penaltyBox} role="alert">
          <div className={styles.penaltyTitle}>
            ⚠ 수익 효율 저하 (현재 {efficiency.percent}%)
          </div>
          {efficiency.penalties.map((reason) => (
            <div key={reason}>• {reason}</div>
          ))}
        </div>
      )}

      {/* 금고 누적량 / 최대 용량 바 */}
      {isProductive && (
        <div className={styles.vaultBox}>
          <div className={styles.vaultHeader}>
            <span>금고 누적 수익</span>
            <span className={styles.vaultValue}>
              {Math.floor(obj.storedGold).toLocaleString()} /{' '}
              {stats.vaultCapacity.toLocaleString()}G ({vaultPercent}%)
            </span>
          </div>
          <div className={styles.vaultTrack}>
            <div
              className={styles.vaultFill}
              style={{ width: `${vaultPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* 건물 스탯 요약 */}
      <div className={styles.statList}>
        {isProductive && (
          <div className={styles.statRow}>
            <span className={styles.statLabel}>시간당 수익</span>
              <span className={styles.statValue}>
              {effectiveGoldPerHour.toLocaleString()}G/h
              {efficiency.percent !== 100 || globalBonusPct > 0
                ? ` (기본 ${stats.goldPerHour.toLocaleString()}G${
                    globalBonusPct > 0 ? ` · 영구 +${globalBonusPct}%` : ''
                  })`
                : ''}
            </span>
          </div>
        )}

        {def.category === 'residential' && (
          <div className={styles.statRow}>
            <span className={styles.statLabel}>제공 인구수</span>
            <span className={`${styles.statValue} ${styles.statGood}`}>
              +{stats.population}명
            </span>
          </div>
        )}

        {def.category === 'commercial' && (
          <>
            <div className={styles.statRow}>
              <span className={styles.statLabel}>필요 노동자</span>
              <span
                className={`${styles.statValue} ${
                  efficiency.isWorkerShortage ? styles.statWarn : ''
                }`}
              >
                {stats.requiredWorkers}명
              </span>
            </div>
            <div className={styles.statRow}>
              <span className={styles.statLabel}>도로 인접 상태</span>
              <span
                className={`${styles.statValue} ${
                  efficiency.isRoadConnected ? styles.statGood : styles.statWarn
                }`}
              >
                {efficiency.isRoadConnected
                  ? efficiency.roadBonusPercent > 0
                    ? `연결됨 (도로 보너스 +${efficiency.roadBonusPercent}%)`
                    : '연결됨 (100%)'
                  : '미연결 (-40%)'}
              </span>
            </div>
          </>
        )}

        {def.category === 'nature' && (
          <div className={styles.statRow}>
            <span className={styles.statLabel}>역할</span>
            <span className={styles.statValue}>마을 경관 꾸미기</span>
          </div>
        )}

        {/* 다음 레벨 업그레이드 미리보기 */}
        {nextStats && (
          <div className={styles.nextPreview}>
            다음 Lv.{nextStats.level}: 수익 {nextStats.goldPerHour.toLocaleString()}G/h ·
            금고 {nextStats.vaultCapacity.toLocaleString()}G
            {def.category === 'residential'
              ? ` · 인구 +${nextStats.population}명`
              : def.category === 'commercial'
                ? ` · 노동 ${nextStats.requiredWorkers}명`
                : ''}
          </div>
        )}
      </div>

      {/* 액션 버튼 영역 */}
      <div className={styles.actions}>
        {isProductive && (
          <button
            type="button"
            className={`${styles.btnFull} ${styles.btnCollect}`}
            disabled={collectable <= 0}
            onClick={() => collectFromObject(obj.instanceId)}
          >
            {collectable > 0
              ? `수금하기 (+${collectable.toLocaleString()}G · +${expectedXp.toLocaleString()} XP)`
              : '금고에 쌓인 골드가 아직 없습니다'}
          </button>
        )}

        {stats.maxLevel > 1 && (
          <button
            type="button"
            className={`${styles.btnFull} ${styles.btnUpgrade}`}
            disabled={stats.upgradeCost === null || !canAffordUpgrade}
            onClick={() => upgradeObject(obj.instanceId)}
          >
            {stats.upgradeCost === null
              ? '최대 레벨 달성 (Lv.20)'
              : `⬆ Lv.${stats.level + 1} 업그레이드 (${stats.upgradeCost.toLocaleString()}G)`}
          </button>
        )}

        {!confirmDemolish ? (
          <div className={styles.subRow}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => enterMoveMode(obj.instanceId)}
            >
              ↔ 이동
            </button>
            <button
              type="button"
              className={styles.btnDanger}
              onClick={() => {
                playClickSound();
                setConfirmDemolish(true);
              }}
            >
              🗑 철거
            </button>
          </div>
        ) : (
          <div className={styles.confirmBox}>
            <div>
              <strong>{def.name}</strong>을(를) 정말 철거할까요?
              <br />
              건설 비용의 50%인{' '}
              <strong>+{refundGold.toLocaleString()}G</strong>가 환급됩니다.
            </div>
            <div className={styles.subRow}>
              <button
                type="button"
                className={styles.confirmDangerBtn}
                onClick={() => demolishObject(obj.instanceId)}
              >
                철거 확인 (+{refundGold.toLocaleString()}G)
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setConfirmDemolish(false)}
              >
                취소
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
