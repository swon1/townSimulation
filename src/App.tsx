import { useEffect } from 'react';
import { AtmospherePanel } from './components/AtmospherePanel';
import { BuildDock } from './components/BuildDock';
import { BuildingDetailCard } from './components/BuildingDetailCard';
import { CitizenDetailCard } from './components/CitizenDetailCard';
import { CitizenRosterModal } from './components/CitizenRosterModal';
import { EncyclopediaModal } from './components/EncyclopediaModal';
import { LandExpansionModal } from './components/LandExpansionModal';
import { Minimap } from './components/Minimap';
import { MissionCenterModal } from './components/MissionCenterModal';
import { MissionPinTracker } from './components/MissionPinTracker';
import { OfflineSummaryModal } from './components/OfflineSummaryModal';
import { SettingsModal } from './components/SettingsModal';
import { TopHud } from './components/TopHud';
import { TownNewsTicker } from './components/TownNewsTicker';
import { WorldCanvas } from './components/WorldCanvas';
import { useCitizenStore } from './store/useCitizenStore';
import { useMissionStore } from './store/useMissionStore';
import { useTownStore } from './store/useTownStore';

/**
 * townSimulation (리치타운) 최상위 애플리케이션 컴포넌트
 * - 100×100 PixiJS 월드 캔버스 + 파스텔 React UI 오버레이 + 미니맵 + 땅 확장 모달 통합
 */
export function App() {
  const initializeTown = useTownStore((s) => s.initializeTown);
  const tickEconomy = useTownStore((s) => s.tickEconomy);
  const autoSaveBackground = useTownStore((s) => s.autoSaveBackground);
  const townPopulation = useTownStore((s) => s.town?.resources.population ?? 0);
  const syncWithPopulation = useCitizenStore((s) => s.syncWithPopulation);
  const ensureKstRollover = useMissionStore((s) => s.ensureKstRollover);

  useEffect(() => {
    void initializeTown();
    ensureKstRollover();
  }, [initializeTown, ensureKstRollover]);

  useEffect(() => {
    const rolloverId = window.setInterval(() => {
      ensureKstRollover();
    }, 60_000);
    return () => window.clearInterval(rolloverId);
  }, [ensureKstRollover]);

  useEffect(() => {
    if (townPopulation <= 0) return;
    syncWithPopulation(townPopulation);
  }, [townPopulation, syncWithPopulation]);

  useEffect(() => {
    let lastTickMs = Date.now();

    const timerId = window.setInterval(() => {
      const nowMs = Date.now();
      const deltaSec = (nowMs - lastTickMs) / 1000;
      lastTickMs = nowMs;
      if (deltaSec > 0) {
        tickEconomy(deltaSec);
      }
    }, 1000);

    return () => {
      window.clearInterval(timerId);
    };
  }, [tickEconomy]);

  useEffect(() => {
    const saveTimerId = window.setInterval(() => {
      void autoSaveBackground();
    }, 5000);

    return () => {
      window.clearInterval(saveTimerId);
    };
  }, [autoSaveBackground]);

  return (
    <main>
      <WorldCanvas />
      <TopHud />
      <MissionPinTracker />
      <AtmospherePanel />
      <BuildingDetailCard />
      <CitizenDetailCard />
      <TownNewsTicker />
      <Minimap />
      <BuildDock />
      <MissionCenterModal />
      <EncyclopediaModal />
      <LandExpansionModal />
      <CitizenRosterModal />
      <OfflineSummaryModal />
      <SettingsModal />
    </main>
  );
}

export default App;
