import type { TownMapData } from './world';

/**
 * 리치타운(Rich Town) 저장 데이터 및 향후 온라인 멀티플레이(서로이웃 방문) 스키마
 */

/** 현재 세이브 데이터 버전 (Phase 2 규격) */
export const CURRENT_SAVE_VERSION = 1;

/** 기본 로컬 마을 ID */
export const DEFAULT_LOCAL_TOWN_ID = 'local-my-town';

/** 마을 자원 및 성장 현황 */
export interface TownResources {
  /** 보유 골드 (초기 500G) */
  gold: number;
  /** 마을 레벨 */
  level: number;
  /** 현재 레벨 내 누적 경험치 */
  xp: number;
  /** 현재 마을 총 인구수 (주택 합산) */
  population: number;
  /** 배치된 상점 총 필요 노동자 수 (상점 합산) */
  assignedWorkers: number;
}

/** 영속화되는 마을 전체 세이브 데이터 */
export interface TownSaveData {
  /** 세이브 포맷 버전 (필수) */
  saveVersion: number;
  townId: string;
  /** 향후 Supabase/Firebase Auth 사용자 ID 연결 필드 */
  ownerId: string;
  /** 마을 이름 */
  townName: string;
  /** 마지막 저장 타임스탬프 (ISO 8601, 오프라인 수익 계산 기준) */
  savedAt: string;
  /** 자원 및 성장 현황 */
  resources: TownResources;
  /** 맵 지형 및 배치 오브젝트 */
  map: TownMapData;
}

/** 향후 서로이웃 마을 방문 목록 표시용 요약 정보 */
export interface NeighborTownSummary {
  townId: string;
  ownerId: string;
  ownerNickname: string;
  townName: string;
  population: number;
  savedAt: string;
}
