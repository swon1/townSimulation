import { formatElapsedKorean } from '../game/economy';
import { useTownStore } from '../store/useTownStore';
import styles from './Modal.module.css';

/**
 * 재접속 시 오프라인 수익 정산 결과를 안내하는 환영 모달
 */
export function OfflineSummaryModal() {
  const offlineSummary = useTownStore((s) => s.offlineSummary);
  const dismissOfflineSummary = useTownStore((s) => s.dismissOfflineSummary);
  const collectAllGold = useTownStore((s) => s.collectAllGold);

  if (!offlineSummary) {
    return null;
  }

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-modal-title"
    >
      <div className={styles.modal}>
        <div className={styles.header}>
          <h2 id="offline-modal-title" className={styles.title}>
            🏡 다시 오신 것을 환영해요!
          </h2>
          <button
            type="button"
            className={styles.closeBtn}
            aria-label="닫기"
            onClick={dismissOfflineSummary}
          >
            ✕
          </button>
        </div>

        <p className={styles.description}>
          자리를 비우신 동안 마을의 주택과 상점이 열심히 운영되어 각 건물 금고에
          수익이 차곡차곡 쌓였습니다.
        </p>

        <div className={styles.highlightBox}>
          <div className={styles.highlightRow}>
            <span>오프라인 경과 시간</span>
            <strong>
              {formatElapsedKorean(offlineSummary.elapsedSeconds)}
              {offlineSummary.cappedAtMaxHours ? ' (최대 12시간 정산)' : ''}
            </strong>
          </div>
          <div className={styles.highlightRow}>
            <span>수익이 쌓인 건물</span>
            <strong>{offlineSummary.affectedBuildings}채</strong>
          </div>
          <div className={styles.highlightRow}>
            <span>금고 누적 오프라인 수익</span>
            <span className={styles.highlightGold}>
              +{offlineSummary.totalAddedGold.toLocaleString()}G
            </span>
          </div>
        </div>

        <div className={styles.btnRow}>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={dismissOfflineSummary}
          >
            마을 둘러보기
          </button>
          <button
            type="button"
            className={styles.btnGold}
            onClick={() => {
              collectAllGold();
              dismissOfflineSummary();
            }}
          >
            바로 전체 수금하기
          </button>
        </div>
      </div>
    </div>
  );
}
