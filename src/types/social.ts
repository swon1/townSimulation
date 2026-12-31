import type { UserProfile } from './auth';
import type { TownSaveData } from './save';

/**
 * Phase 5-B 온라인 서로이웃 · 방문 모드 · 일손 돕기 · 방명록 · 랭킹 타입 정의
 */

export type NeighborStatus = 'pending' | 'accepted';

export interface NeighborRelation {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: NeighborStatus;
  createdAt: string;
  /** 내 기준 상대방 유저 프로필 */
  otherProfile: UserProfile;
  /** 내가 보낸 요청인지(outgoing) 받은 요청인지(incoming) */
  direction: 'incoming' | 'outgoing';
}

export interface VisitHelpRecord {
  id: string;
  visitorId: string;
  visitorNickname: string;
  targetTownId: string;
  buildingId: string;
  helpDate: string; // YYYY-MM-DD (KST)
  bonusGold: number;
  claimedByOwner: boolean;
  createdAt: string;
}

export interface GuestbookEntry {
  id: string;
  targetTownId: string;
  authorId: string;
  authorNickname: string;
  message: string;
  createdAt: string;
}

export type RankingSortBy = 'level' | 'population' | 'gold';

/** 현재 읽기 전용 방문 중인 이웃 마을 세션 */
export interface VisitingTownSession {
  targetProfile: UserProfile;
  town: TownSaveData;
  /** 오늘(KST) 내가 이 마을에서 일손을 도운 건물 instanceId 목록 */
  helpedBuildingIds: string[];
  /** 오늘(KST) 내가 이 마을에서 일손을 도운 총 횟수 (최대 3) */
  helpCountToday: number;
}
