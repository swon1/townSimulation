import { create } from 'zustand';
import {
  ALL_MISSIONS,
  DAILY_CHESTS,
  DAILY_MISSIONS,
  getKstDateKey,
  getKstWeekKey,
  getMissionById,
  REPEATABLE_MISSIONS,
  RPG_MISSIONS,
  WEEKLY_CHESTS,
  WEEKLY_MISSIONS,
} from '../data/missions';
import { playClickSound } from '../game/sound';
import type {
  MissionChestDefinition,
  MissionDefinition,
  MissionMetric,
  MissionTab,
} from '../types/world';

/**
 * 4개 탭 대형 미션 센터 & 상단 핀 트래커 스토어
 *
 * - KST(UTC+9) 기준 일일 자정 / 주간 월요일 자동 초기화
 * - 반복 미션은 수령할 때마다 티어·목표·보상이 무한 상승
 * - 최대 2개 미션을 메인 화면 핀 트래커에 고정 가능
 */

const MISSION_STORAGE_KEY = 'townSimulation:missions:v1';
const MAX_PINNED_MISSIONS = 2;

export interface MissionSnapshotContext {
  townLevel: number;
  townPopulation: number;
  currentGold: number;
  totalBuildings: number;
  maxBuildingLevel: number;
  expansionStage: number;
  encyclopediaBuildings: number;
  encyclopediaCitizens: number;
}

export interface EvaluatedMissionState {
  def: MissionDefinition;
  tier: number;
  current: number;
  target: number;
  rewardGold: number;
  rewardXp: number;
  completed: boolean;
  claimed: boolean;
  claimable: boolean;
}

interface PersistedMissionState {
  dailyKey: string;
  weeklyKey: string;
  repeatableTiers: Record<string, number>;
  repeatableProgress: Record<string, number>;
  dailyProgress: Record<string, number>;
  dailyClaimed: string[];
  dailyChestsClaimed: string[];
  weeklyProgress: Record<string, number>;
  weeklyClaimed: string[];
  weeklyChestsClaimed: string[];
  rpgClaimed: string[];
  pinnedMissionIds: string[];
}

function createFreshMissionPersistence(): PersistedMissionState {
  return {
    dailyKey: getKstDateKey(),
    weeklyKey: getKstWeekKey(),
    repeatableTiers: {},
    repeatableProgress: {},
    dailyProgress: {},
    dailyClaimed: [],
    dailyChestsClaimed: [],
    weeklyProgress: {},
    weeklyClaimed: [],
    weeklyChestsClaimed: [],
    rpgClaimed: [],
    pinnedMissionIds: ['rep_01', 'day_01'],
  };
}

function loadPersistedMissions(): PersistedMissionState {
  const fresh = createFreshMissionPersistence();
  try {
    const raw = window.localStorage.getItem(MISSION_STORAGE_KEY);
    if (!raw) return fresh;
    const parsed = JSON.parse(raw) as Partial<PersistedMissionState>;
    const todayKey = getKstDateKey();
    const thisWeekKey = getKstWeekKey();

    const sameDay = parsed.dailyKey === todayKey;
    const sameWeek = parsed.weeklyKey === thisWeekKey;

    return {
      dailyKey: todayKey,
      weeklyKey: thisWeekKey,
      repeatableTiers: parsed.repeatableTiers ?? {},
      repeatableProgress: parsed.repeatableProgress ?? {},
      dailyProgress: sameDay ? (parsed.dailyProgress ?? {}) : {},
      dailyClaimed: sameDay ? (parsed.dailyClaimed ?? []) : [],
      dailyChestsClaimed: sameDay ? (parsed.dailyChestsClaimed ?? []) : [],
      weeklyProgress: sameWeek ? (parsed.weeklyProgress ?? {}) : {},
      weeklyClaimed: sameWeek ? (parsed.weeklyClaimed ?? []) : [],
      weeklyChestsClaimed: sameWeek ? (parsed.weeklyChestsClaimed ?? []) : [],
      rpgClaimed: parsed.rpgClaimed ?? [],
      pinnedMissionIds: Array.isArray(parsed.pinnedMissionIds)
        ? parsed.pinnedMissionIds.slice(0, MAX_PINNED_MISSIONS)
        : fresh.pinnedMissionIds,
    };
  } catch {
    return fresh;
  }
}

