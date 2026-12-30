import {
  EXPANSION_STAGES,
  getNextExpansionStage,
  getUnlockedBounds,
  MAX_EXPANSION_STAGE,
} from '../game/worldGen';
import { useTownStore } from '../store/useTownStore';
import modalStyles from './Modal.module.css';
import styles from './LandExpansionModal.module.css';

/**
 * 10단계 땅 확장 모달 (16×16 → 24×24 → ... → 100×100)
 */
export function LandExpansionModal() {
  const town = useTownStore((s) => s.town);
  const isOpen = useTownStore((s) => s.isExpansionModalOpen);
  const setOpen = useTownStore((s) => s.setExpansionModalOpen);
  const expandLand = useTownStore((s) => s.expandLand);

  if (!isOpen || !town) {
    return null;
  }

  const currentStage = town.map.expansionStage;
  const unlocked = getUnlockedBounds(
    town.map.width,
    town.map.height,
    currentStage,
  );
  const nextStage = getNextExpansionStage(currentStage);
  const progressPct = Math.round((currentStage / MAX_EXPANSION_STAGE) * 100);

  const levelMet = nextStage
    ? town.resources.level >= nextStage.requiredLevel
    : true;
  const goldMet = nextStage ? town.resources.gold >= nextStage.cost : true;
  const canExpand = Boolean(nextStage && levelMet && goldMet);

  return (
    <div
      className={modalStyles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="expansion-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setOpen(false);
        }
      }}
    >
      <div className={`${modalStyles.modal} ${styles.modalWide}`}>
        <div className={modalStyles.header}>
          <h2 id="expansion-modal-title" className={modalStyles.title}>
            🗺️ 마을 땅 확장 (100×100 월드)
          </h2>
          <button
            type="button"
            className={modalStyles.closeBtn}
            aria-label="땅 확장 닫기"
            onClick={() => setOpen(false)}
          >
            ✕
          </button>
        </div>

        <p className={modalStyles.description}>
          안개 너머의 강, 호수, 완만한 언덕을 개척해 마을을 넓혀 보세요! 강 위에
          도로를 놓으면 자동으로 아치 다리가 건설됩니다.
        </p>

        <div className={modalStyles.section}>
          <div className={styles.progressHeader}>
            <span>
              현재 해금 구역: <strong>{unlocked.size}×{unlocked.size}</strong> (
              {(unlocked.size * unlocked.size).toLocaleString()} / 10,000 타일)
            </span>
            <span>
              {currentStage + 1} / {EXPANSION_STAGES.length}단계
            </span>
          </div>
          <div className={styles.progressTrack}>
            <div
              className={styles.progressFill}
              style={{ width: `${Math.max(10, progressPct)}%` }}
            />
          </div>
        </div>

        {nextStage ? (
          <div className={styles.nextCard}>
            <div className={styles.nextTitleRow}>
              <span className={styles.nextTitle}>
                다음 확장: {nextStage.label}
              </span>
              <span className={styles.xpBadge}>+{nextStage.xpReward} XP</span>
            </div>

            <div className={styles.reqRow}>
              <span>필요 마을 레벨</span>
              <span className={levelMet ? styles.reqMet : styles.reqUnmet}>
                Lv.{nextStage.requiredLevel} (현재 Lv.{town.resources.level}{' '}
                {levelMet ? '✓' : '부족'})
              </span>
            </div>

            <div className={styles.reqRow}>
              <span>확장 비용</span>
              <span className={goldMet ? styles.reqMet : styles.reqUnmet}>
                {nextStage.cost.toLocaleString()}G (보유{' '}
                {town.resources.gold.toLocaleString()}G {goldMet ? '✓' : '부족'})
              </span>
            </div>

            <div className={modalStyles.btnRow}>
              <button
                type="button"
                className={modalStyles.btnGold}
                disabled={!canExpand}
                onClick={() => expandLand()}
              >
                🗺️ {nextStage.size}×{nextStage.size}으로 확장하기 (
                {nextStage.cost.toLocaleString()}G)
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.nextCard}>
            <div className={styles.nextTitle}>
              🎉 100×100 전체 월드가 모두 해금되었습니다!
            </div>
          </div>
        )}

        <div className={modalStyles.section}>
          <h3 className={modalStyles.sectionTitle}>전체 10단계 확장 로드맵</h3>
          <div className={styles.stageList}>
            {EXPANSION_STAGES.map((st) => {
              const isDone = st.stage <= currentStage;
              const isNext = nextStage?.stage === st.stage;
              return (
                <div
                  key={st.stage}
                  className={`${styles.stageItem} ${
                    isDone
                      ? styles.stageUnlocked
                      : isNext
                        ? styles.stageNext
                        : ''
                  }`}
                >
                  <span>
                    {isDone ? '✓ ' : isNext ? '▶ ' : ''}
                    {st.size}×{st.size}
                  </span>
                  <span>
                    {st.stage === 0
                      ? '기본'
                      : `Lv.${st.requiredLevel} · ${st.cost.toLocaleString()}G`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
