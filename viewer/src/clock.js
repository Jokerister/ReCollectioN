// Timers on the shared ticker, in real milliseconds like setTimeout. A hidden page
// throttles setTimeout to about once a second and stops animation frames, but
// main.js keeps the ticker pumped (unattended comparison runs), so playback and
// the comparison's captures keep their timing.
import * as PIXI from 'pixi.js';

// call fn once ms have passed; returns a function that cancels it
export function after(ms, fn) {
  const end = performance.now() + ms;
  const tick = () => {
    if (performance.now() < end) return;
    PIXI.Ticker.shared.remove(tick);
    fn();
  };
  PIXI.Ticker.shared.add(tick);
  return () => PIXI.Ticker.shared.remove(tick);
}

// Fast-forward (play mode): a tap during the transitions between lines turns it on, and the player turns it off when the next
// line is ready for the player. While it is on, sleeps end at the next tick and tweens, UI clips and wipes jump to their end
// (each checks skipping()). Comparison and detection runs never turn it on. Ending at the next tick rather than at once keeps a
// looping clip (the 分岐発生 banner's pulse) from spinning without yielding.
let fastForward = false;
export const skipping = () => fastForward;
export function setSkipping(on) { fastForward = !!on; }

// a sleep a fast-forward ends early
export const sleep = ms => new Promise(r => {
  const end = performance.now() + ms;
  const tick = () => {
    if (performance.now() < end && !fastForward) return;
    PIXI.Ticker.shared.remove(tick);
    r();
  };
  PIXI.Ticker.shared.add(tick);
});

// call fn on every tick until it returns false
export function everyTick(fn) {
  const tick = () => { if (fn() === false) PIXI.Ticker.shared.remove(tick); };
  PIXI.Ticker.shared.add(tick);
}
