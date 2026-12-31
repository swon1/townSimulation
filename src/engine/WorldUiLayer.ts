import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { getBuildingDefinition } from '../data/registry';
import {
  getBuildingLevelStats,
  getCollectableGold,
  isCoinBubbleReady,
} from '../game/economy';
import type {
  FloatingTextEvent,
  PlacedObject,
  TownMapData,
  ViewportWorldBounds,
  WorldPoint,
} from '../types/world';
import { getFootprintMetrics } from './IsometricMath';

/**
 * PixiJS 월드 UI 레이어 (WorldUiLayer)
 *
 * 1) 수금 준비가 완료된 건물 상단에 동글동글한 파스텔 코인 말풍선 표시 (부유 + 숨쉬기 연출)
 * 2) 수금/건설/업그레이드 시 골드(+G)와 경험치(+XP)가 시간차로 겹치지 않게 떠오르는 플로팅 텍스트 연출
 */

interface BubbleRecord {
  instanceId: string;
  kind: 'coin' | 'help';
  container: Container;
  amountText: Text;
  baseX: number;
  baseY: number;
  phase: number;
  lastAmount: number;
}

interface ActiveFloatingText {
  textObj: Text;
  startY: number;
  delayRemaining: number;
  elapsed: number;
  duration: number;
}

const BUBBLE_HIT_RADIUS_X = 36;
const BUBBLE_HIT_RADIUS_Y = 26;

export class WorldUiLayer {
  readonly container: Container;

  private readonly bubbleLayer: Container;
  private readonly floatingLayer: Container;
  private readonly bubbles = new Map<string, BubbleRecord>();
  private readonly activeFloats: ActiveFloatingText[] = [];
  private lastViewport: ViewportWorldBounds | null = null;
  private animTime = 0;

  constructor() {
    this.container = new Container();
    this.container.label = 'WorldUiLayer';

    this.bubbleLayer = new Container();
    this.bubbleLayer.label = 'CoinBubbleLayer';

    this.floatingLayer = new Container();
    this.floatingLayer.label = 'FloatingTextLayer';

    this.container.addChild(this.bubbleLayer, this.floatingLayer);
  }

  /** 맵 내 모든 건물의 금고 상태를 확인해 코인 말풍선을 생성·갱신·제거합니다. */
  syncCoinBubbles(map: TownMapData): void {
    const validIds = new Set<string>();

    for (const obj of map.objects) {
      const def = getBuildingDefinition(obj.definitionId);
      if (!def || def.baseGoldPerHour <= 0) continue;

      const stats = getBuildingLevelStats(def, obj.level);
      if (!isCoinBubbleReady(obj.storedGold, stats.vaultCapacity)) {
        continue;
      }

      const amount = getCollectableGold(obj);
      if (amount <= 0) continue;

      validIds.add(obj.instanceId);
      const pos = this.computeBubbleAnchor(obj, def.size, def.placeholder.heightPx);
      const existing = this.bubbles.get(obj.instanceId);

      if (existing && existing.kind === 'coin') {
        existing.baseX = pos.x;
        existing.baseY = pos.y;
        existing.container.x = pos.x;
        if (existing.lastAmount !== amount) {
          existing.lastAmount = amount;
          existing.amountText.text = `${amount.toLocaleString()}G`;
        }
      } else {
        if (existing) {
          existing.container.destroy({ children: true });
          this.bubbles.delete(obj.instanceId);
        }
        const record = this.createBubbleRecord(obj.instanceId, pos.x, pos.y, amount);
        this.bubbles.set(obj.instanceId, record);
        this.bubbleLayer.addChild(record.container);
      }
    }

    for (const [id, record] of this.bubbles.entries()) {
      if (!validIds.has(id)) {
        record.container.destroy({ children: true });
        this.bubbles.delete(id);
      }
    }

    if (this.lastViewport) {
      this.applyViewportCulling(this.lastViewport);
    }
  }

  /**
   * Phase 5-B 읽기 전용 방문 모드 전용:
   * 이웃 마을의 주택/상점 위에 귀여운 파스텔 핑크 '💗 돕기' 말풍선을 표시합니다.
   */
  syncHelpBubbles(
    map: TownMapData,
    helpedBuildingIds: ReadonlySet<string>,
    remainingHelps: number,
  ): void {
    const validIds = new Set<string>();

    if (remainingHelps > 0) {
      for (const obj of map.objects) {
        if (helpedBuildingIds.has(obj.instanceId)) continue;
        const def = getBuildingDefinition(obj.definitionId);
        if (!def || def.category === 'nature') continue;

        validIds.add(obj.instanceId);
        const pos = this.computeBubbleAnchor(obj, def.size, def.placeholder.heightPx);
        const existing = this.bubbles.get(obj.instanceId);

        if (existing && existing.kind === 'help') {
          existing.baseX = pos.x;
          existing.baseY = pos.y;
          existing.container.x = pos.x;
        } else {
          if (existing) {
            existing.container.destroy({ children: true });
            this.bubbles.delete(obj.instanceId);
          }
          const record = this.createHelpBubbleRecord(obj.instanceId, pos.x, pos.y);
          this.bubbles.set(obj.instanceId, record);
          this.bubbleLayer.addChild(record.container);
        }
      }
    }

    for (const [id, record] of this.bubbles.entries()) {
      if (!validIds.has(id)) {
        record.container.destroy({ children: true });
        this.bubbles.delete(id);
      }
    }

    if (this.lastViewport) {
      this.applyViewportCulling(this.lastViewport);
    }
  }

