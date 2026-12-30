# UI

## Component library

- Package and version: `@karyl-chan/ui@0.9.0`, which is Master UI (`@master/ui`): native elements with its classes, and Vue wrappers for what pops up
- Loading: components and composables are imported from the package root `@karyl-chan/ui`; `apps/web/src/main.ts` imports `@karyl-chan/ui/base.css`, `@karyl-chan/ui/ui.css` and then `./styles/app.css`, and calls `useColorScheme()` before the app mounts. The library's CSS is in cascade layers, so a component's scoped style always wins.
- Icons: `@master/icons-vue/native/16/soft/<name>`, drawn as `<XIcon class="icon" aria-hidden="true" />`; musical signs are `MusicIcon`
- Bundled skill: none; the package's `README.md` has the rules and the markup of each class

## Tokens

- Location: `@karyl-chan/ui/ui.css` (light and dark), extended by `apps/web/src/styles/app.css`: `--color-brand` (the studio's orange), `--selected` / `--selected-wash` (what is selected on a score), `--studio-on-mark`, `--studio-header` (the height of the top bar) and `--font-sans`
- Naming rule: `--color-surface-*`, `--color-text-*` and `--color-line-*` carry their role (`--color-text-muted` is secondary text); `--spacing-4xs` … `--spacing-5xl`, `--font-size-*`, `--height-control-*` and `--radius-*` are scales
- The interface is ink on paper. `--color-brand` is for the cursor and the note about to be written on a score, nothing else.
- The colors compute to `oklch()`, which alphaTab cannot read: a color goes to the renderer through `scoreColorsOf` (`apps/web/src/scoreColors.ts`)

## Shared components

| Component | Location | Use when | Instead | Wraps |
| --- | --- | --- | --- | --- |
| `AppHeader` | `apps/web/src/components/AppHeader.vue` | The top bar of every page: the app name linking home, the links between the pages, and the account's menu (settings, logout; on a phone the pages too). `framed` in the frame of the library only: the search in place of the links to the pages, the drawer's button in its slot. `search` on the pages of a score: the same search, the links in the account's menu | The pages in the frame (`views/LibraryLayout.vue`: the library, `/phrases`, `/admin`, `/account`) have none of their own, nor a `<main>` | — |
| `CalibrationDialog` | `apps/web/src/components/CalibrationDialog.vue` | Measuring how long the sound takes to be heard on this device, by tapping or with a slider; the page that has the mixer has it, and pauses as it opens | `MixerControls` turns what was measured on and off | `AppModal` |
| `ChordDiagram` | `apps/web/src/components/ChordDiagram.vue` | A chord's fretboard diagram as a small picture, with its words for a screen reader | — | — |
| `ChordDialog` | `apps/web/src/components/ChordDialog.vue` | Naming a chord and choosing or drawing its diagram; opened by `useWordDialogs` (`apps/web/src/wordDialogs.ts`) | `ChordEntry` for the name alone, at its beat | `AppModal` |
| `ChordEntry` | `apps/web/src/components/ChordEntry.vue` | Typing the names of chords over the staff, beat by beat, on the drawn score | `InlineTextEntry` for a text that is no chord; `ChordDialog` for the diagram | — |
| `DrawFailed` | `apps/web/src/components/DrawFailed.vue` | A score could not be drawn (music font or layout worker failed) and the page offers to try again | A plain error text for failures that are not about drawing | — |
| `DrumPads` | `apps/web/src/components/DrumPads.vue` | The pads of the drum pieces under a score while the cursor is on a percussion part; tells each press as an `EditorAction` | — | — |
| `InlineTextEntry` | `apps/web/src/components/InlineTextEntry.vue` | Typing the text of a beat at its place on the drawn score, from a key or a button | A field of `PropertiesPanel` for the same value typed in the panel | — |
| `LibraryDialogs` | `apps/web/src/components/LibraryDialogs.vue` | The dialogs of the library, mounted once in its frame; a page opens one with `useLibraryFrame().ask(…)` (`apps/web/src/libraryFrame.ts`) | A dialog of the page's own for what only that page asks | `AppModal`, `AppConfirmDialog` |
| `LibraryItemActions` | `apps/web/src/components/LibraryItemActions.vue` | The menu items of what can be done to a score or a folder, in a `LibraryItemMenu`; `opened` on the page of the item itself, which leaves out "開啟" | The slot `actions` of `LibraryItems` for items that do not open (the trash) | — |
| `LibraryItemMenu` | `apps/web/src/components/LibraryItemMenu.vue` | The menu button of one item, in a long list or beside the name of its own page, named by the item; what is in the menu is made once it is opened | `AppMenu` for a menu that is not of an item | `AppMenu` |
| `LibraryItems` | `apps/web/src/components/LibraryItems.vue` | Folders and scores as thumbnails or as a table, by the view the member chose; its `items` come from `apps/web/src/libraryShown.ts` | A `.table` or `.list` for anything that is neither a score nor a folder | — |
| `LibraryMoveDialog` | `apps/web/src/components/LibraryMoveDialog.vue` | Choosing the folder a score or a folder goes into, by going through the folders; opened by `LibraryDialogs` | — | `AppModal` |
| `LibraryNav` | `apps/web/src/components/LibraryNav.vue` | The links between the pages of the frame, at the side and in the drawer | `AppHeader` on the pages outside the frame | — |
| `LibraryNewMenu` | `apps/web/src/components/LibraryNewMenu.vue` | "新增": a score, a file to import, a folder, made where the page is | — | `AppMenu` |
| `LibraryPage` | `apps/web/src/components/LibraryPage.vue` | The outline of a page of the library: name (its menu in the slot `actions`), order (`v-model:sort`, and `orders` for others than the usual four), view switch, loading, failure, and what is said when it is empty. The frame asks for the lists, by the route's `meta.lists` | `.studio-page` and `.page-head` for a page that lists no scores | — |
| `LibrarySearch` | `apps/web/src/components/LibrarySearch.vue` | The search field of the top bar, which opens `/search`; `AppHeader` places it | An `AppTextField` of `type="search"` for a search within one page | — |
| `LyricEntry` | `apps/web/src/components/LyricEntry.vue` | Typing or pasting lyrics under the staff, syllable by syllable and verse by verse, on the drawn score; its box is `useStepEntry` (`apps/web/src/stepEntry.ts`), as `ChordEntry`'s is | `InlineTextEntry` for a single text; `LyricsDialog` for a whole text | — |
| `LyricsDialog` | `apps/web/src/components/LyricsDialog.vue` | Putting a whole text, typed, pasted or from a file, under the notes in a verse; opened by `useWordDialogs` | `LyricEntry` for single syllables | `AppModal` |
| `MusicIcon` | `apps/web/src/components/MusicIcon.vue` | A musical sign as an icon (a note value, an accidental, a technique), in the color and size of the text around it | An icon of `@master/icons-vue` for a sign that is not musical | — |
| `NoteToolbar` | `apps/web/src/components/NoteToolbar.vue` | The tools of note input over a score that can be edited: input mode, note values, dots, rest, tie, accidentals, tuplets, voices, the chord, lyric and text of a beat, undo and redo | The page's own toolbar for bars, panels and playing | — |
| `PalettePanel` | `apps/web/src/components/PalettePanel.vue` | The marks to put on the selection, by kind and searchable, at the left of a score; `phrase` leaves out what a phrase does not hold | `PropertiesPanel` to see and change what the selection already holds | — |
| `PanelSection` | `apps/web/src/components/PanelSection.vue` | A titled part of the palette or of the properties that folds away; a press of the pointer on its title leaves the focus where it is | A plain heading for a part that never folds | — |
| `PartChooser` | `apps/web/src/components/PartChooser.vue` | Which parts of a score a member sees, for themselves; `named` says on the button which, on a phone | `PartPanel` to change the parts of the score | — |
| `PartPanel` | `apps/web/src/components/PartPanel.vue` | The parts of a score at its right side: order, add, delete, properties; with `phrase`, only the tuning or the clefs of the one part | — | — |
| `PasswordForm` | `apps/web/src/components/PasswordForm.vue` | Choosing a new password, typed twice, after the current one when asked for | `AppTextField` for any other single field | — |
| `PhraseEditor` | `apps/web/src/components/PhraseEditor.vue` | Showing and editing a phrase's notes as a one-part score, with the whole editor of the score page (`NoteToolbar`, `PalettePanel`, `PropertiesPanel`, `DrumPads`); the page's own buttons, banners and side content go in its slots | The score view for a whole score | — |
| `PlayerControls` | `apps/web/src/components/PlayerControls.vue` | Play / pause / stop of a drawn score, and where playback is | — | — |
| `PropertiesPanel` | `apps/web/src/components/PropertiesPanel.vue` | What the selected note, beat and bar hold, each value changed there, at the right of a score; `phrase` leaves out what a phrase does not hold | `PalettePanel` to put a mark on many beats at once | — |
| `ScoreCursor` | `apps/web/src/components/ScoreCursor.vue` | One's own cursor, and the note a click would write, inside the overlay `<svg>` over a drawn score | — | — |
| `ScorePreview` | `apps/web/src/components/ScorePreview.vue` | The start of a score as a picture, filling the box it is given; what is in its slot shows until it is drawn, and when it cannot be | The score view for a score one reads | — |
| `TogetherControls` | `apps/web/src/components/TogetherControls.vue` | Joining and leaving the playback shared with the others on a score, in the Read view | `PlayerControls` for play, pause and stop, also of the shared playback | — |
| `TileButtons` | `apps/web/src/components/TileButtons.vue` | A group of small icon buttons in the palette or the properties, one stop of the Tab key | `<button class="btn">` for a button with a text; `NoteToolbar` has its own buttons | — |

## Conventions

- What pops up is always a component of the library: `AppModal`, `AppConfirmDialog`, `AppMenu`, `AppPopover`, and `AppSelectField` for one value of a list. Everything else is plain markup with the library's classes (`btn`, `badge`, `card`, `list`, `alert`, `banner`, `check`, …); do not make a component that only turns props into classes.
- The options of an `AppSelectField` come from `choices(values, labelOf)` (`apps/web/src/choices.ts`). Its `class` and `data-*` go on the control; put a width on an element around it. On a phone it is a button that opens a sheet.
- Dialogs, popovers and the list of a select are the browser's own, which moves the focus as they close and sends the keys pressed in an open list through the panel around it. Move the focus with `afterPopup`, and let `fromOpenList` keys pass (`apps/web/src/popups.ts`). A field that closes as it is left asks `windowLeft` there first: a blur also comes when the member only looks at another window. A dialog puts the focus on its close button unless a field has `autofocus`.
- The text of a `.banner` goes in a `.banner-content`: the banner itself is a grid of three columns
- What was just done is said by a toast (`useToastStore`) in the frame of the library, where `AppToast` is mounted once; a refusal is said in the dialog it came from. A toast is a `<dialog>` too: look for an open one with `dialog[open]:not(.toast)`.
- A page of the frame has its name in its `<h1>` and in the route's `meta.title` (the browser's tab). A link, or what opened a dialog, may be gone from the page once it is used: `keepFocusOnPage` (`apps/web/src/libraryFrame.ts`) then gives the keyboard to the `<h1>`; the frame calls it after every navigation.
- A dialog of the frame outlives the page it was opened on: it closes itself when the route changes, unless its request is under way
- The library's own words that no prop reaches are set in `apps/web/src/libraryTexts.ts`
- A button with an icon alone has an `aria-label` and the same `title`
- The studio's own classes are in `apps/web/src/styles/app.css`: `.studio-page` and `.page-head` (pages), `.editor-bar` (the bars over a score), `.side-panel` (the panels beside it), `.tool` (the small buttons of `NoteToolbar` and `TileButtons`, filled with ink while on), `.score-entry` and `.mark-*` (what is drawn or typed over a score). `.page` and `.player` are the library's: do not use the names.
- What holds a score the engine draws has `data-score-host`, which gives the drawing back the box model the library's reset takes away
- New shared components: go in `apps/web/src/components/`; come with typed `defineProps` / `defineEmits` in `<script setup lang="ts">`, every text from `apps/web/src/strings.ts`; no barrel export, no story
- Duplicates: none

## Mechanical checks

- lint: `pnpm lint`
- typecheck: `pnpm typecheck`
- test: `pnpm test`
- e2e: `pnpm --filter @studio/web test:e2e`
