import { describe, expect, it } from 'vitest';
import { computeBill, DEFAULT_TAX, discountAmount, discountNeedsApproval } from './bill.ts';
import { cartReducer, cartTotals, EMPTY_CART, type Cart } from './cart.ts';

const coffee = {
  itemId: 'cc',
  name: 'Cold Coffee',
  modifiers: [],
  unitPaise: 14_900,
  taxRateBp: 500,
};
const puff = { itemId: 'vp', name: 'Veg Puff', modifiers: [], unitPaise: 3_900, taxRateBp: 1_800 };

function cart(...actions: Parameters<typeof cartReducer>[1][]): Cart {
  return actions.reduce(cartReducer, EMPTY_CART);
}

describe('discountAmount', () => {
  it('works out a percentage, and never gives more than the amount', () => {
    expect(discountAmount({ kind: 'percent', bp: 1_000 }, 14_900)).toBe(1_490);
    expect(discountAmount({ kind: 'amount', paise: 20_000 }, 14_900)).toBe(14_900);
    expect(() => discountAmount({ kind: 'amount', paise: -1 }, 100)).toThrow(RangeError);
  });
});

describe('bill discount', () => {
  it('comes off before GST, shared across rates by what each line comes to', () => {
    // ₹149 coffee (5%) + ₹39 puff (18%) = ₹188, ₹20 off.
    const bill = computeBill(
      [
        { unitPaise: 14_900, qty: 1, taxRateBp: 500 },
        { unitPaise: 3_900, qty: 1, taxRateBp: 1_800 },
      ],
      DEFAULT_TAX,
      { kind: 'amount', paise: 2_000 },
    );
    expect(bill.itemTotalPaise).toBe(18_800);
    expect(bill.discountPaise).toBe(2_000);
    expect(bill.lineDiscountsPaise).toEqual([1_585, 415]); // 2000 × 149/188, 2000 × 39/188
    expect(bill.totalPaise).toBe(16_800);
    // GST is on the discounted amounts: 5% inside ₹133.15, 18% inside ₹34.85.
    expect(bill.taxGroups.map((g) => g.cgstPaise + g.sgstPaise)).toEqual([634, 532]);
    expect(bill.taxablePaise + bill.cgstPaise + bill.sgstPaise).toBe(16_800);
  });

  it('adds up exactly, with any leftover paisa on the largest share', () => {
    const bill = computeBill(
      [
        { unitPaise: 1_000, qty: 1, taxRateBp: 500 },
        { unitPaise: 1_000, qty: 1, taxRateBp: 500 },
        { unitPaise: 1_000, qty: 1, taxRateBp: 500 },
      ],
      DEFAULT_TAX,
      { kind: 'amount', paise: 100 },
    );
    expect(bill.lineDiscountsPaise).toEqual([34, 33, 33]);
  });

  it('adds tax on top of the discounted amount when prices exclude GST', () => {
    const bill = computeBill(
      [{ unitPaise: 10_000, qty: 1, taxRateBp: 500 }],
      { ...DEFAULT_TAX, pricesIncludeTax: false },
      { kind: 'percent', bp: 1_000 },
    );
    expect(bill.taxablePaise).toBe(9_000);
    expect(bill.cgstPaise + bill.sgstPaise).toBe(450);
    expect(bill.totalPaise).toBe(9_500);
  });

  it('charges no tax on a composition bill, discount or not', () => {
    const bill = computeBill(
      [{ unitPaise: 14_900, qty: 2, taxRateBp: 500 }],
      {
        ...DEFAULT_TAX,
        gstScheme: 'composition',
      },
      { kind: 'percent', bp: 500 },
    );
    expect(bill.cgstPaise).toBe(0);
    expect(bill.totalPaise).toBe(28_300); // ₹298 − ₹14.90, rounded to the rupee
  });
});

describe('cart discounts, notes and tables', () => {
  it('takes a line discount off that line, then the bill discount off what is left', () => {
    const key = 'cc||';
    const c = cart(
      { type: 'add', line: coffee, qty: 2 },
      { type: 'add', line: puff },
      { type: 'lineDiscount', key, discount: { kind: 'percent', bp: 5_000 } },
      {
        type: 'billDiscount',
        value: { discount: { kind: 'amount', paise: 1_000 }, reason: 'Regular' },
      },
    );
    const totals = cartTotals(c, DEFAULT_TAX);
    expect(totals.itemTotalPaise).toBe(33_700);
    // ₹149 off the coffees, then ₹10 shared over ₹149 + ₹39.
    expect(totals.discountPaise).toBe(15_900);
    expect(totals.totalPaise).toBe(17_800);
  });

  it('asks for a manager above 10% for cashiers only', () => {
    const totals = { itemTotalPaise: 20_000, discountPaise: 2_001 };
    expect(discountNeedsApproval(totals, 'cashier')).toBe(true);
    expect(discountNeedsApproval({ ...totals, discountPaise: 2_000 }, 'cashier')).toBe(false);
    expect(discountNeedsApproval(totals, 'manager')).toBe(false);
  });

  it('forgets an approval when the discount changes', () => {
    const approved = cart(
      { type: 'add', line: coffee },
      {
        type: 'billDiscount',
        value: { discount: { kind: 'percent', bp: 2_000 }, reason: 'Staff' },
      },
      { type: 'discountApproval', approver: { membershipId: 'm9', name: 'Rohan' } },
    );
    expect(approved.discountApprovedBy?.name).toBe('Rohan');
    const changed = cartReducer(approved, {
      type: 'billDiscount',
      value: { discount: { kind: 'percent', bp: 3_000 }, reason: 'Staff' },
    });
    expect(changed.discountApprovedBy).toBeUndefined();
  });

  it('keeps notes per line and clears everything with the bill', () => {
    const c = cart(
      { type: 'add', line: coffee },
      { type: 'lineNote', key: 'cc||', note: 'Less sugar' },
      { type: 'orderType', value: 'dine_in' },
      { type: 'table', value: '4' },
    );
    expect(c.lines[0]?.note).toBe('Less sugar');
    expect(c.table).toBe('4');
    const cleared = cartReducer(c, { type: 'clear' });
    expect(cleared.table).toBe('');
    expect(cleared.lines).toEqual([]);
  });
});
