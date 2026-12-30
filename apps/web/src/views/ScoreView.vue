<script setup lang="ts">
// A score, opened on /collab: a member's by its id (`/scores/:id`), a guest's by its read-only
// link (`/s/:token`, the address staying the link's). On a device that can be typed on, members
// get the edit view: an Owner or an Editor types in it, a Viewer moves the cursor without
// changing anything (docs/spec/views.md, sections 1-4); both play from the cursor's bar and keep
// playback on screen (docs/spec/playback.md, section 4). Anyone else, guests included, gets the
// Read view (section 5): no cursor, a click sends playback there, and playback is always kept on
// screen; narrower than 768 px it shows one part unless told more, its player at the bottom
// (section 7). A member who could type may choose it (`viewing`), and play along with others there
// (docs/spec/playback.md, section 8).
// The parts shown and the zoom are each member's own (section 6). Anyone who is not a member, and
// a link that opens nothing, gets the 404 page.
// Offline, the page keeps going, Yjs merging what was typed once it is back; a reconnection that
// finds the member's rights changed closes the score, for ScorePage to open it anew or leave it
// (docs/spec/collab.md, section 7). A score nobody may change here opens read-only (access.ts).
import { HocuspocusProvider } from "@hocuspocus/provider";
import EyeIcon from "@master/icons-vue/native/16/soft/eye";
import HistoryIcon from "@master/icons-vue/native/16/soft/history";
import PencilIcon from "@master/icons-vue/native/16/soft/pencil";
import SettingsIcon from "@master/icons-vue/native/16/soft/settings";
import XIcon from "@master/icons-vue/native/16/soft/x";
import { AppConfirmDialog } from "@karyl-chan/ui";
import { type ClosedNotice, type CollabTicket, type PhraseSummary, type Role, scoreDetails } from "@studio/contracts";
import { createEditorSession, decideView, type EditorSession, type SessionHint, textEntryEffectOf, type View } from "@studio/score-editor";
import {
  barsWithContent,
  canAddPart,
  type Cursor,
  cursorAt,
  dividedBy,
  docToJson,
  type DropRefusal,
  type Dropped,
  type DropTarget,
  type Flag,
  flagsOf,
  type FlagStop,
  MAX_BEAT_TEXT,
  MAX_LYRIC,
  metaOf,
  nextFlag,
  observeScore,
  type PartKind,
  type PartPresetId,
  type PitchedClef,
  readScore,
  type ScoreChange,
  type ScoreJSON,
  selectedBarIds,
  stillAt,
} from "@studio/score-model";
import { createAlphaTabEngine, type PartMix, type Rect, type ScoreEngine, sharesChannels } from "@studio/score-render";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import { RouterLink } from "vue-router";
import * as Y from "yjs";

import { afterRoleChange, type Closing, openedView, ownChangesOf, type ReadOnlyReason, readOnlyReasonOf, roleCanType, ticketRefusal, whyRefused } from "../access";
import { ApiError, collabTickets, collabUrl, get, guestTicketFor, refusal } from "../api";
import { barPanelOf } from "../barPanel";
import { listenToClipboard } from "../clipboard";
import AppHeader from "../components/AppHeader.vue";
import CalibrationDialog from "../components/CalibrationDialog.vue";
import DisplayControls from "../components/DisplayControls.vue";
import ExportMenu from "../components/ExportMenu.vue";
import DrawFailed from "../components/DrawFailed.vue";
import DrumPads from "../components/DrumPads.vue";
import FlagControls from "../components/FlagControls.vue";
import ChordDialog from "../components/ChordDialog.vue";
import ChordEntry from "../components/ChordEntry.vue";
import InlineTextEntry from "../components/InlineTextEntry.vue";
import LyricEntry from "../components/LyricEntry.vue";
import LyricsDialog from "../components/LyricsDialog.vue";
import MixerControls from "../components/MixerControls.vue";
import NoteToolbar from "../components/NoteToolbar.vue";
import PalettePanel from "../components/PalettePanel.vue";
import PartChooser from "../components/PartChooser.vue";
import PartPanel from "../components/PartPanel.vue";
import PhraseSidebar from "../components/PhraseSidebar.vue";
import PlayerControls from "../components/PlayerControls.vue";
import PropertiesPanel from "../components/PropertiesPanel.vue";
import SavePhraseDialog from "../components/SavePhraseDialog.vue";
import ScoreCursor from "../components/ScoreCursor.vue";
import TitleEditor from "../components/TitleEditor.vue";
import TogetherControls from "../components/TogetherControls.vue";
import { canType, isNarrow, keyPlatform } from "../device";
import { drawFailure } from "../drawFailure";
import { drawnScore } from "../drawnScore";
import { type DisplayOptions, hiddenBut, loadDisplay, loadNarrowParts, saveDisplay, saveNarrowParts, shownParts } from "../display";
import { useEditorOverlay } from "../editorOverlay";
import { useEditorPanels } from "../editorPanels";
import { pageKeys, useEditorState, useToolFocus } from "../editorState";
import { type ExportFormat, exportedFile, saveFile } from "../exportFile";
import { measureEditView } from "../measureHook";
import { lockWhenReadOnly, noticeOf, stopWhenClosed } from "../notices";
import { partMix, type PlaybackOptions, saveMix, savePlayback, type ScoreMix, startPlayback } from "../mixer";
import { type DropSpot, dropSpotOf, phraseContents } from "../phraseSidebar";
import { barsOfPart, FLAG_STROKE, flagMarksOf, type FlagMark, STRUCTURE_STROKE } from "../overlay";
import { hasOwnKeys } from "../ownKeys";
import { afterPopup, fromOpenList } from "../popups";
import { joinPresence, localStateOf, membersOf, type Peer, type PeerMark, peerMarksOf, type PresenceLink, selectionBoxes, TAG } from "../presence";
import { barsToSave, type BarsToSave } from "../savePhrase";
import { useReadMark } from "../readMark";
import { useNotice } from "../sayAnew";
import { strings } from "../strings";
import { type SoundUpdates, soundUpdates } from "../sound";
import { useSessionStore } from "../stores/session";
import type { RestoreTarget } from "../restore";
import { followTheme, scoreFontOf } from "../scoreColors";
import { useScorePlayback } from "../scorePlayback";
import { useScorePointer } from "../scorePointer";
import { useSharedPlayback } from "../sharedPlayback";
import { exposeForTests } from "../testHook";
import type { LyricsKept } from "../wordDialogs";
import NotFoundView from "./NotFoundView.vue";
import { fontDirectory, soundFontUrl } from "../served";

/**
 * One of the two: a member's score id, or a guest's link token; and what to say first, when the
 * score was opened anew. `readOnly`: why it opens read-only from the start, locked on this page
 * before it was opened anew. `viewing`: the member chose the Read view. `lyricsKept`: what they
 * typed in the dialog of lyrics, kept while the score is opened anew.
 */
const props = defineProps<{ id?: string; token?: string; notice?: string; readOnly?: ReadOnlyReason; viewing?: boolean; lyricsKept: LyricsKept }>();
/** `closed`: the score is to be opened anew, or left; `stopped`: the server closed the connection for good, the page saying why. */
const emit = defineEmits<{ closed: [closing: Closing]; stopped: [] }>();
const text = strings.score;
/** Whether the score could not be drawn (`drawFailure`). */
const { failed: drawFailed, watch: watchDrawing, retry: retryDrawing } = drawFailure();
const isGuest = props.token !== undefined;
/** Who is logged in here: their own other tabs are not listed among the members present. */
const account = useSessionStore();

/** What opening the score needs: its id, title and the role in it (null for a guest), and a ticket for every connection. */
interface Opening {
  scoreId: string;
  title: string;
  role: Role | null;
  ticket: () => Promise<string>;
}

/**
 * A member's score: a new ticket for every connection, reconnections included (ADR 0005), with
 * the role as it is now. The server closes the connections of a member whose rights changed, so
 * a reconnection is where the page learns of it: a session ended (401), a member removed or a
 * score deleted (404), a role that can no longer type, or now can, close the score before the
 * ticket is shown, so that nothing of this document reaches the server any more.
 */
async function asMember(id: string): Promise<Opening> {
  const details = await get(`/api/scores/${id}`, scoreDetails);
  let role = details.role;
  const newTicket = collabTickets(id);
  const ticket = async () => {
    let given: CollabTicket;
    try {
      given = await newTicket();
    } catch (error) {
      const refusal = ticketRefusal(error);
      if (refusal !== null) close({ kind: refusal });
      throw error;
    }
    if (given.role !== role) {
      const said = text.roleChanged(strings.home.roles[given.role]);
      if (afterRoleChange(role, given.role) === "reopen") {
        close({ kind: "reopen", notice: said });
        throw new Error(`the role on this score is now ${given.role}: opened anew`);
      }
      // An Owner made an Editor by a transfer, or the other way: still typing, on the same document.
      role = given.role;
      notice.value = said;
    }
    return given.ticket;
  };
  return { scoreId: id, title: details.title, role, ticket };
}

const opening = ref<Opening | null>(null);
/** A guest's link stopped opening the score (revoked, or made anew) while the page was open. */
const gone = ref(false);
/** Why the server closed this tab's connection for good (its `closed` notice); null while it has not. */
const closedBecause = ref<ClosedNotice["reason"] | null>(null);

/**
 * A guest's: the link gives the score's id with a first ticket; every later connection asks the
 * link for a new one. A 404 then means the link is gone; any other failure (too many tickets, the
 * server restarting) is passing, and the provider tries again once its socket times out.
 */
async function asGuest(token: string): Promise<Opening> {
  const guest = await guestTicketFor(token);
  let first: string | null = guest.ticket;
  const ticket = async () => {
    const given = first;
    first = null;
    if (given !== null) return given;
    try {
      return (await guestTicketFor(token)).ticket;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) gone.value = true;
      throw error;
    }
  };
  return { scoreId: guest.scoreId, title: guest.title, role: null, ticket };
}
const syncText = isGuest ? strings.guest.sync : text.sync;
const notFound = ref(false);
/** What to say when the score could not be asked for, for a reason other than not being found; null while all is well. */
const loadError = ref<string | null>(null);
/**
 * The score is drawn: e2e tests wait for `data-ready` (docs/spec/testing.md, section 2). Not while
 * its renderer starts over (a retry); drawn again, the score is back where it was scrolled to.
 */
