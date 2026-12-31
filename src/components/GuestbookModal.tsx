import { useState, type FormEvent } from 'react';
import { useAuthStore } from '../store/useAuthStore';
import { useSocialStore } from '../store/useSocialStore';
import modalStyles from './Modal.module.css';
import styles from './GuestbookModal.module.css';

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Phase 5-B 마을 방명록 모달 (방문 중인 이웃 마을 & 내 마을 공용)
 */
export function GuestbookModal() {
  const isOpen = useSocialStore((s) => s.isGuestbookModalOpen);
  const target = useSocialStore((s) => s.guestbookTarget);
  const entries = useSocialStore((s) => s.guestbookEntries);
  const isLoading = useSocialStore((s) => s.isLoadingSocial);
  const socialError = useSocialStore((s) => s.socialError);
  const socialNotice = useSocialStore((s) => s.socialNotice);
  const closeGuestbook = useSocialStore((s) => s.closeGuestbook);
  const postGuestbook = useSocialStore((s) => s.postGuestbook);
  const deleteGuestbook = useSocialStore((s) => s.deleteGuestbook);

  const authUser = useAuthStore((s) => s.user);
  const openAuthModal = useAuthStore((s) => s.openAuthModal);

  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);

  if (!isOpen || !target) {
    return null;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!message.trim() || isSending) return;
    setIsSending(true);
    const ok = await postGuestbook(message);
    setIsSending(false);
    if (ok) {
      setMessage('');
    }
  };

  return (
    <div
      className={modalStyles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="guestbook-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closeGuestbook();
        }
      }}
    >
      <div className={`${modalStyles.modal} ${styles.guestbookModal}`}>
        <div className={modalStyles.header}>
          <div>
            <h2 id="guestbook-modal-title" className={modalStyles.title}>
              📖 {target.townName} 방명록
            </h2>
            <p className={styles.subtitle}>
              {target.ownerNickname}님 마을에 따뜻한 응원 메시지를 남겨 보세요!
            </p>
          </div>
          <button
            type="button"
            className={modalStyles.closeBtn}
            aria-label="방명록 닫기"
            onClick={closeGuestbook}
          >
            ✕
          </button>
        </div>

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

        {/* 작성 폼 */}
        {authUser ? (
          <form className={styles.writeForm} onSubmit={handleSubmit}>
            <div className={styles.inputRow}>
              <input
                type="text"
                maxLength={120}
                className={styles.input}
                placeholder="마을이 너무 예뻐요! 응원합니다 💛 (최대 120자)"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={isSending}
              />
              <button
                type="submit"
                className={styles.submitBtn}
                disabled={isSending || message.trim().length === 0}
              >
                {isSending ? '등록 중...' : '💌 남기기'}
              </button>
            </div>
            <div className={styles.charCount}>{message.length} / 120자</div>
          </form>
        ) : (
          <div className={styles.loginPrompt}>
            <span>방명록을 작성하려면 먼저 로그인해 주세요.</span>
            <button
              type="button"
              className={styles.submitBtn}
              onClick={() => {
                closeGuestbook();
                openAuthModal('login');
              }}
            >
              로그인
            </button>
          </div>
        )}

        {/* 방명록 메시지 목록 */}
        <div className={styles.feed}>
          {isLoading ? (
            <div className={styles.emptyBox}>방명록을 불러오는 중...</div>
          ) : entries.length === 0 ? (
            <div className={styles.emptyBox}>
              아직 방명록이 비어 있어요. 첫 번째 응원 메시지를 남겨 보세요! ✨
            </div>
          ) : (
            entries.map((entry) => {
              const canDelete =
                authUser &&
                (authUser.id === entry.authorId ||
                  authUser.id === entry.targetTownId);
              return (
                <div key={entry.id} className={styles.entryCard}>
                  <div className={styles.entryHeader}>
                    <span className={styles.author}>
                      ✍️ {entry.authorNickname}
                    </span>
                    <div className={styles.entryRight}>
                      <span className={styles.dateText}>
                        {formatDateTime(entry.createdAt)}
                      </span>
                      {canDelete && (
                        <button
                          type="button"
                          className={styles.deleteBtn}
                          title="방명록 삭제"
                          onClick={() => void deleteGuestbook(entry.id)}
                        >
                          🗑
                        </button>
                      )}
                    </div>
                  </div>
                  <p className={styles.entryMsg}>{entry.message}</p>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
