import { useEffect } from 'react';
import { AtmospherePanel } from './components/AtmospherePanel';
import { BuildDock } from './components/BuildDock';
import { BuildingDetailCard } from './components/BuildingDetailCard';
import { OfflineSummaryModal } from './components/OfflineSummaryModal';
import { SettingsModal } from './components/SettingsModal';
import { TopHud } from './components/TopHud';
import { WorldCanvas } from './components/WorldCanvas';
import { useTownStore } from './store/useTownStore';

/**
 * townSimulation (리치타운) 최상위 애플리케이션 컴포넌트
 * - PixiJS 월드 캔버스(WorldCanvas)와 파스텔 카드형 React UI 오버레이를 분리 조합합니다.
 * - 1초 수익 누적 루프와 5초 백그라운드 자동 저장 타이머를 관리합니다.
 */
export function App() {
  const initializeTown = useTownStore((s) => s.initializeTown);
  const tickEconomy = useTownStore((s) => s.tickEconomy);
  const autoSaveBackground = useTownStore((s) => s.autoSaveBackground);

  useEffect(() => {
    void initializeTown();
  }, [initializeTown]);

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
      <AtmospherePanel />
      <BuildingDetailCard />
      <BuildDock />
      <OfflineSummaryModal />
      <SettingsModal />
    </main>
  );
}

export default App;
