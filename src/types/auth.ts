import type { TownSaveData } from './save';

/**
 * Phase 5-A Supabase 인증 · 유저 프로필 · 클라우드 동기화 타입 정의
 */

/** Supabase public.profiles 행에 대응하는 유저 공개 프로필 */
export interface UserProfile {
  id: string;
  nickname: string;
  friendCode: string;
  townName: string;
  level: number;
  population: number;
  gold: number;
  lastSeenAt: string;
  createdAt?: string;
  updatedAt?: string;
}

/** 클라우드 동기화 상태 (상단 HUD 배지 및 내 프로필 모달 표시용) */
export type CloudSyncStatus =
  | 'local_only'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'error';

/** towns.extra_data에 함께 백업되는 미션·도감 스냅샷 */
export interface CloudExtraData {
  missions?: Record<string, unknown>;
  encyclopedia?: {
    discoveredBuildings: string[];
    discoveredJobIds: string[];
  };
}

/**
 * 로그인 직후 로컬(게스트) 마을과 클라우드 마을 간 이전/충돌 선택을 안내하는 프롬프트 상태
 * - upload_local: 클라우드 마을이 없고 브라우저 로컬에 기존 마을이 있는 경우
 * - resolve_conflict: 클라우드 마을과 로컬 마을이 모두 존재하는 경우
 */
export interface CloudMigrationPrompt {
  mode: 'upload_local' | 'resolve_conflict';
  localTown: TownSaveData;
  cloudTown: TownSaveData | null;
  cloudExtra: CloudExtraData | null;
}
