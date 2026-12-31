import type { User } from '@supabase/supabase-js';
import { create } from 'zustand';
import { playClickSound, playLevelUpSound } from '../game/sound';
import {
  createDefaultTownSaveData,
  getTownStorageService,
  HybridCloudTownStorage,
  localTownStorage,
  setTownStorageService,
} from '../services/storage';
import {
  createUserProfile,
  fetchCloudTown,
  fetchUserProfile,
  generateFriendCode,
  getSupabaseClient,
  isNicknameAvailable,
  isSupabaseConfigured,
  updateUserProfileSummary,
} from '../services/supabase';
import type {
  CloudExtraData,
  CloudMigrationPrompt,
  UserProfile,
} from '../types/auth';
import { DEFAULT_LOCAL_TOWN_ID } from '../types/save';
import { useEncyclopediaStore } from './useEncyclopediaStore';
import { useMissionStore } from './useMissionStore';
import { useTownStore } from './useTownStore';

/**
 * Phase 5-A Supabase 인증 · 유저 프로필 · 로컬→클라우드 자동 이전 스토어
 */

export type AuthModalView = 'login' | 'signup' | 'onboarding' | 'profile';

interface AuthStoreState {
  isConfigured: boolean;
  isAuthReady: boolean;
  isSubmitting: boolean;
  user: User | null;
  profile: UserProfile | null;

  isAuthModalOpen: boolean;
  authModalView: AuthModalView;
  authError: string | null;
  authNotice: string | null;
  migrationPrompt: CloudMigrationPrompt | null;

  initializeAuth: () => Promise<void>;
  openAuthModal: (view?: AuthModalView) => void;
  closeAuthModal: () => void;
  setAuthModalView: (view: AuthModalView) => void;
  clearMessages: () => void;

  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  signUpWithEmail: (email: string, password: string) => Promise<boolean>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;

  completeOnboarding: (params: {
    nickname: string;
    townName: string;
    friendCode: string;
  }) => Promise<boolean>;
  updateTownAndNickname: (params: {
    nickname: string;
    townName: string;
  }) => Promise<boolean>;

  resolveMigration: (
    choice: 'upload_local' | 'use_cloud' | 'start_fresh',
  ) => Promise<void>;
}

let hasInitializedAuth = false;
let activeHandledUserId: string | null = null;

function collectCurrentExtraData(): CloudExtraData {
  return {
    missions: useMissionStore.getState().exportSnapshot(),
    encyclopedia: useEncyclopediaStore.getState().exportSnapshot(),
  };
}

function activateCloudStorageAdapter(userId: string): HybridCloudTownStorage {
  const adapter = new HybridCloudTownStorage({
    userId,
    localStorageAdapter: localTownStorage,
    getExtraData: collectCurrentExtraData,
    onSyncStatusChange: (status, syncedAt, errorMessage) => {
      useTownStore.getState().setCloudSyncState(status, syncedAt, errorMessage);
    },
  });
  setTownStorageService(adapter);
  return adapter;
}

function deactivateCloudStorageAdapter(): void {
  setTownStorageService(localTownStorage);
  useTownStore.getState().setCloudSyncState('local_only');
}

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return '이메일 또는 비밀번호가 올바르지 않습니다.';
  }
  if (lower.includes('user already registered')) {
    return '이미 가입된 이메일 주소입니다. 로그인 탭을 이용해 주세요.';
  }
  if (lower.includes('password should be at least')) {
    return '비밀번호는 최소 6자 이상 입력해 주세요.';
  }
  if (lower.includes('email not confirmed')) {
    return '이메일 인증이 필요합니다. 메일함을 확인해 주세요.';
  }
  if (lower.includes('rate limit')) {
    return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
  }
  return message;
}

