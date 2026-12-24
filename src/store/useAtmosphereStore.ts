import { create } from 'zustand';
import {
  isSoundMuted,
  playClickSound,
  setSoundMuted,
} from '../game/sound';
import type { SeasonType, TimeOfDayMode, WeatherType } from '../types/world';

/**
 * 시간대 · 계절 · 날씨 · 크리스마스 장식 · 사운드 환경 설정 스토어
 *
 * 기존 마을 세이브 스키마(townSimulation:save:v1)와 분리된 별도 키에 저장하여
 * Phase 1~2 세이브 데이터 호환성을 100% 유지합니다.
 */

const ATMOSPHERE_STORAGE_KEY = 'townSimulation:atmosphere:v1';

interface PersistedAtmosphere {
  timeMode: TimeOfDayMode;
  season: SeasonType;
  weather: WeatherType;
  christmasDecor: boolean;
}

const DEFAULT_ATMOSPHERE: PersistedAtmosphere = {
  timeMode: 'day',
  season: 'winter', // 현재 12월 겨울 기준 기본 계절
  weather: 'snow', // 포근한 겨울 눈 기본 적용
  christmasDecor: true, // 크리스마스 장식 기본 ON
};

function loadAtmosphere(): PersistedAtmosphere {
  try {
    const raw = window.localStorage.getItem(ATMOSPHERE_STORAGE_KEY);
    if (!raw) return DEFAULT_ATMOSPHERE;
    const parsed = JSON.parse(raw) as Partial<PersistedAtmosphere>;
    return {
      timeMode: parsed.timeMode ?? DEFAULT_ATMOSPHERE.timeMode,
      season: parsed.season ?? DEFAULT_ATMOSPHERE.season,
      weather: parsed.weather ?? DEFAULT_ATMOSPHERE.weather,
      christmasDecor:
        typeof parsed.christmasDecor === 'boolean'
          ? parsed.christmasDecor
          : DEFAULT_ATMOSPHERE.christmasDecor,
    };
  } catch {
    return DEFAULT_ATMOSPHERE;
  }
}

function saveAtmosphere(data: PersistedAtmosphere): void {
  try {
    window.localStorage.setItem(ATMOSPHERE_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // 무시
  }
}

interface AtmosphereStoreState {
  timeMode: TimeOfDayMode;
  season: SeasonType;
  weather: WeatherType;
  christmasDecor: boolean;
  isMuted: boolean;
  /** 우측 상단 날씨/계절 컨트롤 패널 펼침 여부 */
  isPanelOpen: boolean;

  setTimeMode: (mode: TimeOfDayMode) => void;
  setSeason: (season: SeasonType) => void;
  setWeather: (weather: WeatherType) => void;
  setChristmasDecor: (enabled: boolean) => void;
  toggleChristmasDecor: () => void;
  toggleMute: () => void;
  setPanelOpen: (open: boolean) => void;
}

const initial = loadAtmosphere();

export const useAtmosphereStore = create<AtmosphereStoreState>((set, get) => ({
  timeMode: initial.timeMode,
  season: initial.season,
  weather: initial.weather,
  christmasDecor: initial.christmasDecor,
  isMuted: isSoundMuted(),
  isPanelOpen: false,

  setTimeMode: (timeMode) => {
    playClickSound();
    const next: PersistedAtmosphere = {
      timeMode,
      season: get().season,
      weather: get().weather,
      christmasDecor: get().christmasDecor,
    };
    saveAtmosphere(next);
    set({ timeMode });
  },

  setSeason: (season) => {
    playClickSound();
    const next: PersistedAtmosphere = {
      timeMode: get().timeMode,
      season,
      weather: get().weather,
      christmasDecor: get().christmasDecor,
    };
    saveAtmosphere(next);
    set({ season });
  },

  setWeather: (weather) => {
    playClickSound();
    const next: PersistedAtmosphere = {
      timeMode: get().timeMode,
      season: get().season,
      weather,
      christmasDecor: get().christmasDecor,
    };
    saveAtmosphere(next);
    set({ weather });
  },

  setChristmasDecor: (christmasDecor) => {
    playClickSound();
    const next: PersistedAtmosphere = {
      timeMode: get().timeMode,
      season: get().season,
      weather: get().weather,
      christmasDecor,
    };
    saveAtmosphere(next);
    set({ christmasDecor });
  },

  toggleChristmasDecor: () => {
    get().setChristmasDecor(!get().christmasDecor);
  },

  toggleMute: () => {
    const nextMuted = !get().isMuted;
    setSoundMuted(nextMuted);
    set({ isMuted: nextMuted });
    if (!nextMuted) {
      playClickSound();
    }
  },

  setPanelOpen: (isPanelOpen) => {
    playClickSound();
    set({ isPanelOpen });
  },
}));
