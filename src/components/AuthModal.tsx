import { useEffect, useState, type FormEvent } from 'react';
import { playClickSound } from '../game/sound';
import { generateFriendCode } from '../services/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { useTownStore } from '../store/useTownStore';
import modalStyles from './Modal.module.css';
import styles from './AuthModal.module.css';

function formatSyncTime(iso: string | null): string {
  if (!iso) return '기록 없음';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '기록 없음';
  return d.toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Phase 5-A 통합 계정 모달
 * - 비로그인: 이메일/비밀번호 간편 로그인·회원가입 + Google OAuth 확장 버튼 + 게스트 안내
 * - 최초 가입: 시장 닉네임 · 마을 이름 · 고유 친구 코드(RT-XXXX) 온보딩 설정
 * - 로그인 완료: 내 프로필 카드 (친구 코드 복사, 이름 변경, 지금 클라우드 동기화, 로그아웃)
 */
export function AuthModal() {
  const isOpen = useAuthStore((s) => s.isAuthModalOpen);
  const view = useAuthStore((s) => s.authModalView);
  const isConfigured = useAuthStore((s) => s.isConfigured);
  const isSubmitting = useAuthStore((s) => s.isSubmitting);
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const authError = useAuthStore((s) => s.authError);
  const authNotice = useAuthStore((s) => s.authNotice);

  const closeAuthModal = useAuthStore((s) => s.closeAuthModal);
  const setAuthModalView = useAuthStore((s) => s.setAuthModalView);
  const signInWithEmail = useAuthStore((s) => s.signInWithEmail);
  const signUpWithEmail = useAuthStore((s) => s.signUpWithEmail);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const signOut = useAuthStore((s) => s.signOut);
  const completeOnboarding = useAuthStore((s) => s.completeOnboarding);
  const updateTownAndNickname = useAuthStore((s) => s.updateTownAndNickname);

  const town = useTownStore((s) => s.town);
  const cloudSyncStatus = useTownStore((s) => s.cloudSyncStatus);
  const lastCloudSyncedAt = useTownStore((s) => s.lastCloudSyncedAt);
  const triggerManualCloudSync = useTownStore((s) => s.triggerManualCloudSync);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [nickname, setNickname] = useState('');
  const [townName, setTownName] = useState('햇살 리치타운');
  const [friendCode, setFriendCode] = useState(() => generateFriendCode());
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (view === 'onboarding') {
      setTownName(town?.townName ?? '햇살 리치타운');
      setFriendCode(generateFriendCode());
      setNickname('');
    } else if (view === 'profile' && profile) {
      setNickname(profile.nickname);
      setTownName(profile.townName);
    }
    setCopiedCode(false);
  }, [isOpen, view, profile, town?.townName]);

  if (!isOpen) {
    return null;
  }

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await signInWithEmail(email, password);
  };

  const handleSignupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      useAuthStore.setState({
        authError: '비밀번호는 최소 6자 이상 입력해 주세요.',
      });
      return;
    }
    if (password !== passwordConfirm) {
      useAuthStore.setState({
        authError: '비밀번호 확인이 일치하지 않습니다.',
      });
      return;
    }
    await signUpWithEmail(email, password);
  };

  const handleOnboardingSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await completeOnboarding({ nickname, townName, friendCode });
  };

  const handleProfileSave = async (e: FormEvent) => {
    e.preventDefault();
    await updateTownAndNickname({ nickname, townName });
  };

  const handleCopyFriendCode = async () => {
    if (!profile) return;
    playClickSound();
    try {
      await navigator.clipboard.writeText(profile.friendCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // 클립보드 권한 불가 시 무시
    }
  };

  const syncLabel =
    cloudSyncStatus === 'syncing'
      ? '클라우드 동기화 중...'
      : cloudSyncStatus === 'synced'
        ? `클라우드 동기화 완료 (${formatSyncTime(lastCloudSyncedAt)})`
        : cloudSyncStatus === 'pending'
          ? '로컬 저장됨 (곧 클라우드 자동 동기화)'
          : cloudSyncStatus === 'error'
            ? '동기화 오류 — 아래 버튼으로 재시도하세요'
            : '로컬 저장 모드';

  return (
    <div
      className={modalStyles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && view !== 'onboarding') {
          closeAuthModal();
        }
      }}
    >
      <div className={`${modalStyles.modal} ${styles.authModal}`}>
        <div className={modalStyles.header}>
          <h2 id="auth-modal-title" className={modalStyles.title}>
            {view === 'profile'
              ? '👤 내 시장 프로필 & 클라우드'
              : view === 'onboarding'
                ? '✨ 시장 취임 프로필 설정'
                : view === 'signup'
                  ? '🌱 리치타운 계정 만들기'
                  : '☁️ 클라우드 로그인'}
          </h2>
          {view !== 'onboarding' && (
            <button
              type="button"
              className={modalStyles.closeBtn}
              aria-label="닫기"
              onClick={closeAuthModal}
            >
              ✕
            </button>
          )}
        </div>

        {/* Supabase 미설정 시 친절한 환경 설정 안내 + 게스트 모드 유지 */}
        {!isConfigured && (view === 'login' || view === 'signup') && (
          <div className={styles.setupGuide}>
            <div className={styles.setupTitle}>
              🔧 Supabase 키가 아직 연결되지 않았습니다 (현재 게스트 모드)
            </div>
            <p className={styles.setupBody}>
              로그인 없이도 지금처럼 브라우저에 마을이 자동 저장됩니다. 클라우드
              저장과 온라인 로그인을 켜려면 아래 2단계만 진행해 주세요:
            </p>
            <ol className={styles.setupSteps}>
              <li>
                Supabase SQL Editor에 <code>supabase/schema.sql</code> 복사 후
                실행
              </li>
              <li>
                프로젝트 루트 <code>.env.local</code>에{' '}
                <code>VITE_SUPABASE_URL</code>,{' '}
                <code>VITE_SUPABASE_ANON_KEY</code> 입력 후 개발 서버 재시작
              </li>
            </ol>
          </div>
        )}

        {authError && (
          <div className={styles.errorBox} role="alert">
            ⚠ {authError}
          </div>
        )}
        {authNotice && (
          <div className={styles.noticeBox} role="status">
            ✅ {authNotice}
          </div>
        )}

        {/* 1) 로그인 / 회원가입 화면 */}
        {(view === 'login' || view === 'signup') && (
          <>
            <div className={styles.tabRow} role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={view === 'login'}
                className={`${styles.tabBtn} ${
                  view === 'login' ? styles.tabActive : ''
                }`}
                onClick={() => setAuthModalView('login')}
              >
                로그인
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'signup'}
                className={`${styles.tabBtn} ${
                  view === 'signup' ? styles.tabActive : ''
                }`}
                onClick={() => setAuthModalView('signup')}
              >
                간편 회원가입
              </button>
            </div>

            <form
              className={styles.form}
              onSubmit={view === 'login' ? handleLoginSubmit : handleSignupSubmit}
            >
              <label className={styles.field}>
                <span className={styles.label}>이메일</span>
                <input
                  type="email"
                  required
                  className={styles.input}
                  placeholder="mayor@richtown.kr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={!isConfigured || isSubmitting}
                />
              </label>

              <label className={styles.field}>
                <span className={styles.label}>비밀번호</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  className={styles.input}
                  placeholder="6자 이상 입력"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={!isConfigured || isSubmitting}
                />
              </label>

              {view === 'signup' && (
                <label className={styles.field}>
                  <span className={styles.label}>비밀번호 확인</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    className={styles.input}
                    placeholder="비밀번호를 한 번 더 입력"
                    value={passwordConfirm}
                    onChange={(e) => setPasswordConfirm(e.target.value)}
                    disabled={!isConfigured || isSubmitting}
                  />
                </label>
              )}

              <button
                type="submit"
                className={styles.primaryBtn}
                disabled={!isConfigured || isSubmitting}
              >
                {isSubmitting
                  ? '처리 중...'
                  : view === 'login'
                    ? '☁️ 이메일로 로그인'
                    : '🌱 계정 만들고 시작하기'}
              </button>
            </form>

            <div className={styles.divider}>
              <span>또는</span>
            </div>

            <button
              type="button"
              className={styles.oauthBtn}
              disabled={!isConfigured || isSubmitting}
              onClick={() => void signInWithGoogle()}
            >
              🌐 Google 계정으로 계속하기
            </button>

            <p className={styles.guestHint}>
              💡 게스트로 키우던 현재 마을은 로그인 후 내 계정에 그대로 업로드할
              수 있습니다.
            </p>
          </>
        )}

        {/* 2) 최초 가입 시 시장 닉네임 · 마을 이름 · 친구 코드 설정 */}
        {view === 'onboarding' && (
          <form className={styles.form} onSubmit={handleOnboardingSubmit}>
            <p className={modalStyles.description}>
              서로이웃 방문과 랭킹에 표시될 시장 닉네임과 마을 이름을 정해 주세요.
            </p>

            <label className={styles.field}>
              <span className={styles.label}>시장 닉네임 (2~16자, 고유)</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={16}
                className={styles.input}
                placeholder="예: 햇살시장"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                disabled={isSubmitting}
              />
            </label>

            <label className={styles.field}>
              <span className={styles.label}>마을 이름 (1~24자)</span>
              <input
                type="text"
                required
                minLength={1}
                maxLength={24}
                className={styles.input}
                placeholder="예: 햇살 리치타운"
                value={townName}
                onChange={(e) => setTownName(e.target.value)}
                disabled={isSubmitting}
              />
            </label>

            <div className={styles.codePreviewBox}>
              <div>
                <span className={styles.codeLabel}>발급될 고유 친구 코드</span>
                <div className={styles.codeValue}>{friendCode}</div>
              </div>
              <button
                type="button"
                className={styles.smallBtn}
                onClick={() => {
                  playClickSound();
                  setFriendCode(generateFriendCode());
                }}
              >
                🎲 다른 코드
              </button>
            </div>

            <button
              type="submit"
              className={styles.primaryBtn}
              disabled={isSubmitting}
            >
              {isSubmitting ? '프로필 저장 중...' : '✨ 프로필 완성하고 계속하기'}
            </button>
          </form>
        )}

        {/* 3) 로그인된 유저 프로필 & 클라우드 관리 화면 */}
        {view === 'profile' && profile && (
          <div className={styles.profileWrap}>
            <div className={styles.profileHero}>
              <div className={styles.avatarCircle} aria-hidden="true">
                {profile.nickname.slice(0, 1)}
              </div>
              <div className={styles.heroInfo}>
                <div className={styles.heroName}>{profile.nickname} 시장님</div>
                <div className={styles.heroEmail}>{user?.email ?? ''}</div>
              </div>
            </div>

            <div className={styles.codePreviewBox}>
              <div>
                <span className={styles.codeLabel}>내 고유 친구 코드</span>
                <div className={styles.codeValue}>{profile.friendCode}</div>
              </div>
              <button
                type="button"
                className={styles.smallBtn}
                onClick={() => void handleCopyFriendCode()}
              >
                {copiedCode ? '✅ 복사됨!' : '📋 코드 복사'}
              </button>
            </div>

            <div className={styles.syncCard}>
              <div className={styles.syncInfo}>
                <span className={styles.syncTitle}>☁️ 클라우드 동기화 상태</span>
                <span className={styles.syncSub}>{syncLabel}</span>
              </div>
              <button
                type="button"
                className={styles.smallBtn}
                disabled={cloudSyncStatus === 'syncing'}
                onClick={() => {
                  playClickSound();
                  void triggerManualCloudSync();
                }}
              >
                지금 동기화
              </button>
            </div>

            <form className={styles.form} onSubmit={handleProfileSave}>
              <label className={styles.field}>
                <span className={styles.label}>시장 닉네임</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={16}
                  className={styles.input}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  disabled={isSubmitting}
                />
              </label>

              <label className={styles.field}>
                <span className={styles.label}>마을 이름</span>
                <input
                  type="text"
                  required
                  minLength={1}
                  maxLength={24}
                  className={styles.input}
                  value={townName}
                  onChange={(e) => setTownName(e.target.value)}
                  disabled={isSubmitting}
                />
              </label>

              <div className={styles.profileActions}>
                <button
                  type="submit"
                  className={styles.primaryBtn}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? '저장 중...' : '변경 사항 저장'}
                </button>
                <button
                  type="button"
                  className={styles.logoutBtn}
                  disabled={isSubmitting}
                  onClick={() => void signOut()}
                >
                  로그아웃
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