export const useAuthStore = create<AuthStoreState>((set, get) => {
  /** 로그인 직후 프로필 존재 여부 및 로컬/클라우드 마을 동기화 경로를 결정합니다. */
  const handleSignedInSession = async (user: User): Promise<void> => {
    if (activeHandledUserId === user.id && get().profile) {
      return;
    }
    activeHandledUserId = user.id;
    set({ user, authError: null });

    try {
      const profile = await fetchUserProfile(user.id);
      if (!profile) {
        // 최초 로그인/가입 유저 → 시장 닉네임 · 마을 이름 설정 온보딩 표시
        set({
          profile: null,
          isAuthModalOpen: true,
          authModalView: 'onboarding',
          authNotice: '환영합니다! 시장 닉네임과 마을 이름을 정해 주세요.',
        });
        return;
      }

      set({ profile });
      await checkCloudVsLocalTown(user.id, profile);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : '계정 정보를 불러오는 중 오류가 발생했습니다.';
      set({ authError: msg });
    }
  };

  /** 클라우드 마을과 브라우저 로컬 마을을 비교해 자동 연동 또는 확인 모달을 띄웁니다. */
  const checkCloudVsLocalTown = async (
    userId: string,
    profile: UserProfile,
  ): Promise<void> => {
    const [cloudResult, localTown] = await Promise.all([
      fetchCloudTown(userId),
      localTownStorage.loadTown(DEFAULT_LOCAL_TOWN_ID),
    ]);

    const currentInMemory = useTownStore.getState().town;
    const effectiveLocal = currentInMemory ?? localTown;

    // 1) 클라우드에 마을이 아직 없고, 브라우저 로컬에 기존 마을이 있는 경우 → 업로드 확인 모달
    if (!cloudResult && effectiveLocal) {
      set({
        isAuthModalOpen: false,
        migrationPrompt: {
          mode: 'upload_local',
          localTown: effectiveLocal,
          cloudTown: null,
          cloudExtra: null,
        },
      });
      return;
    }

    // 2) 클라우드에도 마을이 있고, 로컬에도 게스트('local-player') 마을이 남아 있는 경우 → 선택 모달
    if (
      cloudResult &&
      effectiveLocal &&
      effectiveLocal.ownerId === 'local-player'
    ) {
      set({
        isAuthModalOpen: false,
        migrationPrompt: {
          mode: 'resolve_conflict',
          localTown: effectiveLocal,
          cloudTown: cloudResult.town,
          cloudExtra: cloudResult.extra,
        },
      });
      return;
    }

    // 3) 클라우드 마을만 있거나 동일 유저 캐시인 경우 → 즉시 하이브리드 어댑터 활성화
    activateCloudStorageAdapter(userId);
    if (cloudResult) {
      const localMs = effectiveLocal ? Date.parse(effectiveLocal.savedAt) : 0;
      const cloudMs = Date.parse(cloudResult.town.savedAt);
      const isSameOwnerLocalNewer =
        effectiveLocal &&
        effectiveLocal.ownerId === userId &&
        !Number.isNaN(localMs) &&
        !Number.isNaN(cloudMs) &&
        localMs > cloudMs + 5000;

      if (isSameOwnerLocalNewer && effectiveLocal) {
        await useTownStore
          .getState()
          .applyExternalTown(
            { ...effectiveLocal, ownerId: userId, townName: profile.townName },
            collectCurrentExtraData(),
            `☁️ '${profile.nickname}'님 계정에 연결되어 최신 로컬 진행도를 클라우드에 동기화했습니다.`,
          );
      } else {
        await useTownStore
          .getState()
          .applyExternalTown(
            { ...cloudResult.town, ownerId: userId, townName: profile.townName },
            cloudResult.extra,
            `☁️ '${profile.nickname}'님의 클라우드 마을을 불러왔습니다!`,
          );
      }
      useTownStore
        .getState()
        .setCloudSyncState('synced', new Date().toISOString());
    } else {
      // 클라우드·로컬 모두 비어 있는 완전 신규 유저
      const fresh = createDefaultTownSaveData(DEFAULT_LOCAL_TOWN_ID);
      await useTownStore.getState().applyExternalTown(
        {
          ...fresh,
          ownerId: userId,
          townName: profile.townName,
        },
        collectCurrentExtraData(),
        `☁️ '${profile.townName}' 클라우드 마을을 생성했습니다!`,
      );
    }
  };

  return {
    isConfigured: isSupabaseConfigured,
    isAuthReady: !isSupabaseConfigured,
    isSubmitting: false,
    user: null,
    profile: null,

    isAuthModalOpen: false,
    authModalView: 'login',
    authError: null,
    authNotice: null,
    migrationPrompt: null,

    initializeAuth: async () => {
      if (hasInitializedAuth) return;
      hasInitializedAuth = true;

      const client = getSupabaseClient();
      if (!client) {
        set({ isAuthReady: true, isConfigured: false });
        return;
      }

      try {
        const {
          data: { session },
        } = await client.auth.getSession();
        if (session?.user) {
          await handleSignedInSession(session.user);
        }
      } catch (err) {
        console.warn('[인증] 초기 세션 확인 실패:', err);
      } finally {
        set({ isAuthReady: true });
      }

      client.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_IN' && session?.user) {
          void handleSignedInSession(session.user);
        } else if (event === 'SIGNED_OUT') {
          activeHandledUserId = null;
          deactivateCloudStorageAdapter();
          set({
            user: null,
            profile: null,
            migrationPrompt: null,
          });
        }
      });
    },

    openAuthModal: (view) => {
      playClickSound();
      const state = get();
      const resolvedView: AuthModalView =
        view ??
        (state.user
          ? state.profile
            ? 'profile'
            : 'onboarding'
          : 'login');
      set({
        isAuthModalOpen: true,
        authModalView: resolvedView,
        authError: null,
        authNotice: null,
      });
    },

    closeAuthModal: () => {
      playClickSound();
      set({
        isAuthModalOpen: false,
        authError: null,
        authNotice: null,
      });
    },

    setAuthModalView: (authModalView) => {
      playClickSound();
      set({ authModalView, authError: null, authNotice: null });
    },

    clearMessages: () => set({ authError: null, authNotice: null }),

    signInWithEmail: async (email, password) => {
      const client = getSupabaseClient();
      if (!client) {
        set({ authError: 'Supabase 환경 변수가 아직 설정되지 않았습니다.' });
        return false;
      }
      set({ isSubmitting: true, authError: null, authNotice: null });
      try {
        const { data, error } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          set({ authError: translateAuthError(error.message) });
          return false;
        }
        if (data.user) {
          await handleSignedInSession(data.user);
          if (get().profile) {
            set({ isAuthModalOpen: false });
          }
        }
        return true;
      } catch (err) {
        set({
          authError:
            err instanceof Error ? err.message : '로그인 중 오류가 발생했습니다.',
        });
        return false;
      } finally {
        set({ isSubmitting: false });
      }
    },

    signUpWithEmail: async (email, password) => {
      const client = getSupabaseClient();
      if (!client) {
        set({ authError: 'Supabase 환경 변수가 아직 설정되지 않았습니다.' });
        return false;
      }
      set({ isSubmitting: true, authError: null, authNotice: null });
      try {
        const { data, error } = await client.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) {
          set({ authError: translateAuthError(error.message) });
          return false;
        }
        if (data.session && data.user) {
          await handleSignedInSession(data.user);
        } else {
          set({
            authNotice:
              '가입 확인 메일을 발송했습니다! 이메일 인증 후 로그인해 주세요. (Supabase 설정에서 Email Confirm을 끄면 바로 접속됩니다.)',
            authModalView: 'login',
          });
        }
        return true;
      } catch (err) {
        set({
          authError:
            err instanceof Error ? err.message : '회원가입 중 오류가 발생했습니다.',
        });
        return false;
      } finally {
        set({ isSubmitting: false });
      }
    },

    signInWithGoogle: async () => {
      const client = getSupabaseClient();
      if (!client) {
        set({ authError: 'Supabase 환경 변수가 아직 설정되지 않았습니다.' });
        return;
      }
      set({ isSubmitting: true, authError: null });
      try {
        const { error } = await client.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: window.location.origin,
          },
        });
        if (error) {
          set({ authError: translateAuthError(error.message) });
        }
      } catch (err) {
        set({
          authError:
            err instanceof Error
              ? err.message
              : '구글 로그인을 시작하지 못했습니다.',
        });
      } finally {
        set({ isSubmitting: false });
      }
    },

    signOut: async () => {
      playClickSound();
      const client = getSupabaseClient();
      set({ isSubmitting: true, authError: null });
      try {
        // 로그아웃 전 미전송 변경분이 있으면 즉시 클라우드 플러시
        await getTownStorageService().flushCloudSync?.();
        if (client) {
          await client.auth.signOut();
        }
        activeHandledUserId = null;
        deactivateCloudStorageAdapter();
        set({
          user: null,
          profile: null,
          isAuthModalOpen: false,
          migrationPrompt: null,
        });
      } catch (err) {
        set({
          authError:
            err instanceof Error ? err.message : '로그아웃 중 오류가 발생했습니다.',
        });
      } finally {
        set({ isSubmitting: false });
      }
    },

    completeOnboarding: async ({ nickname, townName, friendCode }) => {
      const user = get().user;
      if (!user) return false;

      const cleanNick = nickname.trim();
      const cleanTown = townName.trim() || '햇살 리치타운';
      if (cleanNick.length < 2 || cleanNick.length > 16) {
        set({ authError: '시장 닉네임은 2~16자 사이로 입력해 주세요.' });
        return false;
      }

      set({ isSubmitting: true, authError: null });
      try {
        const available = await isNicknameAvailable(cleanNick, user.id);
        if (!available) {
          set({ authError: '이미 사용 중인 닉네임입니다. 다른 이름을 입력해 주세요.' });
          return false;
        }

        const currentTown = useTownStore.getState().town;
        const created = await createUserProfile({
          userId: user.id,
          nickname: cleanNick,
          townName: cleanTown,
          level: currentTown?.resources.level ?? 1,
          population: currentTown?.resources.population ?? 0,
          gold: currentTown?.resources.gold ?? 500,
          preferredFriendCode: friendCode || generateFriendCode(),
        });

        playLevelUpSound();
        set({
          profile: created,
          isAuthModalOpen: false,
          authNotice: null,
        });

        // 온보딩 직후 로컬 마을 이전/동기화 검사 진행
        await checkCloudVsLocalTown(user.id, created);
        return true;
      } catch (err) {
        set({
          authError:
            err instanceof Error
              ? err.message
              : '프로필 설정을 저장하지 못했습니다.',
        });
        return false;
      } finally {
        set({ isSubmitting: false });
      }
    },

    updateTownAndNickname: async ({ nickname, townName }) => {
      const { user, profile } = get();
      if (!user || !profile) return false;

      const cleanNick = nickname.trim();
      const cleanTown = townName.trim();
      if (cleanNick.length < 2 || cleanNick.length > 16) {
        set({ authError: '닉네임은 2~16자로 입력해 주세요.' });
        return false;
      }
      if (cleanTown.length < 1 || cleanTown.length > 24) {
        set({ authError: '마을 이름은 1~24자로 입력해 주세요.' });
        return false;
      }

      set({ isSubmitting: true, authError: null, authNotice: null });
      try {
        if (cleanNick !== profile.nickname) {
          const available = await isNicknameAvailable(cleanNick, user.id);
          if (!available) {
            set({ authError: '이미 사용 중인 닉네임입니다.' });
            return false;
          }
        }

        const updated = await updateUserProfileSummary({
          userId: user.id,
          nickname: cleanNick,
          townName: cleanTown,
        });
        if (updated) {
          set({ profile: updated });
        }
        await useTownStore.getState().renameTown(cleanTown);
        set({ authNotice: '프로필과 마을 이름이 클라우드에 저장되었습니다.' });
        return true;
      } catch (err) {
        set({
          authError:
            err instanceof Error ? err.message : '프로필 수정에 실패했습니다.',
        });
        return false;
      } finally {
        set({ isSubmitting: false });
      }
    },

    resolveMigration: async (choice) => {
      const { user, profile, migrationPrompt } = get();
      if (!user || !profile || !migrationPrompt) return;

      set({ isSubmitting: true, authError: null });
      try {
        activateCloudStorageAdapter(user.id);

        if (choice === 'upload_local') {
          const uploaded = {
            ...migrationPrompt.localTown,
            townId: DEFAULT_LOCAL_TOWN_ID,
            ownerId: user.id,
            townName: profile.townName,
          };
          await useTownStore
            .getState()
            .applyExternalTown(
              uploaded,
              collectCurrentExtraData(),
              `☁️ 브라우저의 마을을 '${profile.nickname}'님 계정에 안전하게 업로드했습니다!`,
            );
        } else if (choice === 'use_cloud' && migrationPrompt.cloudTown) {
          await useTownStore
            .getState()
            .applyExternalTown(
              {
                ...migrationPrompt.cloudTown,
                townId: DEFAULT_LOCAL_TOWN_ID,
                ownerId: user.id,
                townName: profile.townName,
              },
              migrationPrompt.cloudExtra,
              `☁️ 계정에 저장된 클라우드 마을을 불러왔습니다!`,
            );
        } else {
          const fresh = createDefaultTownSaveData(DEFAULT_LOCAL_TOWN_ID);
          await useTownStore.getState().applyExternalTown(
            {
              ...fresh,
              ownerId: user.id,
              townName: profile.townName,
            },
            undefined,
            `🌱 '${profile.townName}' 새 클라우드 마을로 시작합니다!`,
          );
        }

        playLevelUpSound();
        set({ migrationPrompt: null });
      } catch (err) {
        set({
          authError:
            err instanceof Error
              ? err.message
              : '클라우드 이전 처리 중 오류가 발생했습니다.',
        });
      } finally {
        set({ isSubmitting: false });
      }
    },
  };
});
