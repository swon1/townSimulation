import { useAuthStore } from '../store/useAuthStore';
import type { TownSaveData } from '../types/save';
import modalStyles from './Modal.module.css';
import styles from './CloudMigrationModal.module.css';

function formatSavedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '알 수 없음';
  return d.toLocaleString('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function TownSummaryBox({
  badge,
  town,
  highlight,
}: {
  badge: string;
  town: TownSaveData;
  highlight?: boolean;
}) {
  return (
    <div className={`${styles.summaryCard} ${highlight ? styles.summaryHighlight : ''}`}>
      <span className={styles.summaryBadge}>{badge}</span>
      <div className={styles.summaryName}>{town.townName}</div>
      <div className={styles.summaryStats}>
        <span>Lv.{town.resources.level}</span>
        <span>·</span>
        <span>{town.resources.gold.toLocaleString()}G</span>
        <span>·</span>
        <span>건물 {town.map.objects.length}채</span>
      </div>
      <div className={styles.summaryTime}>
        마지막 저장: {formatSavedTime(town.savedAt)}
      </div>
    </div>
  );
}

/**
 * 게스트(localStorage) 마을 → 로그인 계정 클라우드 자동 이전 / 충돌 선택 모달
 */
export function CloudMigrationModal() {
  const prompt = useAuthStore((s) => s.migrationPrompt);
  const profile = useAuthStore((s) => s.profile);
  const isSubmitting = useAuthStore((s) => s.isSubmitting);
  const authError = useAuthStore((s) => s.authError);
  const resolveMigration = useAuthStore((s) => s.resolveMigration);

  if (!prompt || !profile) {
    return null;
  }

  return (
    <div
      className={modalStyles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="migration-modal-title"
    >
      <div className={`${modalStyles.modal} ${styles.migrationModal}`}>
        <div className={modalStyles.header}>
          <h2 id="migration-modal-title" className={modalStyles.title}>
            {prompt.mode === 'upload_local'
              ? '☁️ 현재 브라우저의 마을을 내 계정에 저장할까요?'
              : '☁️ 클라우드 마을과 로컬 마을이 모두 발견되었습니다'}
          </h2>
        </div>

        <p className={modalStyles.description}>
          {prompt.mode === 'upload_local'
            ? `게스트로 키우던 마을 데이터를 '${profile.nickname}'님 계정의 클라우드에 그대로 이어서 저장할 수 있습니다.`
            : '데이터가 의도치 않게 덮어쓰이지 않도록 이어서 플레이할 마을을 선택해 주세요.'}
        </p>

        {authError && (
          <div className={styles.errorBox} role="alert">
            ⚠ {authError}
          </div>
        )}

        <div className={styles.compareGrid}>
          <TownSummaryBox
            badge="💻 현재 브라우저 (로컬)"
            town={prompt.localTown}
            highlight={prompt.mode === 'upload_local'}
          />
          {prompt.cloudTown && (
            <TownSummaryBox
              badge="☁️ 내 계정 (클라우드)"
              town={prompt.cloudTown}
              highlight
            />
          )}
        </div>

        <div className={styles.actions}>
          {prompt.mode === 'upload_local' ? (
            <>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={isSubmitting}
                onClick={() => void resolveMigration('upload_local')}
              >
                {isSubmitting
                  ? '클라우드에 업로드 중...'
                  : '☁️ 네, 현재 마을을 내 계정에 저장할게요'}
              </button>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={isSubmitting}
                onClick={() => void resolveMigration('start_fresh')}
              >
                🌱 아니요, 클라우드에 새 마을로 시작할게요
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={isSubmitting}
                onClick={() => void resolveMigration('use_cloud')}
              >
                {isSubmitting
                  ? '불러오는 중...'
                  : '☁️ 내 계정의 클라우드 마을 불러오기 (권장)'}
              </button>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={isSubmitting}
                onClick={() => void resolveMigration('upload_local')}
              >
                ⬆️ 현재 브라우저 로컬 마을로 클라우드 덮어쓰기
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