const { ready, watch: watchDrawn } = drawnScore({
  end: () => end.value,
  focus: () => focusScore(),
  scrollTop: () => scroller.value?.scrollTop ?? null,
  scrollTo: (top) => scrollTo(top),
  place: () => updateOverlay(),
});
/** `syncing` while a change made here has not reached the server yet. */
const sync = ref<"syncing" | "synced" | "offline">("syncing");
/** The browser says it is online. While it is not, the page is offline, whatever the provider is trying. */
const online = ref(navigator.onLine);
/** What the indicator shows (`data-sync`): offline throughout, while the browser is, and not only between the provider's attempts. */
const shownSync = computed(() => (online.value ? sync.value : "offline"));
/** Why nobody may change the score here, whatever their role; null while they may (access.ts). */
let readOnlyBecause: ReadOnlyReason | null = props.readOnly ?? null;
const view = ref<View | null>(null);
/** One of the two edit views: the cursor and the keys of the score are there. */
const editing = computed(() => view.value === "editable" || view.value === "readOnlyEdit");
const reading = computed(() => view.value === "read");
/** The Read view of a window narrower than 768 px: the first part unless told more, the player at the bottom. */
const narrow = computed(() => reading.value && isNarrow());
/** The member's own display options of this score, as stored in this browser. */
const display = ref<DisplayOptions>({ hidden: [], scale: 1 });
/** The parts the narrow Read view shows; none until the score is there. */
const narrowParts = ref<string[]>([]);
/** The score's id, once it is opened (a guest's page learns it from the link): its display options are stored under it. */
let scoreId = "";
/** The parts the renderer was asked to show, in the score's order (`data-parts`, for the e2e tests). */
const shown = shallowRef<string[]>([]);
/** The narrow Read view's drawer, with the options that do not fit in its bars, is open. */
const drawerOpen = ref(false);
/** A notice for the member, shown above the score, never over it; null when there is none. */
const { notice, say } = useNotice(props.notice ?? null);
const host = ref<HTMLElement>();
const scroller = ref<HTMLElement>();
/** Under the score, the +bar button: shown of a score drawn, or of one with no bars. */
const end = ref<HTMLElement>();
/** The keyboard back on the score, where it is. */
function focusScore(): void {
  afterPopup(() => scroller.value?.focus({ preventScroll: true }));
}
/** The keyboard on the score as it opens, but not from the search in the header, which is there before: what is typed on in it would go into the score. */
function focusOpened(): void {
  if (document.activeElement?.closest("[role=search]") == null) focusScore();
}
const score = shallowRef<ScoreJSON | null>(null);
/** The parts of the score, to choose from. */
const parts = computed(() => score.value?.parts ?? []);
/** What is wrong in the score, recomputed from the whole score at every change, never stored (docs/spec/flags.md, section 3). */
const flags = shallowRef<Flag[]>([]);
/** Where the flags of the parts shown are drawn, out of the reserved areas: a box on a bar, a mark on a note. */
const flagMarks = shallowRef<FlagMark[]>([]);
/** Where the next flag's key or button last took the cursor, while it is still there. */
const flagStop = shallowRef<FlagStop | null>(null);
/** What the session tells, and what the toolbar, the panels and the keys do with it. */
const { presence, target, mark, input, inputting, canUndo, canRedo, voice, selected, cursorKind, keyOf, follow, run, press, paletteEvents, propertiesEvents, wordDialogs } = useEditorState({
  session: () => session,
  score,
  platform: keyPlatform(),
  tell: say,
  lyricsKept: props.lyricsKept,
});
const { chordEditing, lyricsPlacing, lyricsDraft, lyricsVerse } = wordDialogs;
/** A press in the note toolbar, on the drum pads or on a button of the palette or the properties. */
const { runTool, onToolClick, onPanelClick } = useToolFocus(run, focusScore);
/**
 * The panels: the palette, the properties and the drum pads in the editable view only, and at the
 * right in place of the properties the panel of the parts (docs/spec/commands.md, 7.1 and 7.2) and
 * the phrase sidebar (docs/spec/phrases.md, section 6), in the editable view too, or the mixer, in
 * any view but the narrow Read view, whose drawer has it.
 */
const { side, propertiesOpen, paletteOpen, drumPadsOpen, onDrums, toggleProperties, closeProperties, togglePalette, closePalette, toggleDrumPads, closeDrumPads, toggleSide, closeSide } = useEditorPanels({
  editable: () => view.value === "editable",
  kind: () => cursorKind.value,
  inputting: () => inputting.value,
  properties: useTemplateRef<InstanceType<typeof PropertiesPanel>>("propertiesPanel"),
  palette: useTemplateRef<InstanceType<typeof PalettePanel>>("palettePanel"),
  focusScore,
});
const partsOpen = computed(() => side.value === "parts");
const mixerOpen = computed(() => side.value === "mixer");
const sidebarOpen = computed(() => side.value === "phrases");
const mixerPanel = useTemplateRef<HTMLElement>("mixerPanel");

/** A panel only the editable view has, by its button or its key. */
function toggleEditSide(panel: "parts" | "phrases"): void {
  if (view.value === "editable") toggleSide(panel);
}

/** The mixer by its button or its key: opened, it has the keyboard. The narrow Read view has it in its drawer. */
function toggleMixer(): void {
  if (view.value === null || narrow.value) return;
  toggleSide("mixer");
  if (mixerOpen.value) void nextTick(() => mixerPanel.value?.focus());
}

/** Esc in the mixer closes it, as it does every panel. */
function onMixerKey(event: KeyboardEvent): void {
  if (fromOpenList(event) || textEntryEffectOf(event, keyPlatform()) !== "cancelEntry") return;
  event.preventDefault();
  closeSide();
}

/** The other tabs on the score (docs/spec/views.md, section 8); never any for a guest, who takes no part in the presence. */
const peers = shallowRef<Peer[]>([]);
/** Where the other tabs' cursors, name tags and selections are drawn, out of the reserved areas. */
const peerMarks = shallowRef<PeerMark[]>([]);
/** The members present, each once however many tabs they have open; not oneself. */
const members = computed(() => membersOf(peers.value, account.me?.accountId ?? null));
/** The areas no overlay may cover, as of the last drawing; each gets an invisible marker, for the e2e tests. */
const reserved = shallowRef<Rect[]>([]);
/** The session of the edit views, which have a cursor; not that of the Read view, which only undoes. */
const editSession = (): EditorSession | undefined => (editing.value ? session : undefined);
/** One's own cursor and selection over the score, and the boxes typed in over it. */
const overlay = useEditorOverlay({ session: editSession, renderer: () => engine?.renderer, reserved: () => reserved.value, scroller, tell: say, reveal: (box) => revealEntry(box), focusScore });
const { cursorRect, staffRect, selectionRects, markRects, structureRects, textEntry, onPropertiesFocus, closeText, chords, lyrics } = overlay;
const { request: chordRequest, turn: chordTurn, rect: chordRect } = chords;
const { request: lyricRequest, turn: lyricTurn, rect: lyricRect } = lyrics;
/** The mouse on the score: a click selects, or in input mode writes the note shown under the pointer. */
const { preview, onPointerdown, onDblclick, onPointermove, hidePreview, updatePreview } = useScorePointer({
  session: editSession,
  renderer: () => engine?.renderer,
  score,
  scroller,
  host,
  reserved: () => reserved.value,
  focusScore,
});
/** The mark tapped in the Read view, which has no cursor: a box round it, and its name under the score. */
const readMark = useReadMark({ renderer: () => engine?.renderer, score, division: (barId) => dividedBy(doc, barId), shown, host, reserved: () => reserved.value });
const { name: readMarkName } = readMark;
const {
  playerState,
  stopped,
  playingBar,
  playheadRect,
  isFollowing,
  showPlayback,
  pause,
  togglePlay,
  stop,
  retrySound,
  cursorMoved,
  stopFollowing,
  scrollTo,
  onScroll,
  reveal,
  revealEntry,
  attach: attachPlayer,
} = useScorePlayback({
  scroller,
  reserved: () => reserved.value,
  // The edit views play from the start of the cursor's bar (docs/spec/playback.md, section 4); the
  // Read view from where playback is.
  startTick: (player) => {
    if (!editing.value) return null;
    const at = session?.cursor ?? null;
    return (at && player.tickOf(at.barId)) ?? 0;
  },
  reading: () => reading.value,
  // Under the versions page: stopped as it went there (`stepAside`), and never scrolled to follow.
  hidden: () => aside,
});
/** The member's settings of every score, kept in this browser (docs/spec/playback.md, section 1). */
const playback = ref<PlaybackOptions>({ metronome: false, countIn: false, whilePlaying: "a" });
/** The member's mix and speed of this score, kept in this browser under its id. */
const mix = shallowRef<ScoreMix>({ parts: new Map(), speed: 1 });
/** Behaviour (b): what plays is the score before a change (docs/spec/views.md, section 10). */
const behind = ref(false);
/** When the sound is made again after a change of content (docs/spec/playback.md, section 3). */
let sound: SoundUpdates | undefined;
/** Playing along with the others on the score, in the Read view (docs/spec/playback.md, section 8). */
const together = useSharedPlayback({
  send: (message) => provider?.sendStateless(JSON.stringify(message)),
  isMember: !isGuest,
  own: () => ({ speed: mix.value.speed, countIn: playback.value.countIn }),
});
const { playback: sharedPlayback, joined: playsAlong, canControl } = together;
/** It can be joined, or started by a member. */
const canJoin = computed(() => shownSync.value !== "offline" && (sharedPlayback.value !== null || !isGuest));
/** The mix as the mixer shows it: playing along, at everyone's speed. */
const shownMix = computed<ScoreMix>(() => (playsAlong.value && sharedPlayback.value ? { ...mix.value, speed: sharedPlayback.value.speed } : mix.value));

/** Playing along, a change of the score is heard at once: a tab that kept its old sound would be elsewhere in the music. */
const soundMode = () => (playsAlong.value ? "a" : playback.value.whilePlaying);
watch(playsAlong, () => sound?.setMode(soundMode()));

/** Play along: tell everyone's playback what the member asked for, or the member why not. */
function askEveryone(ask: () => void): void {
  if (canControl.value) ask();
  else say(isGuest ? text.together.guestCannot : text.together.offline);
}

