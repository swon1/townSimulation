import { getMissionById } from '../data/missions';
import { useMissionSnapshot } from '../game/missionSnapshot';
import { useMissionStore } from '../store/useMissionStore';
import { useTownStore } from '../store/useTownStore';
import styles from './MissionPinTracker.module.css';

/**
 * 메인 화면 좌측 상단에 고정되는 '미니 핀 퀘스트 트래커'
 * - 사용자가 미션 센터에서 고정한 최대 2개 미션의 실시간 진행도를 표시합니다.
 * - 달성 완료 시 모달을 열지 않고도 즉시 [수령] 버튼으로 보상을 받을 수 있습니다.
 */
export function MissionPinTracker() {
  const pinnedMissionIds = useMissionStore((s) => s.pinnedMissionIds);
  const evaluateMission = useMissionStore((s) => s.evaluateMission);
  const claimMissionReward = useMissionStore((s) => s.claimMissionReward);
  const togglePinMission = useMissionStore((s) => s.togglePinMission);
  const setMissionCenterOpen = useMissionStore((s) => s.setMissionCenterOpen);
  const grantMissionReward = useTownStore((s) => s.grantMissionReward);

  // 진행도 리렌더링 트리거용 구독
  useMissionStore((s) => s.repeatableProgress);
  useMissionStore((s) => s.repeatableTiers);
  useMissionStore((s) => s.dailyProgress);
  useMissionStore((s) => s.dailyClaimed);
  useMissionStore((s) => s.weeklyProgress);
  useMissionStore((s) => s.weeklyClaimed);
  useMissionStore((s) => s.rpgClaimed);

  const snapshot = useMissionSnapshot();

  if (pinnedMissionIds.length === 0) {
    return null;
  }

  const pinnedItems = pinnedMissionIds
    .map((id) => getMissionById(id))
    .filter((def): def is NonNullable<typeof def> => Boolean(def))
    .map((def) => evaluateMission(def, snapshot));

  if (pinnedItems.length === 0) {
    return null;
  }

  return (
    <aside className={styles.tracker} aria-label="고정 미션 트래커">
      <div className={styles.header}>
        <span className={styles.headerTitle}>📌 진행 중 미션</span>
        <button
          type="button"
          className={styles.openAllBtn}
          onClick={() => setMissionCenterOpen(true)}
        >
          전체 보기
        </button>
      </div>

      <div className={styles.list}>
        {pinnedItems.map((item) => {
          const pct = Math.min(
            100,
            Math.round((item.current / Math.max(1, item.target)) * 100),
          );
          const tabLabel =
            item.def.tab === 'repeatable'
              ? `반복 Lv.${item.tier}`
              : item.def.tab === 'daily'
                ? '일일'
                : item.def.tab === 'weekly'
                  ? '주간'
                  : 'RPG';

          return (
            <div
              key={item.def.id}
              className={`${styles.card} ${
                item.claimable ? styles.cardReady : ''
              }`}
            >
              <div className={styles.cardTop}>
                <div className={styles.titleWrap}>
                  <span aria-hidden="true">{item.def.icon}</span>
                  <span className={styles.title}>{item.def.title}</span>
                  <span className={styles.tag}>{tabLabel}</span>
                </div>
                <button
                  type="button"
                  className={styles.unpinBtn}
                  title="고정 해제"
                  aria-label={`${item.def.title} 고정 해제`}
                  onClick={() => togglePinMission(item.def.id)}
                >
                  ✕
                </button>
              </div>

              <div className={styles.progressRow}>
                <div className={styles.track}>
                  <div
                    className={`${styles.fill} ${
                      item.claimable ? styles.fillReady : ''
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className={styles.ratio}>
                  {item.current.toLocaleString()}/{item.target.toLocaleString()}
                </span>
              </div>

              <div className={styles.footer}>
                <span className={styles.rewards}>
                  +{item.rewardGold.toLocaleString()}G · +{item.rewardXp}XP
                </span>
                {item.claimable ? (
                  <button
                    type="button"
                    className={styles.claimBtn}
                    onClick={() =>
                      claimMissionReward(
                        item.def.id,
                        snapshot,
                        grantMissionReward,
                      )
                    }
                  >
                    보상 수령
                  </button>
                ) : item.claimed ? (
                  <span className={styles.doneLabel}>완료됨 ✓</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
