// Dec 17 pump.fun paper sprint: buy only launches that confirm fast (v2).
//
// A launch qualifies when, inside its first two slots, the creator's
// opening buy is visible but not huge, at least three buy trades arrive
// from two to four other wallets, sell flow from others stays under a
// quarter of their buying, and real reserves sit in a 0.5-18 SOL band.
// Each position is capped at 0.12 SOL; tiny first fills get topped up
// until they clear the 0.01 SOL round-trip bar. Exits trigger on a
// creator sell, a 35% drawdown from cost, a 2.2x gain, an 8% pullback
// after arming at +18%, or 48 slots held. Deterministic throughout.

import type { Batch, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

const WINDOW = 2;
const RESERVE_FLOOR = 500_000_000n;
const RESERVE_CEILING = 18_000_000_000n;
const CREATOR_BUY_MAX = 1_200_000_000n;
const MIN_TRADES = 3;
const MIN_WALLETS = 2;
const MAX_WALLETS = 4;
const SPEND_CAP = 120_000_000n;
const SMALLEST_PIECE = 5_000_000n;
const ROUND_TRIP_MIN = 10_000_000n;
const TOPUP_AGE = 24;
const HOLD_LIMIT = 48;
const STOP_AT = 0.65;
const TARGET_AT = 2.2;
const TRAIL_ARMS_AT = 1.18;
const TRAIL_GIVES_BACK = 0.92;
const BUY_SLIP = 4000;
const SELL_SLIP = 9000;

type Tracked = {
  mint: Pubkey;
  bornSlot: number;
  creator: Pubkey;
  creatorSpent: bigint;
  creatorExited: boolean;
  buysSeen: number;
  buyersSeen: Set<Pubkey>;
  othersBought: bigint;
  othersSold: bigint;
  reserves: bigint;
  qualifies: boolean;
  inPosition: boolean;
  totalSpent: bigint;
  entrySlot: number;
  bestRatio: number;
};

export class ConfirmationSniper {
  #tracked = new Map<Pubkey, Tracked>();
  #inFlight = new Map<string, { mint: Pubkey; size: bigint }>();
  #seq = 0;

  onBatch(state: BotState, batch: Batch): OrderInput[] {
    this.#settle(state, batch);
    for (const ev of batch.events) this.#ingest(ev);
    const out: OrderInput[] = [];
    this.#maybeExit(state, batch, out);
    this.#maybeEnter(state, batch, out);
    return out.slice(0, state.hello.caps.max_orders_per_batch);
  }

  #settle(state: BotState, batch: Batch): void {
    for (const fill of batch.fills) {
      const sent = this.#inFlight.get(fill.client_id);
      if (!sent) continue;
      this.#inFlight.delete(fill.client_id);
      if (fill.status === 'filled') continue;
      const coin = this.#tracked.get(sent.mint);
      if (!coin) continue;
      coin.totalSpent -= sent.size;
      if (coin.totalSpent <= 0n && !state.positions.has(sent.mint)) {
        coin.totalSpent = 0n;
        coin.inPosition = false;
        coin.entrySlot = -1;
      }
    }
  }

  #ingest(ev: Batch['events'][number]): void {
    if (ev.event === 'CreateEvent') {
      if (!this.#tracked.has(ev.mint)) {
        this.#tracked.set(ev.mint, {
          mint: ev.mint, bornSlot: ev.slot, creator: ev.creator,
          creatorSpent: 0n, creatorExited: false, buysSeen: 0,
          buyersSeen: new Set(), othersBought: 0n, othersSold: 0n,
          reserves: 0n, qualifies: false, inPosition: false,
          totalSpent: 0n, entrySlot: -1, bestRatio: 0,
        });
      }
      return;
    }
    if (ev.event !== 'TradeEvent') return;
    const coin = this.#tracked.get(ev.mint);
    if (!coin) return;
    coin.reserves = BigInt(ev.real_quote_reserves);
    const amt = BigInt(ev.quote_amount);
    if (ev.user === coin.creator) {
      if (ev.is_buy) { if (coin.creatorSpent === 0n) coin.creatorSpent = amt; }
      else coin.creatorExited = true;
    } else if (ev.is_buy) {
      coin.buysSeen += 1;
      coin.buyersSeen.add(ev.user);
      coin.othersBought += amt;
    } else {
      coin.othersSold += amt;
    }
    if (!coin.qualifies && !coin.inPosition && ev.slot - coin.bornSlot <= WINDOW) {
      coin.qualifies =
        coin.reserves >= RESERVE_FLOOR &&
        coin.reserves <= RESERVE_CEILING &&
        coin.creatorSpent > 0n && coin.creatorSpent <= CREATOR_BUY_MAX &&
        !coin.creatorExited &&
        coin.buysSeen >= MIN_TRADES &&
        coin.buyersSeen.size >= MIN_WALLETS &&
        coin.buyersSeen.size <= MAX_WALLETS &&
        coin.othersSold * 4n <= coin.othersBought;
    }
  }

  #valueRatio(state: BotState, mint: Pubkey): number | null {
    const pos = state.positions.get(mint);
    const curve = state.curves.get(mint);
    if (!pos || !curve || pos.cost_lamports === 0n) return null;
    if (curve.virtual_token_reserves === 0n) return null;
    const spot = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
    return (Number(pos.token_amount) * spot) / Number(pos.cost_lamports);
  }

  #pending(state: BotState, side: 'buy' | 'sell'): Set<Pubkey> {
    const acc = new Set<Pubkey>();
    for (const p of state.pending.values()) if (p.order.side === side) acc.add(p.order.mint);
    return acc;
  }

  #maybeExit(state: BotState, batch: Batch, out: OrderInput[]): void {
    const alreadySelling = this.#pending(state, 'sell');
    for (const [mint, pos] of state.positions) {
      const coin = this.#tracked.get(mint);
      if (!coin || alreadySelling.has(mint)) continue;
      if (state.curves.get(mint)?.complete) continue;
      const ratio = this.#valueRatio(state, mint);
      if (ratio !== null && ratio > coin.bestRatio) coin.bestRatio = ratio;
      const age = batch.slot - coin.entrySlot;
      const trailHit = ratio !== null && coin.bestRatio >= TRAIL_ARMS_AT && ratio <= coin.bestRatio * TRAIL_GIVES_BACK;
      const stopHit = ratio !== null && ratio <= STOP_AT;
      const targetHit = ratio !== null && ratio >= TARGET_AT;
      if (coin.creatorExited || stopHit || trailHit || targetHit || age >= HOLD_LIMIT) {
        out.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: SELL_SLIP });
      }
    }
  }

  #maybeEnter(state: BotState, batch: Batch, out: OrderInput[]): void {
    const alreadyBuying = this.#pending(state, 'buy');
    const alreadySelling = this.#pending(state, 'sell');
    let slotsFree = state.hello.caps.max_open_positions - state.committedPositionCount();
    let cashFree = state.freeCashLamports();
    const fee = state.txFeeLamports();
    const fresh: Tracked[] = [];
    const topups: Tracked[] = [];
    for (const coin of this.#tracked.values()) {
      const age = batch.slot - coin.bornSlot;
      if (!coin.inPosition) {
        if (!coin.qualifies || age > WINDOW) continue;
        fresh.push(coin);
      } else if (age <= TOPUP_AGE && coin.totalSpent < ROUND_TRIP_MIN &&
        state.positions.has(coin.mint) && !coin.creatorExited && !alreadySelling.has(coin.mint)) {
        topups.push(coin);
      }
    }
    fresh.sort((a, b) => a.othersBought === b.othersBought
      ? a.bornSlot - b.bornSlot
      : a.othersBought > b.othersBought ? -1 : 1);
    const send = (coin: Tracked): boolean => {
      if (alreadyBuying.has(coin.mint)) return false;
      const cap = state.maxBuyLamports(coin.mint);
      const want = (coin.inPosition ? ROUND_TRIP_MIN : SPEND_CAP) - coin.totalSpent;
      const size = cap < want ? cap : want;
      if (size < SMALLEST_PIECE && size < want) return false;
      if (size + fee > cashFree) return false;
      const cid = `b${++this.#seq}`;
      out.push({ side: 'buy', mint: coin.mint, quote_lamports: size, max_slippage_bps: BUY_SLIP, client_id: cid });
      this.#inFlight.set(cid, { mint: coin.mint, size });
      coin.totalSpent += size;
      cashFree -= size + fee;
      alreadyBuying.add(coin.mint);
      return true;
    };
    for (const coin of fresh) {
      if (slotsFree <= 0) break;
      if (send(coin)) { coin.inPosition = true; coin.entrySlot = batch.slot; slotsFree -= 1; }
    }
    for (const coin of topups) send(coin);
    if (batch.seq % 512 === 0) {
      for (const [mint, coin] of this.#tracked) {
        if (!coin.inPosition && batch.slot - coin.bornSlot > WINDOW) this.#tracked.delete(mint);
      }
    }
  }
}
