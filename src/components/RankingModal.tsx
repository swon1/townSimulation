import { playClickSound } from '../game/sound';
import { isSupabaseConfigured } from '../services/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { useSocialStore } from '../store/useSocialStore';
import type { RankingSortBy } from '../types/social';
import modalStyles from './Modal.module.css';
import styles from './RankingModal.module.css';

const SORT_TABS: ReadonlyArray<{ id: RankingSortBy; label: string }> = [
  { id: 'level', label: '⭐ 레벨 순' },
  { id: 'population', label: '👥 인구 순' },
  { id: 'gold', label: '💰 총 자산 순' },
];

/**
 * Phase 5-B 전체 유저 실시간 TOP 50 마을 랭킹 보드
 */
export function RankingModal() {
  const isOpen = useSocialStore((s) => s.isRankingModalOpen);
  const rankings = useSocialStore((s) => s.rankings);
  const sortBy = useSocialStore((s) => s.rankingSortBy);
  const isLoading = useSocialStore((s) => s.isLoadingSocial);
  const isLoadingVisit = useSocialStore((s) => s.isLoadingVisit);
  const socialError = useSocialStore((s) => s.socialError);
  const setRankingModalOpen = useSocialStore((s) => s.setRankingModalOpen);
  const loadRankings = useSocialStore((s) => s.loadRankings);
  const visitTown = useSocialStore((s) => s.visitTown);

  const authUser = useAuthStore((s) => s.user);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className={modalStyles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ranking-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setRankingModalOpen(false);
        }
      }}
    >
      <div className={`${modalStyles.modal} ${styles.rankingModal}`}>
        <div className={modalStyles.header}>
          <div>
            <h2 id="ranking-modal-title" className={modalStyles.title}>
              🏆 실시간 리치타운 TOP 50 랭킹
            </h2>
            <p className={styles.subtitle}>
              전 세계 시장님들의 마을 순위를 확인하고 원하는 도시를 바로 방문해
              구경해 보세요!
            </p>
          </div>
          <button
            type="button"
            className={modalStyles.closeBtn}
            aria-label="랭킹 닫기"
            onClick={() => setRankingModalOpen(false)}
          >
            ✕
          </button>
        </div>

        <div className={styles.tabRow} role="tablist">
          {SORT_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={sortBy === t.id}
              className={`${styles.tabBtn} ${
                sortBy === t.id ? styles.tabActive : ''
              }`}
              onClick={() => {
                playClickSound();
                void loadRankings(t.id);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {!isSupabaseConfigured && (
          <div className={styles.setupNotice}>
            🔧 Supabase 연결 후 실시간 전체 유저 TOP 50 랭킹이 표시됩니다.
          </div>
        )}

        {socialError && (
          <div className={styles.errorBox} role="alert">
            ⚠ {socialError}
          </div>
        )}

        <div className={styles.list}>
          {isLoading ? (
            <div className={styles.emptyBox}>실시간 랭킹을 불러오는 중...</div>
          ) : rankings.length === 0 ? (
            <div className={styles.emptyBox}>
              아직 등록된 온라인 마을이 없습니다. 첫 번째 랭커가 되어 보세요!
            </div>
          ) : (
            rankings.map((p, idx) => {
              const rank = idx + 1;
              const isMe = Boolean(authUser && authUser.id === p.id);
              const medal =
                rank === 1
                  ? '🥇'
                  : rank === 2
                    ? '🥈'
                    : rank === 3
                      ? '🥉'
                      : `${rank}위`;

              return (
                <div
                  key={p.id}
                  className={`${styles.row} ${isMe ? styles.rowMe : ''} ${
                    rank <= 3 ? styles.rowTop : ''
                  }`}
                >
                  <div className={styles.rankBadge}>{medal}</div>
                  <div className={styles.info}>
                    <div className={styles.nameLine}>
                      <span className={styles.nick}>{p.nickname}</span>
                      {isMe && <span className={styles.meTag}>내 마을</span>}
                      <span className={styles.codeTag}>{p.friendCode}</span>
                    </div>
                    <div className={styles.townName}>{p.townName}</div>
                  </div>
                  <div className={styles.metrics}>
                    <span
                      className={
                        sortBy === 'level' ? styles.metricPrimary : styles.metricSub
                      }
                    >
                      Lv.{p.level}
                    </span>
                    <span
                      className={
                        sortBy === 'population'
                          ? styles.metricPrimary
                          : styles.metricSub
                      }
                    >
                      👥 {p.population}명
                    </span>
                    <span
                      className={
                        sortBy === 'gold' ? styles.metricPrimary : styles.metricSub
                      }
                    >
                      💰 {p.gold.toLocaleString()}G
                    </span>
                  </div>
                  {!isMe && (
                    <button
                      type="button"
                      className={styles.visitBtn}
                      disabled={isLoadingVisit}
                      onClick={() => void visitTown(p)}
                    >
                      🏡 방문
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
