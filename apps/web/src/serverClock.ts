// How far this tab's clock is from the server's (docs/spec/playback.md, section 8): the server is
// asked what time it is, again and again, and the answer that came back fastest is believed. The
// time it took is known, not how it was shared between the way there and the way back: the error
// is at most half of it.

/** Answers to have before the clock is told: one alone may have been held up. */
const ENOUGH = 3;
/** Answers kept: the clocks drift apart, and an old answer goes out of date. */
const KEPT = 12;
/** How many times it is asked in a row, and how long after each, in milliseconds. */
const BURST = 6;
const BETWEEN = 100;
/** An answer that took longer says nothing: it was held up somewhere. */
const TOOK_MOST = 5000;
/** How long after a burst the next one is. */
const REST = 10_000;

export interface ServerClock {
  /** Ask the server its time, from now on; what it answered before is forgotten. */
  start(): void;
  stop(): void;
  /** The server's answer to the question sent at `sent`. */
  answered(answer: { sent: number; at: number }): void;
  /** The server's time now, in milliseconds; null until it is known. */
  now(): number | null;
}

/** `ask` sends the question, `sent` being this tab's clock; `ready` is called once the time is known, after each start. */
export function createServerClock(ask: (sent: number) => void, ready: () => void): ServerClock {
  let answers: { offset: number; took: number }[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Questions of before the last start are not this server's any more. */
  let startedAt = Infinity;

  function askAgain(left: number): void {
    ask(performance.now());
    timer = setTimeout(() => askAgain(left > 1 ? left - 1 : BURST), left > 1 ? BETWEEN : REST);
  }

  function stop(): void {
    clearTimeout(timer);
    startedAt = Infinity;
    answers = [];
  }

  return {
    start() {
      stop();
      startedAt = performance.now();
      askAgain(BURST);
    },
    stop,
    answered({ sent, at }) {
      const received = performance.now();
      if (sent < startedAt || sent > received || received - sent > TOOK_MOST) return;
      answers = [...answers.slice(1 - KEPT), { offset: at - (sent + received) / 2, took: received - sent }];
      if (answers.length === ENOUGH) ready();
    },
    now() {
      if (answers.length < ENOUGH) return null;
      const best = answers.reduce((least, answer) => (answer.took < least.took ? answer : least));
      return performance.now() + best.offset;
    },
  };
}
