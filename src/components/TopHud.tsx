import {
  getGlobalIncomeMultiplier,
  getTotalCollectableSummary,
  getTownWorkforceSummary,
  getTranscendenceLevel,
  getXpRequiredForLevel,
} from '../game/economy';
import { useMissionSnapshot } from '../game/missionSnapshot';
import { getNextExpansionStage } from '../game/worldGen';
import { playClickSound } from '../game/sound';
import { useAtmosphereStore } from '../store/useAtmosphereStore';
import { useAuthStore } from '../store/useAuthStore';
import { useCitizenStore } from '../store/useCitizenStore';
import { useEncyclopediaStore } from '../store/useEncyclopediaStore';
import { useMissionStore } from '../store/useMissionStore';
import { useSocialStore } from '../store/useSocialStore';
import { useTownStore } from '../store/useTownStore';
import type { TimeOfDayMode } from '../types/world';
import styles from './TopHud.module.css';

const TIME_MODES: ReadonlyArray<{ id: TimeOfDayMode; label: string }> = [
  { id: 'auto', label: '자동' },
  { id: 'day', label: '☀ 낮' },
  { id: 'sunset', label: '🌇 노을' },
  { id: 'night', label: '🌙 밤' },
];

function formatTimeShort(iso: string | null): string {
  if (!iso) return '';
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
 * townSimulation (리치타운) Phase 3-A 상단 파스텔 HUD
 * - 보유 골드, 마을 레벨·경험치 바, 인구/노동자 현황
 * - 시간대 전환(자동/낮/노을/밤), 전체 수금, 사운드 음소거, 시점 초기화, 설정, 자동 저장 표시
 * - 상단 중앙 수금·경험치(+G / +XP) 전용 피드백 배너 포함
 */
export function TopHud() {
  const town = useTownStore((s) => s.town);
  const isLoading = useTownStore((s) => s.isLoading);
  const autoSaveStatus = useTownStore((s) => s.autoSaveStatus);
  const lastSavedAt = useTownStore((s) => s.lastSavedAt);
  const cloudSyncStatus = useTownStore((s) => s.cloudSyncStatus);
  const lastCloudSyncedAt = useTownStore((s) => s.lastCloudSyncedAt);
  const triggerManualCloudSync = useTownStore((s) => s.triggerManualCloudSync);
  const collectFeedback = useTownStore((s) => s.collectFeedback);
  const collectAllGold = useTownStore((s) => s.collectAllGold);
  const requestCameraReset = useTownStore((s) => s.requestCameraReset);
  const setSettingsOpen = useTownStore((s) => s.setSettingsOpen);
  const setExpansionModalOpen = useTownStore((s) => s.setExpansionModalOpen);

  const authUser = useAuthStore((s) => s.user);
  const authProfile = useAuthStore((s) => s.profile);
  const openAuthModal = useAuthStore((s) => s.openAuthModal);

  const visitingSession = useSocialStore((s) => s.visitingSession);
  const neighbors = useSocialStore((s) => s.neighbors);
  const unclaimedHelps = useSocialStore((s) => s.unclaimedHelps);
  const setNeighborsModalOpen = useSocialStore((s) => s.setNeighborsModalOpen);
  const setRankingModalOpen = useSocialStore((s) => s.setRankingModalOpen);
  const setHelpBonusModalOpen = useSocialStore((s) => s.setHelpBonusModalOpen);

  const incomingRequestCount = neighbors.filter(
    (n) => n.status === 'pending' && n.direction === 'incoming',
  ).length;

  const timeMode = useAtmosphereStore((s) => s.timeMode);
  const isMuted = useAtmosphereStore((s) => s.isMuted);
  const setTimeMode = useAtmosphereStore((s) => s.setTimeMode);
  const toggleMute = useAtmosphereStore((s) => s.toggleMute);
  const setRosterOpen = useCitizenStore((s) => s.setRosterOpen);

  const setMissionCenterOpen = useMissionStore((s) => s.setMissionCenterOpen);
  const getTotalClaimableCount = useMissionStore((s) => s.getTotalClaimableCount);
  // 미션 알림 배지 실시간 반영용 구독
  useMissionStore((s) => s.repeatableProgress);
  useMissionStore((s) => s.repeatableTiers);
  useMissionStore((s) => s.dailyProgress);
  useMissionStore((s) => s.dailyClaimed);
  useMissionStore((s) => s.dailyChestsClaimed);
  useMissionStore((s) => s.weeklyProgress);
  useMissionStore((s) => s.weeklyClaimed);
  useMissionStore((s) => s.weeklyChestsClaimed);
  useMissionStore((s) => s.rpgClaimed);

  const setEncyclopediaOpen = useEncyclopediaStore((s) => s.setEncyclopediaOpen);
  const getBonusSummary = useEncyclopediaStore((s) => s.getBonusSummary);
  useEncyclopediaStore((s) => s.discoveredBuildings);
  useEncyclopediaStore((s) => s.discoveredJobIds);

  const missionSnapshot = useMissionSnapshot();
  const claimableMissionCount = getTotalClaimableCount(missionSnapshot);
  const encyclopediaSummary = getBonusSummary();

  const gold = town?.resources.gold ?? 0;
  const level = town?.resources.level ?? 1;
  const transcendenceLevel = getTranscendenceLevel(level);
  const transcendenceBonusPct = Number(
    (
      (getGlobalIncomeMultiplier(level, 0).multiplier - 1) *
      100
    ).toFixed(1),
  );
  const xp = town?.resources.xp ?? 0;
  const xpRequired = getXpRequiredForLevel(level);
  const xpPercent = Math.min(100, Math.round((xp / xpRequired) * 100));

  const workforce = town
    ? getTownWorkforceSummary(town.map)
    : {
        totalPopulation: 0,
        totalRequiredWorkers: 0,
        isShortage: false,
        workerEfficiency: 1,
      };

  const collectable = town
    ? getTotalCollectableSummary(town.map)
    : { totalGold: 0, readyCount: 0 };

  const nextExpansion = town
    ? getNextExpansionStage(town.map.expansionStage)
    : null;
  const canExpandNow = Boolean(
    nextExpansion &&
      level >= nextExpansion.requiredLevel &&
      gold >= nextExpansion.cost,
  );

  const isLoggedIn = Boolean(authUser);
  const saveLabel = isLoggedIn
    ? cloudSyncStatus === 'syncing'
      ? '☁️ 클라우드 동기화 중...'
      : cloudSyncStatus === 'error'
        ? '⚠ 동기화 오류 (클릭해 재시도)'
        : cloudSyncStatus === 'pending'
          ? '로컬 저장됨 · 클라우드 대기'
          : lastCloudSyncedAt
            ? `☁️ 클라우드 동기화 완료 · ${formatTimeShort(lastCloudSyncedAt)}`
            : '☁️ 클라우드 연결됨'
    : autoSaveStatus === 'saving'
      ? '로컬 저장 중...'
      : autoSaveStatus === 'error'
        ? '저장 오류 발생'
        : lastSavedAt
          ? `로컬 저장됨 · ${formatTimeShort(lastSavedAt)}`
          : '로컬 저장 준비';

  const saveDotClass = isLoggedIn
    ? cloudSyncStatus === 'syncing' || cloudSyncStatus === 'pending'
      ? styles.dotSaving
      : cloudSyncStatus === 'error'
        ? styles.dotError
        : styles.dotCloud
    : autoSaveStatus === 'saving'
      ? styles.dotSaving
      : autoSaveStatus === 'error'
        ? styles.dotError
        : '';

  // 방문 모드에서는 VisitModeBanner가 상단 헤더를 대체합니다.
  if (visitingSession) {
    return null;
  }

  return (
    <>
      <header className={styles.topHud}>
        <div className={styles.leftGroup}>
          {/* 마을 이름 및 레벨 · 경험치 카드 */}
          <div className={styles.brandCard}>
            <div className={styles.emblem} aria-hidden="true">
              리치
            </div>
            <div className={styles.townMeta}>
              <div className={styles.titleRow}>
                <h1 className={styles.townName}>
                  {town?.townName ?? '리치타운 불러오는 중...'}
                </h1>
                <span className={styles.levelBadge}>Lv.{level}</span>
                {transcendenceLevel > 0 && (
                  <span
                    className={styles.transcendBadge}
                    title={`초월 레벨 보너스: 마을 전체 수익 +${transcendenceBonusPct}%`}
                  >
                    ★ 초월 +{transcendenceLevel} (+{transcendenceBonusPct}%)
                  </span>
                )}
              </div>
              <div className={styles.xpRow}>
                <div className={styles.xpTrack} aria-label="마을 경험치">
                  <div
                    className={styles.xpFill}
                    style={{ width: `${xpPercent}%` }}
                  />
                </div>
                <span className={styles.xpText}>
                  {xp}/{xpRequired} XP
                </span>
              </div>
            </div>
          </div>

          {/* 골드 및 인구 · 노동자 현황 */}
          <div className={styles.resourceStrip}>
            <div className={`${styles.statPill} ${styles.goldPill}`}>
              <span className="coinIcon" aria-hidden="true">
                G
              </span>
              <span>{gold.toLocaleString()}G</span>
            </div>

            <button
              type="button"
              className={`${styles.statPill} ${styles.rosterBtn} ${
                workforce.isShortage ? styles.workforceWarn : ''
              }`}
              onClick={() => setRosterOpen(true)}
              title="클릭해 마을 주민 명부 보기"
            >
              <span aria-hidden="true">👥</span>
              <span>
                인구 {workforce.totalPopulation}명 · 노동{' '}
                {workforce.totalRequiredWorkers}/{workforce.totalPopulation}
              </span>
            </button>

            <button
              type="button"
              className={`${styles.statPill} ${styles.profilePill} ${
                isLoggedIn ? styles.profileOnline : ''
              }`}
              onClick={() => openAuthModal()}
              title={
                authProfile
                  ? `${authProfile.nickname} (${authProfile.friendCode}) — 내 프로필 및 클라우드 동기화 관리`
                  : '클라우드 저장을 위한 로그인 또는 회원가입'
              }
            >
              <span aria-hidden="true">{isLoggedIn ? '☁️' : '👤'}</span>
              <span>
                {authProfile
                  ? `${authProfile.nickname}`
                  : isLoggedIn
                    ? '프로필 설정'
                    : '로그인'}
              </span>
            </button>

            <button
              type="button"
              className={`${styles.statPill} ${styles.rosterBtn}`}
              onClick={() => setNeighborsModalOpen(true)}
              title="서로이웃 관리 · 추천 마을 · 실제 유저 도시 방문"
            >
              <span aria-hidden="true">🏡</span>
              <span>이웃 마을</span>
              {incomingRequestCount > 0 && (
                <span className={styles.notifyBadge}>
                  {incomingRequestCount}
                </span>
              )}
            </button>

            <button
              type="button"
              className={`${styles.statPill} ${styles.rosterBtn}`}
              onClick={() => setRankingModalOpen(true)}
              title="전체 유저 레벨 · 인구 · 총 자산 TOP 50 랭킹"
            >
              <span aria-hidden="true">🏆</span>
              <span>랭킹</span>
            </button>

            {unclaimedHelps.length > 0 && (
              <button
                type="button"
                className={`${styles.statPill} ${styles.goldPill}`}
                onClick={() => setHelpBonusModalOpen(true)}
                title="이웃이 도와준 일손 돕기 보너스를 수령하세요!"
              >
                <span aria-hidden="true">💗</span>
                <span>도움 +{unclaimedHelps.length}</span>
              </button>
            )}
          </div>
        </div>

        {/* 우측: 시간대 전환, 전체 수금, 사운드 음소거, 시점 초기화, 설정 */}
        <div className={styles.rightGroup}>
          <div className={styles.actionCard}>
            <div className={styles.timeGroup} role="group" aria-label="시간대 선택">
              {TIME_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`${styles.timeBtn} ${
                    timeMode === m.id ? styles.timeBtnActive : ''
                  }`}
                  onClick={() => setTimeMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`${styles.btn} ${styles.btnCollectAll}`}
              onClick={() => collectAllGold()}
              disabled={isLoading || collectable.totalGold <= 0}
              title="금고에 쌓인 모든 건물의 골드와 경험치(XP)를 한 번에 거둡니다."
            >
              전체 수금
              {collectable.totalGold > 0
                ? ` (+${collectable.totalGold.toLocaleString()}G)`
                : ''}
            </button>

            <button
              type="button"
              className={`${styles.btn} ${styles.btnMission}`}
              onClick={() => setMissionCenterOpen(true)}
              disabled={isLoading}
              title="반복 · 일일 · 주간 · RPG 성장 미션 센터 열기"
            >
              📋 미션
              {claimableMissionCount > 0 && (
                <span className={styles.notifyBadge}>
                  {claimableMissionCount}
                </span>
              )}
            </button>

            <button
              type="button"
              className={styles.btn}
              onClick={() => setEncyclopediaOpen(true)}
              disabled={isLoading}
              title={`마을 도감 (현재 영구 수익 보너스 +${encyclopediaSummary.totalBonusPercent}%)`}
            >
              📖 도감
              {encyclopediaSummary.totalBonusPercent > 0
                ? ` (+${encyclopediaSummary.totalBonusPercent}%)`
                : ''}
            </button>

            <button
              type="button"
              className={`${styles.btn} ${
                canExpandNow ? styles.btnExpandReady : ''
              }`}
              onClick={() => setExpansionModalOpen(true)}
              disabled={isLoading || !town}
              title={
                nextExpansion
                  ? `다음 확장: ${nextExpansion.size}×${nextExpansion.size} (Lv.${nextExpansion.requiredLevel} · ${nextExpansion.cost.toLocaleString()}G)`
                  : '100×100 전체 월드 해금 완료'
              }
            >
              🗺️ 땅 확장
            </button>

            <button
              type="button"
              className={`${styles.btn} ${styles.btnIcon}`}
              onClick={toggleMute}
              title={isMuted ? '효과음 켜기' : '효과음 끄기'}
              aria-label={isMuted ? '효과음 켜기' : '효과음 끄기'}
            >
              {isMuted ? '🔇' : '🔊'}
            </button>

            <button
              type="button"
              className={styles.btn}
              onClick={requestCameraReset}
              disabled={isLoading}
            >
              시점 초기화
            </button>

            <button
              type="button"
              className={styles.btn}
              onClick={() => {
                playClickSound();
                setSettingsOpen(true);
              }}
              disabled={isLoading}
            >
              ⚙ 설정
            </button>
          </div>

          <div className={styles.statusRow}>
            {isLoggedIn && cloudSyncStatus === 'error' ? (
              <button
                type="button"
                className={`${styles.autoSavePill} ${styles.autoSaveRetryBtn}`}
                onClick={() => void triggerManualCloudSync()}
              >
                <span className={`${styles.dot} ${saveDotClass}`} />
                <span>{saveLabel}</span>
              </button>
            ) : (
              <div className={styles.autoSavePill}>
                <span className={`${styles.dot} ${saveDotClass}`} />
                <span>{saveLabel}</span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 상단 중앙 수금·경험치 피드백 배너 (모든 화면 폭에서 항상 표시) */}
      {collectFeedback && (
        <div
          key={collectFeedback.id}
          className={styles.collectBanner}
          role="status"
          aria-live="polite"
        >
          <span className={styles.collectBannerTitle}>
            {collectFeedback.title}
          </span>
          <span className={styles.collectBannerGold}>
            +{collectFeedback.gold.toLocaleString()} G
          </span>
          <span className={styles.collectBannerSlash}>/</span>
          <span className={styles.collectBannerXp}>
            +{collectFeedback.xp.toLocaleString()} XP
          </span>
          {collectFeedback.leveledUpTo && (
            <span className={styles.collectBannerLevelUp}>
              🎉 Lv.{collectFeedback.leveledUpTo} 달성!
            </span>
          )}
        </div>
      )}
    </>
  );
}
