import { useEffect, useRef, useState } from 'react';
import { getBuildingDefinition } from '../data/registry';
import {
  getMapWorldBounds,
  tileToWorldCenter,
  tileToWorldNorth,
} from '../engine/IsometricMath';
import { playClickSound } from '../game/sound';
import { getUnlockedBounds } from '../game/worldGen';
import { useSocialStore } from '../store/useSocialStore';
import { useTownStore } from '../store/useTownStore';
import type { TileId, TownMapData } from '../types/world';
import styles from './Minimap.module.css';

const CSS_W = 206;
const CSS_H = 112;
const DPR = 2;
const PAD_X = 8;
const PAD_Y = 7;

const TILE_COLORS: Record<TileId, string> = {
  grass: '#8bc669',
  hill: '#a6d67a',
  water: '#5cb4d9',
  road: '#dfd1b6',
  road_cobble: '#cbc8be',
  road_brick: '#d6937e',
  road_garden: '#90c27d',
  road_royal: '#f0dfad',
  bridge: '#c78a52',
};

/**
 * 우측 하단 인터랙티브 미니맵
 * - 100×100 전체 지형(잔디·언덕·강/호수·도로·다리·해금 경계·건물)을 오프스크린에 캐싱
 * - 실시간 카메라 뷰포트 사각형을 덧그리며, 클릭/드래그 시 메인 카메라를 즉시 이동
 */