function savePersistedMissions(state: PersistedMissionState): void {
  try {
    window.localStorage.setItem(MISSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 무시
  }
}

function readSnapshotMetric(
  metric: MissionMetric,
  snap: MissionSnapshotContext,
): number {
  switch (metric) {
    case 'town_level':
      return snap.townLevel;
    case 'town_population':
      return snap.townPopulation;
    case 'current_gold':
      return snap.currentGold;
    case 'total_buildings':
      return snap.totalBuildings;
    case 'max_building_level':
      return snap.maxBuildingLevel;
    case 'expansion_stage':
      return snap.expansionStage;
    case 'encyclopedia_buildings':
      return snap.encyclopediaBuildings;
    case 'encyclopedia_citizens':
      return snap.encyclopediaCitizens;
    default:
      return 0;
  }
}

interface MissionStoreState extends PersistedMissionState {
  isMissionCenterOpen: boolean;
  activeTab: MissionTab;

  setMissionCenterOpen: (open: boolean) => void;
  setActiveTab: (tab: MissionTab) => void;
  ensureKstRollover: () => void;
  recordMetric: (metric: MissionMetric, amount: number) => void;
  togglePinMission: (missionId: string) => void;

  evaluateMission: (
    def: MissionDefinition,
    snap: MissionSnapshotContext,
  ) => EvaluatedMissionState;
  getTabClaimableCount: (tab: MissionTab, snap: MissionSnapshotContext) => number;
  getTotalClaimableCount: (snap: MissionSnapshotContext) => number;
  getDailyCompletedCount: (snap: MissionSnapshotContext) => number;
  getWeeklyCompletedCount: (snap: MissionSnapshotContext) => number;

  claimMissionReward: (
    missionId: string,
    snap: MissionSnapshotContext,
    onGrant: (title: string, gold: number, xp: number) => void,
  ) => boolean;
  claimChestReward: (
    chest: MissionChestDefinition,
    snap: MissionSnapshotContext,
    onGrant: (title: string, gold: number, xp: number) => void,
  ) => boolean;
  exportSnapshot: () => Record<string, unknown>;
  hydrateSnapshot: (raw: Record<string, unknown> | undefined) => void;
}

const initial = loadPersistedMissions();

function pickPersisted(s: MissionStoreState): PersistedMissionState {
  return {
    dailyKey: s.dailyKey,
    weeklyKey: s.weeklyKey,
    repeatableTiers: s.repeatableTiers,
    repeatableProgress: s.repeatableProgress,
    dailyProgress: s.dailyProgress,
    dailyClaimed: s.dailyClaimed,
    dailyChestsClaimed: s.dailyChestsClaimed,
    weeklyProgress: s.weeklyProgress,
    weeklyClaimed: s.weeklyClaimed,
    weeklyChestsClaimed: s.weeklyChestsClaimed,
    rpgClaimed: s.rpgClaimed,
    pinnedMissionIds: s.pinnedMissionIds,
  };
}

export const useMissionStore = create<MissionStoreState>((set, get) => ({
  ...initial,
  isMissionCenterOpen: false,
  activeTab: 'repeatable',

  setMissionCenterOpen: (isMissionCenterOpen) => {
    playClickSound();
    get().ensureKstRollover();
    set({ isMissionCenterOpen });
  },

  setActiveTab: (activeTab) => {
    playClickSound();
    set({ activeTab });
  },

  ensureKstRollover: () => {
    const todayKey = getKstDateKey();
    const thisWeekKey = getKstWeekKey();
    const state = get();
    const resetDay = state.dailyKey !== todayKey;
    const resetWeek = state.weeklyKey !== thisWeekKey;

    if (!resetDay && !resetWeek) return;

    const next: PersistedMissionState = {
      ...pickPersisted(state),
      dailyKey: todayKey,
      weeklyKey: thisWeekKey,
      dailyProgress: resetDay ? {} : state.dailyProgress,
      dailyClaimed: resetDay ? [] : state.dailyClaimed,
      dailyChestsClaimed: resetDay ? [] : state.dailyChestsClaimed,
      weeklyProgress: resetWeek ? {} : state.weeklyProgress,
      weeklyClaimed: resetWeek ? [] : state.weeklyClaimed,
      weeklyChestsClaimed: resetWeek ? [] : state.weeklyChestsClaimed,
    };
    savePersistedMissions(next);
    set(next);
  },

  recordMetric: (metric, amount) => {
    if (amount <= 0) return;
    get().ensureKstRollover();
    const state = get();

    const nextRep = { ...state.repeatableProgress };
    const nextDay = { ...state.dailyProgress };
    const nextWeek = { ...state.weeklyProgress };
    let changed = false;

    for (const m of REPEATABLE_MISSIONS) {
      if (m.metric === metric) {
        nextRep[m.id] = (nextRep[m.id] ?? 0) + amount;
        changed = true;
      }
    }
    for (const m of DAILY_MISSIONS) {
      if (m.metric === metric) {
        nextDay[m.id] = (nextDay[m.id] ?? 0) + amount;
        changed = true;
      }
    }
    for (const m of WEEKLY_MISSIONS) {
      if (m.metric === metric) {
        nextWeek[m.id] = (nextWeek[m.id] ?? 0) + amount;
        changed = true;
      }
    }

    if (!changed) return;

    const next: PersistedMissionState = {
      ...pickPersisted(state),
      repeatableProgress: nextRep,
      dailyProgress: nextDay,
      weeklyProgress: nextWeek,
    };
    savePersistedMissions(next);
    set(next);
  },

  togglePinMission: (missionId) => {
    playClickSound();
    const state = get();
    const current = state.pinnedMissionIds;
    let nextPins: string[];
    if (current.includes(missionId)) {
      nextPins = current.filter((id) => id !== missionId);
    } else {
      nextPins = [...current, missionId].slice(-MAX_PINNED_MISSIONS);
    }
    const next = { ...pickPersisted(state), pinnedMissionIds: nextPins };
    savePersistedMissions(next);
    set({ pinnedMissionIds: nextPins });
  },

  evaluateMission: (def, snap) => {
    const state = get();

    if (def.tab === 'repeatable') {
      const tier = state.repeatableTiers[def.id] ?? 1;
      const tGrowth = def.targetGrowth ?? 1.35;
      const rGrowth = def.rewardGrowth ?? 1.3;
      const target = Math.max(
        1,
        Math.round(def.baseTarget * Math.pow(tGrowth, tier - 1)),
      );
      const rewardGold = Math.round(def.rewardGold * Math.pow(rGrowth, tier - 1));
      const rewardXp = Math.round(def.rewardXp * Math.pow(rGrowth, tier - 1));
      const current = state.repeatableProgress[def.id] ?? 0;
      const completed = current >= target;
      return {
        def,
        tier,
        current,
        target,
        rewardGold,
        rewardXp,
        completed,
        claimed: false,
        claimable: completed,
      };
    }

    if (def.tab === 'daily') {
      const current = state.dailyProgress[def.id] ?? 0;
      const claimed = state.dailyClaimed.includes(def.id);
      const completed = current >= def.baseTarget;
      return {
        def,
        tier: 1,
        current,
        target: def.baseTarget,
        rewardGold: def.rewardGold,
        rewardXp: def.rewardXp,
        completed,
        claimed,
        claimable: completed && !claimed,
      };
    }

    if (def.tab === 'weekly') {
      const current = state.weeklyProgress[def.id] ?? 0;
      const claimed = state.weeklyClaimed.includes(def.id);
      const completed = current >= def.baseTarget;
      return {
        def,
        tier: 1,
        current,
        target: def.baseTarget,
        rewardGold: def.rewardGold,
        rewardXp: def.rewardXp,
        completed,
        claimed,
        claimable: completed && !claimed,
      };
    }

    // RPG 성장 미션 (스냅샷 기반)
    const current = readSnapshotMetric(def.metric, snap);
    const claimed = state.rpgClaimed.includes(def.id);
    const completed = current >= def.baseTarget;
    return {
      def,
      tier: 1,
      current,
      target: def.baseTarget,
      rewardGold: def.rewardGold,
      rewardXp: def.rewardXp,
      completed,
      claimed,
      claimable: completed && !claimed,
    };
  },

  getDailyCompletedCount: (snap) => {
    const evalFn = get().evaluateMission;
    return DAILY_MISSIONS.filter((m) => evalFn(m, snap).completed).length;
  },

  getWeeklyCompletedCount: (snap) => {
    const evalFn = get().evaluateMission;
    return WEEKLY_MISSIONS.filter((m) => evalFn(m, snap).completed).length;
  },

  getTabClaimableCount: (tab, snap) => {
    const state = get();
    let count = 0;

    const list =
      tab === 'repeatable'
        ? REPEATABLE_MISSIONS
        : tab === 'daily'
          ? DAILY_MISSIONS
          : tab === 'weekly'
            ? WEEKLY_MISSIONS
            : RPG_MISSIONS;

    for (const m of list) {
      if (state.evaluateMission(m, snap).claimable) {
        count += 1;
      }
    }

    if (tab === 'daily') {
      const done = state.getDailyCompletedCount(snap);
      for (const ch of DAILY_CHESTS) {
        if (done >= ch.requiredCompleted && !state.dailyChestsClaimed.includes(ch.id)) {
          count += 1;
        }
      }
    } else if (tab === 'weekly') {
      const done = state.getWeeklyCompletedCount(snap);
      for (const ch of WEEKLY_CHESTS) {
        if (done >= ch.requiredCompleted && !state.weeklyChestsClaimed.includes(ch.id)) {
          count += 1;
        }
      }
    }

    return count;
  },

  getTotalClaimableCount: (snap) => {
    const state = get();
    return (
      state.getTabClaimableCount('repeatable', snap) +
      state.getTabClaimableCount('daily', snap) +
      state.getTabClaimableCount('weekly', snap) +
      state.getTabClaimableCount('rpg', snap)
    );
  },

  claimMissionReward: (missionId, snap, onGrant) => {
    const def = getMissionById(missionId);
    if (!def) return false;
    const state = get();
    const evalState = state.evaluateMission(def, snap);
    if (!evalState.claimable) return false;

    const persisted = pickPersisted(state);

    if (def.tab === 'repeatable') {
      const nextTier = evalState.tier + 1;
      const leftover = Math.max(0, evalState.current - evalState.target);
      persisted.repeatableTiers = {
        ...persisted.repeatableTiers,
        [def.id]: nextTier,
      };
      persisted.repeatableProgress = {
        ...persisted.repeatableProgress,
        [def.id]: leftover,
      };
    } else if (def.tab === 'daily') {
      persisted.dailyClaimed = [...persisted.dailyClaimed, def.id];
    } else if (def.tab === 'weekly') {
      persisted.weeklyClaimed = [...persisted.weeklyClaimed, def.id];
    } else {
      persisted.rpgClaimed = [...persisted.rpgClaimed, def.id];
    }

    savePersistedMissions(persisted);
    set(persisted);
    onGrant(
      `${def.title}${def.tab === 'repeatable' ? ` (Lv.${evalState.tier})` : ''} 완료`,
      evalState.rewardGold,
      evalState.rewardXp,
    );
    return true;
  },

  claimChestReward: (chest, snap, onGrant) => {
    const state = get();
    const doneCount =
      chest.tab === 'daily'
        ? state.getDailyCompletedCount(snap)
        : state.getWeeklyCompletedCount(snap);
    const claimedList =
      chest.tab === 'daily'
        ? state.dailyChestsClaimed
        : state.weeklyChestsClaimed;

    if (doneCount < chest.requiredCompleted || claimedList.includes(chest.id)) {
      return false;
    }

    const persisted = pickPersisted(state);
    if (chest.tab === 'daily') {
      persisted.dailyChestsClaimed = [...persisted.dailyChestsClaimed, chest.id];
    } else {
      persisted.weeklyChestsClaimed = [...persisted.weeklyChestsClaimed, chest.id];
    }

    savePersistedMissions(persisted);
    set(persisted);
    onGrant(`${chest.icon} ${chest.label} 오픈!`, chest.rewardGold, chest.rewardXp);
    return true;
  },

  exportSnapshot: () => {
    return pickPersisted(get()) as unknown as Record<string, unknown>;
  },

  hydrateSnapshot: (raw) => {
    if (!raw || typeof raw !== 'object') return;
    const parsed = raw as Partial<PersistedMissionState>;
    const todayKey = getKstDateKey();
    const thisWeekKey = getKstWeekKey();
    const sameDay = parsed.dailyKey === todayKey;
    const sameWeek = parsed.weeklyKey === thisWeekKey;

    const next: PersistedMissionState = {
      dailyKey: todayKey,
      weeklyKey: thisWeekKey,
      repeatableTiers: parsed.repeatableTiers ?? {},
      repeatableProgress: parsed.repeatableProgress ?? {},
      dailyProgress: sameDay ? (parsed.dailyProgress ?? {}) : {},
      dailyClaimed: sameDay ? (parsed.dailyClaimed ?? []) : [],
      dailyChestsClaimed: sameDay ? (parsed.dailyChestsClaimed ?? []) : [],
      weeklyProgress: sameWeek ? (parsed.weeklyProgress ?? {}) : {},
      weeklyClaimed: sameWeek ? (parsed.weeklyClaimed ?? []) : [],
      weeklyChestsClaimed: sameWeek ? (parsed.weeklyChestsClaimed ?? []) : [],
      rpgClaimed: Array.isArray(parsed.rpgClaimed) ? parsed.rpgClaimed : [],
      pinnedMissionIds: Array.isArray(parsed.pinnedMissionIds)
        ? parsed.pinnedMissionIds.slice(0, MAX_PINNED_MISSIONS)
        : ['rep_01', 'day_01'],
    };
    savePersistedMissions(next);
    set(next);
  },
}));

export { ALL_MISSIONS };
