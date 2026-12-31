import { useSocialStore } from '../store/useSocialStore';
import modalStyles from './Modal.module.css';
import styles from './HelpBonusModal.module.css';

/**
 * 이웃들이 내 마을을 방문해 일손을 도와주고 간 보너스 수금 알림 모달
 */
export function HelpBonusModal() {
  const isOpen = useSocialStore((s) => s.isHelpBonusModalOpen);
  const unclaimedHelps = useSocialStore((s) => s.unclaimedHelps);
  const setHelpBonusModalOpen = useSocialStore((s) => s.setHelpBonusModalOpen);
  const claimOwnerHelpBonuses = useSocialStore((s) => s.claimOwnerHelpBonuses);

  if (!isOpen || unclaimedHelps.length === 0) {
    return null;
  }

  const totalGold = unclaimedHelps.reduce((sum, h) => sum + h.bonusGold, 0);
  const totalXp = unclaimedHelps.length * 20;

  // 닉네임별 도움 횟수 요약
  const helperCounts = new Map<string, number>();
  for (const h of unclaimedHelps) {
    helperCounts.set(
      h.visitorNickname,
      (helperCounts.get(h.visitorNickname) ?? 0) + 1,
    );
  }

  return (
    <div
      className={modalStyles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-bonus-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setHelpBonusModalOpen(false);
        }
      }}
    >
      <div className={`${modalStyles.modal} ${styles.bonusModal}`}>
        <div className={modalStyles.header}>
          <h2 id="help-bonus-title" className={modalStyles.title}>
            💗 이웃의 일손 돕기 보너스 도착!
          </h2>
          <button
            type="button"
            className={modalStyles.closeBtn}
            aria-label="닫기"
            onClick={() => setHelpBonusModalOpen(false)}
          >
            ✕
          </button>
        </div>

        <p className={modalStyles.description}>
          자리를 비운 사이 이웃 시장님들이 우리 마을에 방문해 정성껏 일손을
          도와주고 가셨어요!
        </p>

        <div className={styles.helperList}>
          {[...helperCounts.entries()].map(([nick, count]) => (
            <div key={nick} className={styles.helperRow}>
              <span className={styles.helperName}>💗 {nick} 시장님</span>
              <span className={styles.helperCount}>건물 {count}곳 도움</span>
            </div>
          ))}
        </div>

        <div className={styles.rewardBox}>
          <span className={styles.rewardLabel}>총 보너스 수금</span>
          <div className={styles.rewardValues}>
            <span className={styles.gold}>+{totalGold.toLocaleString()} G</span>
            <span>/</span>
            <span className={styles.xp}>+{totalXp.toLocaleString()} XP</span>
          </div>
        </div>

        <button
          type="button"
          className={styles.claimBtn}
          onClick={() => void claimOwnerHelpBonuses()}
        >
          🎁 보너스 한 번에 받기
        </button>
      </div>
    </div>
  );
}
