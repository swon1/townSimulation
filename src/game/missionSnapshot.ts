import { useMemo } from 'react';
import { getTownWorkforceSummary } from './economy';
import { useEncyclopediaStore } from '../store/useEncyclopediaStore';
import type { MissionSnapshotContext } from '../store/useMissionStore';
import { useTownStore } from '../store/useTownStore';

/**
 * TopHud, MissionCenterModal, MissionPinTracker가 동일한 미션 진행 스냅샷을 공유하도록
 * 현재 마을 상태와 도감 수집 현황을 MissionSnapshotContext로 집계하는 훅입니다.
 */
export function useMissionSnapshot(): MissionSnapshotContext {
  const town = useTownStore((s) => s.town);
  const discoveredBuildingsLen = useEncyclopediaStore(
    (s) => s.discoveredBuildings.length,
  );
  const discoveredJobsLen = useEncyclopediaStore(
    (s) => s.discoveredJobIds.length,
  );

  return useMemo<MissionSnapshotContext>(() => {
    if (!town) {
      return {
        townLevel: 1,
        townPopulation: 0,
        currentGold: 0,
        totalBuildings: 0,
        maxBuildingLevel: 1,
        expansionStage: 1,
        encyclopediaBuildings: discoveredBuildingsLen,
        encyclopediaCitizens: discoveredJobsLen,
      };
    }

    const workforce = getTownWorkforceSummary(town.map);
    let maxBuildingLevel = 1;
    for (const obj of town.map.objects) {
      if (obj.level > maxBuildingLevel) {
        maxBuildingLevel = obj.level;
      }
    }

    return {
      townLevel: town.resources.level,
      townPopulation: workforce.totalPopulation,
      currentGold: Math.floor(town.resources.gold),
      totalBuildings: town.map.objects.length,
      maxBuildingLevel,
      expansionStage: town.map.expansionStage,
      encyclopediaBuildings: discoveredBuildingsLen,
      encyclopediaCitizens: discoveredJobsLen,
    };
  }, [town, discoveredBuildingsLen, discoveredJobsLen]);
}
