// Playing a score together with the other tabs on it (docs/spec/playback.md, section 8): the
// server keeps where playback is, and from when; this tab knows the server's time (serverClock.ts)
// and keeps its own player where playback is by then. Play, pause, stop, a click on the score and
// the speed go to the server, and come back from it to every tab, this one too.
import type { CollabNotice, PlaybackMessage, SharedPlayback, SharedTransport } from "@studio/contracts";
import { SHARED_PLAYBACK_LEAD_MS } from "@studio/contracts";
import { playerUsable, type PlayPlace, type ScorePlayer } from "@studio/score-render";
import { computed, shallowRef } from "vue";

import { createServerClock } from "./serverClock";

/** How far off playback may be before it is put right, in milliseconds: putting it right is heard, as a short gap. */
export const TOLERANCE = 25;
/** How long the player is left alone after it was sent somewhere, before where it is counts. */
export const SETTLES = 600;
/** How long positions are gathered before playback is judged by them. */
export const JUDGED_OVER = 1000;
/** The least time from a correction to the next when it did not help, doubled every time it does not again, up to the most. */
const CORRECTED_AFTER = 2000;
const CORRECTED_AFTER_MOST = 60_000;
/** The longest a player is believed to take to sound where it was sent. */
const LATENCY_MOST = 2000;
/** How often a tab that plays along sees to it that it still does. */
const ATTENDS_EVERY = 500;
/** How long a place no tab may know any more is waited for: a slow tab takes a while to get a change of the score. */
export const LOST_AFTER = 10_000;
/** How long another tab that told playback anew is believed: this one takes the same change of the score within that. */
const TRUSTS_FOR = 3000;
/** How long a tab that connected again plays on by itself while it waits for a member to start again what it played along with. */
export const WAITS_FOR_MEMBER = 15_000;

export type SharedPlayer = Pick<ScorePlayer, "state" | "position" | "play" | "pause" | "seek" | "setSpeed" | "setCountIn" | "placeAt" | "tickAt" | "timeAt" | "tickAtTime" | "onState" | "onPosition">;

export interface SharedPlaybackOptions {
  send: (message: PlaybackMessage) => void;
  /** A member; a guest only plays along. */
  isMember: boolean;
  /** The member's own settings, which playing together puts aside: the player has them again after it. */
  own: () => { speed: number; countIn: boolean };
}

/** Where everyone's playback is at a moment: how long after the start of the score, at the score's tempo. */
interface Goal {
  playing: boolean;
  time: number;
}

