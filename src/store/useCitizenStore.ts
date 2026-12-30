import { create } from 'zustand';
import {
  AUTONOMOUS_EVENT_META,
  buildCitizenDialogue,
  CITIZEN_SPRITE_COUNT,
  generateUniqueKoreanName,
  getTargetVisibleCitizenCount,
  PASTEL_UMBRELLA_COLORS,
  pickCitizenJob,
  pickRandomMood,
  WINTER_SCARF_COLORS,
} from '../game/citizenNames';
import { playClickSound } from '../game/sound';
import type {
  CitizenData,
  CitizenEventKind,
  TownNewsItem,
  WorldPoint,
} from '../types/world';
import { useAtmosphereStore } from './useAtmosphereStore';
import { useEncyclopediaStore } from './useEncyclopediaStore';
import { useMissionStore } from './useMissionStore';
import { useTownStore } from './useTownStore';

/**
 * 한국인 SD 시민 명부 · 상호작용 · 실시간 마을 소식 상태 스토어
 *
 * - 기존 마을 세이브(townSimulation:save:v1)와 분리된 별도 키에 저장하여
 *   Phase 1~3-A 세이브 호환성을 100% 유지합니다.
 */

const CITIZEN_STORAGE_KEY = 'townSimulation:citizens:v1';
const MAX_NEWS_ITEMS = 30;

export const TALK_COOLDOWN_MS = 15_000;
export const GIFT_COOLDOWN_MS = 30_000;
export const TALK_REWARD_GOLD = 10;
export const TALK_REWARD_XP = 6;
export const GIFT_REWARD_GOLD = 25;
export const GIFT_REWARD_XP = 15;

let citizenSeq = 0;
let newsSeq = 0;

function nextCitizenId(): string {
  citizenSeq += 1;
  return `cit-${Date.now().toString(36)}-${citizenSeq}`;
}

function nextNewsId(): string {
  newsSeq += 1;
  return `news-${Date.now().toString(36)}-${newsSeq}`;
}

function loadSavedCitizens(): CitizenData[] {
  try {
    const raw = window.localStorage.getItem(CITIZEN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];

    // 로드 시에도 중복 이름이 절대 없도록 Set으로 정제
    const seen = new Set<string>();
    const valid: CitizenData[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const c = item as Partial<CitizenData>;
      if (typeof c.id !== 'string' || typeof c.name !== 'string') continue;
      if (seen.has(c.name)) continue;
      seen.add(c.name);
      const fallbackJob = pickCitizenJob(valid.length);
      valid.push({
        id: c.id,
        name: c.name,
        jobId: typeof c.jobId === 'string' ? c.jobId : fallbackJob.id,
        job: typeof c.job === 'string' ? c.job : fallbackJob.name,
        jobTheme: typeof c.jobTheme === 'string' ? c.jobTheme : fallbackJob.theme,
        jobIcon: typeof c.jobIcon === 'string' ? c.jobIcon : fallbackJob.icon,
        spriteVariant:
          typeof c.spriteVariant === 'number'
            ? ((Math.floor(c.spriteVariant) % CITIZEN_SPRITE_COUNT) + CITIZEN_SPRITE_COUNT) %
              CITIZEN_SPRITE_COUNT
            : valid.length % CITIZEN_SPRITE_COUNT,
        outfitTint:
          typeof c.outfitTint === 'number' ? c.outfitTint : fallbackJob.outfitTint,
        umbrellaColor:
          typeof c.umbrellaColor === 'number'
            ? c.umbrellaColor
            : PASTEL_UMBRELLA_COLORS[valid.length % PASTEL_UMBRELLA_COLORS.length],
        scarfColor:
          typeof c.scarfColor === 'number'
            ? c.scarfColor
            : WINTER_SCARF_COLORS[valid.length % WINTER_SCARF_COLORS.length],
        mood: c.mood ?? 'happy',
        recentActivity:
          typeof c.recentActivity === 'string'
            ? c.recentActivity
            : '마을 골목을 산책 중',
        lastTalkAt: typeof c.lastTalkAt === 'number' ? c.lastTalkAt : 0,
        lastGiftAt: typeof c.lastGiftAt === 'number' ? c.lastGiftAt : 0,
        isWalking: Boolean(c.isWalking),
      });
    }
    return valid;
  } catch {
    return [];
  }
}