/** Play or pause, by the button or the key: everyone's playback, playing along. */
function onPlayPause(): void {
  if (playsAlong.value) askEveryone(together.toggle);
  else togglePlay();
}

function onStop(): void {
  if (playsAlong.value) askEveryone(together.stop);
  else stop();
}

const calibrating = ref(false);
/** Measure the delay of the sound: in silence, unless everyone plays, whom this does not stop. */
function onCalibrate(): void {
  if (!playsAlong.value) pause();
  calibrating.value = true;
}

/** A click on the Read view, at a tick of the sound. */
function onSeek(tick: number): void {
  if (playsAlong.value) askEveryone(() => together.seek(tick));
  else engine?.player.seek(tick);
}

const doc = new Y.Doc();
/** What this tab wrote that the server may not have: said when the score is opened anew without it. */
const ownChanges = ownChangesOf(doc);
let engine: ScoreEngine | undefined;
/** Stop drawing the score in the theme's colours as it changes. */
let stopTheme: (() => void) | undefined;
let provider: HocuspocusProvider | undefined;
let session: EditorSession | undefined;
/** The versions page is shown over this score, hidden under it (ScorePage). */
let aside = false;
/** An Owner or an Editor, whatever the view: they may restore a version here. */
const mayChange = (): boolean => opening.value?.role != null && roleCanType(opening.value.role);
/** This tab in the presence: a member's, once the provider is made. */
let presenceLink: PresenceLink | null = null;
let stopObserving: (() => void) | undefined;
const hideFromTests = exposeForTests({
  // Once open, as this page holds it: what was typed offline too.
  scoreJson: () => (stopObserving !== undefined ? docToJson(doc) : null),
  cursor: () => session?.cursor ?? null,
  flags: () => flags.value,
  player: () => engine?.player.settings() ?? null,
  tick: () => engine?.player.position.tick ?? null,
  writeMeta: (field, json) => metaOf(doc).set(field, JSON.parse(json)),
});
const measurement = measureEditView({
  doc,
  engine: () => engine,
  synced: isSynced,
  cursor: () => session?.cursor ?? null,
  moveCursor: (cursor) => session?.moveTo(cursor),
});

/** Draw the cursor and the selection again, where they are now: when they moved, or after a drawing. */
function placeCursor(): void {
  overlay.place();
  updateLoop();
}

// Closed with the keyboard in it, the panel leaves no bars outlined.
watch(propertiesOpen, (open) => {
  if (!open) onPropertiesFocus();
});

// The pads take their room from the score, which then keeps the cursor in sight.
watch(
  drumPadsOpen,
  (open) => {
    if (open && !isFollowing()) reveal(overlay.shownRect());
  },
  { flush: "post" },
);

/**
 * Draw the other tabs again: when their presence changed, or after a drawing, their places
 * settled in the score as it is now (a beat written over, a bar deleted).
 */
function placePeers(): void {
  peerMarks.value = engine === undefined ? [] : peerMarksOf(engine.renderer, doc, peers.value, reserved.value);
}

/** Tell the other tabs where this one is: the view's mode, and in the edit views the cursor and the selection. */
function tellPresence(): void {
  if (presenceLink === null || view.value === null) return;
  // On the versions page, the score under it: reading, with no cursor (docs/spec/collab.md, 8.5).
  presenceLink.tell(localStateOf(aside ? "read" : view.value, session?.presence() ?? { cursor: null, selection: null }));
}

/**
 * The selection is the loop (docs/spec/playback.md, section 4): set again whenever the selection
 * moves or the sound changes, the ticks of a selection being those of the sound in place.
 */
function updateLoop(): void {
  if (engine === undefined || !editing.value) return;
  const selection = session?.selection ?? null;
  engine.player.setLoop(selection && engine.player.loopOf(selection));
}

/** What the mixer says of the loop: the bars of the selection; null in the Read view, which has none. */
const loopText = computed(() => {
  const json = score.value;
  if (!editing.value || json === null) return null;
  const selection = presence.value.selection;
  if (selection === null) return text.mixer.loopNone;
  const barIds = selectedBarIds(json, selection);
  const first = json.bars.findIndex((bar) => bar.id === barIds[0]) + 1;
  const range = [first, first + barIds.length - 1] as const;
  return selection.kind === "beats" ? text.mixer.loopBeats(...range) : text.mixer.loopBars(...range);
});

/** The parts as the mixer lists them, and whether each shares its channels with another (playback.md, section 5). */
const mixerParts = computed(() => {
  const shared = sharesChannels(parts.value.map((part) => part.kind));
  return parts.value.map((part, index) => ({ id: part.id, name: part.name, shared: shared[index] === true }));
});

function onPartMix(partId: string, change: Partial<PartMix>): void {
  const next = { ...partMix(mix.value, partId), ...change };
  const mixed = new Map(mix.value.parts).set(partId, next);
  mix.value = { ...mix.value, parts: mixed };
  saveMix(scoreId, mix.value);
  const player = engine?.player;
  if (change.mute !== undefined) player?.setMute(partId, next.mute);
  if (change.solo !== undefined) player?.setSolo(partId, next.solo);
  if (change.volume !== undefined) player?.setVolume(partId, next.volume);
}

function onSpeed(speed: number): void {
  // Everyone's, playing along: the member's own is kept for after it.
  if (playsAlong.value) {
    askEveryone(() => together.setSpeed(speed));
    return;
  }
  mix.value = { ...mix.value, speed };
  saveMix(scoreId, mix.value);
  engine?.player.setSpeed(speed);
}

function onPlayback(change: Partial<PlaybackOptions>): void {
  playback.value = { ...playback.value, ...change };
  savePlayback(playback.value);
  if (change.metronome !== undefined) engine?.player.setMetronome(change.metronome);
  // A count-in would part this tab from those it plays along with: from when it plays alone.
  if (change.countIn !== undefined && !playsAlong.value) engine?.player.setCountIn(change.countIn);
  if (change.whilePlaying !== undefined) sound?.setMode(soundMode());
}

/** What the properties panel shows of the cursor's bar, or of the bars selected; null while it is closed. */
const bar = computed(() => (propertiesOpen.value && score.value !== null ? barPanelOf(score.value, presence.value) : null));

/** The part the member asked to delete, while the page asks them first; null otherwise. */
const deleting = ref<string | null>(null);
/** The title bar is being changed. */
const editingTitle = ref(false);

/** The title as shown: 「未命名」 for one read as empty (docs/spec/schema.md, section 2). */
const shownTitle = computed(() => {
  const title = score.value?.title ?? opening.value?.title;
  if (title === undefined) return loadError.value ? text.unavailable : strings.loading;
  return title === "" ? text.untitled : title;
});

/** Whether a part of each kind may still be added (docs/spec/commands.md, 7.1), as of the score drawn last. */
const canAdd = computed<Record<PartKind, boolean>>(() => {
  // Read again whenever the score changes.
  void score.value;
  return { fretted: canAddPart(doc, "fretted"), percussion: canAddPart(doc, "percussion"), pitched: canAddPart(doc, "pitched") };
});

/** What the page asks before a part is deleted: its name and how many bars it holds something in. */
const deletion = computed(() => {
  const json = score.value;
  const part = json?.parts.find((each) => each.id === deleting.value);
  return json && part ? { name: part.name || text.untitled, bars: barsWithContent(json, part.id) } : null;
});

// The part asked about is gone (another member deleted it): the question goes, and does not come
// back by itself if the part does (an undo).
watch(deletion, (asked) => {
  if (asked !== null) return;
  deleting.value = null;
  // The part went with the button that asked, whoever deleted it: the keyboard is not left with nothing.
  afterPopup(() => {
    if (document.activeElement === document.body) focusScore();
  });
});

/** The contents of the phrases previewed and dropped, each asked for once per revision. */
const contents = phraseContents();
/** The phrase dragged from the sidebar, while it is. */
const dragged = shallowRef<PhraseSummary | null>(null);
/** Where the phrase dragged would go now, and the boxes drawn there, out of the reserved areas. */
const dropSpot = shallowRef<DropSpot | null>(null);
const dropRects = shallowRef<Rect[]>([]);
/** The cursor's part, which the phrases the sidebar lists fit. */
const cursorPart = computed(() => score.value?.parts.find((part) => part.id === presence.value.cursor?.partId));

/**
 * What a drop tells the member, no dialog (docs/spec/commands.md, 5.7): why nothing went in, or its
 * hints; a drop with nothing to tell takes away what an earlier one said.
 */
function tellDrop(result: Dropped | DropRefusal | null): void {
  if (result === null) return;
  if (typeof result === "string") say(text.phraseSidebar.refused[result]);
  else if (result.hints.length > 0) say(result.hints.map((hint) => text.phraseSidebar.hints[hint]).join("；"));
  else notice.value = null;
}

/** Drop a phrase on a bar of a part, once its content is here: one command, undone with Ctrl+Z. */
async function dropPhrase(phrase: PhraseSummary, target: DropTarget): Promise<void> {
  let fragment;
  try {
    fragment = await contents.of(phrase);
  } catch (failure) {
    say(refusal(failure));
    return;
  }
  if (session === undefined || view.value !== "editable") return;
  tellDrop(session.drop(target, fragment));
}

/** Enter in the sidebar: the phrase goes on the cursor's bar, of the cursor's part. */
function dropAtCursor(phrase: PhraseSummary): void {
  const at = session?.cursor;
  if (at == null) return;
  void dropPhrase(phrase, { partId: at.partId, barId: at.barId });
}

function onDrag(phrase: PhraseSummary | null): void {
  dragged.value = phrase;
  if (phrase === null) forgetDropSpot();
}

function forgetDropSpot(): void {
  dropSpot.value = null;
  dropRects.value = [];
}

/** Where on the score the pointer is, while a phrase is dragged: the bar `hitTest` gives, and whether it can go there. */
function spotAt(event: DragEvent): DropSpot | null {
  const phrase = dragged.value;
  if (phrase === null || engine === undefined || host.value === undefined || score.value === null) return null;
  const box = host.value.getBoundingClientRect();
  return dropSpotOf(score.value, engine.renderer.hitTest(event.clientX - box.left, event.clientY - box.top)?.cursor ?? null, phrase);
}

/**
 * A phrase dragged over the score: the bars it would replace are drawn, or the bar of a part of
 * another kind, marked as one it cannot be dropped on (no drop is let through there).
 */
