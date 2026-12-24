import { useEffect } from 'react';
import { BuildDock } from './components/BuildDock';
import { BuildingDetailCard } from './components/BuildingDetailCard';
import { OfflineSummaryModal } from './components/OfflineSummaryModal';
import { SettingsModal } from './components/SettingsModal';
import { TopHud } from './components/TopHud';
import { WorldCanvas } from './components/WorldCanvas';
import { useTownStore } from './store/useTownStore';

/**
 * 리치타운(Rich Town) 최상위 애플리케이션 컴포넌트
 * - PixiJS 월드 캔버스(WorldCanvas)와 파스텔 카드형 React UI 오버레이를 분리 조합합니다.
 * - 1초 수익 누적 루프와 5초 백그라운드 자동 저장 타이머를 관리합니다.
 */
export function App() {
  const initializeTown = useTownStore((s) => s.initializeTown);
  const tickEconomy = useTownStore((s) => s.tickEconomy);
  const autoSaveBackground = useTownStore((s) => s.autoSaveBackground);

  // 앱 마운트 시 마을 데이터 로드 및 오프라인 정산 수행
  useEffect(() => {
    void initializeTown();
  }, [initializeTown]);

  // 1초 실시간 수익 누적 틱 (실제 경과 시간 기반으로 탭 전환 시에도 정확히 누적)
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

  // 5초 주기 백그라운드 자동 저장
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
      <BuildingDetailCard />
      <BuildDock />
      <OfflineSummaryModal />
      <SettingsModal />
    </main>
  );
}

export default App;
