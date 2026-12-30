import { useMemo, useState } from 'react';
import {
  BUILDING_DEFINITIONS,
  CITIZEN_JOB_DEFINITIONS,
} from '../data/registry';
import { playClickSound } from '../game/sound';
import { useEncyclopediaStore } from '../store/useEncyclopediaStore';
import type { BuildingCategory } from '../types/world';
import modalStyles from './Modal.module.css';
import styles from './EncyclopediaModal.module.css';

type EncyclopediaTab = 'buildings' | 'citizens';
type BuildingFilter = 'all' | BuildingCategory;

const BUILDING_FILTERS: ReadonlyArray<{ id: BuildingFilter; label: string }> = [
  { id: 'all', label: '전체 (250)' },
  { id: 'commercial', label: '상점 (120)' },
  { id: 'residential', label: '주택 (100)' },
  { id: 'nature', label: '꾸미기 (30)' },
];

/**
 * 마을 도감 모달 (건물 도감 250종 · 시민 직업 도감 100종)
 * - 수집률(%)에 따라 마을 전체 영구 수익 보너스(최대 +25%)를 부여합니다.
 */
export function EncyclopediaModal() {
  const isOpen = useEncyclopediaStore((s) => s.isEncyclopediaOpen);
  const discoveredBuildings = useEncyclopediaStore((s) => s.discoveredBuildings);
  const discoveredJobIds = useEncyclopediaStore((s) => s.discoveredJobIds);
  const setEncyclopediaOpen = useEncyclopediaStore((s) => s.setEncyclopediaOpen);
  const getBonusSummary = useEncyclopediaStore((s) => s.getBonusSummary);

  const [tab, setTab] = useState<EncyclopediaTab>('buildings');
  const [buildingFilter, setBuildingFilter] = useState<BuildingFilter>('all');
  const [onlyDiscovered, setOnlyDiscovered] = useState(false);
  const [query, setQuery] = useState('');

  const discoveredBuildingSet = useMemo(
    () => new Set(discoveredBuildings),
    [discoveredBuildings],
  );
  const discoveredJobSet = useMemo(
    () => new Set(discoveredJobIds),
    [discoveredJobIds],
  );

  const summary = getBonusSummary();
  const q = query.trim().toLowerCase();

  const filteredBuildings = useMemo(() => {
    return BUILDING_DEFINITIONS.filter((def) => {
      if (buildingFilter !== 'all' && def.category !== buildingFilter) {
        return false;
      }
      if (onlyDiscovered && !discoveredBuildingSet.has(def.id)) {
        return false;
      }
      if (q.length > 0) {
        return (
          def.name.toLowerCase().includes(q) ||
          (def.themeLabel ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [buildingFilter, onlyDiscovered, discoveredBuildingSet, q]);

  const filteredJobs = useMemo(() => {
    return CITIZEN_JOB_DEFINITIONS.filter((job) => {
      if (onlyDiscovered && !discoveredJobSet.has(job.id)) {
        return false;
      }
      if (q.length > 0) {
        return (
          job.name.toLowerCase().includes(q) ||
          job.theme.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [onlyDiscovered, discoveredJobSet, q]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className={modalStyles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="encyclopedia-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setEncyclopediaOpen(false);
        }
      }}
    >
      <div className={`${modalStyles.modal} ${styles.encModal}`}>
        <div className={modalStyles.header}>
          <div>
            <h2 id="encyclopedia-modal-title" className={modalStyles.title}>
              📖 리치타운 마을 도감
            </h2>
            <p className={styles.subtitle}>
              새로운 건물을 짓고 다양한 직업의 주민을 만나 도감을 채울수록 마을
              전체 수익이 영구적으로 상승합니다!
            </p>
          </div>
          <button
            type="button"
            className={modalStyles.closeBtn}
            aria-label="마을 도감 닫기"
            onClick={() => setEncyclopediaOpen(false)}
          >
            ✕
          </button>
        </div>

        {/* 영구 수익 보너스 배너 */}
        <div className={styles.bonusBanner}>
          <div className={styles.bonusMetric}>
            <span className={styles.bonusLabel}>건물 수집</span>
            <strong>
              {summary.buildingCount} / {summary.buildingTotal} (
              {summary.buildingPercent}%)
            </strong>
            <span className={styles.bonusSub}>
              수익 +{summary.buildingBonusPercent}% (최대 +15%)
            </span>
          </div>
          <div className={styles.bonusMetric}>
            <span className={styles.bonusLabel}>시민 직업 수집</span>
            <strong>
              {summary.citizenCount} / {summary.citizenTotal} (
              {summary.citizenPercent}%)
            </strong>
            <span className={styles.bonusSub}>
              수익 +{summary.citizenBonusPercent}% (최대 +10%)
            </span>
          </div>
          <div className={`${styles.bonusMetric} ${styles.bonusTotal}`}>
            <span className={styles.bonusLabel}>현재 영구 도감 보너스</span>
            <strong className={styles.bonusTotalValue}>
              +{summary.totalBonusPercent}%
            </strong>
            <span className={styles.bonusSub}>최대 +25% 적용</span>
          </div>
        </div>

        {/* 도감 탭 & 검색/필터 */}
        <div className={styles.toolbar}>
          <div className={styles.tabGroup}>
            <button
              type="button"
              className={`${styles.tabBtn} ${
                tab === 'buildings' ? styles.tabBtnActive : ''
              }`}
              onClick={() => {
                playClickSound();
                setTab('buildings');
              }}
            >
              🏘️ 건물 도감 ({summary.buildingCount}/{summary.buildingTotal})
            </button>
            <button
              type="button"
              className={`${styles.tabBtn} ${
                tab === 'citizens' ? styles.tabBtnActive : ''
              }`}
              onClick={() => {
                playClickSound();
                setTab('citizens');
              }}
            >
              🧑‍🤝‍🧑 시민 직업 도감 ({summary.citizenCount}/{summary.citizenTotal})
            </button>
          </div>

          <div className={styles.searchGroup}>
            <label className={styles.checkLabel}>
              <input
                type="checkbox"
                checked={onlyDiscovered}
                onChange={(e) => setOnlyDiscovered(e.target.checked)}
              />
              <span>수집한 항목만</span>
            </label>
            <input
              type="text"
              className={styles.searchInput}
              placeholder={
                tab === 'buildings' ? '건물·테마 검색...' : '직업·분야 검색...'
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        {tab === 'buildings' && (
          <div className={styles.subFilterRow}>
            {BUILDING_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`${styles.filterPill} ${
                  buildingFilter === f.id ? styles.filterPillActive : ''
                }`}
                onClick={() => {
                  playClickSound();
                  setBuildingFilter(f.id);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}

        {/* 도감 카드 그리드 */}
        <div className={styles.grid}>
          {tab === 'buildings'
            ? filteredBuildings.map((def) => {
                const discovered = discoveredBuildingSet.has(def.id);
                return (
                  <div
                    key={def.id}
                    className={`${styles.entryCard} ${
                      discovered ? styles.entryDiscovered : styles.entryLocked
                    }`}
                  >
                    <div
                      className={styles.entryIcon}
                      style={{
                        backgroundColor: discovered
                          ? def.placeholder.baseColor
                          : '#e6dfd1',
                      }}
                    >
                      {discovered ? (def.icon ?? '🏠') : '❔'}
                    </div>
                    <div className={styles.entryInfo}>
                      <div className={styles.entryTop}>
                        <span className={styles.entryName}>
                          {discovered ? def.name : '??? (미발견)'}
                        </span>
                        <span className={styles.tierTag}>
                          Lv.{def.unlockLevel ?? 1}
                        </span>
                      </div>
                      <div className={styles.entryMeta}>
                        {def.themeLabel ?? def.categoryLabel} · {def.size.width}×
                        {def.size.height}
                      </div>
                      <div className={styles.entryStat}>
                        {discovered
                          ? def.category === 'residential'
                            ? `${def.baseGoldPerHour.toLocaleString()}G/h · 인구 +${def.basePopulation}명`
                            : def.category === 'commercial'
                              ? `${def.baseGoldPerHour.toLocaleString()}G/h · 노동 ${def.baseWorkers}명`
                              : `꾸미기 · +${def.buildXp} XP`
                          : '건설 시 도감에 자동 등록됩니다'}
                      </div>
                    </div>
                  </div>
                );
              })
            : filteredJobs.map((job) => {
                const discovered = discoveredJobSet.has(job.id);
                return (
                  <div
                    key={job.id}
                    className={`${styles.entryCard} ${
                      discovered ? styles.entryDiscovered : styles.entryLocked
                    }`}
                  >
                    <div
                      className={styles.entryIcon}
                      style={{
                        backgroundColor: discovered ? '#fff3d6' : '#e6dfd1',
                      }}
                    >
                      {discovered ? job.icon : '❔'}
                    </div>
                    <div className={styles.entryInfo}>
                      <div className={styles.entryTop}>
                        <span className={styles.entryName}>
                          {discovered ? job.name : '??? (미발견)'}
                        </span>
                      </div>
                      <div className={styles.entryMeta}>{job.theme}</div>
                      <div className={styles.entryStat}>
                        {discovered
                          ? '우리 마을에서 만난 주민 직업 ✓'
                          : '인구가 늘어나면 만날 수 있어요'}
                      </div>
                    </div>
                  </div>
                );
              })}
        </div>
      </div>
    </div>
  );
}