function onDragOver(event: DragEvent): void {
  if (dragged.value === null) return;
  const spot = spotAt(event);
  if (spot !== null && !spot.refused) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  } else if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
  const before = dropSpot.value;
  if (spot !== null && before !== null && spot.partId === before.partId && spot.barId === before.barId) return;
  dropSpot.value = spot;
  const part = parts.value.find(({ id }) => id === spot?.partId);
  dropRects.value = spot === null || part === undefined || engine === undefined ? [] : selectionBoxes(engine.renderer, barsOfPart(part, spot.barId, spot.last), reserved.value);
}

/** Out of the score, not into something on it. */
function onDragLeave(event: DragEvent): void {
  if (event.relatedTarget instanceof Node && scroller.value?.contains(event.relatedTarget)) return;
  forgetDropSpot();
}

function onDrop(event: DragEvent): void {
  const phrase = dragged.value;
  const spot = spotAt(event);
  forgetDropSpot();
  dragged.value = null;
  if (phrase === null || spot === null || spot.refused) return;
  event.preventDefault();
  // The score has the keyboard: Ctrl+Z undoes the drop.
  focusScore();
  void dropPhrase(phrase, { partId: spot.partId, barId: spot.barId });
}

function onAddPart(preset: PartPresetId, tuning: number[] | undefined): void {
  session?.addPart(preset, tuning);
}

function onMovePart(partId: string, after: string | null): void {
  session?.movePart(partId, after);
}

/** Deleting a part asks first, deleting bars does not: a part takes a whole instrument with it (docs/spec/commands.md, 7.1). */
function confirmDelete(): void {
  const partId = deleting.value;
  closeDeletion();
  if (partId !== null) session?.deletePart(partId);
}

/** The question is answered, either way: the score has the keyboard again. */
function closeDeletion(): void {
  deleting.value = null;
  focusScore();
}

function onPartName(partId: string, name: string): void {
  session?.setPartName(partId, name);
}

function onTuning(partId: string, tuning: number[]): void {
  session?.setTuning(partId, tuning);
}

function onCapo(partId: string, capo: number): void {
  session?.setCapo(partId, capo);
}

function onProgram(partId: string, program: number): void {
  session?.setProgram(partId, program);
}

function onClef(partId: string, staff: number, clef: PitchedClef): void {
  session?.setClef(partId, staff, clef);
}

/** The title bar's form: each of the title and the artist that changed is one command. */
function applyTitle(title: string, artist: string): void {
  editingTitle.value = false;
  if (title !== score.value?.title) session?.setTitle(title);
  if (artist !== (score.value?.artist ?? "")) session?.setArtist(artist);
  focusScore();
}

function cancelTitle(): void {
  editingTitle.value = false;
  focusScore();
}

/**
 * Bars may be saved as a phrase (docs/spec/phrases.md, section 3): in either edit view, a Viewer's
 * too, once a range of bars is selected; never a range of beats. A guest has no edit view, nor a
 * library to save to.
 */
const selectedBars = computed(() => {
  const json = score.value;
  // One source for the button and for what it saves: the selection as the session last said it, in the score drawn last.
  return editing.value && json !== null ? barsToSave(json, presence.value.selection, flags.value) : null;
});
/** The bars being saved as a phrase, as they were when the member asked; null while the dialog is closed. */
const savingPhrase = shallowRef<BarsToSave | null>(null);

/**
 * The toolbar's button: the bars selected, as they are now, wait in the dialog for a name. Without
 * a range of bars it stays where it is in the keys' order, saying why, and does nothing.
 */
function openSavePhrase(): void {
  if (selectedBars.value !== null) savingPhrase.value = selectedBars.value;
}

function closeSavePhrase(): void {
  savingPhrase.value = null;
  focusScore();
}

function onPhraseSaved(name: string): void {
  // What could not be read in those bars was left out: said, the score flagging where.
  notice.value = savingPhrase.value?.skipped ? strings.savePhrase.savedSkipping(name) : strings.savePhrase.saved(name);
  closeSavePhrase();
}

/** Draw the overlay again after a drawing: the reserved areas, and where the flags are, change only then. */
function updateOverlay(): void {
  if (engine === undefined) return;
  reserved.value = engine.renderer.reservedRects();
  flagMarks.value = flagMarksOf(engine.renderer, flags.value, parts.value.filter(({ id }) => shown.value.includes(id)), reserved.value);
  placeCursor();
  readMark.place();
  updatePreview();
  placePeers();
  showPlayback(engine.player.heard.tick);
}

/** A button of the toolbar did its work: the score has the keyboard again. */
function onToolbar(action: () => void): void {
  action();
  focusScore();
}

/** The score as drawn last, downloaded as a file (docs/spec/import-export.md, section 3). */
function exportAs(format: ExportFormat): void {
  if (score.value === null) return;
  try {
    saveFile(exportedFile(score.value, format));
  } catch {
    // A projection alphaTab cannot write: nothing to save, and the member is told.
    say(text.export.failed);
  }
}

function draw(change: ScoreChange): void {
  if (engine === undefined) return;
  // A score of a newer schema, as synced at first or as a newer server migrated it since.
  const lockedBy = readOnlyReasonOf(doc);
  if (lockedBy !== null) lockReadOnly(lockedBy);
  const startedAt = performance.now();
  const { score: json, invalid } = readScore(doc);
  const readAt = performance.now();
  score.value = json;
  // From the whole score: a tie can be dangling for a change in the bar before (docs/spec/flags.md, section 3).
  flags.value = flagsOf(json, invalid);
  measurement.drawing(startedAt, readAt);
  forgetStaleStop();
  if (change.kind === "structure") {
    // A new set of bars or parts is a new model for the engine, which makes its sound itself.
    if (narrow.value) keepNarrowParts(json);
    shown.value = partsToShow(json);
    engine.renderer.setScore(json, shown.value);
    sound?.remade();
    session?.hide(partsHidden());
    return;
  }
  engine.renderer.patchBars(json, [...change.barIds]);
  // Another member's changes are heard as one's own are (docs/spec/playback.md, section 3).
  sound?.changed();
}

/** The first place of a bar of a part (the first bar when left out); null when either is not in the score. */
function firstCursor(json: ScoreJSON, partId: string | undefined, barId = json.bars[0]?.id): Cursor | null {
  const part = json.parts.find((each) => each.id === partId);
  // On the line the part starts on (`startLine`, docs/spec/commands.md, section 2).
  return part && barId ? cursorAt(doc, part.id, barId) : null;
}

/** The narrow Read view's parts, as far as the score has them; with none left, those chosen last here, or the first. */
function keepNarrowParts(json: ScoreJSON): void {
  const ids = json.parts.map((part) => part.id);
  const left = ids.filter((id) => narrowParts.value.includes(id));
  narrowParts.value = left.length > 0 ? left : loadNarrowParts(scoreId, ids);
}

/** The parts to show: those chosen in the narrow Read view, or all but those the member hid. */
function partsToShow(json: ScoreJSON): string[] {
  return narrow.value ? narrowParts.value : shownParts(json.parts.map((part) => part.id), display.value.hidden);
}

/** Show the parts the options say now, if they are not those shown already. */
function showChosenParts(): void {
  const json = score.value;
  if (engine === undefined || json === null) return;
  const next = partsToShow(json);
  if (next.join() === shown.value.join()) return;
  shown.value = next;
  engine.renderer.showParts(next);
  session?.hide(partsHidden());
}

/** The parts not shown: the session moves to none of them and changes none, for the member would not see it (docs/spec/views.md, section 6). */
function partsHidden(): string[] {
  return parts.value.map((part) => part.id).filter((id) => !shown.value.includes(id));
}

function saveOptions(): void {
  saveDisplay(scoreId, display.value);
}

/** The member chose the parts to show, for themselves: kept for the next time this score is opened here. */
function onShowParts(partIds: string[]): void {
  onToolbar(() => {
    if (narrow.value) {
      narrowParts.value = partIds;
      saveNarrowParts(scoreId, partIds);
    } else {
      display.value = { ...display.value, hidden: hiddenBut(parts.value.map((part) => part.id), partIds, display.value.hidden) };
      saveOptions();
    }
    showChosenParts();
  });
}

function onScale(scale: number): void {
  onToolbar(() => {
    display.value = { ...display.value, scale };
    saveOptions();
    engine?.renderer.setScale(scale);
  });
}

/** The cursor moved off the flag it was taken to, or the flag was fixed: its words go. */
function forgetStaleStop(): void {
  if (!stillAt(flagStop.value, session?.cursor ?? null, flags.value)) flagStop.value = null;
}

/**
 * Shift+F8, or the toolbar's button: the cursor goes to the next flag of the parts shown (docs/spec/
 * flags.md, section 4), and the page with it, as after any key.
 */
function goToNextFlag(): void {
  stopFollowing();
  if (!editing.value || session === undefined || score.value === null) return;
  // Before the cursor moves: a field of the properties is applied to the beat it was typed for.
  focusScore();
  const stop = nextFlag(score.value, flags.value, session.cursor, { stopped: flagStop.value, partIds: shown.value });
  if (stop === null) return;
  flagStop.value = stop;
  session.moveTo(stop.cursor);
}

/** Tell the member why a command did nothing, or not all of it. */
function tellHint(hint: SessionHint): void {
  notice.value = text.hints[hint];
}

function startEditing(json: ScoreJSON): void {
  session = createEditorSession(doc, { platform: keyPlatform(), cursor: firstCursor(json, shown.value[0]), hidden: partsHidden(), readOnly: view.value === "readOnlyEdit" });
  follow(session);
  session.onPresence(() => {
    tellPresence();
    forgetStaleStop();
    placeCursor();
    cursorMoved();
    // While playback is followed, the page stays with it (a click moves the cursor where the member looks).
    if (!isFollowing()) reveal(overlay.shownRect());
  });
  session.onInput(() => {
    overlay.place();
    updatePreview();
  });
  session.onRefused(() => {
    const why = whyRefused(readOnlyBecause, mayChange());
    notice.value = why === "viewer" ? text.viewerCannotEdit : text.readOnly[why];
  });
  session.onHint(tellHint);
  session.onEditText(overlay.openText);
  session.onEditChord(chords.open);
  session.onEditLyric(lyrics.open);
  tellPresence();
  // The first drawing may be laid out already: the cursor it starts with is drawn now.
  placeCursor();
  // The score has the keyboard from the start.
  focusOpened();
}

