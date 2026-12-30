import { useEffect, useState } from 'react';
import { useTownStore } from '../store/useTownStore';
import styles from './Modal.module.css';

/**
 * 상단 설정 모달
 * - 세이브 JSON 내보내기(클립보드 복사)
 * - 세이브 JSON 불러오기(검증 후 적용)
 * - 마을 초기화 (2단계 확인)
 */
export function SettingsModal() {
  const isSettingsOpen = useTownStore((s) => s.isSettingsOpen);
  const setSettingsOpen = useTownStore((s) => s.setSettingsOpen);
  const exportTownJson = useTownStore((s) => s.exportTownJson);
  const importTownJson = useTownStore((s) => s.importTownJson);
  const resetCurrentTown = useTownStore((s) => s.resetCurrentTown);

  const [exportPreview, setExportPreview] = useState('');
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [importInput, setImportInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (isSettingsOpen) {
      setExportPreview(exportTownJson());
      setCopyFeedback(null);
      setImportInput('');
      setImportError(null);
      setConfirmReset(false);
    }
  }, [isSettingsOpen, exportTownJson]);

  if (!isSettingsOpen) {
    return null;
  }

  const handleCopyJson = async () => {
    const json = exportTownJson();
    setExportPreview(json);
    try {
      await navigator.clipboard.writeText(json);
      setCopyFeedback('세이브 JSON을 클립보드에 복사했습니다!');
    } catch {
      setCopyFeedback('자동 복사가 차단되었습니다. 아래 텍스트를 직접 복사해 주세요.');
    }
  };

  const handleImportJson = async () => {
    setImportError(null);
    const trimmed = importInput.trim();
    if (!trimmed) {
      setImportError('불러올 세이브 JSON을 붙여 넣어 주세요.');
      return;
    }

    try {
      await importTownJson(trimmed);
    } catch (error) {
      setImportError(
        error instanceof Error
          ? error.message
          : '세이브 JSON을 불러오는 중 오류가 발생했습니다.',
      );
    }
  };

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setSettingsOpen(false);
        }
      }}
    >
      <div className={styles.modal}>
        <div className={styles.header}>
          <h2 id="settings-modal-title" className={styles.title}>
            ⚙ 마을 설정 및 데이터 관리
          </h2>
          <button
            type="button"
            className={styles.closeBtn}
            aria-label="설정 닫기"
            onClick={() => setSettingsOpen(false)}
          >
            ✕
          </button>
        </div>

        {/* 1) 세이브 JSON 내보내기 */}
        <div className={styles.section}>
          <h3 className={styles.sectionTitle}>세이브 JSON 내보내기</h3>
          <p className={styles.description}>
            현재 100×100 마을 상태(`saveVersion: 2`, `savedAt` 포함)를 JSON으로
            복사해 백업할 수 있습니다. (기존 v1 백업도 자동 호환)
          </p>
          <textarea
            className={styles.textarea}
            readOnly
            value={exportPreview}
            aria-label="내보낼 세이브 JSON"
          />
          {copyFeedback && <div className={styles.feedbackOk}>{copyFeedback}</div>}
          <div className={styles.btnRow}>
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={() => void handleCopyJson()}
            >
              📋 세이브 JSON 복사
            </button>
          </div>
        </div>

        {/* 2) 세이브 JSON 불러오기 */}
        <div className={styles.section}>
          <h3 className={styles.sectionTitle}>세이브 JSON 불러오기</h3>
          <p className={styles.description}>
            백업해 둔 JSON 텍스트를 붙여 넣으면 스키마 검증 후 즉시 마을을
            복원합니다.
          </p>
          <textarea
            className={styles.textarea}
            placeholder='{"saveVersion": 1, ...}'
            value={importInput}
            onChange={(e) => setImportInput(e.target.value)}
            aria-label="불러올 세이브 JSON 입력"
          />
          {importError && <div className={styles.feedbackError}>{importError}</div>}
          <div className={styles.btnRow}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void handleImportJson()}
            >
              📥 JSON 불러오기
            </button>
          </div>
        </div>

        {/* 3) 마을 초기화 */}
        <div className={styles.section}>
          <h3 className={styles.sectionTitle}>마을 초기화</h3>
          <p className={styles.description}>
            모든 진행 내용을 지우고 초기 16×16 테스트 마을과 500G 상태로
            되돌립니다.
          </p>
          <div className={styles.btnRow}>
            {!confirmReset ? (
              <button
                type="button"
                className={styles.btnDanger}
                onClick={() => setConfirmReset(true)}
              >
                마을 초기화
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => setConfirmReset(false)}
                >
                  취소
                </button>
                <button
                  type="button"
                  className={styles.btnDangerSolid}
                  onClick={() => void resetCurrentTown()}
                >
                  정말 초기화하기 (500G 복원)
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
