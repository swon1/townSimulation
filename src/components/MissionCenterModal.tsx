import { useMemo, useState } from 'react';
import {
  DAILY_CHESTS,
  DAILY_MISSIONS,
  REPEATABLE_MISSIONS,
  RPG_MISSIONS,
  WEEKLY_CHESTS,
  WEEKLY_MISSIONS,
} from '../data/missions';
import { useMissionSnapshot } from '../game/missionSnapshot';
import { playClickSound } from '../game/sound';
import { useMissionStore } from '../store/useMissionStore';
import { useTownStore } from '../store/useTownStore';
import type { MissionTab } from '../types/world';
import modalStyles from './Modal.module.css';
import styles from './MissionCenterModal.module.css';

const TABS: ReadonlyArray<{ id: MissionTab; label: string; count: number }> = [
  { id: 'repeatable', label: '🔁 반복', count: REPEATABLE_MISSIONS.length },
  { id: 'daily', label: '☀️ 일일', count: DAILY_MISSIONS.length },
  { id: 'weekly', label: '📅 주간', count: WEEKLY_MISSIONS.length },
  { id: 'rpg', label: '🏆 RPG 성장', count: RPG_MISSIONS.length },
];

const RPG_BRANCHES = [
  '전체',
  '도시 규모',
  '인구 성장',
  '부자 마을',
  '꾸미기·도감',
  '시민 소통',
  '월드 탐험',
] as const;

/**
 * 4개 탭 대형 미션 센터 모달 (총 93종 미션 + 일일/주간 보너스 상자 + 핀 고정)
 */