function start(): void {
  if (stopObserving !== undefined || engine === undefined) return;
  draw({ kind: "structure" });
  stopObserving = observeScore(doc, draw);
  if (editing.value && score.value) {
    startEditing(score.value);
    return;
  }
  // The Read view of an Owner or an Editor (a device that cannot be typed on): a session with no
  // cursor, for a version restored here to be undone and done again by key (docs/spec/collab.md, 8.5).
  // Not in the view mode a member chose, which changes nothing: they leave it to do that.
  if (mayChange() && readOnlyBecause === null && !viewOnly()) {
    session = createEditorSession(doc, { platform: keyPlatform(), cursorless: true });
    session.onHint(tellHint);
  }
  // Space plays and pauses in the Read view too.
  focusOpened();
}

/** The member chose the Read view where they could type, and may leave it. */
function viewOnly(): boolean {
  return props.viewing && canType();
}

/** The keys that are the page's own, wherever in it they are pressed. */
const onPageKey = pageKeys(keyPlatform(), () => cursorKind.value, {
  playPause: onPlayPause,
  nextFlag: goToNextFlag,
  properties: toggleProperties,
  palette: togglePalette,
  drumPads: toggleDrumPads,
  mixer: toggleMixer,
  partsPanel: () => toggleEditSide("parts"),
  phraseSidebar: () => toggleEditSide("phrases"),
});

/** A tap on the Read view, or a click: the engine tells where on the score it is (`onSeek`). */
function onTap(event: MouseEvent): void {
  if (!reading.value || hasOwnKeys(event)) return;
  focusScore();
  readMark.tap(event);
}

// Its name takes its room from under the score, where the mark tapped may be.
watch(
  () => readMarkName.value !== null,
  () => {
    const [element, last] = [scroller.value, readMark.boxes.value.at(-1)];
    if (element && last && last.y < element.scrollTop + element.clientHeight && last.y + last.height > element.scrollTop + element.clientHeight) reveal(last);
  },
  { flush: "post" },
);

function onKey(event: KeyboardEvent): void {
  // A button on the page (+bar, the retry) has its own keys.
  if (hasOwnKeys(event) || onPageKey(event, true)) return;
  if (readMark.mark.value !== null && textEntryEffectOf(event, keyPlatform()) === "cancelEntry") {
    readMark.end();
    event.preventDefault();
    return;
  }
  stopFollowing();
  const measured = measurement.key(event);
  const handled = press(event);
  if (handled) {
    event.preventDefault();
    // Another fret or piece may be what a click writes now, though nothing was drawn anew.
    updatePreview();
  }
  measured(handled);
}

/** The drawing moves under the pointer, which is then on another place. */
function onScoreScroll(): void {
  hidePreview();
  onScroll();
}

function dismissNotice(): void {
  notice.value = null;
  scroller.value?.focus();
}

/** Every change made here has reached the server. */
function isSynced(): boolean {
  return provider !== undefined && provider.isSynced && provider.unsyncedChanges === 0;
}

function updateSync(): void {
  if (provider === undefined) return;
  if (isSynced()) {
    sync.value = "synced";
    if (switching) switchViewing();
    ownChanges.synced();
  } else if (sync.value !== "offline") sync.value = "syncing";
}

/**
 * Nobody may change the score here: a newer schema (docs/spec/schema.md, section 9), or the
 * server's `readOnly` notice (docs/spec/collab.md, 2.1). The edit view opens read-only, saying
 * why; one open for typing already is closed and opened anew, read-only from the start (`close`
 * hands the reason on), from the server's document, saying so when what this tab wrote and the
 * server may not have is dropped with it. The Read view's session goes: no undo writes in the
 * document any more. Locked until the page is loaded again.
 */
function lockReadOnly(reason: ReadOnlyReason): void {
  if (readOnlyBecause !== null) return;
  readOnlyBecause = reason;
  notice.value = text.readOnly[reason];
  if (view.value === "editable" && session !== undefined) {
    close({ kind: "reopen", notice: ownChanges.pending() ? text.readOnlyDropped(text.readOnly[reason]) : text.readOnly[reason] });
    return;
  }
  if (view.value === "read" && session !== undefined) {
    session.destroy();
    session = undefined;
  }
  if (view.value !== null) view.value = openedView(view.value, reason);
}

/** The provider goes, destroyed once the current call is over: not from within its own call (the ticket is asked for by it). */
function dropProvider(): void {
  const dropped = provider;
  provider = undefined;
  together.disconnect();
  queueMicrotask(() => dropped?.destroy());
}

/** The member asked for the Read view, or out of it, while the server had yet to get what this tab wrote. */
let switching = false;

/**
 * Into the Read view, or out of it, as the member asks (docs/spec/views.md, section 1): the score is
 * opened anew, its document with it. Not before the server has all this tab wrote, which would
 * be dropped; nor offline, where nothing could be opened: the member is told so.
 */
function switchViewing(): void {
  const offline = shownSync.value === "offline";
  switching = !offline && mayChange() && readOnlyBecause === null && !isSynced();
  if (offline) say(text.viewMode.offline);
  else if (!switching) close({ kind: "viewing", viewing: !props.viewing });
}

let closed = false;
/** Closed once: the provider goes at once, so that nothing more of this document reaches the server; ScorePage does the rest. */
function close(closing: Closing): void {
  if (closed) return;
  closed = true;
  // Its state goes from the others' awareness now: the score opened anew is another tab, with a
  // new document and a new client, and this one must not stay behind as a ghost.
  presenceLink?.leave();
  presenceLink = null;
  peers.value = [];
  peerMarks.value = [];
  dropProvider();
  // A score locked here is opened anew locked: the server's notice may come again only once it has synced.
  emit("closed", (closing.kind === "reopen" || closing.kind === "viewing") && readOnlyBecause !== null ? { ...closing, readOnly: readOnlyBecause } : closing);
}

/**
 * The server closed the connection for good (`stopWhenClosed`): the provider goes and no other
 * connects; the page says why and offers the score anew from the server, dropping what this tab
 * holds and the server never took.
 */
function closedByServer(reason: ClosedNotice["reason"]): void {
  closedBecause.value = reason;
  sync.value = "offline";
  dropProvider();
  // The versions page over the score can restore nothing any more: ScorePage shows the score, which says why.
  emit("stopped");
}

/** The score opened anew from the server's document, this tab's own dropped. */
function reloadFromServer(): void {
  close({ kind: "reopen", notice: text.closed.reloaded });
}

/**
 * The browser went offline: so is the page, at once, rather than once the provider hears nothing
 * for 30 seconds. Its socket is closed, and no other is tried until the browser is back online:
 * each attempt would only fail (and the browser log it as an error). What is typed from now on
 * waits for the next connection.
 */
function goOffline(): void {
  online.value = false;
  provider?.configuration.websocketProvider.disconnect();
}

/**
 * Back online: connect now. The provider's `connect` does nothing while its last socket is still
 * closing (it counts as connected until then), so it is also told to connect again once that
 * socket has closed.
 */
function goOnline(): void {
  online.value = true;
  const socket = provider?.configuration.websocketProvider;
  if (socket === undefined) return;
  socket.shouldConnect = true;
  void socket.connect();
}

/** Leaving the page with changes the server has not confirmed: the browser asks first (docs/spec/collab.md, section 7). */
function warnUnsynced(event: BeforeUnloadEvent): void {
  if (view.value === "editable" && provider !== undefined && provider.unsyncedChanges > 0) event.preventDefault();
}

window.addEventListener("offline", goOffline);
window.addEventListener("online", goOnline);
window.addEventListener("beforeunload", warnUnsynced);
// Copy, cut and paste while the score has the keyboard (docs/spec/phrases.md, section 2); told as a drop is.
const stopClipboard = listenToClipboard({ scroller: () => scroller.value, session: () => session, tell: say });

onMounted(async () => {
  let opened: Opening;
  try {
    opened = isGuest ? await asGuest(props.token!) : await asMember(props.id!);
    opening.value = opened;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      notFound.value = true;
      return;
    }
    loadError.value = refusal(error);
    // Still an error of the page: it reaches the console, and the e2e tests' pageerror check.
    throw error;
  }
  if (host.value === undefined) return;
  view.value = openedView(decideView({ role: opened.role, isGuest, canType: canType(), viewing: props.viewing }), readOnlyBecause);
  scoreId = opened.scoreId;
  display.value = loadDisplay(scoreId);
  if (reading.value) stopped.value = false;
  // The edit views lay out on the page's own thread: in place, bar by bar (docs/adr/0003); the
  // Read view in a worker, and a click on it sends playback there.
  engine = createAlphaTabEngine(host.value, {
    fontDirectory: fontDirectory(),
    soundFont: soundFontUrl(),
    useWorkers: reading.value,
    seekOnClick: reading.value && onSeek,
    scale: display.value.scale,
    textFont: scoreFontOf(host.value),
  });
  stopTheme = followTheme(engine.renderer, host.value);
  // The player starts with the member's settings of this score, and the mixer shows them.
  const started = startPlayback(scoreId, engine.player);
  mix.value = started.mix;
  playback.value = started.playback;
  // The sound of a change is in place: so are the ticks the loop is set in.
  sound = soundUpdates(engine.player, soundMode(), updateLoop);
  sound.onBehind((now) => {
    behind.value = now;
  });
  watchDrawn(engine.renderer);
  watchDrawing(engine.renderer);
  attachPlayer(engine);
  if (reading.value) together.attach(engine.player);
  // After the page's own listeners: a drawing is measured once the cursor is drawn on it.
  measurement.watch(engine);
  provider = new HocuspocusProvider({
    url: collabUrl(),
    name: opened.scoreId,
    document: doc,
    // A function, so that every connection, reconnections included, shows a new ticket (ADR 0005).
    token: opened.ticket,
    // A guest has no presence (docs/spec/collab.md, section 5): it states none, and the server
    // sends it none. With no awareness coming in, a quiet score would send it nothing at all, and
    // the provider reconnects after 30 seconds of silence: it asks for the state every 15.
    ...(isGuest ? { awareness: null, forceSyncInterval: 15_000 } : {}),
    onAuthenticationFailed: () => {
      if (!gone.value) return;
      // Its link opens nothing any more: stop, rather than ask it for tickets again and again.
      sync.value = "offline";
      dropProvider();
    },
    onSynced: () => {
      updateSync();
      start();
      // After a reconnection: the others see this tab again now, not when its state is renewed.
      presenceLink?.reconnected();
      if (reading.value) together.connect();
    },
    // The others' clocks go with their states, so that the ones the server sends again apply at once.
    onClose: () => {
      presenceLink?.disconnected();
      together.disconnect();
    },
    onStateless: ({ payload }) => {
      const heard = reading.value ? noticeOf(payload) : null;
      if (heard !== null) together.hear(heard);
    },
    onUnsyncedChanges: updateSync,
    onStatus: ({ status }) => {
      if (status === "disconnected") {
        sync.value = "offline";
        // Asked for before the connection went: not to come as a surprise once it is back.
        if (switching) switchViewing();
      } else if (status === "connecting") sync.value = "syncing";
    },
  });
  stopWhenClosed(provider, closedByServer);
  // The server takes nothing of this tab's (docs/spec/collab.md, 2.1): an Owner's or an Editor's
  // score turns read-only, saying why. A Viewer or a guest reads only anyway.
  lockWhenReadOnly(provider, (reason) => {
    if (mayChange()) lockReadOnly(reason);
  });
  // A member's tab is in the presence from now on, in "read" mode with no cursor until the
  // score is open; a guest's provider has no awareness.
  if (provider.awareness !== null) {
    presenceLink = joinPresence(provider.awareness, (now) => {
      peers.value = now;
      placePeers();
    });
    tellPresence();
  }
});

