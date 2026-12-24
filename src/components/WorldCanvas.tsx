import { useEffect, useRef } from 'react';
import { TownApp } from '../engine/TownApp';

/**
 * PixiJS 월드 렌더러를 호스팅하는 전체 화면 캔버스 컴포넌트
 * React는 DOM 컨테이너 마운트/언마운트 생명주기만 담당하며,
 * 렌더링 및 입력 처리는 전적으로 TownApp(PixiJS 엔진)에 위임합니다.
 */
export function WorldCanvas() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) {
      return;
    }

    const townApp = new TownApp(host);
    void townApp.mount();

    return () => {
      townApp.destroy();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-label="리치타운 2.5D 아이소메트릭 월드 맵"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 'var(--z-world)',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }}
    />
  );
}
