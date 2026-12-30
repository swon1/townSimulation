import { useAtmosphereStore } from '../store/useAtmosphereStore';
import { useCitizenStore } from '../store/useCitizenStore';
import { useTownStore } from '../store/useTownStore';
import type { SeasonType, WeatherType } from '../types/world';
import styles from './AtmospherePanel.module.css';

const SEASONS: ReadonlyArray<{ id: SeasonType; label: string; icon: string }> = [
  { id: 'spring', label: '봄', icon: '🌸' },
  { id: 'summer', label: '여름', icon: '🌿' },
  { id: 'autumn', label: '가을', icon: '🍁' },
  { id: 'winter', label: '겨울', icon: '❄️' },
];

const WEATHERS: ReadonlyArray<{ id: WeatherType; label: string; icon: string }> = [
  { id: 'clear', label: '맑음', icon: '☀️' },
  { id: 'breeze', label: '산들바람', icon: '🍃' },
  { id: 'drizzle', label: '보슬비', icon: '🌦️' },
  { id: 'heavy_rain', label: '폭우', icon: '⛈️' },
  { id: 'snow', label: '눈', icon: '🌨️' },
  { id: 'heavy_snow', label: '함박눈', icon: '❄️' },
  { id: 'fog', label: '안개', icon: '🌫️' },
  { id: 'clouds', label: '구름 그림자', icon: '☁️' },
];

/**
 * 우측 상단 날씨 · 계절 · 크리스마스 컨트롤 패널
 * - 건물 상세 카드가 열려 있을 때는 우측 영역이 겹치지 않도록 자동으로 숨깁니다.
 */
export function AtmospherePanel() {
  const season = useAtmosphereStore((s) => s.season);
  const weather = useAtmosphereStore((s) => s.weather);
  const christmasDecor = useAtmosphereStore((s) => s.christmasDecor);
  const isPanelOpen = useAtmosphereStore((s) => s.isPanelOpen);
  const setSeason = useAtmosphereStore((s) => s.setSeason);
  const setWeather = useAtmosphereStore((s) => s.setWeather);
  const toggleChristmasDecor = useAtmosphereStore((s) => s.toggleChristmasDecor);
  const setPanelOpen = useAtmosphereStore((s) => s.setPanelOpen);

  const selectedObjectId = useTownStore((s) => s.selectedObjectId);
  const selectedCitizenId = useCitizenStore((s) => s.selectedCitizenId);

  // 건물 또는 시민 상세 팝업과 우측 상단 위치가 겹치지 않도록 자동 양보
  if (selectedObjectId || selectedCitizenId) {
    return null;
  }

  const currentSeason = SEASONS.find((s) => s.id === season) ?? SEASONS[3];
  const currentWeather = WEATHERS.find((w) => w.id === weather) ?? WEATHERS[4];

  return (
    <aside className={styles.wrapper} aria-label="날씨 및 계절 설정">
      <button
        type="button"
        className={styles.togglePill}
        onClick={() => setPanelOpen(!isPanelOpen)}
        aria-expanded={isPanelOpen}
      >
        <span>
          {currentSeason.icon} {currentSeason.label}
        </span>
        <span>·</span>
        <span>
          {currentWeather.icon} {currentWeather.label}
        </span>
        {christmasDecor && <span>· 🎄</span>}
        <span>{isPanelOpen ? '▲' : '▼'}</span>
      </button>

      {isPanelOpen && (
        <div className={styles.panel}>
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>날씨 · 계절 테마</h2>
            <button
              type="button"
              className={styles.closeBtn}
              aria-label="날씨 패널 닫기"
              onClick={() => setPanelOpen(false)}
            >
              ✕
            </button>
          </div>

          <div className={styles.section}>
            <span className={styles.sectionLabel}>계절 선택</span>
            <div className={styles.grid4}>
              {SEASONS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`${styles.chipBtn} ${
                    season === s.id ? styles.chipActive : ''
                  }`}
                  onClick={() => setSeason(s.id)}
                >
                  {s.icon} {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.section}>
            <span className={styles.sectionLabel}>날씨 효과 (8종)</span>
            <div className={styles.grid2}>
              {WEATHERS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`${styles.chipBtn} ${
                    weather === w.id ? styles.chipActive : ''
                  }`}
                  onClick={() => setWeather(w.id)}
                >
                  {w.icon} {w.label}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.christmasRow}>
            <div className={styles.christmasText}>
              <span className={styles.christmasTitle}>🎄 크리스마스 장식</span>
              <span className={styles.christmasSub}>지붕 눈 & 반짝 전구</span>
            </div>
            <button
              type="button"
              className={`${styles.switchBtn} ${
                christmasDecor ? styles.switchOn : ''
              }`}
              onClick={toggleChristmasDecor}
            >
              {christmasDecor ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
