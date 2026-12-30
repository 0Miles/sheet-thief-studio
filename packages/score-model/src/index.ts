// The score document: its schema, reading and writing it, the editing commands and the checks on
// it. No DOM here: the server and the web app share this package.
// The rest of build.ts is the model's own: how the commands put beats in a voice.
export { jsonToDoc } from "./build";
export * from "./changes";
export * from "./chordNames";
export * from "./chordShapes";
export * from "./clipboard";
export * from "./commands";
// The rest of depth.ts is the model's own: how reading and the commands copy a value.
export { dropTooDeep, MAX_VALUE_DEPTH, ownFields, updateWithinDepth, writableCopy } from "./depth";
// How a fragment is checked against the part it goes on stays the model's own.
export { type Dropped, dropFragment, type DropHint, type DropRefusal, type DropTarget } from "./drop";
export * from "./drums";
export * from "./excerpt";
export * from "./flags";
export { grouped, type Loose, tupletLengths } from "./grouping";
export * from "./lyrics";
export * from "./marks";
export * from "./migrations";
export * from "./navigation";
export * from "./phrases";
export * from "./pitch";
export * from "./positions";
export * from "./presets";
export * from "./ranges";
export * from "./read";
export * from "./schema";
export * from "./selection";
export * from "./takenOut";
// The rest of ties.ts is the model's own: the notes tied to one another, as the commands keep them so.
export { dropLooseTies } from "./ties";
// The rest of timedVoice.ts is the model's own: the stored beats of a voice as the commands go through them.
export { type FilledBeat, filledBeats, packedBeats, placeHolding, placesIn, sameTuplet, type TimedBeat } from "./timedVoice";