export function useSharedPlayback({ send, isMember, own }: SharedPlaybackOptions) {
  let player: SharedPlayer | undefined;
  const playback = shallowRef<SharedPlayback | null>(null);
  /** This tab plays along. */
  const joined = shallowRef(false);
  /** The server hears this tab. */
  const connected = shallowRef(false);
  const canControl = computed(() => isMember && connected.value);
  const clock = createServerClock(
    // Not while disconnected: the questions would wait, and all go at once with the join.
    (sent) => {
      if (connected.value) send({ type: "clock", sent });
    },
    () => follow(),
  );

  /** How long the player takes to sound where it was sent, from a pause and while playing: learned as it goes. */
  const latency = { start: 150, jump: 150 };
  const learned = new Set<keyof typeof latency>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Where the player was sent last, and when. */
  let sent: { kind: keyof typeof latency; at: number; judged: boolean; told: boolean } | null = null;
  /** The furthest ahead playback was seen to be of where it should, since when: a position told late looks behind, never ahead. */
  let seen: { since: number; ahead: number } | null = null;
  /** Corrections in a row that did not help. */
  let corrections = 0;
  /** The music everyone was at last, playing, and when: it stays there when a change of the score moves it to another time. */
  let last: { time: number; place: PlayPlace } | null = null;
  /** Where everyone is could not be told, or its bar is not in this tab's score: since when. */
  let unplacedSince: number | null = null;
  /** When this tab told playback anew last, and until when another's word for it is taken. */
  let movedAt = -Infinity;
  let trustsUntil = -Infinity;
  let attending: ReturnType<typeof setInterval> | undefined;
  /** The server has not yet answered that this tab plays along; `starts`: it is to start it, where nobody does. */
  let asked: { starts: boolean; again: boolean; refused: boolean } | null = null;
  let waiting: ReturnType<typeof setTimeout> | undefined;

  /** Where everyone's playback is at a time of the server's; null while it cannot be told, or its bar is gone. */
  function goalAt(time: number, shared = playback.value): Goal | null {
    if (player === undefined || shared === null) return null;
    const tick = player.tickAt(shared.place);
    const from = tick === null ? null : player.timeAt(tick);
    const end = player.timeAt(Infinity);
    if (from === null || end === null) return null;
    if (!shared.playing) return { playing: false, time: from };
    const at = from + Math.max(time - shared.at, 0) * shared.speed;
    // Played to the end: back at the start, as every player goes by itself.
    return at < end ? { playing: true, time: at } : { playing: false, time: 0 };
  }

  /** The same, or where this tab is when the bar everyone was in is gone: what a member then does starts from there. */
  function goalOrOwn(time: number): Goal | null {
    const own = player?.timeAt(player.position.tick) ?? null;
    return goalAt(time) ?? (playback.value && own !== null ? { playing: playback.value.playing, time: own } : null);
  }

  function transportAt(time: number, change: Partial<Pick<SharedTransport, "playing" | "speed">> = {}): SharedTransport | null {
    const goal = goalOrOwn(time);
    const shared = playback.value;
    const tick = goal && player?.tickAtTime(goal.time);
    const place = tick == null ? null : player!.placeAt(tick);
    return goal && shared && place && { playing: goal.playing, speed: shared.speed, place, ...change };
  }

  function forget(): void {
    clearTimeout(timer);
    timer = undefined;
    sent = null;
    seen = null;
    unplacedSince = null;
  }

  /** Put the player where everyone's playback is: now when paused, or once playing, in time to sound with it. */
  function follow(): void {
    const since = unplacedSince ?? performance.now();
    forget();
    const [shared, time] = [playback.value, clock.now()];
    if (!joined.value || shared === null || time === null || player === undefined || !playerUsable(player.state)) return;
    const goal = goalAt(time);
    if (goal === null) {
      unplacedSince = since;
      return;
    }
    player.setCountIn(false);
    if (goal.playing) {
      const early = shared.at - latency[kindNow()] - time;
      // It never starts later than that: the clock is wrong (the device slept), and soon right.
      timer = early > SHARED_PLAYBACK_LEAD_MS ? setTimeout(follow, SHARED_PLAYBACK_LEAD_MS) : setTimeout(go, early);
      return;
    }
    // Paused even when it seems to be already: it may have been told to play just now. Playing until
    // now, it is put in place again once it says it has paused (`attach`).
    player.pause();
    player.setSpeed(shared.speed);
    seekTo(goal.time);
  }

  const kindNow = (): keyof typeof latency => (player?.state === "playing" ? "jump" : "start");

  function seekTo(time: number): void {
    const tick = player?.tickAtTime(time) ?? null;
    if (tick !== null) player!.seek(tick);
  }

  /** Playing: send the player to where playback will be by the time it sounds. */
  function go(): void {
    forget();
    const [shared, time] = [playback.value, clock.now()];
    if (!joined.value || shared === null || time === null || player === undefined || !playerUsable(player.state)) return;
    const kind = kindNow();
    const goal = goalAt(Math.max(time + latency[kind], shared.at));
    if (goal === null || !goal.playing) {
      follow();
      return;
    }
    player.setSpeed(shared.speed);
    seekTo(goal.time);
    if (kind === "start") player.play();
    sent = { kind, at: performance.now(), judged: false, told: false };
  }

  /** Playback is told anew, without being put elsewhere: here, and to the others by a member. */
  function move(to: Pick<SharedTransport, "playing" | "place">, at: number): void {
    const shared = playback.value!;
    playback.value = { ...shared, ...to, at };
    movedAt = performance.now();
    if (canControl.value) send({ type: "playbackMoved", of: shared.at, to: { ...to, speed: shared.speed }, at });
  }

  /**
   * A change of the score moved the music everyone is at to another time (a bar put in before it,
   * another tempo), or took the bar away that it is told from: playback goes on in the same music,
   * told from there now. At the end, it is paused at the start. To be called before anything is
   * worked out from where playback is: the engine has the score's new times before its new sound.
   */
  function keepPlace(): void {
    const [shared, time] = [playback.value, clock.now()];
    if (!joined.value || player === undefined || time === null || !shared?.playing || time < shared.at) return;
    const told = goalAt(time);
    if (last !== null && performance.now() >= trustsUntil) {
      const moved = player.tickAt(last.place);
      const kept = moved === null ? null : player.timeAt(moved);
      const goal = goalAt(last.time);
      if (kept !== null && (!goal?.playing || Math.abs(kept - goal.time) > TOLERANCE)) move({ playing: true, place: last.place }, last.time);
      // Its own bar gone too: from where this tab is, if it is where everyone was.
      else if (kept === null && told === null && sent !== null && player.state === "playing") moveHere(time);
    }
    const goal = goalAt(time);
    last = null;
    if (goal === null) unplacedSince ??= performance.now();
    else if (goal.playing) {
      const tick = player.tickAtTime(goal.time);
      const place = tick === null ? null : player.placeAt(tick);
      last = place && { time, place };
    } else {
      const start = player.placeAt(0);
      if (start !== null) move({ playing: false, place: start }, time);
    }
  }

  function moveHere(time: number): void {
    const place = player!.placeAt(player!.position.tick);
    if (place !== null) move({ playing: true, place }, time);
  }

  /** Every now and then while this tab plays along: what no position and no notice would set right. */
  function attend(): void {
    keepPlace();
    const [shared, time] = [playback.value, clock.now()];
    if (shared === null || time === null || player === undefined) return;
    if (unplacedSince !== null) {
      // The bar everyone is in was not in this tab's score yet, or nobody's any more: then a member
      // has to say where to go on, once every tab has had the time to get it.
      const lost = performance.now() - unplacedSince > LOST_AFTER && shared.playing && canControl.value && player.state === "playing";
      if (goalAt(time) === null && lost) moveHere(time);
      if (goalAt(time) !== null) follow();
    } else if (!shared.playing && player.state === "playing" && performance.now() - movedAt > SETTLES) follow();
  }

  /** The player says where it is: how far that is from where it should be, and put right when too far. */
  function onPosition(tick: number): void {
    const time = clock.now();
    const now = performance.now();
    keepPlace();
    if (sent !== null && !sent.told) {
      sent.told = true;
      // Held up by a new sound being made, not by how long it takes to jump: nothing to learn from.
      if (sent.kind === "jump" && now - sent.at > latency.jump + 300) sent = { ...sent, at: now, judged: true };
    }
    if (!joined.value || sent === null || time === null || now - sent.at < SETTLES + latency[sent.kind]) return;
    const goal = goalAt(time);
    const at = player!.timeAt(tick);
    if (goal === null || at === null || !goal.playing) return;
    const ahead = (at - goal.time) / playback.value!.speed;
    seen = seen === null ? { since: now, ahead } : { since: seen.since, ahead: Math.max(seen.ahead, ahead) };
    if (now - seen.since < JUDGED_OVER) return;
    const error = seen.ahead;
    seen = null;
    if (!sent.judged) learn(sent.kind, error);
    sent.judged = true;
    if (Math.abs(error) <= TOLERANCE) {
      corrections = 0;
      return;
    }
    if (corrections > 0 && now - sent.at < Math.min(CORRECTED_AFTER * 2 ** (corrections - 1), CORRECTED_AFTER_MOST)) return;
    corrections += 1;
    go();
  }

  /** The first error after it was sent somewhere is what the latency was taken wrong by; the other kind's too, while nothing is known of that. */
  function learn(kind: keyof typeof latency, error: number): void {
    learned.add(kind);
    for (const each of ["start", "jump"] as const) {
      if (each === kind || !learned.has(each)) latency[each] = Math.min(Math.max(latency[each] - error, 0), LATENCY_MOST);
    }
  }

  function control(to: SharedTransport | null): void {
    if (joined.value && canControl.value && to !== null) send({ type: "playbackControl", to });
  }

  /** The server's time, or, before it is known, that of the playback itself: where it was last put. */
  const timeNow = (): number => clock.now() ?? playback.value?.at ?? 0;

  /** Playing, it takes the server's time to know where everyone is: a moment after joining. */
  const placeKnown = (): boolean => playback.value?.playing !== true || clock.now() !== null;

  /** Join what is played together, or start it from where this tab is. */
  function join(): void {
    if (joined.value || !connected.value || player === undefined) return;
    joined.value = true;
    corrections = 0;
    last = null;
    clock.start();
    attending = setInterval(attend, ATTENDS_EVERY);
    const playing = player.state === "playing";
    const { speed } = own();
    // Started playing, it goes on from where this tab will be by then.
    const time = player.timeAt(player.position.tick);
    const tick = time === null ? null : player.tickAtTime(time + (playing ? SHARED_PLAYBACK_LEAD_MS * speed : 0));
    const place = tick === null ? null : player.placeAt(tick);
    ask(place && { playing, place, speed }, false);
  }

  /** Ask the server to play along, or to start it from there; `again`: after the connection was gone. */
  function ask(from: SharedTransport | null, again: boolean): void {
    asked = { starts: isMember && from !== null, again, refused: false };
    send({ type: "playbackJoin", from });
  }

  /** This tab is alone again, paused where it is, with its own settings. */
  function alone(): void {
    joined.value = false;
    asked = null;
    last = null;
    clearTimeout(waiting);
    clearInterval(attending);
    forget();
    clock.stop();
    if (player === undefined) return;
    if (playerUsable(player.state)) player.pause();
    player.setSpeed(own().speed);
    player.setCountIn(own().countIn);
  }

  function leave(): void {
    if (!joined.value) return;
    alone();
    if (connected.value) send({ type: "playbackLeave" });
    // What the others do is not known any more; told on connecting again.
    else playback.value = null;
  }

  /** The server says nobody plays together, though this tab does. */
  function refused(): void {
    // Told before it heard this tab, which starts it.
    if (asked?.starts) return;
    if (asked?.again) {
      // Connected again before any member: they may be on their way back too. It plays on till then.
      asked.refused = true;
      clearTimeout(waiting);
      waiting = setTimeout(() => {
        playback.value = null;
        alone();
      }, WAITS_FOR_MEMBER);
      return;
    }
    playback.value = null;
    alone();
    // Should the server have heard it join since.
    if (connected.value) send({ type: "playbackLeave" });
  }

  /** The same playback, told anew: at the same speed, where this tab knows it to be at that time. */
  function goesOn(before: SharedPlayback | null, now: SharedPlayback): boolean {
    if (!before?.playing || !now.playing || before.speed !== now.speed) return false;
    const time = Math.max(clock.now() ?? now.at, now.at, before.at);
    const [was, is] = [goalAt(time, before), goalAt(time, now)];
    return was !== null && is !== null && was.playing === is.playing && Math.abs(was.time - is.time) <= TOLERANCE;
  }

  const sameTransport = (a: SharedPlayback | null, b: SharedPlayback): boolean =>
    a !== null && a.at === b.at && a.playing === b.playing && a.speed === b.speed && a.place.barId === b.place.barId && a.place.pass === b.place.pass && a.place.offset === b.place.offset;

  return {
    playback,
    joined,
    canControl,
    join,
    leave,
    attach(made: SharedPlayer): void {
      player = made;
      let usable = playerUsable(made.state);
      made.onState((state) => {
        // Its sound is in (again): where everyone is by now.
        const now = playerUsable(state);
        if (now && !usable) follow();
        // Once it has paused, alphaTab goes back to the start of the beat it was in, each tab to its
        // own: put where everyone paused after that.
        else if (state === "paused" && joined.value && playback.value?.playing === false) seekTo(goalAt(0)?.time ?? 0);
        usable = now;
      });
      made.onPosition(({ tick }) => onPosition(tick));
    },
    /** A notice of the server's, whatever it is about. */
    hear(notice: CollabNotice): void {
      if (notice.type === "clock") clock.answered(notice);
      if (notice.type !== "sharedPlayback") return;
      keepPlace();
      const [before, now] = [playback.value, notice.playback];
      if (joined.value && now === null) {
        refused();
        return;
      }
      playback.value = now;
      if (!joined.value || now === null) return;
      clearTimeout(waiting);
      // A member is back, and started it again.
      if (asked?.refused) ask(null, true);
      else asked = null;
      if (sameTransport(before, now)) return;
      // Put where it is already, it would only be heard as a gap.
      if (sent !== null && goesOn(before, now)) {
        // Another tab has a change of the score that this one may yet have to take.
        if (performance.now() - movedAt > TRUSTS_FOR) trustsUntil = performance.now() + TRUSTS_FOR;
        return;
      }
      corrections = 0;
      last = null;
      follow();
    },
    /** The server hears this tab (again): it joins again what it played along with, or starts it from there. */
    connect(): void {
      if (connected.value) return;
      keepPlace();
      connected.value = true;
      if (!joined.value) return;
      // The clock goes on with the answers it has: started over, playback would be put in its place again, heard as a gap.
      ask(transportAt(timeNow() + SHARED_PLAYBACK_LEAD_MS), true);
    },
    /** The connection is gone: playback goes on as it was, and the others' is not known any more. */
    disconnect(): void {
      connected.value = false;
      if (!joined.value) playback.value = null;
    },
    toggle(): void {
      keepPlace();
      const goal = goalOrOwn(timeNow());
      if (goal !== null && placeKnown()) control(transportAt(timeNow(), { playing: !goal.playing }));
    },
    stop(): void {
      const place = player?.placeAt(0) ?? null;
      const shared = playback.value;
      control(place && shared && { playing: false, place, speed: shared.speed });
    },
    seek(tick: number): void {
      keepPlace();
      const goal = goalOrOwn(timeNow());
      const place = player?.placeAt(tick) ?? null;
      const shared = playback.value;
      control(goal && place && shared && { playing: goal.playing, place, speed: shared.speed });
    },
    /** Playing, from where playback will be once every tab has heard of it. */
    setSpeed(speed: number): void {
      keepPlace();
      const goal = goalOrOwn(timeNow());
      if (placeKnown()) control(transportAt(timeNow() + (goal?.playing ? SHARED_PLAYBACK_LEAD_MS : 0), { speed }));
    },
    destroy(): void {
      clearTimeout(waiting);
      clearInterval(attending);
      forget();
      clock.stop();
    },
  };
}
