// Words for rewards, shared by the card page, the counter and the stamping function. Type-only
// imports, so the card page can use it without the rules schema (CLAUDE.md §8 size budget).
import type { Reward } from './program.ts';

const inr = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100);

/** "Free Cold Coffee", "20% off", "₹100 off", "Buy one get one: Latte". */
export function rewardTitle(reward: Reward): string {
  switch (reward.kind) {
    case 'free_item':
      return `Free ${reward.name}`;
    case 'percent_off':
      return `${String(reward.percent)}% off`;
    case 'flat_off':
      return `${inr(reward.amountPaise)} off`;
    case 'bogo':
      return `Buy one get one: ${reward.name}`;
  }
}