function saveCitizens(citizens: CitizenData[]): void {
  try {
    window.localStorage.setItem(CITIZEN_STORAGE_KEY, JSON.stringify(citizens));
  } catch {
    // 저장 공간 제한 시 무시
  }
}

function createNewCitizen(
  usedNames: Set<string>,
  index: number,
): CitizenData {
  const name = generateUniqueKoreanName(usedNames);
  const jobDef = pickCitizenJob(index);
  return {
    id: nextCitizenId(),
    name,
    jobId: jobDef.id,
    job: jobDef.name,
    jobTheme: jobDef.theme,
    jobIcon: jobDef.icon,
    spriteVariant: index % CITIZEN_SPRITE_COUNT,
    outfitTint: jobDef.outfitTint,
    umbrellaColor:
      PASTEL_UMBRELLA_COLORS[index % PASTEL_UMBRELLA_COLORS.length],
    scarfColor: WINTER_SCARF_COLORS[index % WINTER_SCARF_COLORS.length],
    mood: pickRandomMood(),
    recentActivity: '따뜻한 마을 거리를 산책 중',
    lastTalkAt: 0,
    lastGiftAt: 0,
    isWalking: false,
  };
}

interface CitizenStoreState {
  citizens: CitizenData[];
  selectedCitizenId: string | null;
  selectedDialogue: string | null;
  isRosterOpen: boolean;
  newsFeed: TownNewsItem[];
  isNewsOpen: boolean;
  /** CitizenManager가 등록하는 현재 시민 월드 좌표 조회 콜백 */
  worldPositionResolver: ((citizenId: string) => WorldPoint | null) | null;

  syncWithPopulation: (population: number) => void;
  selectCitizen: (citizenId: string | null) => void;
  setRosterOpen: (open: boolean) => void;
  setNewsOpen: (open: boolean) => void;
  setWorldPositionResolver: (
    resolver: ((citizenId: string) => WorldPoint | null) | null,
  ) => void;

  talkToCitizen: (citizenId: string) => boolean;
  giftSnackToCitizen: (citizenId: string) => boolean;
  recordAutonomousEvent: (
    kind: CitizenEventKind,
    citizenAId: string,
    citizenBId: string,
  ) => void;
  recordSightseeing: (citizenId: string, buildingName: string) => void;
  pushNews: (icon: string, message: string, citizenIds?: string[]) => void;
}

const initialCitizens = loadSavedCitizens();

