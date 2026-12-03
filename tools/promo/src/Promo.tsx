import type { ComponentType } from 'react';
import { AbsoluteFill, Html5Audio, Sequence, staticFile } from 'remotion';
import { Captions, Stage } from './lib/ui.tsx';
import { BillingScene, DashboardScene, HookScene, StaffScene } from './scenes/counter.tsx';
import {
  EndScene,
  PivotScene,
  RedeemScene,
  SecureScene,
  StampScene,
  TapScene,
} from './scenes/imprint.tsx';
import {
  CustomersScene,
  DiscountScene,
  DrawerScene,
  EverywhereScene,
  InventoryScene,
  ProfitScene,
  ReportsScene,
} from './scenes/more.tsx';
import type { SegmentId } from './script.ts';
import { SEGMENTS, type Segment } from './timeline.ts';

const SCENES: Record<
  SegmentId,
  { scene: ComponentType<{ seg: Segment }>; dark?: boolean; captions?: boolean }
> = {
  hook: { scene: HookScene },
  billing: { scene: BillingScene },
  discounts: { scene: DiscountScene },
  staff: { scene: StaffScene },
  drawer: { scene: DrawerScene },
  dashboard: { scene: DashboardScene },
  reports: { scene: ReportsScene },
  inventory: { scene: InventoryScene },
  profit: { scene: ProfitScene },
  customers: { scene: CustomersScene },
  everywhere: { scene: EverywhereScene },
  pivot: { scene: PivotScene, captions: false }, // the headline is the line
  tap: { scene: TapScene },
  stamp: { scene: StampScene },
  secure: { scene: SecureScene },
  redeem: { scene: RedeemScene },
  end: { scene: EndScene, captions: false },
};

export function Promo() {
  return (
    <AbsoluteFill>
      {SEGMENTS.map((seg) => {
        const { scene: Scene, dark = false, captions = true } = SCENES[seg.id];
        return (
          <Sequence key={seg.id} from={seg.from} durationInFrames={seg.duration} name={seg.id}>
            <Stage dark={dark}>
              <Scene seg={seg} />
              {captions ? <Captions words={seg.words} dark={dark} /> : null}
            </Stage>
            {seg.audio ? <Html5Audio src={staticFile(seg.audio)} /> : null}
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
