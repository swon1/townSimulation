import { MAX_DAILY_HELPS_PER_NEIGHBOR } from '../services/social';
import { useAuthStore } from '../store/useAuthStore';
import { useSocialStore } from '../store/useSocialStore';
import { useTownStore } from '../store/useTownStore';
import styles from './VisitModeBanner.module.css';

/**
 * Phase 5-B 읽기 전용 방문 모드 상단 고정 파스텔 배너
 * - 방문 중인 이웃 정보, 일손 돕기 잔여 횟수, 방명록, 이웃 신청, [내 마을로 돌아가기] 제공
 */
export function VisitModeBanner() {
  const session = useSocialStore((s) => s.visitingSession);
  const neighbors = useSocialStore((s) => s.neighbors);
  const exitVisitMode = useSocialStore((s) => s.exitVisitMode);
  const openGuestbook = useSocialStore((s) => s.openGuestbook);
  const requestNeighbor = useSocialStore((s) => s.requestNeighbor);
  const collectFeedback = useTownStore((s) => s.collectFeedback);
  const statusMessage = useTownStore((s) => s.statusMessage);
  const authUser = useAuthStore((s) => s.user);

  if (!session) {
    return null;
  }

  const { targetProfile, helpCountToday } = session;
  const remaining = Math.max(0, MAX_DAILY_HELPS_PER_NEIGHBOR - helpCountToday);
  const existingRel = neighbors.find(
    (n) => n.otherProfile.id === targetProfile.id,
  );

  return (
    <>
      <header className={styles.bannerWrap} aria-label="이웃 마을 방문 배너">
        <div className={styles.bannerCard}>
          <div className={styles.infoBlock}>
            <span className={styles.visitPill}>읽기 전용 방문 중</span>
            <h1 className={styles.title}>
              🏡 {targetProfile.nickname}님의 {targetProfile.townName}
            </h1>
            <span className={styles.meta}>
              Lv.{targetProfile.level} · 인구 {targetProfile.population}명
            </span>
          </div>

          <div className={styles.actions}>
            <div
              className={`${styles.helpPill} ${
                remaining === 0 ? styles.helpDone : ''
              }`}
              title="이웃 마을의 주택·상점 위 💗 돕기 말풍선을 클릭하면 골드와 XP를 얻습니다."
            >
              💗 일손 돕기 {helpCountToday}/{MAX_DAILY_HELPS_PER_NEIGHBOR}
            </div>

            <button
              type="button"
              className={styles.btn}
              onClick={() =>
                void openGuestbook({
                  townId: targetProfile.id,
                  townName: targetProfile.townName,
                  ownerNickname: targetProfile.nickname,
                })
              }
            >
              📖 방명록
            </button>

            {authUser && !existingRel && (
              <button
                type="button"
                className={styles.btn}
                onClick={() => void requestNeighbor(targetProfile.id)}
              >
                🤝 이웃 신청
              </button>
            )}
            {existingRel?.status === 'accepted' && (
              <span className={styles.friendTag}>🤝 서로이웃</span>
            )}
            {existingRel?.status === 'pending' && (
              <span className={styles.friendTag}>⏳ 신청 중</span>
            )}

            <button
              type="button"
              className={styles.returnBtn}
              onClick={exitVisitMode}
            >
              🏠 내 마을로 돌아가기
            </button>
          </div>
        </div>

        <div className={styles.hintPill}>
          {remaining > 0
            ? `💡 이웃의 주택·상점 위 💗 돕기 말풍선을 눌러 일손을 도와주세요! (남은 횟수 ${remaining}회 · +120G / +30 XP)`
            : '✨ 오늘 이 마을의 일손 돕기를 모두 마쳤어요! 방명록에 따뜻한 인사를 남겨 보세요.'}
        </div>
      </header>

      {collectFeedback ? (
        <div
          key={collectFeedback.id}
          className={styles.feedbackPill}
          role="status"
          aria-live="polite"
        >
          <span>{collectFeedback.title}</span>
          <strong className={styles.gold}>
            +{collectFeedback.gold.toLocaleString()} G
          </strong>
          <span>/</span>
          <strong className={styles.xp}>
            +{collectFeedback.xp.toLocaleString()} XP
          </strong>
        </div>
      ) : statusMessage ? (
        <div className={styles.toastBottom}>{statusMessage}</div>
      ) : null}
    </>
  );
}
