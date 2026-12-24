import {
  getTotalCollectableSummary,
  getTownWorkforceSummary,
  getXpRequiredForLevel,
} from '../game/economy';
import { useTownStore } from '../store/useTownStore';
import styles from './TopHud.module.css';

function formatTimeShort(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * 리치타운 Phase 2 상단 파스텔 HUD
 * - 보유 골드, 마을 레벨·경험치 바, 인구/노동자 현황, 전체 수금, 시점 초기화, 설정, 자동 저장 상태 표시
 */
export function TopHud() {
  const town = useTownStore((s) => s.town);
  const isLoading = useTownStore((s) => s.isLoading);
  const autoSaveStatus = useTownStore((s) => s.autoSaveStatus);
  const lastSavedAt = useTownStore((s) => s.lastSavedAt);
  const collectAllGold = useTownStore((s) => s.collectAllGold);
  const requestCameraReset = useTownStore((s) => s.requestCameraReset);
  const setSettingsOpen = useTownStore((s) => s.setSettingsOpen);

  const gold = town?.resources.gold ?? 0;
  const level = town?.resources.level ?? 1;
  const xp = town?.resources.xp ?? 0;
  const xpRequired = getXpRequiredForLevel(level);
  const xpPercent = Math.min(100, Math.round((xp / xpRequired) * 100));

  const workforce = town
    ? getTownWorkforceSummary(town.map)
    : {
        totalPopulation: 0,
        totalRequiredWorkers: 0,
        isShortage: false,
        workerEfficiency: 1,
      };

  const collectable = town
    ? getTotalCollectableSummary(town.map)
    : { totalGold: 0, readyCount: 0 };

  const saveLabel =
    autoSaveStatus === 'saving'
      ? '자동 저장 중...'
      : autoSaveStatus === 'error'
        ? '저장 오류 발생'
        : lastSavedAt
          ? `자동 저장됨 · ${formatTimeShort(lastSavedAt)}`
          : '자동 저장 준비';

  return (
    <header className={styles.topHud}>
      <div className={styles.leftGroup}>
        {/* 마을 이름 및 레벨 · 경험치 카드 */}
        <div className={styles.brandCard}>
          <div className={styles.emblem} aria-hidden="true">
            리치
          </div>
          <div className={styles.townMeta}>
            <div className={styles.titleRow}>
              <h1 className={styles.townName}>
                {town?.townName ?? '리치타운 불러오는 중...'}
              </h1>
              <span className={styles.levelBadge}>Lv.{level}</span>
            </div>
            <div className={styles.xpRow}>
              <div className={styles.xpTrack} aria-label="마을 경험치">
                <div
                  className={styles.xpFill}
                  style={{ width: `${xpPercent}%` }}
                />
              </div>
              <span className={styles.xpText}>
                {xp}/{xpRequired} XP
              </span>
            </div>
          </div>
        </div>

        {/* 골드 및 인구 · 노동자 현황 */}
        <div className={styles.resourceStrip}>
          <div className={`${styles.statPill} ${styles.goldPill}`}>
            <span className="coinIcon" aria-hidden="true">G</span>
            <span>{gold.toLocaleString()}G</span>
          </div>

          <div
            className={`${styles.statPill} ${
              workforce.isShortage ? styles.workforceWarn : ''
            }`}
            title={
              workforce.isShortage
                ? '상점에 필요한 노동자보다 마을 인구가 부족해 수익 효율 페널티가 적용 중입니다. 주택을 늘리거나 업그레이드하세요.'
                : '마을 인구가 모든 상점의 필요 노동자를 충족하고 있습니다.'
            }
          >
            <span aria-hidden="true">👥</span>
            <span>
              인구 {workforce.totalPopulation}명 · 노동{' '}
              {workforce.totalRequiredWorkers}/{workforce.totalPopulation}
            </span>
          </div>
        </div>
      </div>

      {/* 우측: 전체 수금, 시점 초기화, 설정, 자동 저장 상태 */}
      <div className={styles.rightGroup}>
        <div className={styles.actionCard}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnCollectAll}`}
            onClick={() => collectAllGold()}
            disabled={isLoading || collectable.totalGold <= 0}
            title="금고에 쌓인 모든 건물 수익을 한 번에 거둡니다."
          >
            전체 수금
            {collectable.totalGold > 0
              ? ` (+${collectable.totalGold.toLocaleString()}G)`
              : ''}
          </button>

          <button
            type="button"
            className={styles.btn}
            onClick={requestCameraReset}
            disabled={isLoading}
          >
            시점 초기화
          </button>

          <button
            type="button"
            className={styles.btn}
            onClick={() => setSettingsOpen(true)}
            disabled={isLoading}
          >
            ⚙ 설정
          </button>
        </div>

        <div className={styles.autoSavePill}>
          <span
            className={`${styles.dot} ${
              autoSaveStatus === 'saving'
                ? styles.dotSaving
                : autoSaveStatus === 'error'
                  ? styles.dotError
                  : ''
            }`}
          />
          <span>{saveLabel}</span>
        </div>
      </div>
    </header>
  );
}