export const useCitizenStore = create<CitizenStoreState>((set, get) => ({
  citizens: initialCitizens,
  selectedCitizenId: null,
  selectedDialogue: null,
  isRosterOpen: false,
  newsFeed: [
    {
      id: nextNewsId(),
      icon: '🏡',
      message: '햇살 리치타운에 평화로운 하루가 시작되었어요.',
      createdAt: new Date().toISOString(),
      citizenIds: [],
    },
  ],
  isNewsOpen: true,
  worldPositionResolver: null,

  syncWithPopulation: (population) => {
    const targetCount = Math.max(0, Math.floor(population));
    const current = get().citizens;
    const visibleLimit = getTargetVisibleCitizenCount(targetCount);

    if (
      current.length === targetCount &&
      current.filter((c) => c.isWalking).length === visibleLimit
    ) {
      useEncyclopediaStore
        .getState()
        .discoverCitizenJobs(current.map((c) => c.jobId));
      return;
    }

    const hadPrevious = current.length > 0;
    const usedNames = new Set<string>(current.map((c) => c.name));

    let nextList = [...current];
    const newlyMovedIn: CitizenData[] = [];

    if (nextList.length < targetCount) {
      while (nextList.length < targetCount) {
        const created = createNewCitizen(usedNames, nextList.length);
        nextList.push(created);
        newlyMovedIn.push(created);
      }
    } else if (nextList.length > targetCount) {
      nextList = nextList.slice(0, targetCount);
    }

    nextList = nextList.map((c, idx) => ({
      ...c,
      isWalking: idx < visibleLimit,
    }));

    const selectedStillExists =
      get().selectedCitizenId !== null &&
      nextList.some((c) => c.id === get().selectedCitizenId);

    saveCitizens(nextList);
    useEncyclopediaStore
      .getState()
      .discoverCitizenJobs(nextList.map((c) => c.jobId));

    const nextNews = [...get().newsFeed];
    if (hadPrevious && newlyMovedIn.length > 0) {
      const sampleNames = newlyMovedIn
        .slice(0, 2)
        .map((c) => `${c.name}님`)
        .join(', ');
      const suffix =
        newlyMovedIn.length > 2 ? ` 외 ${newlyMovedIn.length - 2}명` : '';
      nextNews.unshift({
        id: nextNewsId(),
        icon: '🎉',
        message: `${sampleNames}${suffix}이 새 주민으로 이사 왔어요!`,
        createdAt: new Date().toISOString(),
        citizenIds: newlyMovedIn.map((c) => c.id),
      });
    }

    set({
      citizens: nextList,
      selectedCitizenId: selectedStillExists ? get().selectedCitizenId : null,
      newsFeed: nextNews.slice(0, MAX_NEWS_ITEMS),
    });
  },

  selectCitizen: (citizenId) => {
    if (citizenId === null) {
      set({ selectedCitizenId: null, selectedDialogue: null });
      return;
    }

    const citizen = get().citizens.find((c) => c.id === citizenId);
    if (!citizen) return;

    playClickSound();
    // 우측 상세 카드 충돌 방지를 위해 건물 선택 해제
    if (useTownStore.getState().selectedObjectId) {
      useTownStore.getState().selectObject(null);
    }

    const atmo = useAtmosphereStore.getState();
    const line = buildCitizenDialogue({
      name: citizen.name,
      job: citizen.job,
      season: atmo.season,
      weather: atmo.weather,
      timeMode: atmo.timeMode,
    });

    set({
      selectedCitizenId: citizenId,
      selectedDialogue: line,
    });
  },

  setRosterOpen: (isRosterOpen) => {
    playClickSound();
    set({ isRosterOpen });
  },

  setNewsOpen: (isNewsOpen) => {
    playClickSound();
    set({ isNewsOpen });
  },

  setWorldPositionResolver: (worldPositionResolver) =>
    set({ worldPositionResolver }),

  talkToCitizen: (citizenId) => {
    const citizen = get().citizens.find((c) => c.id === citizenId);
    if (!citizen) return false;

    const now = Date.now();
    if (now - citizen.lastTalkAt < TALK_COOLDOWN_MS) {
      return false;
    }

    const atmo = useAtmosphereStore.getState();
    const line = buildCitizenDialogue({
      name: citizen.name,
      job: citizen.job,
      season: atmo.season,
      weather: atmo.weather,
      timeMode: atmo.timeMode,
    });

    const updated = get().citizens.map((c) =>
      c.id === citizenId
        ? {
            ...c,
            mood: 'happy' as const,
            lastTalkAt: now,
            recentActivity: '시장님과 즐겁게 대화를 나누었어요',
          }
        : c,
    );
    saveCitizens(updated);

    const worldPos = get().worldPositionResolver?.(citizenId) ?? { x: 0, y: 260 };
    useTownStore.getState().grantCitizenReward({
      title: `${citizen.name}님과 대화`,
      gold: TALK_REWARD_GOLD,
      xp: TALK_REWARD_XP,
      worldX: worldPos.x,
      worldY: worldPos.y,
      isGift: false,
    });

    set({
      citizens: updated,
      selectedDialogue: line,
    });
    useMissionStore.getState().recordMetric('talk_citizen', 1);
    get().pushNews(
      '💬',
      `시장님이 ${citizen.name}님(${citizen.job})과 반갑게 이야기를 나누었어요.`,
      [citizenId],
    );
    return true;
  },

  giftSnackToCitizen: (citizenId) => {
    const citizen = get().citizens.find((c) => c.id === citizenId);
    if (!citizen) return false;

    const now = Date.now();
    if (now - citizen.lastGiftAt < GIFT_COOLDOWN_MS) {
      return false;
    }

    const snackReplies = [
      '와아, 따뜻한 간식 선물이에요?! 너무 감동이에요! 🥐',
      '달콤한 간식 덕분에 기운이 펄펄 나네요! 감사합니다! ✨',
      '시장님 센스 최고! 아껴 먹으면서 힘내서 일할게요! 💛',
    ];
    const reply = snackReplies[Math.floor(Math.random() * snackReplies.length)];

    const updated = get().citizens.map((c) =>
      c.id === citizenId
        ? {
            ...c,
            mood: 'excited' as const,
            lastGiftAt: now,
            recentActivity: '시장님께 달콤한 간식을 선물받았어요',
          }
        : c,
    );
    saveCitizens(updated);

    const worldPos = get().worldPositionResolver?.(citizenId) ?? { x: 0, y: 260 };
    useTownStore.getState().grantCitizenReward({
      title: `${citizen.name}님께 간식 선물`,
      gold: GIFT_REWARD_GOLD,
      xp: GIFT_REWARD_XP,
      worldX: worldPos.x,
      worldY: worldPos.y,
      isGift: true,
    });

    set({
      citizens: updated,
      selectedDialogue: reply,
    });
    useMissionStore.getState().recordMetric('gift_citizen', 1);
    get().pushNews(
      '🥐',
      `${citizen.name}님이 간식 선물을 받고 환하게 웃었어요!`,
      [citizenId],
    );
    return true;
  },

  recordAutonomousEvent: (kind, citizenAId, citizenBId) => {
    const list = get().citizens;
    const a = list.find((c) => c.id === citizenAId);
    const b = list.find((c) => c.id === citizenBId);
    if (!a || !b) return;

    const meta = AUTONOMOUS_EVENT_META[kind];
    const nextMood = kind === 'highfive' || kind === 'photo' ? 'excited' : 'happy';

    const updated = list.map((c) => {
      if (c.id === citizenAId) {
        return {
          ...c,
          mood: nextMood as CitizenData['mood'],
          recentActivity: meta.formatActivity(b.name),
        };
      }
      if (c.id === citizenBId) {
        return {
          ...c,
          mood: nextMood as CitizenData['mood'],
          recentActivity: meta.formatActivity(a.name),
        };
      }
      return c;
    });

    saveCitizens(updated);
    set({ citizens: updated });
    get().pushNews(meta.icon, meta.formatNews(a.name, b.name), [
      citizenAId,
      citizenBId,
    ]);
  },

  recordSightseeing: (citizenId, buildingName) => {
    const updated = get().citizens.map((c) =>
      c.id === citizenId
        ? { ...c, recentActivity: `${buildingName} 앞을 구경하는 중` }
        : c,
    );
    set({ citizens: updated });
  },

  pushNews: (icon, message, citizenIds = []) => {
    const entry: TownNewsItem = {
      id: nextNewsId(),
      icon,
      message,
      createdAt: new Date().toISOString(),
      citizenIds,
    };
    set((state) => ({
      newsFeed: [entry, ...state.newsFeed].slice(0, MAX_NEWS_ITEMS),
    }));
  },
}));