  /** 뷰포트 밖 코인 말풍선을 숨겨 드로우콜을 절약합니다. */
  applyViewportCulling(bounds: ViewportWorldBounds): void {
    this.lastViewport = bounds;
    const pad = 120;
    const minX = bounds.minX - pad;
    const maxX = bounds.maxX + pad;
    const minY = bounds.minY - pad;
    const maxY = bounds.maxY + pad;

    for (const record of this.bubbles.values()) {
      record.container.visible =
        record.baseX >= minX &&
        record.baseX <= maxX &&
        record.baseY >= minY &&
        record.baseY <= maxY;
    }
  }

  /** 지정한 월드 좌표가 코인 말풍선 영역을 클릭했는지 검사합니다. */
  hitTestBubble(worldPoint: WorldPoint): string | null {
    let hitId: string | null = null;
    let bestY = -Infinity;

    for (const record of this.bubbles.values()) {
      const cx = record.container.x;
      const cy = record.container.y - 14;
      const dx = Math.abs(worldPoint.x - cx);
      const dy = Math.abs(worldPoint.y - cy);
      if (dx <= BUBBLE_HIT_RADIUS_X && dy <= BUBBLE_HIT_RADIUS_Y && cy > bestY) {
        bestY = cy;
        hitId = record.instanceId;
      }
    }

    return hitId;
  }

  /** 월드 공간에서 시간차로 떠올랐다 사라지는 플로팅 텍스트를 생성합니다. */
  spawnFloatingText(event: FloatingTextEvent): void {
    const palette = this.getTonePalette(event.tone);

    const style = new TextStyle({
      fontFamily: '"Jua", "Gowun Dodum", "Pretendard", "Malgun Gothic", sans-serif',
      fontSize: event.tone === 'levelup' ? 23 : event.tone === 'xp' ? 17 : 19,
      fontWeight: '700',
      fill: palette.fill,
      stroke: {
        color: palette.stroke,
        width: 4,
        join: 'round',
      },
      dropShadow: {
        alpha: 0.28,
        angle: Math.PI / 2,
        blur: 3,
        color: 0x2d1f12,
        distance: 2,
      },
    });

    const textObj = new Text({
      text: event.text,
      style,
      resolution: 2,
    });
    textObj.anchor.set(0.5, 0.5);
    textObj.x = event.worldX;
    textObj.y = event.worldY;

    const delayRemaining = Math.max(0, event.delaySec ?? 0);
    if (delayRemaining > 0) {
      textObj.visible = false;
    }

    this.floatingLayer.addChild(textObj);
    this.activeFloats.push({
      textObj,
      startY: event.worldY,
      delayRemaining,
      elapsed: 0,
      duration: event.tone === 'levelup' ? 1.55 : 1.25,
    });
  }

  /** 매 프레임 말풍선 부유·숨쉬기와 플로팅 텍스트 상승·페이드를 갱신합니다. */
  tick(deltaSeconds: number): void {
    const dt = Math.min(deltaSeconds, 0.1);
    this.animTime += dt;

    // 1) 코인 말풍선 부드러운 상하 부유 + 은은한 스케일 숨쉬기
    for (const record of this.bubbles.values()) {
      const wave = Math.sin(this.animTime * 3.1 + record.phase);
      record.container.y = record.baseY + wave * 4.2;
      const breathe = 1 + Math.sin(this.animTime * 3.1 + record.phase + 0.6) * 0.032;
      record.container.scale.set(breathe);
    }

    // 2) 플로팅 텍스트 시간차 등장 + 상승 + 페이드아웃
    for (let i = this.activeFloats.length - 1; i >= 0; i -= 1) {
      const item = this.activeFloats[i];
      if (item.delayRemaining > 0) {
        item.delayRemaining -= dt;
        if (item.delayRemaining <= 0) {
          item.textObj.visible = true;
        }
        continue;
      }

      item.elapsed += dt;
      const progress = Math.min(1, item.elapsed / item.duration);

      const eased = 1 - Math.pow(1 - progress, 3);
      item.textObj.y = item.startY - eased * 62;

      const popScale =
        progress < 0.16
          ? 0.78 + (progress / 0.16) * 0.3
          : 1.08 - progress * 0.1;
      item.textObj.scale.set(popScale);
      item.textObj.alpha =
        progress < 0.62 ? 1 : Math.max(0, 1 - (progress - 0.62) / 0.38);

      if (progress >= 1) {
        item.textObj.destroy();
        this.activeFloats.splice(i, 1);
      }
    }
  }