export function MissionCenterModal() {
  const isOpen = useMissionStore((s) => s.isMissionCenterOpen);
  const activeTab = useMissionStore((s) => s.activeTab);
  const dailyKey = useMissionStore((s) => s.dailyKey);
  const weeklyKey = useMissionStore((s) => s.weeklyKey);
  const dailyChestsClaimed = useMissionStore((s) => s.dailyChestsClaimed);
  const weeklyChestsClaimed = useMissionStore((s) => s.weeklyChestsClaimed);
  const pinnedMissionIds = useMissionStore((s) => s.pinnedMissionIds);

  const setMissionCenterOpen = useMissionStore((s) => s.setMissionCenterOpen);
  const setActiveTab = useMissionStore((s) => s.setActiveTab);
  const evaluateMission = useMissionStore((s) => s.evaluateMission);
  const getTabClaimableCount = useMissionStore((s) => s.getTabClaimableCount);
  const getDailyCompletedCount = useMissionStore((s) => s.getDailyCompletedCount);
  const getWeeklyCompletedCount = useMissionStore((s) => s.getWeeklyCompletedCount);
  const claimMissionReward = useMissionStore((s) => s.claimMissionReward);
  const claimChestReward = useMissionStore((s) => s.claimChestReward);
  const togglePinMission = useMissionStore((s) => s.togglePinMission);

  // 상태 변화 구독
  useMissionStore((s) => s.repeatableTiers);
  useMissionStore((s) => s.repeatableProgress);
  useMissionStore((s) => s.dailyProgress);
  useMissionStore((s) => s.dailyClaimed);
  useMissionStore((s) => s.weeklyProgress);
  useMissionStore((s) => s.weeklyClaimed);
  useMissionStore((s) => s.rpgClaimed);

  const grantMissionReward = useTownStore((s) => s.grantMissionReward);
  const snapshot = useMissionSnapshot();

  const [rpgBranch, setRpgBranch] = useState<string>('전체');

  const currentList = useMemo(() => {
    const source =
      activeTab === 'repeatable'
        ? REPEATABLE_MISSIONS
        : activeTab === 'daily'
          ? DAILY_MISSIONS
          : activeTab === 'weekly'
            ? WEEKLY_MISSIONS
            : rpgBranch === '전체'
              ? RPG_MISSIONS
              : RPG_MISSIONS.filter((m) => m.branch === rpgBranch);

    const evaluated = source.map((def) => evaluateMission(def, snapshot));
    // 수령 가능 미션이 위로, 완료된 미션이 아래로 정렬
    return evaluated.sort((a, b) => {
      if (a.claimable !== b.claimable) return a.claimable ? -1 : 1;
      if (a.claimed !== b.claimed) return a.claimed ? 1 : -1;
      return 0;
    });
  }, [activeTab, rpgBranch, evaluateMission, snapshot]);

  if (!isOpen) {
    return null;
  }

  const dailyDone = getDailyCompletedCount(snapshot);
  const weeklyDone = getWeeklyCompletedCount(snapshot);

  return (
    <div
      className={modalStyles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="mission-center-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setMissionCenterOpen(false);
        }
      }}
    >
      <div className={`${modalStyles.modal} ${styles.missionModal}`}>
        <div className={modalStyles.header}>
          <div>
            <h2 id="mission-center-title" className={modalStyles.title}>
              📋 마을 미션 센터
            </h2>
            <p className={styles.subtitle}>
              미션을 달성해 골드와 경험치를 얻으세요. 원하는 미션 최대 2개를 📌
              고정해 메인 화면에서 실시간으로 추적할 수 있습니다.
            </p>
          </div>
          <button
            type="button"
            className={modalStyles.closeBtn}
            aria-label="미션 센터 닫기"
            onClick={() => setMissionCenterOpen(false)}
          >
            ✕
          </button>
        </div>

        {/* 4개 카테고리 탭 */}
        <div className={styles.tabRow} role="tablist" aria-label="미션 종류">
          {TABS.map((tab) => {
            const badge = getTabClaimableCount(tab.id, snapshot);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`${styles.tabBtn} ${
                  activeTab === tab.id ? styles.tabBtnActive : ''
                }`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.label}</span>
                <span className={styles.tabCount}>{tab.count}</span>
                {badge > 0 && (
                  <span className={styles.tabBadge}>{badge}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* 일일 보너스 상자 3종 */}
        {activeTab === 'daily' && (
          <div className={styles.chestPanel}>
            <div className={styles.chestHeader}>
              <span className={styles.chestTitle}>
                🎁 일일 달성 보너스 ({dailyDone} / {DAILY_MISSIONS.length} 완료)
              </span>
              <span className={styles.resetHint}>
                매일 자정(KST) 초기화 · 기준일 {dailyKey}
              </span>
            </div>
            <div className={styles.chestGrid}>
              {DAILY_CHESTS.map((chest) => {
                const claimed = dailyChestsClaimed.includes(chest.id);
                const ready = dailyDone >= chest.requiredCompleted && !claimed;
                return (
                  <button
                    key={chest.id}
                    type="button"
                    disabled={!ready}
                    className={`${styles.chestCard} ${
                      ready ? styles.chestReady : ''
                    } ${claimed ? styles.chestClaimed : ''}`}
                    onClick={() =>
                      claimChestReward(chest, snapshot, grantMissionReward)
                    }
                  >
                    <span className={styles.chestLabel}>
                      {claimed ? '✅' : ready ? chest.icon : '🔒'} {chest.label}
                    </span>
                    <span className={styles.chestSub}>
                      {chest.requiredCompleted}개 달성 · +
                      {chest.rewardGold.toLocaleString()}G / +{chest.rewardXp}XP
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 주간 메가 상자 */}
        {activeTab === 'weekly' && (
          <div className={styles.chestPanel}>
            <div className={styles.chestHeader}>
              <span className={styles.chestTitle}>
                👑 주간 메가 보너스 ({weeklyDone} / {WEEKLY_MISSIONS.length} 완료)
              </span>
              <span className={styles.resetHint}>
                매주 월요일(KST) 초기화 · 주차 {weeklyKey}
              </span>
            </div>
            <div className={styles.chestGrid}>
              {WEEKLY_CHESTS.map((chest) => {
                const claimed = weeklyChestsClaimed.includes(chest.id);
                const ready = weeklyDone >= chest.requiredCompleted && !claimed;
                return (
                  <button
                    key={chest.id}
                    type="button"
                    disabled={!ready}
                    className={`${styles.chestCard} ${
                      ready ? styles.chestReady : ''
                    } ${claimed ? styles.chestClaimed : ''}`}
                    onClick={() =>
                      claimChestReward(chest, snapshot, grantMissionReward)
                    }
                  >
                    <span className={styles.chestLabel}>
                      {claimed ? '✅' : ready ? chest.icon : '🔒'} {chest.label}
                    </span>
                    <span className={styles.chestSub}>
                      {chest.requiredCompleted}개 달성 · +
                      {chest.rewardGold.toLocaleString()}G / +
                      {chest.rewardXp.toLocaleString()}XP
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* RPG 6개 분기 필터 */}
        {activeTab === 'rpg' && (
          <div className={styles.branchRow}>
            {RPG_BRANCHES.map((branch) => (
              <button
                key={branch}
                type="button"
                className={`${styles.branchPill} ${
                  rpgBranch === branch ? styles.branchPillActive : ''
                }`}
                onClick={() => {
                  playClickSound();
                  setRpgBranch(branch);
                }}
              >
                {branch}
              </button>
            ))}
          </div>
        )}

        {/* 미션 카드 리스트 */}
        <div className={styles.missionList}>
          {currentList.map((item) => {
            const pct = Math.min(
              100,
              Math.round((item.current / Math.max(1, item.target)) * 100),
            );
            const isPinned = pinnedMissionIds.includes(item.def.id);

            return (
              <div
                key={item.def.id}
                className={`${styles.missionCard} ${
                  item.claimable ? styles.missionCardReady : ''
                } ${item.claimed ? styles.missionCardClaimed : ''}`}
              >
                <div className={styles.iconBox} aria-hidden="true">
                  {item.def.icon}
                </div>

                <div className={styles.missionBody}>
                  <div className={styles.missionTitleRow}>
                    <span className={styles.missionTitle}>
                      {item.def.title}
                    </span>
                    {item.def.tab === 'repeatable' && (
                      <span className={styles.tierPill}>
                        반복 Lv.{item.tier}
                      </span>
                    )}
                    {item.def.branch && (
                      <span className={styles.branchTag}>{item.def.branch}</span>
                    )}
                  </div>
                  <div className={styles.missionDesc}>
                    {item.def.description}
                  </div>
                  <div className={styles.barRow}>
                    <div className={styles.barTrack}>
                      <div
                        className={`${styles.barFill} ${
                          item.claimable ? styles.barFillReady : ''
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className={styles.barText}>
                      {item.current.toLocaleString()} /{' '}
                      {item.target.toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className={styles.missionRight}>
                  <div className={styles.rewardColumn}>
                    <span className={styles.rewardGold}>
                      +{item.rewardGold.toLocaleString()}G
                    </span>
                    <span className={styles.rewardXp}>
                      +{item.rewardXp.toLocaleString()} XP
                    </span>
                  </div>

                  <div className={styles.btnColumn}>
                    <button
                      type="button"
                      className={`${styles.pinBtn} ${
                        isPinned ? styles.pinBtnActive : ''
                      }`}
                      onClick={() => togglePinMission(item.def.id)}
                      title={
                        isPinned
                          ? '메인 화면 고정 해제'
                          : '메인 화면 핀 트래커에 고정 (최대 2개)'
                      }
                    >
                      {isPinned ? '📌 고정됨' : '📌 고정'}
                    </button>

                    <button
                      type="button"
                      className={`${styles.claimBtn} ${
                        item.claimable ? styles.claimBtnReady : ''
                      }`}
                      disabled={!item.claimable}
                      onClick={() =>
                        claimMissionReward(
                          item.def.id,
                          snapshot,
                          grantMissionReward,
                        )
                      }
                    >
                      {item.claimed
                        ? '수령 완료'
                        : item.claimable
                          ? '보상 수령'
                          : '진행 중'}
                    </button>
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
