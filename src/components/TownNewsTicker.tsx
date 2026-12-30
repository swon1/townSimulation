import { useCitizenStore } from '../store/useCitizenStore';
import styles from './TownNewsTicker.module.css';

function formatNewsTime(iso: string): string {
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
 * 좌측 하단 '실시간 마을 소식' 미니 티커 (접기/펼치기 지원)
 * - 시민 간 자율 이벤트(인사, 수다, 하이파이브, 커피, 사진, 하트 산책), 대화, 전입 소식을 표시합니다.
 */
export function TownNewsTicker() {
  const newsFeed = useCitizenStore((s) => s.newsFeed);
  const isNewsOpen = useCitizenStore((s) => s.isNewsOpen);
  const setNewsOpen = useCitizenStore((s) => s.setNewsOpen);

  const latest = newsFeed[0];
  const recentItems = newsFeed.slice(0, 8);

  return (
    <section className={styles.ticker} aria-label="실시간 마을 소식">
      <button
        type="button"
        className={styles.headerBtn}
        onClick={() => setNewsOpen(!isNewsOpen)}
        aria-expanded={isNewsOpen}
      >
        <span className={styles.headerLeft}>
          <span aria-hidden="true">📰</span>
          <span className={styles.headerTitle}>실시간 마을 소식</span>
          <span className={styles.countBadge}>{newsFeed.length}</span>
        </span>
        <span className={styles.toggleLabel}>{isNewsOpen ? '접기 ▼' : '펼치기 ▲'}</span>
      </button>

      {!isNewsOpen && latest && (
        <div className={styles.previewOneLine}>
          {latest.icon} {latest.message}
        </div>
      )}

      {isNewsOpen && (
        <div className={styles.feedList} aria-live="polite">
          {recentItems.map((item) => (
            <div key={item.id} className={styles.feedItem}>
              <span className={styles.feedIcon} aria-hidden="true">
                {item.icon}
              </span>
              <div className={styles.feedBody}>
                <span>{item.message}</span>
                <span className={styles.feedTime}>
                  {formatNewsTime(item.createdAt)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
