// Confirmation sniper for pumpfun-replay/v2, Dec 17 round (salvage rewrite, same parameters).
//
// Idea: only buy launches that already show independent confirmation in
// their first two slots — a modest creator opening buy, at least three
// non-creator buy trades spread over 2-4 wallets, negligible sell flow,
// and real reserves in a middle band (not dust, not already run up).
// Size is capped at 0.12 SOL (usually the harness 1%-of-reserves cap
// binds first), with top-ups until the round-trip guardrail bar is met.
// Exits are mechanical: creator sells, -35% stop, 2.2x take-profit, a
// trailing stop armed at +18% that fires on an 8% pullback, or 48 slots
// held. Pure function of the batches: no clock, no randomness, no I/O.

import type { Batch, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

const ENTRY_WINDOW_SLOTS = 2;
const MIN_REAL_RESERVE = 500_000_000n; // 0.5 SOL
const MAX_REAL_RESERVE = 18_000_000_000n; // 18 SOL
const MAX_CREATOR_BUY = 1_200_000_000n; // 1.2 SOL
const MIN_OTHER_BUY_TRADES = 3;
const MIN_OTHER_BUYERS = 2;
const MAX_OTHER_BUYERS = 4;
const TARGET_SPEND = 120_000_000n; // 0.12 SOL ceiling per coin
const MIN_PIECE = 5_000_000n;
const ROUND_TRIP_BAR = 10_000_000n; // 0.01 SOL guardrail bar
const TOPUP_WINDOW_SLOTS = 24;
const MAX_HOLD_SLOTS = 48;
const STOP_LOSS_RATIO = 0.65;
const TAKE_PROFIT_RATIO = 2.2;
const TRAIL_ARM_RATIO = 1.18;
const TRAIL_PULLBACK = 0.92;
const BUY_SLIPPAGE_BPS = 4000;
const SELL_SLIPPAGE_BPS = 9000;

interface Coin {
  mint: Pubkey;
  createdSlot: number;
  creator: Pubkey;
  creatorBuy: bigint;
  creatorSold: boolean;
  otherBuyTrades: number;
  otherBuyers: Set<Pubkey>;
  boughtByOthers: bigint;
  soldByOthers: bigint;
  realReserve: bigint;
  candidate: boolean;
  entered: boolean;
  spent: bigint;
  firstBuySlot: number;
  peakRatio: number;
}

export class ConfirmationSniper {
  #coins = new Map<Pubkey, Coin>();
  #sentBuys = new Map<string, { mint: Pubkey; size: bigint }>();
  #orderSeq = 0;

  onBatch(state: BotState, batch: Batch): OrderInput[] {
    this.#reconcileFills(state, batch);
    for (const ev of batch.events) this.#observe(ev);
    const orders: OrderInput[] = [];
    this.#exits(state, batch, orders);
    this.#entries(state, batch, orders);
    return orders.slice(0, state.hello.caps.max_orders_per_batch);
  }

  // A buy that did not fill must not count toward spent / entered.
  #reconcileFills(state: BotState, batch: Batch): void {
    for (const fill of batch.fills) {
      const sent = this.#sentBuys.get(fill.client_id);
      if (!sent) continue;
      this.#sentBuys.delete(fill.client_id);
      if (fill.status === 'filled') continue;
      const coin = this.#coins.get(sent.mint);
      if (!coin) continue;
      coin.spent -= sent.size;
      if (coin.spent <= 0n && !state.positions.has(sent.mint)) {
        coin.spent = 0n;
        coin.entered = false;
        coin.firstBuySlot = -1;
      }
    }
  }

  #observe(ev: Batch['events'][number]): void {
    if (ev.event === 'CreateEvent') {
      if (!this.#coins.has(ev.mint)) {
        this.#coins.set(ev.mint, {
          mint: ev.mint, createdSlot: ev.slot, creator: ev.creator,
          creatorBuy: 0n, creatorSold: false, otherBuyTrades: 0,
          otherBuyers: new Set(), boughtByOthers: 0n, soldByOthers: 0n,
          realReserve: 0n, candidate: false, entered: false, spent: 0n,
          firstBuySlot: -1, peakRatio: 0,
        });
      }
      return;
    }
    if (ev.event !== 'TradeEvent') return;
    const coin = this.#coins.get(ev.mint);
    if (!coin) return;
    coin.realReserve = BigInt(ev.real_quote_reserves);
    const amount = BigInt(ev.quote_amount);
    if (ev.user === coin.creator) {
      if (ev.is_buy) { if (coin.creatorBuy === 0n) coin.creatorBuy = amount; }
      else coin.creatorSold = true;
    } else if (ev.is_buy) {
      coin.otherBuyTrades += 1;
      coin.otherBuyers.add(ev.user);
      coin.boughtByOthers += amount;
    } else {
      coin.soldByOthers += amount;
    }
    // Candidate latch: evaluated only inside the entry window.
    if (!coin.candidate && !coin.entered && ev.slot - coin.createdSlot <= ENTRY_WINDOW_SLOTS) {
      coin.candidate =
        coin.realReserve >= MIN_REAL_RESERVE &&
        coin.realReserve <= MAX_REAL_RESERVE &&
        coin.creatorBuy > 0n && coin.creatorBuy <= MAX_CREATOR_BUY &&
        !coin.creatorSold &&
        coin.otherBuyTrades >= MIN_OTHER_BUY_TRADES &&
        coin.otherBuyers.size >= MIN_OTHER_BUYERS &&
        coin.otherBuyers.size <= MAX_OTHER_BUYERS &&
        coin.soldByOthers * 4n <= coin.boughtByOthers;
    }
  }

  // Mark-to-market value of the holding divided by its cost.
  #ratio(state: BotState, mint: Pubkey): number | null {
    const holding = state.positions.get(mint);
    const curve = state.curves.get(mint);
    if (!holding || !curve || holding.cost_lamports === 0n) return null;
    if (curve.virtual_token_reserves === 0n) return null;
    const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
    return (Number(holding.token_amount) * price) / Number(holding.cost_lamports);
  }

  #pendingMints(state: BotState, side: 'buy' | 'sell'): Set<Pubkey> {
    const mints = new Set<Pubkey>();
    for (const p of state.pending.values()) if (p.order.side === side) mints.add(p.order.mint);
    return mints;
  }

  #exits(state: BotState, batch: Batch, orders: OrderInput[]): void {
    const selling = this.#pendingMints(state, 'sell');
    for (const [mint, holding] of state.positions) {
      const coin = this.#coins.get(mint);
      if (!coin || selling.has(mint)) continue;
      if (state.curves.get(mint)?.complete) continue;
      const ratio = this.#ratio(state, mint);
      if (ratio !== null && ratio > coin.peakRatio) coin.peakRatio = ratio;
      const heldSlots = batch.slot - coin.firstBuySlot;
      const trailing = ratio !== null && coin.peakRatio >= TRAIL_ARM_RATIO && ratio <= coin.peakRatio * TRAIL_PULLBACK;
      const stopped = ratio !== null && ratio <= STOP_LOSS_RATIO;
      const tookProfit = ratio !== null && ratio >= TAKE_PROFIT_RATIO;
      if (coin.creatorSold || stopped || trailing || tookProfit || heldSlots >= MAX_HOLD_SLOTS) {
        orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: SELL_SLIPPAGE_BPS });
      }
    }
  }

  #entries(state: BotState, batch: Batch, orders: OrderInput[]): void {
    const buying = this.#pendingMints(state, 'buy');
    const selling = this.#pendingMints(state, 'sell');
    let freeSlots = state.hello.caps.max_open_positions - state.committedPositionCount();
    let freeCash = state.freeCashLamports();
    const txFee = state.txFeeLamports();
    const fresh: Coin[] = [];
    const topups: Coin[] = [];
    for (const coin of this.#coins.values()) {
      const age = batch.slot - coin.createdSlot;
      if (!coin.entered) {
        if (!coin.candidate || age > ENTRY_WINDOW_SLOTS) continue;
        fresh.push(coin);
      } else if (age <= TOPUP_WINDOW_SLOTS && coin.spent < ROUND_TRIP_BAR &&
        state.positions.has(coin.mint) && !coin.creatorSold && !selling.has(coin.mint)) {
        topups.push(coin);
      }
    }
    // Strongest independent buying first; earlier creation breaks ties.
    fresh.sort((a, b) => a.boughtByOthers === b.boughtByOthers
      ? a.createdSlot - b.createdSlot
      : a.boughtByOthers > b.boughtByOthers ? -1 : 1);
    const place = (coin: Coin): boolean => {
      if (buying.has(coin.mint)) return false;
      const cap = state.maxBuyLamports(coin.mint);
      const remaining = (coin.entered ? ROUND_TRIP_BAR : TARGET_SPEND) - coin.spent;
      const size = cap < remaining ? cap : remaining;
      if (size < MIN_PIECE && size < remaining) return false;
      if (size + txFee > freeCash) return false;
      const clientId = `b${++this.#orderSeq}`;
      orders.push({ side: 'buy', mint: coin.mint, quote_lamports: size, max_slippage_bps: BUY_SLIPPAGE_BPS, client_id: clientId });
      this.#sentBuys.set(clientId, { mint: coin.mint, size });
      coin.spent += size;
      freeCash -= size + txFee;
      buying.add(coin.mint);
      return true;
    };
    for (const coin of fresh) {
      if (freeSlots <= 0) break;
      if (place(coin)) { coin.entered = true; coin.firstBuySlot = batch.slot; freeSlots -= 1; }
    }
    for (const coin of topups) place(coin);
    // Periodic cleanup so the coin map cannot grow without bound.
    if (batch.seq % 512 === 0) {
      for (const [mint, coin] of this.#coins) {
        if (!coin.entered && batch.slot - coin.createdSlot > ENTRY_WINDOW_SLOTS) this.#coins.delete(mint);
      }
    }
  }
}
