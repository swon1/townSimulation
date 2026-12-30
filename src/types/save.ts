import type { TownMapData } from './world';

/**
 * townSimulation (리치타운) 저장 데이터 및 향후 온라인 멀티플레이 스키마
 * Phase 4-A: saveVersion = 2 (100×100 월드 + 중앙 해금 확장 단계 지원, v1 자동 마이그레이션)
 */

/** 현재 세이브 데이터 버전 (Phase 4-A 규격) */
export const CURRENT_SAVE_VERSION = 2;

/** 기본 로컬 마을 ID */
export const DEFAULT_LOCAL_TOWN_ID = 'local-my-town';

/** 마을 자원 및 성장 현황 */
export interface TownResources {
  gold: number;
  level: number;
  xp: number;
  population: number;
  assignedWorkers: number;
}

/** 영속화되는 마을 전체 세이브 데이터 */
export interface TownSaveData {
  /** 세이브 포맷 버전 (1: 16×16 레거시 → 2: 100×100 확장 월드) */
  saveVersion: number;
  townId: string;
  ownerId: string;
  townName: string;
  savedAt: string;
  resources: TownResources;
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