  private computeBubbleAnchor(
    obj: PlacedObject,
    size: { width: number; height: number },
    heightPx: number,
  ): WorldPoint {
    const metrics = getFootprintMetrics(obj.x, obj.y, size);
    const lift =
      size.width >= 2 ? Math.max(150, heightPx + 18) : Math.max(108, heightPx + 14);
    return {
      x: metrics.anchorX,
      y: metrics.anchorY - lift,
    };
  }

  private createBubbleRecord(
    instanceId: string,
    x: number,
    y: number,
    amount: number,
  ): BubbleRecord {
    const container = new Container();
    container.x = x;
    container.y = y;

    const pillW = 68;
    const pillH = 31;

    const bg = new Graphics();
    // 은은한 하단 그림자
    bg.roundRect(-pillW / 2, -pillH + 2.5, pillW, pillH, 15.5);
    bg.fill({ color: 0x5c4429, alpha: 0.16 });

    // 말풍선 꼬리
    bg.poly([-6, -3, 6, -3, 0, 5.5]);
    bg.fill({ color: 0xfffaf0 });
    bg.stroke({ color: 0xe3b35c, width: 2 });

    // 둥근 말풍선 본체
    bg.roundRect(-pillW / 2, -pillH, pillW, pillH, 15.5);
    bg.fill({ color: 0xfffaf0 });
    bg.stroke({ color: 0xe3b35c, width: 2 });

    // 왼쪽 황금 코인 아이콘 + 반짝임 하이라이트
    const coinX = -pillW / 2 + 15;
    const coinY = -pillH / 2;
    bg.circle(coinX, coinY, 8.2);
    bg.fill({ color: 0xf6c343 });
    bg.stroke({ color: 0xc98a1c, width: 1.6 });

    bg.circle(coinX - 2.3, coinY - 2.3, 2.3);
    bg.fill({ color: 0xfff7c2, alpha: 0.9 });

    const amountText = new Text({
      text: `${amount.toLocaleString()}G`,
      style: new TextStyle({
        fontFamily: '"Jua", "Gowun Dodum", "Pretendard", "Malgun Gothic", sans-serif',
        fontSize: 13,
        fontWeight: '700',
        fill: 0x6b4316,
      }),
      resolution: 2,
    });
    amountText.anchor.set(0.5, 0.5);
    amountText.x = 10;
    amountText.y = -pillH / 2 + 0.5;

    container.addChild(bg, amountText);

    let hash = 0;
    for (let i = 0; i < instanceId.length; i += 1) {
      hash = (hash * 31 + instanceId.charCodeAt(i)) % 628;
    }

    return {
      instanceId,
      kind: 'coin',
      container,
      amountText,
      baseX: x,
      baseY: y,
      phase: hash / 100,
      lastAmount: amount,
    };
  }

  /** 방문 모드 일손 돕기 파스텔 핑크 하트 말풍선 생성 */
  private createHelpBubbleRecord(
    instanceId: string,
    x: number,
    y: number,
  ): BubbleRecord {
    const container = new Container();
    container.x = x;
    container.y = y;

    const pillW = 68;
    const pillH = 31;

    const bg = new Graphics();
    bg.roundRect(-pillW / 2, -pillH + 2.5, pillW, pillH, 15.5);
    bg.fill({ color: 0x7c3b52, alpha: 0.16 });

    bg.poly([-6, -3, 6, -3, 0, 5.5]);
    bg.fill({ color: 0xfff5f8 });
    bg.stroke({ color: 0xe68aa6, width: 2 });

    bg.roundRect(-pillW / 2, -pillH, pillW, pillH, 15.5);
    bg.fill({ color: 0xfff5f8 });
    bg.stroke({ color: 0xe68aa6, width: 2 });

    const amountText = new Text({
      text: '💗 돕기',
      style: new TextStyle({
        fontFamily: '"Jua", "Gowun Dodum", "Pretendard", "Malgun Gothic", sans-serif',
        fontSize: 12.5,
        fontWeight: '700',
        fill: 0xb83862,
      }),
      resolution: 2,
    });
    amountText.anchor.set(0.5, 0.5);
    amountText.x = 0;
    amountText.y = -pillH / 2 + 0.5;

    container.addChild(bg, amountText);

    let hash = 0;
    for (let i = 0; i < instanceId.length; i += 1) {
      hash = (hash * 31 + instanceId.charCodeAt(i)) % 628;
    }

    return {
      instanceId,
      kind: 'help',
      container,
      amountText,
      baseX: x,
      baseY: y,
      phase: hash / 100,
      lastAmount: 0,
    };
  }

  private getTonePalette(tone: FloatingTextEvent['tone']): {
    fill: number;
    stroke: number;
  } {
    switch (tone) {
      case 'gold':
        return { fill: 0xffe07d, stroke: 0x6b4316 };
      case 'xp':
        return { fill: 0x8ef2ff, stroke: 0x165568 };
      case 'cost':
        return { fill: 0xffb3a7, stroke: 0x7c2d23 };
      case 'levelup':
        return { fill: 0xfff1a8, stroke: 0x8f5512 };
    }
  }

  destroy(): void {
    this.bubbles.clear();
    this.activeFloats.length = 0;
    this.container.destroy({ children: true });
  }
}
