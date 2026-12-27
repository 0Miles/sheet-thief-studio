# UI

## Component library

- Package and version: `@karyl-chan/ui@0.5.0`
- Loading: everything is imported from the package root `@karyl-chan/ui`; `apps/web/src/main.ts` imports `@karyl-chan/ui/tokens.css` and then `./styles/app.css`, and calls `useColorScheme()` before the app mounts. The package's `reset.css`, `use-drawer.css` and `use-popover.css` are not loaded.
- Bundled skill: none

## Tokens

- Location: `@karyl-chan/ui/tokens.css` (the base set, light and dark), overridden and extended by `apps/web/src/styles/app.css` (the studio's `--accent*` and `--font-sans`)
- Naming rule: color tokens carry their role in the name — `--bg-*` backgrounds, `--text-*` text, `--border*` borders, `--accent*` the brand accent, `--danger` errors, `--success-*` / `--warn-*` status (e.g. `--text-muted` is secondary text); `--space-0` … `--space-8` and `--radius-sm` … `--radius-pill` are scale steps with no role.

## Shared components

| Component | Location | Use when | Instead | Wraps |
| --- | --- | --- | --- | --- |
| `AppHeader` | `apps/web/src/components/AppHeader.vue` | The top bar of every page: the app name linking home, the admin and account links, and logout | — | — |
| `DrawFailed` | `apps/web/src/components/DrawFailed.vue` | A score could not be drawn (music font or layout worker failed) and the page offers to try again | A plain error text for failures that are not about drawing | — |
| `DrumPads` | `apps/web/src/components/DrumPads.vue` | The pads of the drum pieces under a score while the cursor is on a percussion part; tells each press as an `EditorAction` | — | — |
| `InlineTextEntry` | `apps/web/src/components/InlineTextEntry.vue` | Typing a short text at its place on the drawn score, such as the text of a beat, from a key | A field of `PropertiesPanel` for the same value typed in the panel | — |
| `LyricEntry` | `apps/web/src/components/LyricEntry.vue` | Typing lyrics under the staff, syllable by syllable, on the drawn score | `InlineTextEntry` for a single text | — |
| `MusicIcon` | `apps/web/src/components/MusicIcon.vue` | A musical sign as an icon (a note value, an accidental, a technique), in the color and size of the text around it | `Icon` of `apps/web/src/icons.ts` for a sign that is not musical | — |
| `NoteToolbar` | `apps/web/src/components/NoteToolbar.vue` | The tools of note input over a score that can be edited: input mode, note values, dots, rest, tie, accidentals, tuplets, voices, undo and redo | The page's own toolbar for bars, panels and playing | — |
| `PalettePanel` | `apps/web/src/components/PalettePanel.vue` | The marks to put on the selection, by kind and searchable, at the left of a score; `phrase` leaves out what a phrase does not hold | `PropertiesPanel` to see and change what the selection already holds | — |
| `PanelSection` | `apps/web/src/components/PanelSection.vue` | A titled part of the palette or of the properties that folds away; a press of the pointer on its title leaves the focus where it is | A plain heading for a part that never folds | — |
| `PartPanel` | `apps/web/src/components/PartPanel.vue` | The parts of a score at its right side: order, add, delete, properties; with `phrase`, only the tuning or the clefs of the one part | — | — |
| `PasswordForm` | `apps/web/src/components/PasswordForm.vue` | Choosing a new password, typed twice, after the current one when asked for | `AppTextField` for any other single field | — |
| `PhraseEditor` | `apps/web/src/components/PhraseEditor.vue` | Showing and editing a phrase's notes as a one-part score, with the whole editor of the score page (`NoteToolbar`, `PalettePanel`, `PropertiesPanel`, `DrumPads`); the page's own buttons, banners and side content go in its slots | The score view for a whole score | — |
| `PlayerControls` | `apps/web/src/components/PlayerControls.vue` | Play / pause / stop of a drawn score, and where playback is | — | — |
| `PropertiesPanel` | `apps/web/src/components/PropertiesPanel.vue` | What the selected note, beat and bar hold, each value changed there, at the right of a score; `phrase` leaves out what a phrase does not hold | `PalettePanel` to put a mark on many beats at once | — |
| `ScoreCursor` | `apps/web/src/components/ScoreCursor.vue` | One's own cursor, and the note a click would write, inside the overlay `<svg>` over a drawn score | — | — |
| `TileButtons` | `apps/web/src/components/TileButtons.vue` | A group of small icon buttons in the palette or the properties, one stop of the Tab key | `AppButton` for a button with a text; `NoteToolbar` has its own buttons | — |

## Conventions

- Wrappers: none; pages and components use `@karyl-chan/ui` components directly, with no wrapper layer
- A button that stays on (`AppButton` with `variant="ghost"` and `:aria-pressed`) gets its pressed look from `apps/web/src/styles/app.css`: give it no style of its own
- New shared components: go in `apps/web/src/components/`; come with typed `defineProps` / `defineEmits` in `<script setup lang="ts">`, every text from `apps/web/src/strings.ts`; no barrel export, no story
- Duplicates: none

## Mechanical checks

- lint: `pnpm lint`
- typecheck: `pnpm typecheck`
- test: `pnpm test`
- e2e: `pnpm --filter @studio/web test:e2e`
