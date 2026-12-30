import { useEffect, useState } from 'react';
import { getCitizenAssetPath } from '../engine/AssetManager';
import { MOOD_LABELS } from '../game/citizenNames';
import {
  GIFT_COOLDOWN_MS,
  GIFT_REWARD_GOLD,
  GIFT_REWARD_XP,
  TALK_COOLDOWN_MS,
  TALK_REWARD_GOLD,
  TALK_REWARD_XP,
  useCitizenStore,
} from '../store/useCitizenStore';
import styles from './CitizenDetailCard.module.css';

/**
 * 산책 중인 SD 시민을 클릭했을 때 우측에 표시되는 상세 정보 팝업
 * - 이름, 직업, 기분, 대화 말풍선, '대화하기', '간식 선물' 버튼 제공
 */
export function CitizenDetailCard() {
  const citizens = useCitizenStore((s) => s.citizens);
  const selectedCitizenId = useCitizenStore((s) => s.selectedCitizenId);
  const selectedDialogue = useCitizenStore((s) => s.selectedDialogue);
  const selectCitizen = useCitizenStore((s) => s.selectCitizen);
  const talkToCitizen = useCitizenStore((s) => s.talkToCitizen);
  const giftSnackToCitizen = useCitizenStore((s) => s.giftSnackToCitizen);

  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!selectedCitizenId) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [selectedCitizenId]);

  if (!selectedCitizenId) {
    return null;
  }

  const citizen = citizens.find((c) => c.id === selectedCitizenId);
  if (!citizen) {
    return null;
  }

  const moodInfo = MOOD_LABELS[citizen.mood];
  const talkRemainSec = Math.max(
    0,
    Math.ceil((citizen.lastTalkAt + TALK_COOLDOWN_MS - nowMs) / 1000),
  );
  const giftRemainSec = Math.max(
    0,
    Math.ceil((citizen.lastGiftAt + GIFT_COOLDOWN_MS - nowMs) / 1000),
  );

  return (
    <aside className={styles.card} aria-label="시민 상세 정보">
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <div className={styles.avatar}>
            <img
              src={getCitizenAssetPath(citizen.spriteVariant)}
              alt={citizen.name}
              className={styles.avatarImg}
            />
          </div>
          <div className={styles.nameBlock}>
            <div className={styles.nameRow}>
              <h2 className={styles.name}>{citizen.name}</h2>
              <span className={styles.jobPill}>
                {citizen.jobIcon ? `${citizen.jobIcon} ` : ''}
                {citizen.job}
              </span>
            </div>
            <div className={styles.moodLine}>
              <span>
                {moodInfo.emoji} 기분: {moodInfo.label}
              </span>
              <span>·</span>
              <span>{citizen.isWalking ? '산책 중' : '휴식 중'}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          className={styles.closeBtn}
          aria-label="시민 정보 닫기"
          onClick={() => selectCitizen(null)}
        >
          ✕
        </button>
      </div>

      {selectedDialogue && (
        <div className={styles.speechBubble}>“{selectedDialogue}”</div>
      )}

      <div className={styles.activityBox}>
        <span>최근 활동</span>
        <span className={styles.activityValue}>{citizen.recentActivity}</span>
      </div>

      <div className={styles.actions}>
        <button
          type="button"
          className={`${styles.actionBtn} ${styles.talkBtn}`}
          disabled={talkRemainSec > 0}
          onClick={() => {
            talkToCitizen(citizen.id);
            setNowMs(Date.now());
          }}
        >
          <span>
            {talkRemainSec > 0
              ? `💬 다시 대화까지 ${talkRemainSec}초`
              : '💬 대화하기'}
          </span>
          <span className={styles.rewardTag}>
            +{TALK_REWARD_GOLD}G · +{TALK_REWARD_XP} XP
          </span>
        </button>

        <button
          type="button"
          className={`${styles.actionBtn} ${styles.giftBtn}`}
          disabled={giftRemainSec > 0}
          onClick={() => {
            giftSnackToCitizen(citizen.id);
            setNowMs(Date.now());
          }}
        >
          <span>
            {giftRemainSec > 0
              ? `🥐 다시 선물까지 ${giftRemainSec}초`
              : '🥐 간식 선물'}
          </span>
          <span className={styles.rewardTag}>
            +{GIFT_REWARD_GOLD}G · +{GIFT_REWARD_XP} XP
          </span>
        </button>
      </div>
    </aside>
  );
}
