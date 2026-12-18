// Dec 17 round entrypoint: vendored shim speaks the replay protocol,
// ConfirmationSniper (strategy.ts) makes every trading decision.
import { runBot } from './vendor/makefun-bot.ts';
import { ConfirmationSniper } from './strategy.ts';

const sniper = new ConfirmationSniper();
await runBot({ onBatch: (state, batch) => sniper.onBatch(state, batch) });
