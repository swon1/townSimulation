import { useState, type FormEvent } from 'react';
import { playClickSound } from '../game/sound';
import { isSupabaseConfigured } from '../services/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { useSocialStore } from '../store/useSocialStore';
import type { UserProfile } from '../types/auth';
import modalStyles from './Modal.module.css';
import styles from './NeighborsModal.module.css';

type NeighborTab = 'friends' | 'requests' | 'recommended' | 'search';

function formatRelativeSeen(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (Number.isNaN(diffSec)) return '최근 활동';
  if (diffSec < 60) return '방금 전';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}분 전`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}시간 전`;
  return `${Math.floor(diffSec / 86400)}일 전`;
}

/**
 * Phase 5-B 서로이웃 관리 · 추천 마을 · 유저 검색 통합 모달
 */
export function NeighborsModal() {
  const isOpen = useSocialStore((s) => s.isNeighborsModalOpen);
  const neighbors = useSocialStore((s) => s.neighbors);
  const recommendedTowns = useSocialStore((s) => s.recommendedTowns);
  const searchResults = useSocialStore((s) => s.searchResults);
  const isLoading = useSocialStore((s) => s.isLoadingSocial);
  const isLoadingVisit = useSocialStore((s) => s.isLoadingVisit);
  const socialError = useSocialStore((s) => s.socialError);
  const socialNotice = useSocialStore((s) => s.socialNotice);

  const setNeighborsModalOpen = useSocialStore((s) => s.setNeighborsModalOpen);
  const setRankingModalOpen = useSocialStore((s) => s.setRankingModalOpen);
  const openGuestbook = useSocialStore((s) => s.openGuestbook);
  const searchUsers = useSocialStore((s) => s.searchUsers);
  const requestNeighbor = useSocialStore((s) => s.requestNeighbor);
  const acceptNeighbor = useSocialStore((s) => s.acceptNeighbor);
  const removeNeighbor = useSocialStore((s) => s.removeNeighbor);
  const visitTown = useSocialStore((s) => s.visitTown);

  const authUser = useAuthStore((s) => s.user);
  const authProfile = useAuthStore((s) => s.profile);
  const openAuthModal = useAuthStore((s) => s.openAuthModal);

  const [activeTab, setActiveTab] = useState<NeighborTab>('recommended');
  const [query, setQuery] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  if (!isOpen) {
    return null;
  }

  const acceptedList = neighbors.filter((n) => n.status === 'accepted');
  const incomingList = neighbors.filter(
    (n) => n.status === 'pending' && n.direction === 'incoming',
  );
  const outgoingList = neighbors.filter(
    (n) => n.status === 'pending' && n.direction === 'outgoing',
  );
  const relationByUserId = new Map(
    neighbors.map((n) => [n.otherProfile.id, n]),
  );

  const handleCopyMyCode = async () => {
    if (!authProfile) return;
    playClickSound();
    try {
      await navigator.clipboard.writeText(authProfile.friendCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // 무시
    }
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void searchUsers(query);
  };

  const renderUserRow = (p: UserProfile) => {
    const rel = relationByUserId.get(p.id);
    return (
      <div key={p.id} className={styles.userCard}>
        <div className={styles.avatar} aria-hidden="true">
          {p.nickname.slice(0, 1)}
        </div>
        <div className={styles.userInfo}>
          <div className={styles.userTop}>
            <span className={styles.nickname}>{p.nickname}</span>
            <span className={styles.codeTag}>{p.friendCode}</span>
            <span className={styles.seenTag}>
              {formatRelativeSeen(p.lastSeenAt)}
            </span>
          </div>
          <div className={styles.townTitle}>{p.townName}</div>
          <div className={styles.statsLine}>
            Lv.{p.level} · 인구 {p.population}명 · 자산{' '}
            {p.gold.toLocaleString()}G
          </div>
        </div>
        <div className={styles.cardActions}>
          <button
            type="button"
            className={styles.visitBtn}
            disabled={isLoadingVisit}
            onClick={() => void visitTown(p)}
          >
            🏡 방문하기
          </button>
          {!rel ? (
            <button
              type="button"
              className={styles.subBtn}
              onClick={() => void requestNeighbor(p.id)}
            >
              🤝 이웃 신청
            </button>
          ) : rel.status === 'accepted' ? (
            <span className={styles.statusChip}>서로이웃 ✓</span>
          ) : rel.direction === 'incoming' ? (
            <button
              type="button"
              className={styles.acceptBtn}
              onClick={() => void acceptNeighbor(rel.id)}
            >
              ✅ 수락
            </button>
          ) : (
            <span className={styles.statusChip}>신청 완료</span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className={modalStyles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="neighbors-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setNeighborsModalOpen(false);
        }
      }}
    >
      <div className={`${modalStyles.modal} ${styles.neighborsModal}`}>
        <div className={modalStyles.header}>
          <div>
            <h2 id="neighbors-modal-title" className={modalStyles.title}>
              🏡 온라인 이웃 마을
            </h2>
            <p className={styles.subtitle}>
              다른 시장님들의 100×100 마을을 방문해 구경하고, 하루 3회 일손을
              도와 보너스 골드와 XP를 얻어 보세요!
            </p>
          </div>
          <button
            type="button"
            className={modalStyles.closeBtn}
            aria-label="이웃 마을 닫기"
            onClick={() => setNeighborsModalOpen(false)}
          >
            ✕
          </button>
        </div>

        {/* 내 친구 코드 + 바로가기 바 */}
        <div className={styles.topStrip}>
          {authProfile ? (
            <div className={styles.myCodeBox}>
              <span className={styles.myCodeLabel}>내 친구 코드</span>
              <strong className={styles.myCodeValue}>
                {authProfile.friendCode}
              </strong>
              <button
                type="button"
                className={styles.smallBtn}
                onClick={() => void handleCopyMyCode()}
              >
                {copiedCode ? '✅ 복사됨' : '📋 복사'}
              </button>
            </div>
          ) : (
            <div className={styles.guestNotice}>
              <span>로그인하면 친구 코드 발급 · 서로이웃 신청 · 일손 돕기가 가능해요.</span>
              <button
                type="button"
                className={styles.smallBtn}
                onClick={() => {
                  setNeighborsModalOpen(false);
                  openAuthModal('login');
                }}
              >
                로그인
              </button>
            </div>
          )}

          <div className={styles.quickLinks}>
            {authUser && authProfile && (
              <button
                type="button"
                className={styles.smallBtn}
                onClick={() =>
                  void openGuestbook({
                    townId: authUser.id,
                    townName: authProfile.townName,
                    ownerNickname: authProfile.nickname,
                  })
                }
              >
                📖 내 방명록
              </button>
            )}
            <button
              type="button"
              className={styles.smallBtn}
              onClick={() => {
                setNeighborsModalOpen(false);
                setRankingModalOpen(true);
              }}
            >
              🏆 TOP 50 랭킹
            </button>
          </div>
        </div>

        {!isSupabaseConfigured && (
          <div className={styles.setupNotice}>
            🔧 Supabase 환경 변수가 연결되지 않아 오프라인 모드입니다.{' '}
            <code>supabase/schema_social.sql</code> 실행 및 <code>.env.local</code>{' '}
            설정 후 실제 온라인 이웃 방문을 이용할 수 있습니다.
          </div>
        )}

        {socialError && (
          <div className={styles.errorBox} role="alert">
            ⚠ {socialError}
          </div>
        )}
        {socialNotice && (
          <div className={styles.noticeBox} role="status">
            {socialNotice}
          </div>
        )}

        {/* 4개 탭 */}
        <div className={styles.tabs} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'friends'}
            className={`${styles.tabBtn} ${
              activeTab === 'friends' ? styles.tabActive : ''
            }`}
            onClick={() => {
              playClickSound();
              setActiveTab('friends');
            }}
          >
            🤝 내 서로이웃 ({acceptedList.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'requests'}
            className={`${styles.tabBtn} ${
              activeTab === 'requests' ? styles.tabActive : ''
            }`}
            onClick={() => {
              playClickSound();
              setActiveTab('requests');
            }}
          >
            📩 신청 관리
            {incomingList.length > 0 && (
              <span className={styles.badge}>{incomingList.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'recommended'}
            className={`${styles.tabBtn} ${
              activeTab === 'recommended' ? styles.tabActive : ''
            }`}
            onClick={() => {
              playClickSound();
              setActiveTab('recommended');
            }}
          >
            🌟 추천 마을 ({recommendedTowns.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'search'}
            className={`${styles.tabBtn} ${
              activeTab === 'search' ? styles.tabActive : ''
            }`}
            onClick={() => {
              playClickSound();
              setActiveTab('search');
            }}
          >
            🔍 유저 검색
          </button>
        </div>

        {/* 검색 탭 입력폼 */}
        {activeTab === 'search' && (
          <form className={styles.searchForm} onSubmit={handleSearchSubmit}>
            <input
              type="text"
              className={styles.searchInput}
              placeholder="시장 닉네임 또는 친구 코드 (예: RT-4821) 입력..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="submit"
              className={styles.visitBtn}
              disabled={!isSupabaseConfigured || isLoading}
            >
              검색
            </button>
          </form>
        )}

        {/* 본문 리스트 */}
        <div className={styles.listArea}>
          {isLoading ? (
            <div className={styles.emptyBox}>마을 목록을 불러오는 중...</div>
          ) : activeTab === 'friends' ? (
            acceptedList.length === 0 ? (
              <div className={styles.emptyBox}>
                아직 서로이웃이 없어요! [추천 마을]이나 [유저 검색]에서 새로운
                이웃을 사귀어 보세요.
              </div>
            ) : (
              acceptedList.map((rel) => (
                <div key={rel.id} className={styles.userCard}>
                  <div className={styles.avatar} aria-hidden="true">
                    {rel.otherProfile.nickname.slice(0, 1)}
                  </div>
                  <div className={styles.userInfo}>
                    <div className={styles.userTop}>
                      <span className={styles.nickname}>
                        {rel.otherProfile.nickname}
                      </span>
                      <span className={styles.codeTag}>
                        {rel.otherProfile.friendCode}
                      </span>
                    </div>
                    <div className={styles.townTitle}>
                      {rel.otherProfile.townName}
                    </div>
                    <div className={styles.statsLine}>
                      Lv.{rel.otherProfile.level} · 인구{' '}
                      {rel.otherProfile.population}명 · 자산{' '}
                      {rel.otherProfile.gold.toLocaleString()}G
                    </div>
                  </div>
                  <div className={styles.cardActions}>
                    <button
                      type="button"
                      className={styles.visitBtn}
                      disabled={isLoadingVisit}
                      onClick={() => void visitTown(rel.otherProfile)}
                    >
                      🏡 방문하기
                    </button>
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      onClick={() => void removeNeighbor(rel.id)}
                    >
                      해제
                    </button>
                  </div>
                </div>
              ))
            )
          ) : activeTab === 'requests' ? (
            incomingList.length === 0 && outgoingList.length === 0 ? (
              <div className={styles.emptyBox}>
                현재 대기 중인 서로이웃 신청이 없습니다.
              </div>
            ) : (
              <>
                {incomingList.length > 0 && (
                  <div className={styles.sectionLabel}>
                    받은 서로이웃 신청 ({incomingList.length})
                  </div>
                )}
                {incomingList.map((rel) => (
                  <div key={rel.id} className={styles.userCard}>
                    <div className={styles.avatar} aria-hidden="true">
                      {rel.otherProfile.nickname.slice(0, 1)}
                    </div>
                    <div className={styles.userInfo}>
                      <div className={styles.userTop}>
                        <span className={styles.nickname}>
                          {rel.otherProfile.nickname}
                        </span>
                        <span className={styles.codeTag}>
                          {rel.otherProfile.friendCode}
                        </span>
                      </div>
                      <div className={styles.townTitle}>
                        {rel.otherProfile.townName} (Lv.{rel.otherProfile.level})
                      </div>
                    </div>
                    <div className={styles.cardActions}>
                      <button
                        type="button"
                        className={styles.acceptBtn}
                        onClick={() => void acceptNeighbor(rel.id)}
                      >
                        ✅ 수락
                      </button>
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        onClick={() => void removeNeighbor(rel.id)}
                      >
                        거절
                      </button>
                    </div>
                  </div>
                ))}

                {outgoingList.length > 0 && (
                  <div className={styles.sectionLabel}>
                    보낸 신청 ({outgoingList.length})
                  </div>
                )}
                {outgoingList.map((rel) => (
                  <div key={rel.id} className={styles.userCard}>
                    <div className={styles.avatar} aria-hidden="true">
                      {rel.otherProfile.nickname.slice(0, 1)}
                    </div>
                    <div className={styles.userInfo}>
                      <div className={styles.userTop}>
                        <span className={styles.nickname}>
                          {rel.otherProfile.nickname}
                        </span>
                        <span className={styles.codeTag}>
                          {rel.otherProfile.friendCode}
                        </span>
                      </div>
                      <div className={styles.townTitle}>
                        {rel.otherProfile.townName} · 수락 대기 중
                      </div>
                    </div>
                    <div className={styles.cardActions}>
                      <button
                        type="button"
                        className={styles.subBtn}
                        onClick={() => void removeNeighbor(rel.id)}
                      >
                        신청 취소
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )
          ) : activeTab === 'recommended' ? (
            recommendedTowns.length === 0 ? (
              <div className={styles.emptyBox}>
                아직 표시할 추천 마을이 없습니다. 다른 시장님이 가입하면 이곳에
                자동으로 나타납니다!
              </div>
            ) : (
              recommendedTowns.map(renderUserRow)
            )
          ) : searchResults.length === 0 ? (
            <div className={styles.emptyBox}>
              닉네임 또는 친구 코드(예: RT-4821)를 입력하고 검색해 보세요.
            </div>
          ) : (
            searchResults.map(renderUserRow)
          )}
        </div>
      </div>
    </div>
  );
}
