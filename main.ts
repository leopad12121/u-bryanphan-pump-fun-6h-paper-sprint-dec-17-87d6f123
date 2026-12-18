// Entry point for the pumpfun-replay/v2 harness (Dec 17 round): protocol
// on stdin/stdout via the vendored shim, decisions in strategy.ts.
import { runBot } from './vendor/makefun-bot.ts';
import { ConfirmationSniper } from './strategy.ts';

const bot = new ConfirmationSniper();
await runBot({ onBatch: (state, batch) => bot.onBatch(state, batch) });
