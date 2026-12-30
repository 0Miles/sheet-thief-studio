// Playing a score together (docs/spec/playback.md, section 8; docs/spec/collab.md, section 2.3):
// where the playback the tabs share is, kept in memory only, for as long as a tab plays along. The
// server plays nothing: it says from when, by its own clock, playback goes on from a place.
import { type CollabNotice, playbackMessage, SHARED_PLAYBACK_AT_WITHIN_MS, SHARED_PLAYBACK_LEAD_MS, SHARED_PLAYBACK_MESSAGE_MAX, type SharedTransport } from "@studio/contracts";

/** The most messages a tab may send in a second, its clock's included; more are not heard. */
export const MESSAGES_PER_SECOND = 20;

/** How long the tabs that play along are counted before the others are told, in milliseconds. */
export const COUNTED_OVER = 250;

/** A tab's connection to a score, as far as this needs it (Hocuspocus's `Connection`). */
export interface Listener {
  document: { name: string; broadcastStateless(payload: string): void };
  sendStateless(payload: string): void;
}

interface Session {
  transport: SharedTransport;
  at: number;
  listeners: Set<Listener>;
  /** The others are told how many play along, a moment from now. */
  counting?: ReturnType<typeof setTimeout>;
}

/** The server's clock: never goes back, as the system's may while it is set right. */
const serverNow = (): number => performance.timeOrigin + performance.now();

export class SharedPlaybacks {
  private readonly sessions = new Map<string, Session>();
  private readonly heard = new WeakMap<Listener, { since: number; count: number }>();
  /** The scores whose tabs are being told, and whether something changed meanwhile. */
  private readonly telling = new Map<string, { again: boolean }>();

  constructor(private readonly now: () => number = serverNow) {}

  /** A tab connected: told of the playback shared on its score, if there is some. */
  welcome(listener: Listener): void {
    if (this.sessions.has(listener.document.name)) listener.sendStateless(this.notice(listener.document.name));
  }

  /** What a tab sent; anything that is not a message of these is not heard. `isMember`: not a guest's. */
  receive(listener: Listener, isMember: boolean, payload: string): void {
    if (payload.length > SHARED_PLAYBACK_MESSAGE_MAX || this.tooMany(listener)) return;
    const message = messageOf(payload);
    if (message === null) return;
    const scoreId = listener.document.name;
    const session = this.sessions.get(scoreId);
    if (message.type === "clock") {
      listener.sendStateless(JSON.stringify({ type: "clock", sent: message.sent, at: this.now() } satisfies CollabNotice));
    } else if (message.type === "playbackJoin") {
      if (session === undefined && isMember && message.from !== null) {
        this.sessions.set(scoreId, { ...this.stamped(message.from), listeners: new Set([listener]) });
        this.tell(listener);
        return;
      }
      const joins = session !== undefined && !session.listeners.has(listener);
      session?.listeners.add(listener);
      // Told at once, also when nobody plays together any more and this tab cannot start it.
      listener.sendStateless(this.notice(scoreId));
      if (joins) this.tellCount(listener, session);
    } else if (message.type === "playbackLeave") {
      this.leave(listener);
    } else if (isMember && session?.listeners.has(listener)) {
      if (message.type === "playbackControl") Object.assign(session, this.stamped(message.to));
      // Every member's tab says so as it takes a change of the score: the first is heard, and none over a pause or a seek made meanwhile.
      else if (message.of === session.at && Math.abs(message.at - this.now()) <= SHARED_PLAYBACK_AT_WITHIN_MS) Object.assign(session, { transport: message.to, at: message.at });
      else return;
      this.tell(listener);
    }
  }

  /** The tab plays alone again, or its connection closed; with the last one, the playback shared is over. */
  leave(listener: Listener): void {
    const scoreId = listener.document.name;
    const session = this.sessions.get(scoreId);
    if (!session?.listeners.delete(listener)) return;
    if (session.listeners.size > 0) {
      this.tellCount(listener, session);
      return;
    }
    clearTimeout(session.counting);
    this.sessions.delete(scoreId);
    this.tell(listener);
  }

  /** Playing, it starts a moment from now, when every tab has heard of it. */
  private stamped(transport: SharedTransport): Pick<Session, "transport" | "at"> {
    return { transport, at: this.now() + (transport.playing ? SHARED_PLAYBACK_LEAD_MS : 0) };
  }

  private notice(scoreId: string): string {
    const session = this.sessions.get(scoreId);
    const playback = session === undefined ? null : { ...session.transport, at: session.at, listeners: session.listeners.size };
    return JSON.stringify({ type: "sharedPlayback", playback } satisfies CollabNotice);
  }

  /** Every tab on the score, those that do not play along too: they are offered to. */
  private tell({ document }: Listener): void {
    const { name } = document;
    const already = this.telling.get(name);
    // Telling a connection that is closing closes it, and it leaves: the news is told after this,
    // not within, or those told last would be left with the older one.
    if (already !== undefined) {
      already.again = true;
      return;
    }
    const round = { again: true };
    this.telling.set(name, round);
    try {
      while (round.again) {
        round.again = false;
        document.broadcastStateless(this.notice(name));
      }
    } finally {
      this.telling.delete(name);
    }
  }

  /** How many play along changed: told a moment later, however often it does, so that no guest makes the server talk to everyone at will. */
  private tellCount(listener: Listener, session: Session): void {
    session.counting ??= setTimeout(() => {
      session.counting = undefined;
      this.tell(listener);
    }, COUNTED_OVER).unref();
  }

  private tooMany(listener: Listener): boolean {
    const now = this.now();
    let window = this.heard.get(listener);
    if (window === undefined || now - window.since >= 1000) {
      window = { since: now, count: 0 };
      this.heard.set(listener, window);
    }
    window.count += 1;
    return window.count > MESSAGES_PER_SECOND;
  }
}

function messageOf(payload: string) {
  try {
    const message = playbackMessage.safeParse(JSON.parse(payload));
    return message.success ? message.data : null;
  } catch {
    return null;
  }
}
