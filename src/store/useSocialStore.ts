import { create } from 'zustand';
import { playClickSound, playLevelUpSound } from '../game/sound';
import {
  acceptNeighborRequest,
  deleteGuestbookMessage,
  fetchMyNeighbors,
  fetchMyTodayHelpsForTown,
  fetchRecommendedTowns,
  fetchTownGuestbook,
  fetchTownRankings,
  fetchUnclaimedHelpsForOwner,
  markHelpsClaimedByOwner,
  MAX_DAILY_HELPS_PER_NEIGHBOR,
  postGuestbookMessage,
  recordVisitHelp,
  removeNeighborRelation,
  searchUsersByQuery,
  sendNeighborRequest,
  VISIT_HELP_REWARD_GOLD,
  VISIT_HELP_REWARD_XP,
} from '../services/social';
import { fetchCloudTown, isSupabaseConfigured } from '../services/supabase';
import type { UserProfile } from '../types/auth';
import type {
  GuestbookEntry,
  NeighborRelation,
  RankingSortBy,
  VisitHelpRecord,
  VisitingTownSession,
} from '../types/social';
import { useAuthStore } from './useAuthStore';
import { useCitizenStore } from './useCitizenStore';
import { useTownStore } from './useTownStore';

/**
 * Phase 5-B 온라인 소셜 · 읽기 전용 방문 모드 · 일손 돕기 · 방명록 · 랭킹 통합 스토어
 *
 * - 방문 중 이웃 마을 데이터는 visitingSession에만 보관하여
 *   내 마을(useTownStore.town)의 수익 누적·저장 데이터와 완전히 격리합니다.
 */

export interface GuestbookTarget {
  townId: string;
  townName: string;
  ownerNickname: string;
}

interface SocialStoreState {
  // 모달 표시 상태
  isNeighborsModalOpen: boolean;
  isRankingModalOpen: boolean;
  isGuestbookModalOpen: boolean;
  isHelpBonusModalOpen: boolean;

  // 소셜 데이터
  neighbors: NeighborRelation[];
  recommendedTowns: UserProfile[];
  searchResults: UserProfile[];
  rankings: UserProfile[];
  rankingSortBy: RankingSortBy;

  guestbookTarget: GuestbookTarget | null;
  guestbookEntries: GuestbookEntry[];
  unclaimedHelps: VisitHelpRecord[];

  // 읽기 전용 방문 모드 상태
  visitingSession: VisitingTownSession | null;
  /** 방문 진입/종료 및 일손 돕기 완료 시 PixiJS 렌더러 동기화용 버전 카운터 */
  visitRevision: number;

  // 로딩/피드백 상태
  isLoadingSocial: boolean;
  isLoadingVisit: boolean;
  isSubmittingHelp: boolean;
  socialError: string | null;
  socialNotice: string | null;

  // 모달 제어
  setNeighborsModalOpen: (open: boolean) => void;
  setRankingModalOpen: (open: boolean) => void;
  openGuestbook: (target: GuestbookTarget) => Promise<void>;
  closeGuestbook: () => void;
  setHelpBonusModalOpen: (open: boolean) => void;
  clearSocialFeedback: () => void;

  // 데이터 로드 & 액션
  refreshSocialOverview: (autoPopupBonus?: boolean) => Promise<void>;
  searchUsers: (query: string) => Promise<void>;
  requestNeighbor: (targetUserId: string) => Promise<void>;
  acceptNeighbor: (relationId: string) => Promise<void>;
  removeNeighbor: (relationId: string) => Promise<void>;
  loadRankings: (sortBy?: RankingSortBy) => Promise<void>;

  postGuestbook: (message: string) => Promise<boolean>;
  deleteGuestbook: (entryId: string) => Promise<void>;

  // 방문 모드 & 일손 돕기
  visitTown: (targetProfile: UserProfile) => Promise<boolean>;
  exitVisitMode: () => void;
  helpVisitingBuilding: (
    buildingInstanceId: string,
    worldX: number,
    worldY: number,
  ) => Promise<boolean>;
  claimOwnerHelpBonuses: () => Promise<void>;
}

const OWNER_HELP_XP_PER_HELP = 20;

