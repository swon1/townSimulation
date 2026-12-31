import { useEffect } from 'react';
import { AtmospherePanel } from './components/AtmospherePanel';
import { AuthModal } from './components/AuthModal';
import { BuildDock } from './components/BuildDock';
import { BuildingDetailCard } from './components/BuildingDetailCard';
import { CitizenDetailCard } from './components/CitizenDetailCard';
import { CitizenRosterModal } from './components/CitizenRosterModal';
import { CloudMigrationModal } from './components/CloudMigrationModal';
import { EncyclopediaModal } from './components/EncyclopediaModal';
import { GuestbookModal } from './components/GuestbookModal';
import { HelpBonusModal } from './components/HelpBonusModal';
import { LandExpansionModal } from './components/LandExpansionModal';
import { Minimap } from './components/Minimap';
import { MissionCenterModal } from './components/MissionCenterModal';
import { MissionPinTracker } from './components/MissionPinTracker';
import { NeighborsModal } from './components/NeighborsModal';
import { OfflineSummaryModal } from './components/OfflineSummaryModal';
import { RankingModal } from './components/RankingModal';
import { SettingsModal } from './components/SettingsModal';
import { TopHud } from './components/TopHud';
import { TownNewsTicker } from './components/TownNewsTicker';
import { VisitModeBanner } from './components/VisitModeBanner';
import { WorldCanvas } from './components/WorldCanvas';
import { useAuthStore } from './store/useAuthStore';
import { useCitizenStore } from './store/useCitizenStore';
import { useMissionStore } from './store/useMissionStore';
import { useSocialStore } from './store/useSocialStore';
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
  const initializeAuth = useAuthStore((s) => s.initializeAuth);
  const authUserId = useAuthStore((s) => s.user?.id ?? null);
  const authProfileId = useAuthStore((s) => s.profile?.id ?? null);
  const visitingSession = useSocialStore((s) => s.visitingSession);
  const refreshSocialOverview = useSocialStore((s) => s.refreshSocialOverview);

  useEffect(() => {
    void initializeTown().then(() => {
      void initializeAuth();
    });
    ensureKstRollover();
  }, [initializeTown, initializeAuth, ensureKstRollover]);

  // 로그인 완료 시 받은 서로이웃 신청 및 미수령 일손 돕기 보너스 자동 확인
  useEffect(() => {
    if (!authUserId || !authProfileId) return;
    void refreshSocialOverview(true);
  }, [authUserId, authProfileId, refreshSocialOverview]);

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

  const isVisiting = Boolean(visitingSession);

  return (
    <main>
      <WorldCanvas />
      <TopHud />
      <VisitModeBanner />
      <AtmospherePanel />
      <Minimap />

      {/* 방문 중에는 내 마을 편집/건설/상세 UI를 완전히 숨겨 읽기 전용으로 잠금 */}
      {!isVisiting && (
        <>
          <MissionPinTracker />
          <BuildingDetailCard />
          <CitizenDetailCard />
          <TownNewsTicker />
          <BuildDock />
          <MissionCenterModal />
          <EncyclopediaModal />
          <LandExpansionModal />
          <CitizenRosterModal />
          <OfflineSummaryModal />
          <SettingsModal />
        </>
      )}

      <AuthModal />
      <CloudMigrationModal />
      <NeighborsModal />
      <RankingModal />
      <GuestbookModal />
      <HelpBonusModal />
    </main>
  );
}

export default App;
