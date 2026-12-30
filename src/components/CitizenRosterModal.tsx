import { useState } from 'react';
import { getCitizenAssetPath } from '../engine/AssetManager';
import { MOOD_LABELS } from '../game/citizenNames';
import { playClickSound } from '../game/sound';
import { useCitizenStore } from '../store/useCitizenStore';
import modalStyles from './Modal.module.css';
import styles from './CitizenRosterModal.module.css';

/**
 * 상단 HUD 인구수 클릭 시 열리는 카드형 '마을 주민 명부' 모달
 * - 마을에 거주하는 모든 고유 이름의 시민 목록(직업, 기분, 산책 여부, 최근 소식)을 표시합니다.
 */
export function CitizenRosterModal() {
  const citizens = useCitizenStore((s) => s.citizens);
  const isRosterOpen = useCitizenStore((s) => s.isRosterOpen);
  const setRosterOpen = useCitizenStore((s) => s.setRosterOpen);
  const selectCitizen = useCitizenStore((s) => s.selectCitizen);

  const [filter, setFilter] = useState<'all' | 'walking'>('all');
  const [query, setQuery] = useState('');

  if (!isRosterOpen) {
    return null;
  }

  const walkingCount = citizens.filter((c) => c.isWalking).length;
  const trimmed = query.trim().toLowerCase();

  const filtered = citizens.filter((c) => {
    if (filter === 'walking' && !c.isWalking) return false;
    if (trimmed.length > 0) {
      return (
        c.name.toLowerCase().includes(trimmed) ||
        c.job.toLowerCase().includes(trimmed) ||
        c.recentActivity.toLowerCase().includes(trimmed)
      );
    }
    return true;
  });

  return (
    <div
      className={modalStyles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="roster-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setRosterOpen(false);
        }
      }}
    >
      <div className={`${modalStyles.modal} ${styles.rosterModal}`}>
        <div className={modalStyles.header}>
          <h2 id="roster-modal-title" className={modalStyles.title}>
            👥 마을 주민 명부 ({citizens.length}명)
          </h2>
          <button
            type="button"
            className={modalStyles.closeBtn}
            aria-label="주민 명부 닫기"
            onClick={() => setRosterOpen(false)}
          >
            ✕
          </button>
        </div>

        <p className={modalStyles.description}>
          우리 마을에 살고 있는 모든 주민의 이름, 직업, 최근 소식을 확인할 수
          있습니다. 카드를 누르면 바로 대화하거나 간식을 선물할 수 있어요!
        </p>

        <div className={styles.summaryBar}>
          <div className={styles.filterGroup}>
            <button
              type="button"
              className={`${styles.filterBtn} ${
                filter === 'all' ? styles.filterActive : ''
              }`}
              onClick={() => {
                playClickSound();
                setFilter('all');
              }}
            >
              전체 ({citizens.length}명)
            </button>
            <button
              type="button"
              className={`${styles.filterBtn} ${
                filter === 'walking' ? styles.filterActive : ''
              }`}
              onClick={() => {
                playClickSound();
                setFilter('walking');
              }}
            >
              거리 산책 중 ({walkingCount}명)
            </button>
          </div>

          <input
            type="text"
            className={styles.searchInput}
            placeholder="이름 또는 직업 검색..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="주민 검색"
          />
        </div>

        <div className={styles.grid}>
          {filtered.length === 0 ? (
            <div className={styles.emptyText}>
              조건에 맞는 주민을 찾지 못했습니다.
            </div>
          ) : (
            filtered.map((citizen) => {
              const mood = MOOD_LABELS[citizen.mood];
              return (
                <button
                  key={citizen.id}
                  type="button"
                  className={styles.citizenCard}
                  onClick={() => {
                    setRosterOpen(false);
                    selectCitizen(citizen.id);
                  }}
                >
                  <div className={styles.portrait}>
                    <img
                      src={getCitizenAssetPath(citizen.spriteVariant)}
                      alt={citizen.name}
                      className={styles.portraitImg}
                    />
                  </div>
                  <div className={styles.info}>
                    <div className={styles.topLine}>
                      <span className={styles.nameWrap}>
                        <span className={styles.name}>{citizen.name}</span>
                        <span title={mood.label}>{mood.emoji}</span>
                      </span>
                      <span
                        className={`${styles.statusPill} ${
                          citizen.isWalking ? styles.statusWalking : ''
                        }`}
                      >
                        {citizen.isWalking ? '산책 중' : '휴식 중'}
                      </span>
                    </div>
                    <span className={styles.jobLine}>
                      {citizen.jobIcon ? `${citizen.jobIcon} ` : ''}
                      {citizen.job}
                    </span>
                    <span className={styles.activityLine}>
                      {citizen.recentActivity}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