// The view can turn read-only after the score opened (a newer schema): the mode follows it.
watch(view, tellPresence);

/**
 * Restore a version in this tab's document (docs/spec/collab.md, 8.5), for the versions page, which
 * shares it: in the edit view one types in, one command of the session, undone with Ctrl+Z like any
 * other; in the Read view of an Owner or an Editor (a device that cannot type), written straight.
 * Not before the score is open, in step with the server: written over a document still empty,
 * the score would come in afterwards beside the version.
 */
const restoreTarget: RestoreTarget = {
  canRestore() {
    if (closed || stopObserving === undefined || provider === undefined || readOnlyBecause !== null || session === undefined) return false;
    return view.value === "editable" || (view.value === "read" && mayChange());
  },
  lockedBecause: () => (mayChange() ? readOnlyBecause : null),
  replace(version) {
    return restoreTarget.canRestore() && session!.replaceScore(version);
  },
};

defineExpose({
  restoreTarget,
  /**
   * The versions page is shown over the score: playback stops, and the question of a part's
   * deletion and the dialogs of the words and of the sound's delay go, as they would were the page
   * left (they are teleported to the body, out of the hidden score); the others see this tab reading.
   */
  stepAside(): void {
    aside = true;
    together.leave();
    stop();
    deleting.value = null;
    wordDialogs.close();
    calibrating.value = false;
    overlay.dropEntries();
    hidePreview();
    tellPresence();
  },
  /** Back from the versions page: in the presence as before, and the score has the keyboard again. */
  stepBack(): void {
    aside = false;
    tellPresence();
    focusScore();
  },
});

onBeforeUnmount(() => {
  window.removeEventListener("offline", goOffline);
  window.removeEventListener("online", goOnline);
  window.removeEventListener("beforeunload", warnUnsynced);
  stopClipboard();
  sound?.destroy();
  together.destroy();
  hideFromTests();
  measurement.stop();
  presenceLink?.leave();
  presenceLink = null;
  stopObserving?.();
  session?.destroy();
  provider?.destroy();
  stopTheme?.();
  engine?.destroy();
  doc.destroy();
});
</script>