export const useSocialStore = create<SocialStoreState>((set, get) => ({
  isNeighborsModalOpen: false,
  isRankingModalOpen: false,
  isGuestbookModalOpen: false,
  isHelpBonusModalOpen: false,

  neighbors: [],
  recommendedTowns: [],
  searchResults: [],
  rankings: [],
  rankingSortBy: 'level',

  guestbookTarget: null,
  guestbookEntries: [],
  unclaimedHelps: [],

  visitingSession: null,
  visitRevision: 0,

  isLoadingSocial: false,
  isLoadingVisit: false,
  isSubmittingHelp: false,
  socialError: null,
  socialNotice: null,

  setNeighborsModalOpen: (open) => {
    playClickSound();
    set({
      isNeighborsModalOpen: open,
      socialError: null,
      socialNotice: null,
    });
    if (open) {
      void get().refreshSocialOverview(false);
    }
  },

  setRankingModalOpen: (open) => {
    playClickSound();
    set({
      isRankingModalOpen: open,
      socialError: null,
      socialNotice: null,
    });
    if (open) {
      void get().loadRankings(get().rankingSortBy);
    }
  },

  openGuestbook: async (target) => {
    playClickSound();
    set({
      isGuestbookModalOpen: true,
      guestbookTarget: target,
      guestbookEntries: [],
      isLoadingSocial: true,
      socialError: null,
      socialNotice: null,
    });
    if (!isSupabaseConfigured) {
      set({ isLoadingSocial: false });
      return;
    }
    try {
      const entries = await fetchTownGuestbook(target.townId);
      set({ guestbookEntries: entries, isLoadingSocial: false });
    } catch (err) {
      set({
        isLoadingSocial: false,
        socialError:
          err instanceof Error ? err.message : '방명록을 불러오지 못했습니다.',
      });
    }
  },

  closeGuestbook: () => {
    playClickSound();
    set({ isGuestbookModalOpen: false, socialError: null, socialNotice: null });
  },

  setHelpBonusModalOpen: (open) => {
    playClickSound();
    set({ isHelpBonusModalOpen: open });
  },

  clearSocialFeedback: () => set({ socialError: null, socialNotice: null }),

  refreshSocialOverview: async (autoPopupBonus = false) => {
    if (!isSupabaseConfigured) return;
    const myUserId = useAuthStore.getState().user?.id;
    set({ isLoadingSocial: true, socialError: null });
    try {
      const [recommended, neighbors, unclaimed] = await Promise.all([
        fetchRecommendedTowns(myUserId, 24),
        myUserId ? fetchMyNeighbors(myUserId) : Promise.resolve([]),
        myUserId ? fetchUnclaimedHelpsForOwner(myUserId) : Promise.resolve([]),
      ]);
      set({
        recommendedTowns: recommended,
        neighbors,
        unclaimedHelps: unclaimed,
        isLoadingSocial: false,
        isHelpBonusModalOpen:
          autoPopupBonus && unclaimed.length > 0
            ? true
            : get().isHelpBonusModalOpen,
      });
    } catch (err) {
      set({
        isLoadingSocial: false,
        socialError:
          err instanceof Error
            ? err.message
            : '이웃 정보를 불러오지 못했습니다.',
      });
    }
  },

  searchUsers: async (query) => {
    if (!isSupabaseConfigured) return;
    const trimmed = query.trim();
    if (!trimmed) {
      set({ searchResults: [], socialError: null });
      return;
    }
    const myUserId = useAuthStore.getState().user?.id;
    set({ isLoadingSocial: true, socialError: null });
    try {
      const found = await searchUsersByQuery(trimmed, myUserId);
      set({ searchResults: found, isLoadingSocial: false });
    } catch (err) {
      set({
        isLoadingSocial: false,
        socialError:
          err instanceof Error ? err.message : '유저 검색에 실패했습니다.',
      });
    }
  },

  requestNeighbor: async (targetUserId) => {
    const auth = useAuthStore.getState();
    if (!auth.user || !auth.profile) {
      auth.openAuthModal('login');
      return;
    }
    playClickSound();
    set({ socialError: null, socialNotice: null });
    try {
      await sendNeighborRequest(auth.user.id, targetUserId);
      set({ socialNotice: '🤝 서로이웃 신청을 보냈습니다!' });
      await get().refreshSocialOverview(false);
    } catch (err) {
      set({
        socialError:
          err instanceof Error ? err.message : '서로이웃 신청에 실패했습니다.',
      });
    }
  },

  acceptNeighbor: async (relationId) => {
    playClickSound();
    set({ socialError: null, socialNotice: null });
    try {
      await acceptNeighborRequest(relationId);
      playLevelUpSound();
      set({ socialNotice: '🎉 서로이웃이 되었습니다!' });
      await get().refreshSocialOverview(false);
    } catch (err) {
      set({
        socialError:
          err instanceof Error ? err.message : '서로이웃 수락에 실패했습니다.',
      });
    }
  },

  removeNeighbor: async (relationId) => {
    playClickSound();
    set({ socialError: null, socialNotice: null });
    try {
      await removeNeighborRelation(relationId);
      set({ socialNotice: '이웃 요청/관계를 정리했습니다.' });
      await get().refreshSocialOverview(false);
    } catch (err) {
      set({
        socialError:
          err instanceof Error ? err.message : '이웃 관계 처리에 실패했습니다.',
      });
    }
  },

  loadRankings: async (sortBy) => {
    const nextSort = sortBy ?? get().rankingSortBy;
    set({ rankingSortBy: nextSort, isLoadingSocial: true, socialError: null });
    if (!isSupabaseConfigured) {
      set({ rankings: [], isLoadingSocial: false });
      return;
    }
    try {
      const list = await fetchTownRankings(nextSort, 50);
      set({ rankings: list, isLoadingSocial: false });
    } catch (err) {
      set({
        isLoadingSocial: false,
        socialError:
          err instanceof Error ? err.message : '랭킹을 불러오지 못했습니다.',
      });
    }
  },

  postGuestbook: async (message) => {
    const auth = useAuthStore.getState();
    const target = get().guestbookTarget;
    if (!target) return false;
    if (!auth.user || !auth.profile) {
      set({ socialError: '방명록을 작성하려면 먼저 로그인해 주세요.' });
      return false;
    }
    playClickSound();
    set({ socialError: null, socialNotice: null });
    try {
      const created = await postGuestbookMessage({
        targetTownId: target.townId,
        authorId: auth.user.id,
        authorNickname: auth.profile.nickname,
        message,
      });
      set((state) => ({
        guestbookEntries: [created, ...state.guestbookEntries],
        socialNotice: '💌 방명록에 따뜻한 응원 메시지를 남겼습니다!',
      }));
      return true;
    } catch (err) {
      set({
        socialError:
          err instanceof Error ? err.message : '방명록 작성에 실패했습니다.',
      });
      return false;
    }
  },

  deleteGuestbook: async (entryId) => {
    playClickSound();
    try {
      await deleteGuestbookMessage(entryId);
      set((state) => ({
        guestbookEntries: state.guestbookEntries.filter((e) => e.id !== entryId),
      }));
    } catch (err) {
      set({
        socialError:
          err instanceof Error ? err.message : '방명록 삭제에 실패했습니다.',
      });
    }
  },

  visitTown: async (targetProfile) => {
    const auth = useAuthStore.getState();
    if (auth.user && auth.user.id === targetProfile.id) {
      set({
        socialNotice: '내 마을입니다! [내 마을로 돌아가기]로 이동해 보세요.',
      });
      return false;
    }

    playClickSound();
    set({ isLoadingVisit: true, socialError: null, socialNotice: null });
    try {
      const cloud = await fetchCloudTown(targetProfile.id);
      if (!cloud) {
        set({
          isLoadingVisit: false,
          socialError: `${targetProfile.nickname}님의 클라우드 마을이 아직 저장되지 않았습니다.`,
        });
        return false;
      }

      const todayHelps = auth.user
        ? await fetchMyTodayHelpsForTown(auth.user.id, targetProfile.id)
        : [];

      // 방문 진입 전 내 마을의 건설/이동/선택 UI를 깔끔하게 해제
      const townStore = useTownStore.getState();
      townStore.cancelInteractionMode();
      townStore.selectObject(null);
      townStore.setSettingsOpen(false);
      townStore.setExpansionModalOpen(false);
      useCitizenStore.getState().selectCitizen(null);
      useCitizenStore.getState().setRosterOpen(false);

      set((state) => ({
        isLoadingVisit: false,
        isNeighborsModalOpen: false,
        isRankingModalOpen: false,
        isGuestbookModalOpen: false,
        visitingSession: {
          targetProfile,
          town: cloud.town,
          helpedBuildingIds: todayHelps.map((h) => h.buildingId),
          helpCountToday: todayHelps.length,
        },
        visitRevision: state.visitRevision + 1,
      }));
      return true;
    } catch (err) {
      set({
        isLoadingVisit: false,
        socialError:
          err instanceof Error
            ? err.message
            : '이웃 마을을 불러오는 중 오류가 발생했습니다.',
      });
      return false;
    }
  },

  exitVisitMode: () => {
    playClickSound();
    set((state) => ({
      visitingSession: null,
      isGuestbookModalOpen: false,
      visitRevision: state.visitRevision + 1,
    }));
    useTownStore.getState().requestCameraReset();
    void get().refreshSocialOverview(true);
  },

  helpVisitingBuilding: async (buildingInstanceId, worldX, worldY) => {
    const session = get().visitingSession;
    if (!session || get().isSubmittingHelp) return false;

    const auth = useAuthStore.getState();
    if (!auth.user || !auth.profile) {
      useTownStore.setState({
        statusMessage: '로그인하면 이웃 마을 일손 돕기로 골드와 XP를 받을 수 있어요!',
      });
      auth.openAuthModal('login');
      return false;
    }

    if (session.helpCountToday >= MAX_DAILY_HELPS_PER_NEIGHBOR) {
      useTownStore.setState({
        statusMessage: `오늘 ${session.targetProfile.nickname}님 마을의 일손 돕기(${MAX_DAILY_HELPS_PER_NEIGHBOR}회)를 모두 마쳤어요!`,
      });
      return false;
    }

    if (session.helpedBuildingIds.includes(buildingInstanceId)) {
      return false;
    }

    set({ isSubmittingHelp: true });
    try {
      await recordVisitHelp({
        visitorId: auth.user.id,
        visitorNickname: auth.profile.nickname,
        targetTownId: session.targetProfile.id,
        buildingId: buildingInstanceId,
        bonusGold: VISIT_HELP_REWARD_GOLD,
      });

      const nextHelped = [...session.helpedBuildingIds, buildingInstanceId];
      const nextCount = session.helpCountToday + 1;

      set((state) => ({
        isSubmittingHelp: false,
        visitingSession: state.visitingSession
          ? {
              ...state.visitingSession,
              helpedBuildingIds: nextHelped,
              helpCountToday: nextCount,
            }
          : null,
        visitRevision: state.visitRevision + 1,
      }));

      // 방문자(나)에게 즉시 골드·XP + 2줄 플로팅 텍스트 + 중앙 배너 + 효과음 지급
      useTownStore.getState().grantCitizenReward({
        title: `💗 ${session.targetProfile.nickname}님 일손 돕기 (${nextCount}/${MAX_DAILY_HELPS_PER_NEIGHBOR})`,
        gold: VISIT_HELP_REWARD_GOLD,
        xp: VISIT_HELP_REWARD_XP,
        worldX,
        worldY,
        isGift: true,
      });

      return true;
    } catch (err) {
      set({ isSubmittingHelp: false });
      useTownStore.setState({
        statusMessage:
          err instanceof Error ? err.message : '일손 돕기를 처리하지 못했습니다.',
      });
      return false;
    }
  },

  claimOwnerHelpBonuses: async () => {
    const helps = get().unclaimedHelps;
    if (helps.length === 0) {
      set({ isHelpBonusModalOpen: false });
      return;
    }

    playClickSound();
    try {
      await markHelpsClaimedByOwner(helps.map((h) => h.id));
      const totalGold = helps.reduce((sum, h) => sum + h.bonusGold, 0);
      const totalXp = helps.length * OWNER_HELP_XP_PER_HELP;

      useTownStore
        .getState()
        .grantMissionReward(
          `💗 이웃 일손 돕기 보너스 (${helps.length}건)`,
          totalGold,
          totalXp,
        );

      set({
        unclaimedHelps: [],
        isHelpBonusModalOpen: false,
      });
    } catch (err) {
      set({
        socialError:
          err instanceof Error
            ? err.message
            : '일손 보너스를 수령하지 못했습니다.',
      });
    }
  },
}));
