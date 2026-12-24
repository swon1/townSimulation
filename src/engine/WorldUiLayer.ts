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
  WorldPoint,
} from '../types/world';
import { getFootprintMetrics } from './IsometricMath';

/**
 * PixiJS 월드 UI 레이어 (WorldUiLayer)
 *
 * 1) 수금 준비가 완료된 건물 상단에 동글동글한 파스텔 코인 말풍선을 표시합니다.
 * 2) 수금/건설/업그레이드 시 위로 부드럽게 떠올랐다가 사라지는 플로팅 텍스트를 연출합니다.
 */

interface BubbleRecord {
  instanceId: string;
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
  elapsed: number;
  duration: number;
}

const BUBBLE_HIT_RADIUS_X = 34;
const BUBBLE_HIT_RADIUS_Y = 24;

export class WorldUiLayer {
  readonly container: Container;

  private readonly bubbleLayer: Container;
  private readonly floatingLayer: Container;
  private readonly bubbles = new Map<string, BubbleRecord>();
  private readonly activeFloats: ActiveFloatingText[] = [];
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

      if (existing) {
        existing.baseX = pos.x;
        existing.baseY = pos.y;
        existing.container.x = pos.x;
        if (existing.lastAmount !== amount) {
          existing.lastAmount = amount;
          existing.amountText.text = `${amount.toLocaleString()}G`;
        }
      } else {
        const record = this.createBubbleRecord(obj.instanceId, pos.x, pos.y, amount);
        this.bubbles.set(obj.instanceId, record);
        this.bubbleLayer.addChild(record.container);
      }
    }

    // 수금 완료되거나 철거된 건물의 말풍선 제거
    for (const [id, record] of this.bubbles.entries()) {
      if (!validIds.has(id)) {
        record.container.destroy({ children: true });
        this.bubbles.delete(id);
      }
    }
  }

  /** 지정한 월드 좌표가 코인 말풍선 영역을 클릭했는지 검사합니다. */
  hitTestBubble(worldPoint: WorldPoint): string | null {
    // 화면 아래쪽(앞쪽) 말풍선 우선 검사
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

  /** 월드 공간에서 떠올랐다 사라지는 플로팅 텍스트를 생성합니다. */
  spawnFloatingText(event: FloatingTextEvent): void {
    const palette = this.getTonePalette(event.tone);

    const style = new TextStyle({
      fontFamily: '"Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
      fontSize: event.tone === 'levelup' ? 22 : 18,
      fontWeight: '800',
      fill: palette.fill,
      stroke: {
        color: palette.stroke,
        width: 4,
        join: 'round',
      },
      dropShadow: {
        alpha: 0.25,
        angle: Math.PI / 2,
        blur: 3,
        color: 0x3b2814,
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

    this.floatingLayer.addChild(textObj);
    this.activeFloats.push({
      textObj,
      startY: event.worldY,
      elapsed: 0,
      duration: event.tone === 'levelup' ? 1.5 : 1.15,
    });
  }

  /** 매 프레임 말풍선 부유 애니메이션과 플로팅 텍스트 상승·페이드를 갱신합니다. */
  tick(deltaSeconds: number): void {
    const dt = Math.min(deltaSeconds, 0.1);
    this.animTime += dt;

    // 1) 코인 말풍선 부드러운 상하 부유
    for (const record of this.bubbles.values()) {
      const bob = Math.sin(this.animTime * 3.2 + record.phase) * 3.8;
      record.container.y = record.baseY + bob;
    }

    // 2) 플로팅 텍스트 상승 + 부드러운 소멸
    for (let i = this.activeFloats.length - 1; i >= 0; i -= 1) {
      const item = this.activeFloats[i];
      item.elapsed += dt;
      const progress = Math.min(1, item.elapsed / item.duration);

      // Ease-out cubic 상승
      const eased = 1 - Math.pow(1 - progress, 3);
      item.textObj.y = item.startY - eased * 58;

      // 시작 팝 효과 + 후반 40% 부드러운 페이드아웃
      const popScale = progress < 0.15 ? 0.85 + (progress / 0.15) * 0.2 : 1.05 - progress * 0.08;
      item.textObj.scale.set(popScale);
      item.textObj.alpha = progress < 0.6 ? 1 : Math.max(0, 1 - (progress - 0.6) / 0.4);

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
    const lift = size.width >= 2 ? Math.max(150, heightPx + 18) : Math.max(108, heightPx + 14);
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

    const pillW = 64;
    const pillH = 30;

    // 동글동글한 파스텔 크림 말풍선 배경 + 꼬리
    const bg = new Graphics();
    // 은은한 하단 그림자
    bg.roundRect(-pillW / 2, -pillH + 2, pillW, pillH, 15);
    bg.fill({ color: 0x5c4429, alpha: 0.16 });

    // 말풍선 꼬리
    bg.poly([-6, -3, 6, -3, 0, 5]);
    bg.fill({ color: 0xfffaf0 });
    bg.stroke({ color: 0xe3b35c, width: 2 });

    // 둥근 말풍선 본체
    bg.roundRect(-pillW / 2, -pillH, pillW, pillH, 15);
    bg.fill({ color: 0xfffaf0 });
    bg.stroke({ color: 0xe3b35c, width: 2 });

    // 왼쪽 황금 코인 아이콘
    const coinX = -pillW / 2 + 14;
    const coinY = -pillH / 2;
    bg.circle(coinX, coinY, 8);
    bg.fill({ color: 0xf6c343 });
    bg.stroke({ color: 0xc98a1c, width: 1.6 });

    bg.circle(coinX - 2, coinY - 2, 2.2);
    bg.fill({ color: 0xfff3b0, alpha: 0.85 });

    // 금액 텍스트
    const amountText = new Text({
      text: `${amount.toLocaleString()}G`,
      style: new TextStyle({
        fontFamily: '"Pretendard", "Malgun Gothic", sans-serif',
        fontSize: 12,
        fontWeight: '800',
        fill: 0x6b4316,
      }),
      resolution: 2,
    });
    amountText.anchor.set(0.5, 0.5);
    amountText.x = 9;
    amountText.y = -pillH / 2;

    container.addChild(bg, amountText);

    // 건물마다 살짝 다른 위상으로 자연스럽게 흔들림
    let hash = 0;
    for (let i = 0; i < instanceId.length; i += 1) {
      hash = (hash * 31 + instanceId.charCodeAt(i)) % 628;
    }

    return {
      instanceId,
      container,
      amountText,
      baseX: x,
      baseY: y,
      phase: hash / 100,
      lastAmount: amount,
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
        return { fill: 0x9df0b0, stroke: 0x225a37 };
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