<template>
  <NotFoundView v-if="notFound" />
  <template v-else>
    <AppHeader search />
    <main class="score" :data-view="view" :data-layout="view && (narrow ? 'narrow' : 'wide')" :data-input-mode="editing ? input.mode : undefined" @keydown="onPageKey($event, false)">
      <header>
        <!-- Which score, and who is on it: the score's own line. -->
        <div class="editor-bar">
          <TitleEditor v-if="editingTitle && score && view === 'editable'" :platform="keyPlatform()" :title="score.title" :artist="score.artist" @apply="applyTitle" @cancel="cancelTitle" />
          <template v-else>
            <h1 class="editor-bar__title" data-title>{{ shownTitle }}</h1>
            <span v-if="score?.artist" class="quiet" data-artist>{{ score.artist }}</span>
            <button v-if="view === 'editable' && score" type="button" class="btn btn-quiet btn-xs btn-square" data-edit-title :aria-label="text.heading.edit" :title="text.heading.editTitle" @click="editingTitle = true"><PencilIcon class="icon" aria-hidden="true" /></button>
          </template>
          <span v-if="!loadError" class="badge badge-dot" :class="{ 'badge-success': shownSync === 'synced', 'badge-danger': shownSync === 'offline' }" :data-sync="shownSync">{{ syncText[shownSync] }}</span>
          <div class="score__around">
            <ul v-if="members.length > 0" class="score__members" data-members :aria-label="text.presence.members">
              <li v-for="member in members" :key="member.accountId" class="badge badge-outline score__member" data-member :data-account="member.accountId" :data-mode="member.mode">
                <span class="score__member-dot" :style="{ background: member.color }"></span>
                <span>{{ member.displayName }}</span>
                <span v-if="member.mode === 'read'" class="quiet">{{ text.presence.reading }}</span>
              </li>
            </ul>
            <!-- A device that cannot be typed on has the Read view only: nothing to choose. -->
            <button v-if="view && !isGuest && canType()" type="button" class="btn btn-quiet btn-sm" data-view-mode :disabled="editingTitle && view === 'editable'" :aria-pressed="viewing" :title="viewing ? text.viewMode.leave : text.viewMode.enter" @click="switchViewing"><EyeIcon class="icon" aria-hidden="true" />{{ text.viewMode.name }}</button>
            <RouterLink v-if="opening && !isGuest" class="btn btn-quiet btn-sm" data-versions-link :to="{ name: 'score-versions', params: { id: opening.scoreId } }"><HistoryIcon class="icon" aria-hidden="true" />{{ text.versions }}</RouterLink>
            <RouterLink v-if="opening && !isGuest" class="btn btn-quiet btn-sm" :to="{ name: 'score-settings', params: { id: opening.scoreId } }"><SettingsIcon class="icon" aria-hidden="true" />{{ text.settings }}</RouterLink>
          </div>
        </div>
        <!-- What can be done with it, in groups: playing, how it is shown, editing, the flags. -->
        <div v-if="view" class="editor-bar score__tools">
          <template v-if="!narrow">
            <div class="score__group" role="group" :aria-label="text.toolbar.playback">
              <PlayerControls :state="playerState" :stopped="stopped" :bar="playingBar" :following="playsAlong && !canControl" @toggle="onToolbar(onPlayPause)" @stop="onToolbar(onStop)" @retry="onToolbar(retrySound)" />
              <TogetherControls v-if="reading" :joined="playsAlong" :listeners="sharedPlayback?.listeners ?? 0" :usable="canJoin" @join="onToolbar(together.join)" @leave="onToolbar(together.leave)" />
            </div>
            <div class="score__group" role="group" :aria-label="text.toolbar.view">
              <DisplayControls :parts="parts" :shown="shown" :scale="display.scale" @show="onShowParts" @scale="onScale" />
              <button type="button" class="btn btn-quiet btn-sm" data-toggle-mixer :aria-pressed="mixerOpen" :title="text.mixer.openKey(keyOf('mixer'))" @click="toggleMixer">
                {{ text.mixer.open }}
              </button>
              <ExportMenu v-if="!isGuest && score" @export="onToolbar(() => exportAs($event))" />
            </div>
          </template>
          <div v-if="view === 'editable' || editing" class="score__group" role="group" :aria-label="text.toolbar.edit">
            <div v-if="view === 'editable'" class="score__bars">
              <button type="button" class="btn btn-quiet btn-sm" data-insert-bar :title="text.bars.insertKey(keyOf({ effect: 'insertBarBefore' }))" @click="onToolbar(() => session?.insertBar('before'))">
                {{ text.bars.insert }}
              </button>
              <button type="button" class="btn btn-quiet btn-sm" data-delete-bars :title="text.bars.removeKey(keyOf({ effect: 'deleteBars' }))" @click="onToolbar(() => session?.deleteBars())">
                {{ text.bars.remove }}
              </button>
              <button type="button" class="btn btn-quiet btn-sm" data-toggle-palette :aria-pressed="paletteOpen" :title="strings.palette.openKey(keyOf('palette'))" @click="togglePalette">
                {{ strings.palette.open }}
              </button>
              <button type="button" class="btn btn-quiet btn-sm" data-toggle-panel :aria-pressed="propertiesOpen" :title="strings.properties.openKey(keyOf('properties'))" @click="toggleProperties">
                {{ strings.properties.open }}
              </button>
              <button v-if="onDrums" type="button" class="btn btn-quiet btn-sm" data-toggle-drum-pads :aria-pressed="drumPadsOpen" :title="strings.drumPads.openKey(keyOf('drumPads'))" @click="toggleDrumPads">
                {{ strings.drumPads.open }}
              </button>
              <button type="button" class="btn btn-quiet btn-sm" data-toggle-parts :aria-pressed="partsOpen" :title="text.parts.panelKey(keyOf('partsPanel'))" @click="toggleEditSide('parts')">
                {{ text.parts.panel }}
              </button>
              <button type="button" class="btn btn-quiet btn-sm" data-toggle-phrases :aria-pressed="sidebarOpen" :title="text.phraseSidebar.openKey(keyOf('phraseSidebar'))" @click="toggleEditSide('phrases')">
                {{ text.phraseSidebar.open }}
              </button>
            </div>
            <!--
              Without a range of bars the button is disabled only to assistive technology (aria-disabled):
              it stays in the keys' order, its description saying why, and a press does nothing.
            -->
            <template v-if="editing">
              <button
                type="button"
                class="btn btn-quiet btn-sm"
                data-save-phrase
                :class="{ score__unavailable: selectedBars === null }"
                :aria-disabled="selectedBars === null"
                :aria-describedby="selectedBars === null ? 'save-phrase-why' : undefined"
                :title="selectedBars === null ? strings.savePhrase.barsOnly : strings.savePhrase.openTitle"
                @click="openSavePhrase"
              >
                {{ strings.savePhrase.open }}
              </button>
              <span id="save-phrase-why" hidden>{{ strings.savePhrase.barsOnly }}</span>
            </template>
          </div>
          <div class="score__group" role="group" :aria-label="text.toolbar.flags">
            <FlagControls
              v-if="view"
              :count="flags.length"
              :can-go="editing"
              :shortcut="keyOf('nextFlag')"
              :stopped-at="flagStop?.flag.kind ?? null"
              @next="onToolbar(goToNextFlag)"
            />
          </div>
          <template v-if="narrow">
            <PartChooser v-if="parts.length > 0" :parts="parts" :shown="shown" named @show="onShowParts" />
            <TogetherControls :joined="playsAlong" :listeners="sharedPlayback?.listeners ?? 0" :usable="canJoin" @join="onToolbar(together.join)" @leave="onToolbar(together.leave)" />
          </template>
        </div>
        <NoteToolbar
          v-if="view === 'editable'"
          :input="input"
          :kind="selected.kind"
          editable
          :can-undo="canUndo"
          :can-redo="canRedo"
          :voice="voice"
          :key-of="keyOf"
          :selected="selected"
          @run="runTool"
          @leave="focusScore"
          @click="onToolClick"
        />
        <!--
          The live region is always in the page, only what is in it changes: one inserted with its
          words is not read out everywhere. The notice itself (`.score__notice`) is in it only while
          there is one, so that "no notice" is no element, as before.
        -->
        <div role="status">
          <p v-if="notice" class="banner banner-info score__notice">
            <span class="banner-content">
              <span>{{ notice }}</span>
              <button type="button" class="btn btn-quiet btn-xs" @click="dismissNotice">{{ text.dismiss }}</button>
            </span>
          </p>
        </div>
      </header>
      <div v-if="loadError" class="alert alert-danger score__alert" role="alert"><div class="alert-body"><p class="alert-description">{{ loadError }}</p></div></div>
      <div v-if="gone" class="alert alert-danger score__alert" role="alert"><div class="alert-body"><p class="alert-description">{{ strings.guest.gone }}</p></div></div>
      <div v-else-if="closedBecause" class="banner banner-danger" role="alert" data-closed>
        <div class="banner-content">
          <span>{{ text.closed.reasons[closedBecause] }}</span>
          <button type="button" class="btn btn-xs" @click="reloadFromServer">{{ text.closed.reload }}</button>
        </div>
      </div>
      <!-- Once the score is open: before, there is nothing to keep editing. Typing goes on only in the edit view one types in. -->
      <p v-else-if="view && shownSync === 'offline'" class="banner banner-warning" role="status" data-offline>
        <span class="banner-content">{{ view === "editable" ? text.offline.editing : text.offline.reading }}</span>
      </p>
      <!-- The live region is always there, as the notice's: the others are offered, never joined unasked (it makes a sound). -->
      <div v-if="reading" role="status">
        <div v-if="sharedPlayback && !playsAlong" class="banner banner-info" data-others-together>
          <div class="banner-content">
            <span>{{ text.together.others(sharedPlayback.listeners) }}</span>
            <button type="button" class="btn btn-xs" @click="onToolbar(together.join)">{{ text.together.join }}</button>
          </div>
        </div>
      </div>
      <p v-if="behind" class="banner" role="status" data-behind><span class="banner-content">{{ text.mixer.behind }}</span></p>
      <div class="score__body">
      <PalettePanel
        v-if="paletteOpen"
        ref="palettePanel"
        :platform="keyPlatform()"
        :kind="selected.kind"
        editable
        :selected="selected"
        :key-of="keyOf"
        v-on="paletteEvents"
        @click="onPanelClick"
        @close="closePalette"
      />
      <div
        ref="scroller"
        class="score__scroller"
        data-scroller
        :tabindex="view ? 0 : undefined"
        :aria-label="text.label"
        @keydown="onKey"
        @pointerdown="onPointerdown"
        @click="onTap"
        @dblclick="onDblclick"
        @pointermove="onPointermove"
        @pointerleave="hidePreview"
        @scroll.passive="onScoreScroll"
        @dragover="onDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
      >
        <div class="score__page">
          <DrawFailed v-if="drawFailed" @retry="onToolbar(retryDrawing)" />
          <div ref="host" data-score-host :data-ready="ready" :data-parts="shown.join(',')"></div>
          <!-- Also in a score two members left with no bars, which the engine may not report drawn: +bar brings it back. -->
          <div v-if="view === 'editable' && (ready || score?.bars.length === 0)" ref="end" class="score__end">
            <button type="button" class="btn btn-sm" data-append-bar :title="text.bars.appendTitle" @click="onToolbar(() => session?.appendBar())">{{ text.bars.append }}</button>
          </div>
          <svg v-if="view" class="score__overlay" aria-hidden="true">
            <!-- Invisible: they only tell the e2e tests where no overlay may go. -->
            <rect v-for="(area, index) in reserved" :key="index" data-reserved :x="area.x" :y="area.y" :width="area.width" :height="area.height" fill="none" />
            <rect
              v-for="(mark, index) in flagMarks"
              :key="`flag-${index}`"
              data-flag
              :data-kind="mark.kind"
              :class="['score__flag', `score__flag--${mark.shape}`]"
              :stroke-width="mark.shape === 'box' ? FLAG_STROKE : undefined"
              :x="mark.rect.x"
              :y="mark.rect.y"
              :width="mark.rect.width"
              :height="mark.rect.height"
            />
            <rect v-if="playheadRect" data-playhead class="mark-playhead" :x="playheadRect.x" :y="playheadRect.y" :width="playheadRect.width" :height="playheadRect.height" />
            <rect
              v-for="(box, index) in selectionRects"
              :key="`selection-${index}`"
              data-selection
              class="mark-selection"
              :x="box.x"
              :y="box.y"
              :width="box.width"
              :height="box.height"
            />
            <rect
              v-for="(box, index) in structureRects"
              :key="`structure-${index}`"
              data-structure
              class="mark-structure"
              :stroke-width="STRUCTURE_STROKE"
              :x="box.x"
              :y="box.y"
              :width="box.width"
              :height="box.height"
            />
            <template v-for="mark in peerMarks" :key="`peer-${mark.clientId}`">
              <rect
                v-for="(box, index) in mark.selection"
                :key="`peer-selection-${mark.clientId}-${index}`"
                data-peer-selection
                :data-client="mark.clientId"
                class="score__peer-selection"
                :fill="mark.color"
                :x="box.x"
                :y="box.y"
                :width="box.width"
                :height="box.height"
              />
              <rect
                v-if="mark.cursor"
                data-peer-cursor
                :data-client="mark.clientId"
                :data-account="mark.accountId"
                :data-mode="mark.mode"
                :data-bar="mark.at?.barId"
                :data-beat="mark.at?.at ?? ''"
                :class="['score__peer-cursor', `score__peer-cursor--${mark.mode}`]"
                :fill="mark.color"
                :x="mark.cursor.x"
                :y="mark.cursor.y"
                :width="mark.cursor.width"
                :height="mark.cursor.height"
                rx="2"
              />
            </template>
            <rect
              v-for="(box, index) in dropRects"
              :key="`drop-${index}`"
              data-drop-target
              :data-drop="dropSpot?.refused ? 'refused' : 'ok'"
              :data-part="dropSpot?.partId"
              :class="['score__drop', { 'score__drop--refused': dropSpot?.refused }]"
              :x="box.x"
              :y="box.y"
              :width="box.width"
              :height="box.height"
            />
            <ScoreCursor :rect="cursorRect" :staff-rect="staffRect" :marks="reading ? readMark.boxes.value : markRects" :kind="(reading ? readMark.mark.value : mark)?.kind" :read-only="view === 'readOnlyEdit'" :preview="preview" />
          </svg>
          <!-- The names are what members typed: text only, never markup. -->
          <template v-for="mark in peerMarks" :key="`tag-${mark.clientId}`">
            <span
              v-if="mark.tag"
              data-name-tag
              :data-client="mark.clientId"
              :class="['score__name-tag', `score__name-tag--${mark.mode}`]"
              :style="{
                left: `${mark.tag.x}px`,
                top: `${mark.tag.y}px`,
                width: `${mark.tag.width}px`,
                height: `${mark.tag.height}px`,
                lineHeight: `${mark.tag.height}px`,
                fontSize: `${TAG.fontSize}px`,
                padding: `0 ${TAG.padding}px`,
                background: mark.color,
              }"
              >{{ mark.name }}</span
            >
          </template>
          <!-- Inside the box of the bar it is about, which is clear of the reserved areas. -->
          <span
            v-if="dropSpot?.refused && dropRects[0]"
            class="score__drop-label"
            data-drop-label
            :style="{ left: `${dropRects[0].x + 2}px`, top: `${dropRects[0].y + 2}px`, maxWidth: `${Math.max(dropRects[0].width - 4, 0)}px` }"
            >{{ text.phraseSidebar.cannotDrop }}</span
          >
          <InlineTextEntry
            v-if="textEntry"
            :rect="textEntry.rect"
            :initial="textEntry.request.text"
            :max-length="MAX_BEAT_TEXT"
            :label="text.beatText"
            @close="closeText"
          />
          <ChordEntry v-if="chordRequest && chordRect" :rect="chordRect" :initial="chordRequest.name" :turn="chordTurn" @key="chords.onKey" @close="chords.close" />
          <LyricEntry
            v-if="lyricRequest && lyricRect"
            :rect="lyricRect"
            :initial="lyricRequest.lyric"
            :turn="lyricTurn"
            :max-length="MAX_LYRIC"
            :label="text.lyrics(lyricRequest.field)"
            @key="lyrics.onKey"
            @paste="lyrics.onPaste"
            @close="lyrics.close"
          />
        </div>
      </div>
      <PropertiesPanel
        v-if="propertiesOpen"
        ref="propertiesPanel"
        :platform="keyPlatform()"
        :selected="selected"
        :cursor="target"
        :mark="mark"
        :bar="bar"
        editable
        :key-of="keyOf"
        v-on="propertiesEvents"
        @click="onPanelClick"
        @close="closeProperties"
        @focusin="onPropertiesFocus"
        @focusout="onPropertiesFocus"
      />
      <PartPanel
        v-if="partsOpen && view === 'editable' && score"
        :platform="keyPlatform()"
        :parts="score.parts"
        :can-add="canAdd"
        :current="presence.cursor?.partId ?? null"
        @add="onAddPart"
        @remove="deleting = $event"
        @move="onMovePart"
        @name="onPartName"
        @tuning="onTuning"
        @capo="onCapo"
        @program="onProgram"
        @clef="onClef"
        @close="closeSide"
      />
      <PhraseSidebar
        v-if="view === 'editable'"
        v-show="sidebarOpen"
        :platform="keyPlatform()"
        :open="sidebarOpen"
        :part="cursorPart"
        :contents="contents"
        @close="closeSide"
        @drop="dropAtCursor"
        @drag="onDrag"
      />
      <aside v-if="mixerOpen && view && !narrow" ref="mixerPanel" class="side-panel score__side" data-mixer-panel tabindex="-1" :aria-label="text.mixer.title" @keydown="onMixerKey">
        <header class="side-panel__header">
          <h2 class="side-panel__title">{{ text.mixer.title }}</h2>
          <button type="button" class="btn btn-quiet btn-sm btn-square btn-hang-end" :aria-label="text.mixer.close" :title="text.mixer.close" @click="closeSide"><XIcon class="icon" aria-hidden="true" /></button>
        </header>
        <MixerControls :parts="mixerParts" :mix="shownMix" :speed-locked="playsAlong && !canControl" :playback="playback" :loop="loopText" @part="onPartMix" @speed="onSpeed" @playback="onPlayback" @calibrate="onCalibrate" />
      </aside>
      </div>
      <!-- What the mark tapped is called: under the score, never over it, and in a live region that is always there, as the notice's. -->
      <div v-if="reading" role="status">
        <p v-if="readMarkName" class="score__mark-name" data-mark-name>{{ readMarkName }}</p>
      </div>
      <DrumPads v-if="drumPadsOpen" editable :key-of="keyOf" @run="runTool" @click="onToolClick" @close="closeDrumPads" />
      <AppConfirmDialog
        :visible="deletion !== null"
        :title="text.parts.confirmDelete.title"
        :message="deletion ? text.parts.confirmDelete.message(deletion.name, deletion.bars) : ''"
        :confirm-label="text.parts.confirmDelete.confirm"
        :cancel-label="text.parts.confirmDelete.cancel"
        :loading-label="strings.loading"
        confirm-variant="danger"
        data-confirm-delete-part
        @close="closeDeletion"
        @confirm="confirmDelete"
      />
      <!-- Of the view one types in: they go with it, should the score become read-only. -->
      <template v-if="view === 'editable'">
        <ChordDialog :editing="chordEditing" @save="wordDialogs.setChord" @remove="wordDialogs.setChord(null)" @close="wordDialogs.close" />
        <LyricsDialog v-model:words="lyricsDraft" v-model:verse="lyricsVerse" :placing="lyricsPlacing" @spread="wordDialogs.spreadLyrics" @close="wordDialogs.close" />
      </template>
      <SavePhraseDialog v-if="editing" :saving="savingPhrase" :title="score?.title ?? ''" @close="closeSavePhrase" @saved="onPhraseSaved" />
      <CalibrationDialog :visible="calibrating" :playing="playerState === 'playing'" @close="calibrating = false" />
      <!-- The narrow Read view: the player stays at the bottom, below the score, never over it. -->
      <section v-if="narrow && drawerOpen" class="score__drawer" data-drawer>
        <DisplayControls :shown="shown" :scale="display.scale" @scale="onScale" />
        <MixerControls :parts="mixerParts" :mix="shownMix" :speed-locked="playsAlong && !canControl" :playback="playback" :loop="null" @part="onPartMix" @speed="onSpeed" @playback="onPlayback" @calibrate="onCalibrate" />
        <ExportMenu v-if="!isGuest && score" inline @export="exportAs" />
      </section>
      <footer v-if="narrow" class="score__playbar" data-playbar>
        <PlayerControls :state="playerState" :stopped="stopped" :bar="playingBar" :following="playsAlong && !canControl" @toggle="onToolbar(onPlayPause)" @stop="onToolbar(onStop)" @retry="onToolbar(retrySound)" />
        <button type="button" class="btn btn-quiet btn-sm" :aria-expanded="drawerOpen" @click="drawerOpen = !drawerOpen">
          {{ drawerOpen ? text.display.closeOptions : text.display.options }}
        </button>
      </footer>
    </main>
  </template>
