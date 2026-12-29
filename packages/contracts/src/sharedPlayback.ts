// Playing a score together (docs/spec/playback.md, section 8; docs/spec/collab.md, section 2.3):
// what a tab and the server tell each other about it, each the JSON payload of a Hocuspocus
// stateless message. The server keeps where playback is and stamps it with its own clock; each tab
// measures how far its clock is from the server's, and plays along.
import { z } from "zod";

/** How long after the server was told to play playback starts, in milliseconds: time for every tab to hear of it and get ready. */
export const SHARED_PLAYBACK_LEAD_MS = 700;

/**
 * How far from its own time the server believes a tab that says from when playback goes on, in
 * milliseconds: one that tells again where playback already is.
 */
export const SHARED_PLAYBACK_AT_WITHIN_MS = 10_000;

/** The slowest and the fastest playback, 1 being the tempo of the score (docs/spec/playback.md, section 1). */
export const PLAYBACK_SPEED_RANGE = { min: 0.25, max: 1.5 } as const;

/** The longest message a tab sends about it: anything longer is not read. */
export const SHARED_PLAYBACK_MESSAGE_MAX = 1000;

/** Where playback is, or is to be: at a place in the music, by its bar's id, and whether it goes on from there. */
export const sharedTransport = z.object({
  playing: z.boolean(),
  place: z.object({ barId: z.string().min(1).max(64), pass: z.int().min(0).max(10_000), offset: z.int().min(0).max(1_000_000) }),
  speed: z.number().min(PLAYBACK_SPEED_RANGE.min).max(PLAYBACK_SPEED_RANGE.max),
});
export type SharedTransport = z.infer<typeof sharedTransport>;

/**
 * Playback shared by the tabs that joined it. `at`: when it is at `place`, by the server's clock in
 * milliseconds; playing, it goes on from there from then on (`at` may still be to come). `listeners`:
 * how many tabs joined.
 */
export const sharedPlayback = sharedTransport.extend({ at: z.number(), listeners: z.int().min(1) });
export type SharedPlayback = z.infer<typeof sharedPlayback>;

/**
 * What a tab sends. `clock`: what time is it, `sent` being the tab's own clock. `join`: play along;
 * where nobody plays together yet, a member's starts it, `from` being where they are. `control`:
 * playback is to be there for everyone, a member's only. `moved`, a member's only: playback goes on
 * as it did, told anew because a change of the score moved it to another time, or it is at the end;
 * `at` by the server's clock, `of` the `at` of what it was told as before: not heard when somebody
 * did something else since. `leave`: play alone again.
 */
export const playbackMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("clock"), sent: z.number() }),
  z.object({ type: z.literal("playbackJoin"), from: sharedTransport.nullable() }),
  z.object({ type: z.literal("playbackControl"), to: sharedTransport }),
  z.object({ type: z.literal("playbackMoved"), of: z.number(), to: sharedTransport, at: z.number() }),
  z.object({ type: z.literal("playbackLeave") }),
]);
export type PlaybackMessage = z.infer<typeof playbackMessage>;

/** The server's answer to `clock`: `sent` as it came, and the server's clock as it answered. */
export const clockNotice = z.object({ type: z.literal("clock"), sent: z.number(), at: z.number() });
export type ClockNotice = z.infer<typeof clockNotice>;

/** Playback shared on this score now; null when there is none. Told to every tab whenever it changes, and to one that connects while there is some. */
export const sharedPlaybackNotice = z.object({ type: z.literal("sharedPlayback"), playback: sharedPlayback.nullable() });
export type SharedPlaybackNotice = z.infer<typeof sharedPlaybackNotice>;
