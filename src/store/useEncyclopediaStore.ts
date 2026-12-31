import { create } from 'zustand';
import {
  BUILDING_DEFINITIONS,
  CITIZEN_JOB_DEFINITIONS,
} from '../data/registry';
import { playClickSound } from '../game/sound';

/**
 * 마을 도감 스토어 (건물 도감 250종 · 시민 직업 도감 100종)
 *
 * - 수집률(%)에 따라 마을 전체에 영구 수익 보너스(최대 +25%: 건물 +15% + 시민 +10%)를 제공합니다.
 * - 별도 저장 키(townSimulation:encyclopedia:v1)에 영속화하여 세이브 호환성을 유지합니다.
 */

const ENCYCLOPEDIA_STORAGE_KEY = 'townSimulation:encyclopedia:v1';

export const MAX_BUILDING_ENCYCLOPEDIA_BONUS = 0.15; // 최대 +15%
export const MAX_CITIZEN_ENCYCLOPEDIA_BONUS = 0.1; // 최대 +10%

interface PersistedEncyclopedia {
  discoveredBuildings: string[];
  discoveredJobIds: string[];
}

function loadEncyclopedia(): PersistedEncyclopedia {
  try {
    const raw = window.localStorage.getItem(ENCYCLOPEDIA_STORAGE_KEY);
    if (!raw) return { discoveredBuildings: [], discoveredJobIds: [] };
    const parsed = JSON.parse(raw) as Partial<PersistedEncyclopedia>;
    return {
      discoveredBuildings: Array.isArray(parsed.discoveredBuildings)
        ? [...new Set(parsed.discoveredBuildings.filter((x) => typeof x === 'string'))]
        : [],
      discoveredJobIds: Array.isArray(parsed.discoveredJobIds)
        ? [...new Set(parsed.discoveredJobIds.filter((x) => typeof x === 'string'))]
        : [],
    };
  } catch {
    return { discoveredBuildings: [], discoveredJobIds: [] };
  }
}

function saveEncyclopedia(data: PersistedEncyclopedia): void {
  try {
    window.localStorage.setItem(ENCYCLOPEDIA_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // 무시
  }
}

export interface EncyclopediaBonusSummary {
  buildingCount: number;
  buildingTotal: number;
  buildingPercent: number;
  buildingBonusPercent: number;
  citizenCount: number;
  citizenTotal: number;
  citizenPercent: number;
  citizenBonusPercent: number;
  totalBonusRatio: number;
  totalBonusPercent: number;
}

interface EncyclopediaStoreState {
  discoveredBuildings: string[];
  discoveredJobIds: string[];
  isEncyclopediaOpen: boolean;

  discoverBuildings: (definitionIds: string[]) => number;
  discoverCitizenJobs: (jobIds: string[]) => number;
  setEncyclopediaOpen: (open: boolean) => void;
  getBonusSummary: () => EncyclopediaBonusSummary;
  exportSnapshot: () => {
    discoveredBuildings: string[];
    discoveredJobIds: string[];
  };
  hydrateSnapshot: (
    raw:
      | {
          discoveredBuildings?: string[];
          discoveredJobIds?: string[];
        }
      | undefined,
  ) => void;
}

const initial = loadEncyclopedia();

export const useEncyclopediaStore = create<EncyclopediaStoreState>((set, get) => ({
  discoveredBuildings: initial.discoveredBuildings,
  discoveredJobIds: initial.discoveredJobIds,
  isEncyclopediaOpen: false,

  discoverBuildings: (definitionIds) => {
    if (definitionIds.length === 0) return 0;
    const current = new Set(get().discoveredBuildings);
    let added = 0;
    for (const id of definitionIds) {
      if (id && !current.has(id)) {
        current.add(id);
        added += 1;
      }
    }
    if (added === 0) return 0;

    const nextBuildings = [...current];
    saveEncyclopedia({
      discoveredBuildings: nextBuildings,
      discoveredJobIds: get().discoveredJobIds,
    });
    set({ discoveredBuildings: nextBuildings });
    return added;
  },

  discoverCitizenJobs: (jobIds) => {
    if (jobIds.length === 0) return 0;
    const current = new Set(get().discoveredJobIds);
    let added = 0;
    for (const id of jobIds) {
      if (id && !current.has(id)) {
        current.add(id);
        added += 1;
      }
    }
    if (added === 0) return 0;

    const nextJobs = [...current];
    saveEncyclopedia({
      discoveredBuildings: get().discoveredBuildings,
      discoveredJobIds: nextJobs,
    });
    set({ discoveredJobIds: nextJobs });
    return added;
  },

  setEncyclopediaOpen: (isEncyclopediaOpen) => {
    playClickSound();
    set({ isEncyclopediaOpen });
  },

  getBonusSummary: () => {
    const buildingTotal = BUILDING_DEFINITIONS.length;
    const citizenTotal = CITIZEN_JOB_DEFINITIONS.length;
    const buildingCount = Math.min(buildingTotal, get().discoveredBuildings.length);
    const citizenCount = Math.min(citizenTotal, get().discoveredJobIds.length);

    const bRatio = buildingTotal > 0 ? buildingCount / buildingTotal : 0;
    const cRatio = citizenTotal > 0 ? citizenCount / citizenTotal : 0;

    const bBonusRatio = bRatio * MAX_BUILDING_ENCYCLOPEDIA_BONUS;
    const cBonusRatio = cRatio * MAX_CITIZEN_ENCYCLOPEDIA_BONUS;
    const totalBonusRatio = bBonusRatio + cBonusRatio;

    return {
      buildingCount,
      buildingTotal,
      buildingPercent: Math.round(bRatio * 100),
      buildingBonusPercent: Number((bBonusRatio * 100).toFixed(2)),
      citizenCount,
      citizenTotal,
      citizenPercent: Math.round(cRatio * 100),
      citizenBonusPercent: Number((cBonusRatio * 100).toFixed(2)),
      totalBonusRatio,
      totalBonusPercent: Number((totalBonusRatio * 100).toFixed(2)),
    };
  },

  exportSnapshot: () => ({
    discoveredBuildings: [...get().discoveredBuildings],
    discoveredJobIds: [...get().discoveredJobIds],
  }),

  hydrateSnapshot: (raw) => {
    if (!raw || typeof raw !== 'object') return;
    const nextBuildings = Array.isArray(raw.discoveredBuildings)
      ? [...new Set(raw.discoveredBuildings.filter((x) => typeof x === 'string'))]
      : get().discoveredBuildings;
    const nextJobs = Array.isArray(raw.discoveredJobIds)
      ? [...new Set(raw.discoveredJobIds.filter((x) => typeof x === 'string'))]
      : get().discoveredJobIds;

    saveEncyclopedia({
      discoveredBuildings: nextBuildings,
      discoveredJobIds: nextJobs,
    });
    set({
      discoveredBuildings: nextBuildings,
      discoveredJobIds: nextJobs,
    });
  },
}));
