import type { MissionChestDefinition, MissionDefinition } from '../types/world';

/**
 * 4개 탭 대형 미션 센터 정의 (총 93종 + 보너스 상자 4종)
 * 1) 반복 미션 15종 (달성할 때마다 목표·보상 무한 상승)
 * 2) 일일 미션 10종 + 일일 보너스 상자 3종 (KST 00:00 초기화)
 * 3) 주간 미션 8종 + 주간 메가 상자 1종 (KST 매주 월요일 00:00 초기화)
 * 4) RPG 성장 미션 60종 (6개 분기 × 10단계)
 */

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 한국 표준시(KST, UTC+9) 기준 오늘 날짜 키 (YYYY-MM-DD) */
export function getKstDateKey(nowMs: number = Date.now()): string {
  const kst = new Date(nowMs + KST_OFFSET_MS);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 한국 표준시(KST) 기준 이번 주 월요일 날짜 키 (YYYY-MM-DD) */
export function getKstWeekKey(nowMs: number = Date.now()): string {
  const kst = new Date(nowMs + KST_OFFSET_MS);
  const day = kst.getUTCDay(); // 0=일, 1=월 ... 6=토
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(kst.getTime() + diffToMonday * 86_400_000);
  const y = monday.getUTCFullYear();
  const m = String(monday.getUTCMonth() + 1).padStart(2, '0');
  const d = String(monday.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 1) 반복 미션 (15종) */
export const REPEATABLE_MISSIONS: readonly MissionDefinition[] = [
  { id: 'rep_01', tab: 'repeatable', title: '골드 수금가', description: '건물에서 골드를 누적 수금하세요.', icon: '🪙', metric: 'collect_gold', baseTarget: 300, rewardGold: 120, rewardXp: 35, targetGrowth: 1.38, rewardGrowth: 1.32 },
  { id: 'rep_02', tab: 'repeatable', title: '성실한 수금 루틴', description: '건물 수금을 반복해 마을을 운영하세요.', icon: '💰', metric: 'collect_count', baseTarget: 3, rewardGold: 100, rewardXp: 30, targetGrowth: 1.35, rewardGrowth: 1.28 },
  { id: 'rep_03', tab: 'repeatable', title: '마을 건축가', description: '주택·상점·꾸미기를 새로 건설하세요.', icon: '🏗️', metric: 'build_any', baseTarget: 2, rewardGold: 150, rewardXp: 45, targetGrowth: 1.35, rewardGrowth: 1.3 },
  { id: 'rep_04', tab: 'repeatable', title: '따뜻한 보금자리', description: '새로운 주택을 건설해 인구를 늘리세요.', icon: '🏠', metric: 'build_house', baseTarget: 1, rewardGold: 140, rewardXp: 40, targetGrowth: 1.4, rewardGrowth: 1.32 },
  { id: 'rep_05', tab: 'repeatable', title: '상권 활성화', description: '새로운 상점을 열어 마을을 북적이게 하세요.', icon: '🥐', metric: 'build_shop', baseTarget: 1, rewardGold: 180, rewardXp: 50, targetGrowth: 1.4, rewardGrowth: 1.34 },
  { id: 'rep_06', tab: 'repeatable', title: '사통팔달 도로망', description: '마을 곳곳에 도로를 설치하세요.', icon: '🛣️', metric: 'build_road', baseTarget: 4, rewardGold: 90, rewardXp: 28, targetGrowth: 1.35, rewardGrowth: 1.28 },
  { id: 'rep_07', tab: 'repeatable', title: '강 위의 다리 장인', description: '물 타일 위에 아치 다리를 건설하세요.', icon: '🌉', metric: 'build_bridge', baseTarget: 1, rewardGold: 160, rewardXp: 45, targetGrowth: 1.4, rewardGrowth: 1.32 },
  { id: 'rep_08', tab: 'repeatable', title: '감성 정원사', description: '나무·화단 등 꾸미기 소품을 배치하세요.', icon: '🌷', metric: 'build_nature', baseTarget: 2, rewardGold: 110, rewardXp: 32, targetGrowth: 1.35, rewardGrowth: 1.28 },
  { id: 'rep_09', tab: 'repeatable', title: '건물 리모델링', description: '주택이나 상점을 업그레이드하세요.', icon: '⬆️', metric: 'upgrade_building', baseTarget: 2, rewardGold: 200, rewardXp: 55, targetGrowth: 1.35, rewardGrowth: 1.34 },
  { id: 'rep_10', tab: 'repeatable', title: '다정한 시장님', description: '산책 중인 시민과 대화를 나누세요.', icon: '💬', metric: 'talk_citizen', baseTarget: 2, rewardGold: 120, rewardXp: 36, targetGrowth: 1.35, rewardGrowth: 1.28 },
  { id: 'rep_11', tab: 'repeatable', title: '달콤한 간식 천사', description: '시민들에게 간식을 선물하세요.', icon: '🧁', metric: 'gift_citizen', baseTarget: 2, rewardGold: 150, rewardXp: 42, targetGrowth: 1.35, rewardGrowth: 1.3 },
  { id: 'rep_12', tab: 'repeatable', title: '대박 매출 달성', description: '많은 골드를 한꺼번에 수금해 보세요.', icon: '✨', metric: 'collect_gold', baseTarget: 1500, rewardGold: 420, rewardXp: 95, targetGrowth: 1.42, rewardGrowth: 1.36 },
  { id: 'rep_13', tab: 'repeatable', title: '명품 거리 정비', description: '도로를 꾸준히 넓혀 상점 효율을 높이세요.', icon: '🧱', metric: 'build_road', baseTarget: 10, rewardGold: 240, rewardXp: 65, targetGrowth: 1.38, rewardGrowth: 1.3 },
  { id: 'rep_14', tab: 'repeatable', title: '장인의 업그레이드', description: '건물 레벨을 집중적으로 끌어올리세요.', icon: '🛠️', metric: 'upgrade_building', baseTarget: 5, rewardGold: 480, rewardXp: 110, targetGrowth: 1.38, rewardGrowth: 1.36 },
  { id: 'rep_15', tab: 'repeatable', title: '이웃 소통 왕', description: '시민들과 꾸준히 안부를 주고받으세요.', icon: '🤝', metric: 'talk_citizen', baseTarget: 5, rewardGold: 260, rewardXp: 72, targetGrowth: 1.38, rewardGrowth: 1.3 },
];

/** 2) 일일 미션 (10종) */
export const DAILY_MISSIONS: readonly MissionDefinition[] = [
  { id: 'day_01', tab: 'daily', title: '오늘의 첫 수금', description: '건물에서 수익을 2회 수금하세요.', icon: '🌅', metric: 'collect_count', baseTarget: 2, rewardGold: 120, rewardXp: 35 },
  { id: 'day_02', tab: 'daily', title: '일일 매출 400G', description: '오늘 총 400G 이상 수금하세요.', icon: '🪙', metric: 'collect_gold', baseTarget: 400, rewardGold: 180, rewardXp: 45 },
  { id: 'day_03', tab: 'daily', title: '신규 건축 1건', description: '오늘 건물이나 꾸미기를 1개 건설하세요.', icon: '🏗️', metric: 'build_any', baseTarget: 1, rewardGold: 160, rewardXp: 45 },
  { id: 'day_04', tab: 'daily', title: '골목길 단장', description: '오늘 도로를 3칸 설치하세요.', icon: '🛣️', metric: 'build_road', baseTarget: 3, rewardGold: 140, rewardXp: 38 },
  { id: 'day_05', tab: 'daily', title: '오늘의 업그레이드', description: '오늘 건물을 1회 업그레이드하세요.', icon: '⬆️', metric: 'upgrade_building', baseTarget: 1, rewardGold: 220, rewardXp: 55 },
  { id: 'day_06', tab: 'daily', title: '주민과 아침 인사', description: '오늘 시민과 2회 대화하세요.', icon: '💬', metric: 'talk_citizen', baseTarget: 2, rewardGold: 150, rewardXp: 40 },
  { id: 'day_07', tab: 'daily', title: '오늘의 간식 나눔', description: '오늘 시민에게 간식을 1회 선물하세요.', icon: '🥐', metric: 'gift_citizen', baseTarget: 1, rewardGold: 170, rewardXp: 45 },
  { id: 'day_08', tab: 'daily', title: '작은 정원 꾸미기', description: '오늘 꾸미기 소품을 1개 배치하세요.', icon: '🌿', metric: 'build_nature', baseTarget: 1, rewardGold: 140, rewardXp: 38 },
  { id: 'day_09', tab: 'daily', title: '일일 매출 1,200G', description: '오늘 총 1,200G 이상 수금하세요.', icon: '💎', metric: 'collect_gold', baseTarget: 1200, rewardGold: 340, rewardXp: 80 },
  { id: 'day_10', tab: 'daily', title: '열정적인 증축', description: '오늘 건물을 3회 업그레이드하세요.', icon: '🌟', metric: 'upgrade_building', baseTarget: 3, rewardGold: 420, rewardXp: 95 },
];

/** 일일 보너스 상자 3종 (3 / 6 / 10개 달성) */
export const DAILY_CHESTS: readonly MissionChestDefinition[] = [
  { id: 'daily_chest_1', tab: 'daily', requiredCompleted: 3, label: '브론즈 상자', icon: '🎁', rewardGold: 300, rewardXp: 70 },
  { id: 'daily_chest_2', tab: 'daily', requiredCompleted: 6, label: '실버 상자', icon: '🎀', rewardGold: 700, rewardXp: 150 },
  { id: 'daily_chest_3', tab: 'daily', requiredCompleted: 10, label: '골드 상자', icon: '👑', rewardGold: 1500, rewardXp: 300 },
];

/** 3) 주간 미션 (8종) */
export const WEEKLY_MISSIONS: readonly MissionDefinition[] = [
  { id: 'wk_01', tab: 'weekly', title: '주간 수금 20회', description: '이번 주 건물 수익을 20회 수금하세요.', icon: '📆', metric: 'collect_count', baseTarget: 20, rewardGold: 800, rewardXp: 180 },
  { id: 'wk_02', tab: 'weekly', title: '주간 매출 10,000G', description: '이번 주 총 10,000G 이상 수금하세요.', icon: '💰', metric: 'collect_gold', baseTarget: 10000, rewardGold: 1400, rewardXp: 280 },
  { id: 'wk_03', tab: 'weekly', title: '주간 신도시 건설', description: '이번 주 건물을 8채 건설하세요.', icon: '🏘️', metric: 'build_any', baseTarget: 8, rewardGold: 1100, rewardXp: 240 },
  { id: 'wk_04', tab: 'weekly', title: '주간 대대적 개축', description: '이번 주 업그레이드를 12회 완료하세요.', icon: '⬆️', metric: 'upgrade_building', baseTarget: 12, rewardGold: 1500, rewardXp: 320 },
  { id: 'wk_05', tab: 'weekly', title: '주간 도로 대공사', description: '이번 주 도로를 25칸 설치하세요.', icon: '🛣️', metric: 'build_road', baseTarget: 25, rewardGold: 900, rewardXp: 200 },
  { id: 'wk_06', tab: 'weekly', title: '강을 잇는 다리', description: '이번 주 물 위 아치 다리를 2칸 설치하세요.', icon: '🌉', metric: 'build_bridge', baseTarget: 2, rewardGold: 850, rewardXp: 190 },
  { id: 'wk_07', tab: 'weekly', title: '주간 주민 소통', description: '이번 주 시민과 10회 대화하세요.', icon: '💬', metric: 'talk_citizen', baseTarget: 10, rewardGold: 950, rewardXp: 210 },
  { id: 'wk_08', tab: 'weekly', title: '주간 간식 페스티벌', description: '이번 주 시민에게 간식을 6회 선물하세요.', icon: '🧁', metric: 'gift_citizen', baseTarget: 6, rewardGold: 1050, rewardXp: 230 },
];

/** 주간 메가 보상 상자 (6개 완료) */
export const WEEKLY_CHESTS: readonly MissionChestDefinition[] = [
  { id: 'weekly_chest_mega', tab: 'weekly', requiredCompleted: 6, label: '주간 메가 상자', icon: '🏆', rewardGold: 4500, rewardXp: 850 },
];

/** 4) RPG 성장 미션 (60종 = 6개 분기 × 10단계) */
function buildRpgMissions(): MissionDefinition[] {
  const list: MissionDefinition[] = [];

  // 분기 1: 도시 규모 (총 건물 수 10단계)
  const scaleTargets = [22, 26, 32, 40, 50, 65, 85, 110, 150, 200];
  scaleTargets.forEach((target, idx) => {
    const step = idx + 1;
    list.push({
      id: `rpg_scale_${step}`,
      tab: 'rpg',
      branch: '도시 규모',
      title: `도시 규모 ${step}단계`,
      description: `마을에 총 ${target}개 이상의 오브젝트를 배치하세요.`,
      icon: '🏙️',
      metric: 'total_buildings',
      isSnapshot: true,
      baseTarget: target,
      rewardGold: Math.round(250 * Math.pow(1.55, idx)),
      rewardXp: Math.round(60 * Math.pow(1.42, idx)),
    });
  });

  // 분기 2: 인구 성장 (마을 총 인구수 10단계)
  const popTargets = [36, 50, 75, 110, 160, 240, 350, 500, 750, 1200];
  popTargets.forEach((target, idx) => {
    const step = idx + 1;
    list.push({
      id: `rpg_pop_${step}`,
      tab: 'rpg',
      branch: '인구 성장',
      title: `인구 성장 ${step}단계`,
      description: `마을 총 인구 ${target.toLocaleString()}명을 달성하세요.`,
      icon: '👥',
      metric: 'town_population',
      isSnapshot: true,
      baseTarget: target,
      rewardGold: Math.round(300 * Math.pow(1.55, idx)),
      rewardXp: Math.round(70 * Math.pow(1.42, idx)),
    });
  });

  // 분기 3: 부자 마을 (보유 골드 10단계)
  const goldTargets = [1000, 2500, 6000, 15000, 35000, 80000, 180000, 400000, 900000, 2000000];
  goldTargets.forEach((target, idx) => {
    const step = idx + 1;
    list.push({
      id: `rpg_rich_${step}`,
      tab: 'rpg',
      branch: '부자 마을',
      title: `부자 마을 ${step}단계`,
      description: `보유 골드 ${target.toLocaleString()}G를 달성하세요.`,
      icon: '👑',
      metric: 'current_gold',
      isSnapshot: true,
      baseTarget: target,
      rewardGold: Math.round(350 * Math.pow(1.58, idx)),
      rewardXp: Math.round(75 * Math.pow(1.42, idx)),
    });
  });

  // 분기 4: 꾸미기 & 건축 수집 (건물 도감 수집 10단계)
  const decoTargets = [6, 12, 20, 32, 50, 75, 110, 150, 200, 250];
  decoTargets.forEach((target, idx) => {
    const step = idx + 1;
    list.push({
      id: `rpg_deco_${step}`,
      tab: 'rpg',
      branch: '꾸미기 · 도감',
      title: `건축 수집가 ${step}단계`,
      description: `건물 도감에서 서로 다른 건물 ${target}종을 수집하세요.`,
      icon: '📖',
      metric: 'encyclopedia_buildings',
      isSnapshot: true,
      baseTarget: target,
      rewardGold: Math.round(280 * Math.pow(1.55, idx)),
      rewardXp: Math.round(65 * Math.pow(1.42, idx)),
    });
  });

  // 분기 5: 시민 소통 & 직업 수집 (시민 도감 10단계)
  const socialTargets = [15, 25, 35, 45, 55, 65, 75, 85, 95, 100];
  socialTargets.forEach((target, idx) => {
    const step = idx + 1;
    list.push({
      id: `rpg_social_${step}`,
      tab: 'rpg',
      branch: '시민 소통',
      title: `이웃 백과사전 ${step}단계`,
      description: `시민 도감에서 서로 다른 직업 ${target}종을 만나세요.`,
      icon: '🤝',
      metric: 'encyclopedia_citizens',
      isSnapshot: true,
      baseTarget: target,
      rewardGold: Math.round(260 * Math.pow(1.54, idx)),
      rewardXp: Math.round(65 * Math.pow(1.42, idx)),
    });
  });

  // 분기 6: 월드 탐험 (땅 확장 1~9단계 + Lv.200 초월 입성 10단계)
  for (let stage = 1; stage <= 9; stage += 1) {
    list.push({
      id: `rpg_explore_${stage}`,
      tab: 'rpg',
      branch: '월드 탐험',
      title: `개척자 ${stage}단계`,
      description: `마을 땅 확장을 ${stage}단계까지 해금하세요.`,
      icon: '🗺️',
      metric: 'expansion_stage',
      isSnapshot: true,
      baseTarget: stage,
      rewardGold: Math.round(400 * Math.pow(1.55, stage - 1)),
      rewardXp: Math.round(90 * Math.pow(1.4, stage - 1)),
    });
  }
  list.push({
    id: 'rpg_explore_10',
    tab: 'rpg',
    branch: '월드 탐험',
    title: '전설의 초월 시장',
    description: '마을 Lv.201 무제한 초월 레벨에 도달하세요!',
    icon: '🌟',
    metric: 'town_level',
    isSnapshot: true,
    baseTarget: 201,
    rewardGold: 50000,
    rewardXp: 15000,
  });

  return list;
}

export const RPG_MISSIONS: readonly MissionDefinition[] = buildRpgMissions();

export const ALL_MISSIONS: readonly MissionDefinition[] = [
  ...REPEATABLE_MISSIONS,
  ...DAILY_MISSIONS,
  ...WEEKLY_MISSIONS,
  ...RPG_MISSIONS,
];

const missionByIdMap = new Map<string, MissionDefinition>(
  ALL_MISSIONS.map((m) => [m.id, m]),
);

export function getMissionById(id: string): MissionDefinition | undefined {
  return missionByIdMap.get(id);
}