export function Minimap() {
  const town = useTownStore((s) => s.town);
  const mapStructureVersion = useTownStore((s) => s.mapStructureVersion);
  const viewportWorldBounds = useTownStore((s) => s.viewportWorldBounds);
  const requestCameraFocusWorld = useTownStore((s) => s.requestCameraFocusWorld);
  const visitingSession = useSocialStore((s) => s.visitingSession);

  const [isOpen, setIsOpen] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const terrainCacheRef = useRef<HTMLCanvasElement | null>(null);
  const isDraggingRef = useRef(false);

  const map = visitingSession?.town.map ?? town?.map ?? null;

  // 1) 맵 구조(지형·건물·확장 단계)가 변경될 때만 정적 미니맵 배경을 1회 베이크
  useEffect(() => {
    if (!map || !isOpen) return;

    const cache =
      terrainCacheRef.current ?? document.createElement('canvas');
    cache.width = CSS_W * DPR;
    cache.height = CSS_H * DPR;
    terrainCacheRef.current = cache;

    const ctx = cache.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(DPR, DPR);
    ctx.clearRect(0, 0, CSS_W, CSS_H);

    const bounds = getMapWorldBounds(map.width, map.height);
    const drawW = CSS_W - PAD_X * 2;
    const drawH = CSS_H - PAD_Y * 2;

    const toMiniX = (wx: number) =>
      PAD_X + ((wx - bounds.minX) / bounds.width) * drawW;
    const toMiniY = (wy: number) =>
      PAD_Y + ((wy - bounds.minY) / bounds.height) * drawH;

    // 100×100 타일 점 플로팅 (10,000개 점 < 2ms)
    for (let y = 0; y < map.height; y += 1) {
      for (let x = 0; x < map.width; x += 1) {
        const tile = map.tiles[y][x];
        const pt = tileToWorldCenter(x, y);
        ctx.fillStyle = TILE_COLORS[tile];
        ctx.fillRect(toMiniX(pt.x) - 1.1, toMiniY(pt.y) - 0.8, 2.3, 1.7);
      }
    }

    // 잠긴 외곽 구역 파스텔 안개 + 해금 경계 테두리
    const u = getUnlockedBounds(map.width, map.height, map.expansionStage);
    const drawDiamondPath = (x0: number, y0: number, x1: number, y1: number) => {
      const pN = tileToWorldNorth(x0, y0);
      const pE = tileToWorldNorth(x1, y0);
      const pS = tileToWorldNorth(x1, y1);
      const pW = tileToWorldNorth(x0, y1);
      ctx.beginPath();
      ctx.moveTo(toMiniX(pN.x), toMiniY(pN.y));
      ctx.lineTo(toMiniX(pE.x), toMiniY(pE.y));
      ctx.lineTo(toMiniX(pS.x), toMiniY(pS.y));
      ctx.lineTo(toMiniX(pW.x), toMiniY(pW.y));
      ctx.closePath();
    };

    const fullyUnlocked =
      u.minX === 0 &&
      u.minY === 0 &&
      u.maxX === map.width - 1 &&
      u.maxY === map.height - 1;

    if (!fullyUnlocked) {
      // 전체 마름모에서 해금 구역만 비워 두고(evenodd) 부드러운 안개 씌우기
      const pN0 = tileToWorldNorth(0, 0);
      const pE0 = tileToWorldNorth(map.width, 0);
      const pS0 = tileToWorldNorth(map.width, map.height);
      const pW0 = tileToWorldNorth(0, map.height);

      const pN1 = tileToWorldNorth(u.minX, u.minY);
      const pE1 = tileToWorldNorth(u.maxX + 1, u.minY);
      const pS1 = tileToWorldNorth(u.maxX + 1, u.maxY + 1);
      const pW1 = tileToWorldNorth(u.minX, u.maxY + 1);

      ctx.beginPath();
      ctx.moveTo(toMiniX(pN0.x), toMiniY(pN0.y));
      ctx.lineTo(toMiniX(pE0.x), toMiniY(pE0.y));
      ctx.lineTo(toMiniX(pS0.x), toMiniY(pS0.y));
      ctx.lineTo(toMiniX(pW0.x), toMiniY(pW0.y));
      ctx.closePath();

      ctx.moveTo(toMiniX(pN1.x), toMiniY(pN1.y));
      ctx.lineTo(toMiniX(pE1.x), toMiniY(pE1.y));
      ctx.lineTo(toMiniX(pS1.x), toMiniY(pS1.y));
      ctx.lineTo(toMiniX(pW1.x), toMiniY(pW1.y));
      ctx.closePath();

      ctx.fillStyle = 'rgba(235, 244, 249, 0.56)';
      ctx.fill('evenodd');

      drawDiamondPath(u.minX, u.minY, u.maxX + 1, u.maxY + 1);
      ctx.strokeStyle = '#e5a93b';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // 배치된 건물/자연물 마커
    for (const obj of map.objects) {
      const def = getBuildingDefinition(obj.definitionId);
      if (!def) continue;
      const cx = obj.x + (def.size.width - 1) / 2;
      const cy = obj.y + (def.size.height - 1) / 2;
      const pt = tileToWorldCenter(cx, cy);
      ctx.fillStyle =
        def.category === 'residential'
          ? '#d96b4d'
          : def.category === 'commercial'
            ? '#f0b12b'
            : '#3f7d3a';
      const dotSize = def.size.width >= 2 ? 3.4 : 2.3;
      ctx.fillRect(
        toMiniX(pt.x) - dotSize / 2,
        toMiniY(pt.y) - dotSize / 2,
        dotSize,
        dotSize,
      );
    }

    ctx.restore();
  }, [map, mapStructureVersion, isOpen]);

  // 2) 카메라 뷰포트 사각형만 초경량 실시간 합성
  useEffect(() => {
    if (!map || !isOpen) return;
    const canvas = canvasRef.current;
    const cache = terrainCacheRef.current;
    if (!canvas || !cache) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(cache, 0, 0);

    if (!viewportWorldBounds) return;

    const bounds = getMapWorldBounds(map.width, map.height);
    const drawW = CSS_W - PAD_X * 2;
    const drawH = CSS_H - PAD_Y * 2;

    const toMiniX = (wx: number) =>
      PAD_X + ((wx - bounds.minX) / bounds.width) * drawW;
    const toMiniY = (wy: number) =>
      PAD_Y + ((wy - bounds.minY) / bounds.height) * drawH;

    const rx = toMiniX(viewportWorldBounds.minX);
    const ry = toMiniY(viewportWorldBounds.minY);
    const rw = Math.max(8, toMiniX(viewportWorldBounds.maxX) - rx);
    const rh = Math.max(6, toMiniY(viewportWorldBounds.maxY) - ry);

    ctx.save();
    ctx.scale(DPR, DPR);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.strokeStyle = '#d95d52';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  }, [map, mapStructureVersion, viewportWorldBounds, isOpen]);

  if (!map) {
    return null;
  }

  const navigateFromPointer = (clientX: number, clientY: number, currentMap: TownMapData) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * CSS_W;
    const relY = ((clientY - rect.top) / rect.height) * CSS_H;

    const drawW = CSS_W - PAD_X * 2;
    const drawH = CSS_H - PAD_Y * 2;
    const normX = Math.max(0, Math.min(1, (relX - PAD_X) / drawW));
    const normY = Math.max(0, Math.min(1, (relY - PAD_Y) / drawH));

    const bounds = getMapWorldBounds(currentMap.width, currentMap.height);
    const worldX = bounds.minX + normX * bounds.width;
    const worldY = bounds.minY + normY * bounds.height;
    requestCameraFocusWorld(worldX, worldY);
  };

  const unlocked = getUnlockedBounds(map.width, map.height, map.expansionStage);

  return (
    <aside className={styles.minimapCard} aria-label="100×100 월드 미니맵">
      <button
        type="button"
        className={styles.headerBtn}
        onClick={() => {
          playClickSound();
          setIsOpen((prev) => !prev);
        }}
        aria-expanded={isOpen}
      >
        <span className={styles.headerLeft}>
          <span aria-hidden="true">🗺️</span>
          <span className={styles.title}>월드 미니맵</span>
          <span className={styles.sizePill}>
            {unlocked.size}×{unlocked.size}
          </span>
        </span>
        <span className={styles.toggleText}>{isOpen ? '접기 ▼' : '펼치기 ▲'}</span>
      </button>

      {isOpen && (
        <div className={styles.canvasWrap}>
          <canvas
            ref={canvasRef}
            width={CSS_W * DPR}
            height={CSS_H * DPR}
            className={styles.canvas}
            title="클릭하거나 드래그해 카메라를 이동하세요"
            onPointerDown={(e) => {
              isDraggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              navigateFromPointer(e.clientX, e.clientY, map);
            }}
            onPointerMove={(e) => {
              if (!isDraggingRef.current) return;
              navigateFromPointer(e.clientX, e.clientY, map);
            }}
            onPointerUp={(e) => {
              isDraggingRef.current = false;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }}
            onPointerCancel={() => {
              isDraggingRef.current = false;
            }}
          />
          <div className={styles.legend}>
            <span className={styles.legendGroup}>
              <span className={styles.legendItem}>
                <span className={styles.swatch} style={{ background: '#d96b4d' }} />
                주택
              </span>
              <span className={styles.legendItem}>
                <span className={styles.swatch} style={{ background: '#f0b12b' }} />
                상점
              </span>
              <span className={styles.legendItem}>
                <span className={styles.swatch} style={{ background: '#5cb4d9' }} />
                강·호수
              </span>
            </span>
            <span>클릭/드래그 이동</span>
          </div>
        </div>
      )}
    </aside>
  );
}