</template>

<style scoped>
.score {
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--studio-header));
  /* A phone's browser bars come and go: the player at the bottom stays in sight. */
  height: calc(100dvh - var(--studio-header));
}
.score__around {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-xs) var(--spacing-md);
  margin-left: auto;
  font-size: var(--font-size-secondary);
}
/* The tools, in groups set apart by a hairline: playing, showing, editing, the flags. */
.score__tools {
  background: var(--color-surface-base);
}
/* Narrow enough for one line at 1280 px on drums too, whose button would else push the score down. */
.score__tools :deep(.btn-quiet:not(.btn-square)) {
  padding-inline: var(--spacing-xs);
}
.score__group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-3xs) var(--spacing-xs);
}
.score__group + .score__group {
  padding-left: var(--spacing-sm);
  border-left: 1px solid var(--color-line-divider);
}
.score__alert {
  margin: var(--spacing-md) var(--spacing-lg);
}
.score__playbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-xs);
  padding: var(--spacing-xs) var(--spacing-md);
  border-top: 1px solid var(--color-line-divider);
}
.score__drawer {
  display: grid;
  gap: var(--spacing-sm);
  /* The score keeps some room above it on a phone: the drawer scrolls instead. */
  max-height: 45vh;
  overflow-y: auto;
  padding: var(--spacing-sm) var(--spacing-md);
  border-top: 1px solid var(--color-line-divider);
}
/* It has the focus only as it opens, for the keys to go on from there: no part of it to press. */
.score__side:focus {
  outline: none;
}
.score__mark-name {
  padding: var(--spacing-3xs) var(--spacing-md);
  border-top: 1px solid var(--color-line-divider);
  background: var(--color-surface-raised);
  color: var(--color-text-strong);
  font-size: var(--font-size-secondary);
  text-align: center;
}
/* The palette, the score, and the panel at its side. */
.score__body {
  display: flex;
  flex: 1;
  min-height: 0;
}
/* An edit view with large text or in a small window: the bars above and the panels at the sides
   leave the score enough room to be typed in, and what does not fit is scrolled to. */
.score[data-input-mode] {
  overflow-y: auto;
}
.score[data-input-mode] .score__body {
  min-height: 15rem;
  flex-shrink: 0;
  overflow-x: auto;
}
.score[data-input-mode] .score__scroller {
  min-width: 20rem;
}
/* What is selected in an edit view are notes: a click with Shift, or a drag, takes none of the text of the drawing. */
.score[data-input-mode] .score__page {
  -webkit-user-select: none;
  user-select: none;
}
/* A button that does nothing yet (aria-disabled): looks it, still reachable by the keys. */
.score__unavailable {
  opacity: 0.5;
  cursor: not-allowed;
}
.score__bars {
  display: flex;
  flex-wrap: wrap;
  gap: var(--spacing-3xs);
}
.score__end {
  display: flex;
  justify-content: center;
  padding: var(--spacing-xs) 0 var(--spacing-lg);
}
.score__scroller {
  flex: 1;
  min-width: 0;
  overflow: auto;
  /* The browser never scrolls on its own when the drawing changes size: any scroll the page did not make is the member's. */
  overflow-anchor: none;
  outline: none;
  /* The score is drawn in the theme's colours (`followTheme`), on the theme's surface. */
  background: var(--color-surface-raised);
}
/* Focused by the keys (or by the page as it opens): a line along its top says the keys
   now go to the score; quieter than a ring around the whole page of it. */
.score__scroller:focus-visible {
  box-shadow: inset 0 2px 0 var(--color-focus);
}
@media (forced-colors: active) {
  .score__scroller:focus-visible {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}
.score__page {
  position: relative;
}
.score__overlay {
  position: absolute;
  inset: 0;
  z-index: 5;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
/*
 * A box on a bar: its stroke (`FLAG_STROKE` wide) drawn inside the rectangle, which `flagMarksOf`
 * shrinks by half of it, so that it reaches no further than the rectangle kept clear of the
 * reserved areas.
 */
.score__flag--box {
  fill: none;
  stroke: color-mix(in oklab, var(--color-danger) 80%, transparent);
}
.score__flag--box[data-kind="invalidContent"] {
  stroke: light-dark(#7c3aed, #a78bfa);
  stroke-dasharray: 4 3;
}
/* A mark on a note: filled only, as the cursor is. */
.score__flag--note {
  fill: color-mix(in oklab, var(--color-danger) 30%, transparent);
}
/* Where a phrase dragged would go: filled only, as the selection is. */
.score__drop {
  fill: color-mix(in oklab, var(--color-success) 22%, transparent);
}
/* A part of another kind: the phrase cannot be dropped there. */
.score__drop--refused {
  fill: color-mix(in oklab, var(--color-danger) 22%, transparent);
}
.score__drop-label {
  position: absolute;
  z-index: 5;
  overflow: hidden;
  padding: 0 var(--spacing-3xs);
  border-radius: 3px;
  background: #b91c1c;
  color: var(--studio-on-mark);
  font-size: var(--font-size-meta);
  white-space: nowrap;
  pointer-events: none;
}
/* The other members' marks, in their colour (`fill`): filled only, as one's own are. */
.score__peer-cursor--edit {
  fill-opacity: 0.45;
}
/* A member in a read-only view: pale. */
.score__peer-cursor--read {
  fill-opacity: 0.18;
}
.score__peer-selection {
  fill-opacity: 0.12;
}
/* Exactly the size `tagRect` gives it: the name cut off rather than the tag grown past it. */
.score__name-tag {
  position: absolute;
  z-index: 5;
  overflow: hidden;
  border-radius: 3px;
  color: var(--studio-on-mark);
  white-space: nowrap;
  text-overflow: ellipsis;
  pointer-events: none;
}
.score__name-tag--read {
  opacity: 0.6;
}
.score__members {
  display: flex;
  flex-wrap: wrap;
  gap: var(--spacing-3xs) var(--spacing-sm);
  font-size: var(--font-size-secondary);
}
.score__member {
  display: flex;
  align-items: center;
  gap: var(--spacing-3xs);
}
.score__member-dot {
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 50%;
}
</style>
