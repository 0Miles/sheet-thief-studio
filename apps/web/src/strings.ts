// Every text of the interface, in Traditional Chinese (the only language of the app).
import {
  accountLimits,
  type ClosedNotice,
  DELETED_SCORE_DAYS,
  type ErrorCode,
  folderLimits,
  MAX_FOLDERS,
  type PhraseSummary,
  type RecognitionError,
  recognitionLimits,
  type RecognitionSkipped,
  type RecognitionStatus,
  type RecognizerPageError,
  type RecognizerWarning,
  versionLimits,
  type VersionReason,
} from "@studio/contracts";
import type { PlainEffect, SessionHint } from "@studio/score-editor";
import {
  type Accidental,
  type Articulation,
  type BendType,
  type DropHint,
  type DropRefusal,
  type DrumPieceName,
  type Flag,
  type GraceType,
  type Hairpin,
  type Harmonic,
  type KeySignature,
  LYRIC_FIELDS,
  type LyricField,
  MAX_BARS,
  MAX_BEAT_TEXT,
  MAX_CHORD_NAME,
  MAX_FRET,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_FILE_BYTES,
  MAX_LYRIC,
  MAX_NON_PERCUSSION_PARTS,
  MAX_PART_NAME,
  MAX_PARTS,
  MAX_REPEAT,
  MAX_SECTION_NAME,
  MAX_STAVES,
  MAX_TITLE,
  type NoteValue,
  type OnOffTechnique,
  type PartKind,
  type PartPresetId,
  type PasteHint,
  type PasteRefusal,
  type PitchedClef,
  type RangeHint,
  type SlideIn,
  type SlideOut,
  STRING_COUNTS,
  TEMPO_RANGE,
  type TimeSignature,
  type TuningOption,
} from "@studio/score-model";
import type { ImportFailure, ImportLoss } from "@studio/score-render";

import type { ReadOnlyReason } from "./access";
import type { ExportFormat } from "./exportFile";
import type { DayGroup, Order } from "./library";
import { type LyricsFileFailure, MAX_LYRICS_FILE_BYTES } from "./lyricsFile";
import type { WhilePlaying } from "./mixer";
import type { SaveState } from "./phraseSaver";
import type { LyricsStart } from "./wordDialogs";

/** The tonic of each key, by the number of sharps (positive) or flats (negative) plus 7. */
const KEY_TONICS: Record<KeySignature["mode"], readonly string[]> = {
  major: ["C♭", "G♭", "D♭", "A♭", "E♭", "B♭", "F", "C", "G", "D", "A", "E", "B", "F♯", "C♯"],
  minor: ["A♭", "E♭", "B♭", "F", "C", "G", "D", "A", "E", "B", "F♯", "C♯", "G♯", "D♯", "A♯"],
};

// Texts said the same in more than one place.
const DISPLAY_NAME_RULE = `顯示名稱長度 ${accountLimits.displayName.min}–${accountLimits.displayName.max} 個字元。`;
const PASSWORD_RULE = `密碼長度 ${accountLimits.password.min}–${accountLimits.password.max} 個字元。`;
const NOTHING_TO_PASTE = "剪貼簿裡沒有可以貼上的內容";
const TOO_MANY_PARTS = `聲部最多 ${MAX_PARTS} 個，其中鼓以外最多 ${MAX_NON_PERCUSSION_PARTS} 個`;
const TOO_MANY_BARS = `小節最多 ${MAX_BARS} 個`;
/** What a drop tells, no dialog (docs/spec/commands.md, 5.7): of a phrase from the sidebar, or of bars pasted. */
const DROP_HINTS = {
  tuningDiffers: "調弦不同，格號照原樣放入",
  barsAppended: "小節不夠，已在譜尾附加小節",
} satisfies Record<DropHint, string>;
/** What a range pasted, or repeated with R, tells (docs/spec/commands.md, 5.1 and 5.6). */
const RANGE_HINTS = {
  tuningDiffers: DROP_HINTS.tuningDiffers,
  cutAtEnd: "譜不夠長，後面的內容沒有放入",
} satisfies Record<RangeHint, string>;
// Why a range is not pasted, or not repeated, there.
const PLACE_GONE = "游標所在的小節已經不在了";
const OTHER_KIND = "只能放進同一種聲部";
const STRINGS_NOT_HERE = "內容用到這個聲部沒有的弦";
const NOT_ENOUGH_STAVES = "從這裡往下的譜表不夠多";
const INSIDE_TUPLET = "這裡已經在連音裡面";
const TUPLET_CROSSES_BAR = "放在這裡會有連音跨過小節線";
const CHORD = "和弦";
const CHORD_DIAGRAM = "和弦指法圖";
const LYRICS = "歌詞";
const PASTE_LYRICS = "貼上整段歌詞";
const lyricsLeft = (count: number) => `音不夠多，最後 ${count} 個音節沒有放入`;
const verseLabel = (field: LyricField) => `第 ${LYRIC_FIELDS.indexOf(field) + 1} 段`;
/** The lyrics of a verse; the first is not counted, as most songs show no other. */
const lyricsLabel = (field: LyricField) => (field === "lyric" ? LYRICS : `${LYRICS}（${verseLabel(field)}）`);
const VERSIONS = "版本記錄";
const BEFORE_RESTORE = "還原前";
const APP = "Sheet Thief Studio";
// The library's pages, named in more than one place.
const HOME = "首頁";
const SHARED = "與我共用的樂譜";
const TRASH = "垃圾筒";
/** What the other members of a score lose with it, and until when its Owner can take it back. */
const SCORE_TRASHED = `所有成員會立刻打不開它，唯讀連結會失效。${DELETED_SCORE_DAYS} 天內可以還原。`;
/** A name, or what a button does, and its key where it has one, such as 「附點（.）」. */
const withKey = (said: string, key: string | null) => (key === null ? said : `${said}（${key}）`);
const barLabel = (bar: number) => `第 ${bar} 小節`;
const barRangeLabel = (first: number, last: number) => `第 ${first}–${last} 小節`;
/** Bars from one to another, one bar by its number alone. */
const barsLabel = (first: number, last: number) => (first === last ? barLabel(first) : barRangeLabel(first, last));
/** One finger over several strings at a fret. */
const barreLabel = (fret: number) => `第 ${fret} 格封閉`;
const SAVE_PHRASE = "存成樂句";
const RETRY = "重試";
const PHRASE_LIBRARY = "樂句庫";
const NO_PHRASES = "還沒有樂句。";
const NO_MATCHING_PHRASES = "沒有符合的樂句。";
/** The images a recognition takes (docs/spec/recognizer.md, section 1), and how many at once. */
const IMAGE_TYPES = "PNG、JPEG 或 WebP";
const MOST_IMAGES = `一次最多 ${recognitionLimits.images.max} 張`;
const RECOGNITION_FAILED = "辨識失敗";
const NOT_SAVED = "沒有儲存";
const SAVE_AS_NEW_PHRASE = "另存成新樂句";
const VERSION_NAME_LENGTH = `名稱長度 ${versionLimits.name.min}–${versionLimits.name.max} 個字元`;
const VERSION_NAME_REQUIRED = "手動存下的版本一定要有名稱。";
const RATE_LIMITED = "嘗試太多次，請稍後再試。";
const megabytes = (bytes: number) => bytes / (1024 * 1024);
/** The bars an import report names, the first 8 of many and how many in all. */
const importedBars = (bars: readonly number[]) => (bars.length <= 8 ? `第 ${bars.join("、")} 小節` : `第 ${bars.slice(0, 8).join("、")} 小節等 ${bars.length} 個小節`);

export const strings = {
  app: {
    name: APP,
    /** The name of the browser's tab on a page that has one. */
    pageTitle: (page: string) => `${page} - ${APP}`,
  },
  // The page one starts on (docs/spec/library.md, section 3).
  home: {
    title: HOME,
    suggestedFolders: "建議的資料夾",
    suggestedScores: "建議的檔案",
    newScore: "新增樂譜",
    importScore: "匯入",
    importFile: "選擇要匯入的檔案",
    empty: "還沒有樂譜。按「新增樂譜」建立第一份，或「匯入」一個檔案。",
    phrases: PHRASE_LIBRARY,
    roles: { owner: "擁有者", editor: "編輯者", viewer: "檢視者" },
  },
  // The library: its frame, its other pages, and what is done to a score or a folder (docs/spec/library.md).
  library: {
    pages: { recent: "近期存取", mine: "我的樂譜", shared: SHARED, trash: TRASH, search: "搜尋結果", folder: "資料夾" },
    nav: "樂譜庫",
    openNav: "開啟選單",
    skip: "跳到主要內容",
    notices: "通知",
    dismiss: "關閉通知",
    new: "新增",
    importFile: "匯入檔案",
    newFolder: "新增資料夾",
    search: "搜尋樂譜和資料夾",
    submitSearch: "搜尋",
    found: (query: string, count: number) => `「${query}」：找到 ${count} 項`,
    retry: RETRY,
    path: "路徑",
    folders: "資料夾",
    scores: "樂譜",
    me: "我",
    view: "檢視方式",
    views: { thumbnails: "縮圖", list: "列表" },
    sort: "排序",
    sorts: { newest: "最近修改", oldest: "最早修改", name: "名稱", nameDown: "名稱（反向）", shared: "最近共用", sharedOldest: "最早共用" } satisfies Record<Order, string>,
    columns: { name: "名稱", owner: "擁有者", updated: "上次修改", reason: "建議的原因", opened: "上次開啟", shared: "共用日期", deleted: "刪除時間", until: "永久刪除", actions: "動作" },
    // What an item says under its name: a time, or a day, and what happened then.
    updated: (when: string) => `${when} 修改`,
    opened: (when: string) => `${when} 開啟`,
    reasons: {
      opened: (when: string) => `${when} 你開啟過`,
      changed: (when: string) => `${when} 有更新`,
      shared: (when: string, owner: string) => `${when} ${owner} 與你共用`,
      active: (when: string) => `${when} 裡面有動靜`,
      made: (when: string) => `${when} 建立`,
    },
    groups: { today: "今天", yesterday: "昨天", week: "過去 7 天", month: "過去 30 天", older: "更早" } satisfies Record<DayGroup, string>,
    empty: {
      recent: "還沒有開過樂譜。開過的樂譜會列在這裡。",
      mine: "這裡還沒有東西。你建立或匯入的樂譜，和你的資料夾，都在這裡。",
      folder: "這個資料夾是空的。",
      shared: "還沒有人與你共用樂譜。別人把你加為成員的樂譜會列在這裡。",
      trash: "垃圾筒是空的。",
      search: (query: string) => `沒有名稱、標題或演出者含有「${query}」的項目。`,
      searchFor: "在上面的搜尋框輸入標題、演出者或資料夾名稱。",
    },
    folderNotFound: { title: "找不到這個資料夾", message: "它可能已經移到垃圾筒，或是別人的資料夾。" },
    /** The button of an item's menu, and the heading of the menu on a phone. */
    menuOf: (name: string) => `「${name}」的動作`,
    actions: { open: "開啟", rename: "重新命名", move: "移動", settings: "成員與設定", trash: `移到${TRASH}`, leave: "離開樂譜", restore: "還原", deleteForGood: "永久刪除" },
    // The dialogs.
    cancel: "取消",
    close: "關閉",
    folderName: "資料夾名稱",
    scoreTitle: "標題",
    folderNameRule: `名稱長度 ${folderLimits.name.min}–${folderLimits.name.max} 個字元。`,
    scoreTitleRule: `標題長度 1–${MAX_TITLE} 個字元。`,
    create: "建立",
    rename: { score: "重新命名樂譜", folder: "重新命名資料夾", save: "儲存" },
    move: {
      title: (name: string) => `移動「${name}」`,
      noFolders: "這裡面沒有其他資料夾。",
      to: (name: string) => `移到「${name}」`,
      here: "已經在這裡",
      onlyMine: "資料夾只有你看得到，移動不會影響其他成員。",
    },
    trash: {
      score: (title: string) => `要把「${title}」移到${TRASH}嗎？${SCORE_TRASHED}`,
      folder: (name: string, owned: number) =>
        `要把「${name}」和裡面的資料夾移到${TRASH}嗎？${owned === 0 ? "" : `你擁有的 ${owned} 份樂譜會一起移過去，所有成員會立刻打不開它們，唯讀連結會失效。`}裡面別人的樂譜不受影響。${DELETED_SCORE_DAYS} 天內可以還原。`,
      confirm: `移到${TRASH}`,
    },
    // The page of the trash (section 5).
    trashHelp: `刪除後 ${DELETED_SCORE_DAYS} 天內可以還原，之後會永久刪除。還原後唯讀連結要重新產生。`,
    until: (day: string) => `${day} 永久刪除`,
    scoresInside: (count: number) => (count === 0 ? "裡面沒有樂譜" : `裡面有 ${count} 份樂譜`),
    emptyTrash: `清空${TRASH}`,
    deleteForGood: {
      title: "永久刪除",
      score: (title: string) => `要永久刪除「${title}」嗎？它的內容和所有版本會馬上刪除，所有成員都不能再打開它。不能復原。`,
      folder: (name: string) => `要永久刪除「${name}」嗎？跟著它進${TRASH}的資料夾和樂譜會馬上一起刪除，那些樂譜的所有成員都不能再打開它們。不能復原。`,
      all: `${TRASH}裡的所有資料夾和樂譜會馬上刪除，那些樂譜的所有成員都不能再打開它們。不能復原。`,
      confirm: "永久刪除",
    },
    // What was just done, said once it is.
    done: {
      folderMade: (name: string) => `已新增資料夾「${name}」`,
      renamed: (name: string) => `已改名為「${name}」`,
      moved: (name: string, folder: string) => `「${name}」已移到「${folder}」`,
      movedOut: (title: string) => `「${title}」已從資料夾移出，仍在「${SHARED}」`,
      trashed: (name: string) => `「${name}」已移到${TRASH}`,
      left: (title: string) => `已離開「${title}」`,
      restored: (name: string) => `「${name}」已還原`,
      deletedForGood: (name: string) => `「${name}」已永久刪除`,
      trashEmptied: `${TRASH}已清空`,
    },
    // Refusals that mean more here than their code does elsewhere.
    refused: {
      gone: "這個項目或資料夾已經不在了，可能在別處被刪除或移走。",
      readOnly: "伺服器暫時不能改這份樂譜，請稍後再試。",
      tooManyFolders: `資料夾最多 ${MAX_FOLDERS} 個，${TRASH}裡的也算。`,
    },
  },
  // The dialog of a new score (docs/spec/commands.md, section 10).
  newScore: {
    title: "新增樂譜",
    scoreTitle: "標題",
    parts: "聲部",
    preset: "聲部種類",
    count: "數量",
    tuning: "調弦",
    tunings: { standard: "標準", drop: "Drop（最低弦降全音）", halfDown: "降半音", wholeDown: "降全音", custom: "逐弦自訂" } satisfies Record<TuningOption | "custom", string>,
    string: (string: number) => `第 ${string} 弦`,
    addPart: "再加一種聲部",
    removePart: "移除",
    tooManyParts: TOO_MANY_PARTS,
    beats: "每小節拍數",
    beatUnit: "拍的單位",
    beatUnits: { 1: "全音符", 2: "二分音符", 4: "四分音符", 8: "八分音符", 16: "十六分音符", 32: "三十二分音符" } satisfies Record<TimeSignature["denominator"], string>,
    tempo: "速度（每分鐘四分音符數）",
    create: "建立",
    cancel: "取消",
    close: "關閉",
  },
  // Importing a file as a new score (docs/spec/import-export.md, section 2): what was read, the
  // import report, and why a file makes no score.
  importScore: {
    title: "匯入檔案",
    reading: (file: string) => `正在讀取「${file}」…`,
    summary: (parts: number, bars: number) => `${parts} 個聲部，${bars} 個小節`,
    reportTitle: "匯入報告",
    reportHelp: "下列內容無法完整轉換，建立後會省略或改成最接近的寫法：",
    nothingLost: "所有內容都能轉換。",
    /** How many times a loss happens, and in which bars when it happens in some. */
    times: (count: number, bars: readonly number[]) => (bars.length === 0 ? `${count} 處` : `${count} 處（${importedBars(bars)}）`),
    create: "建立樂譜",
    cancel: "取消",
    close: "關閉",
    failures: {
      fileTooLarge: `檔案超過 ${megabytes(MAX_IMPORT_FILE_BYTES)} MB，無法匯入。`,
      unreadable: "讀不了這個檔案。只能匯入 Guitar Pro 或 MusicXML 檔案。",
      tooManyParts: `聲部超過 ${MAX_PARTS} 個，無法匯入。`,
      tooManyNonDrumParts: `鼓以外的聲部超過 ${MAX_NON_PERCUSSION_PARTS} 個，無法匯入。`,
      tooManyBars: `小節超過 ${MAX_BARS} 個，無法匯入。`,
      tooLarge: `轉換後的樂譜超過 ${megabytes(MAX_IMPORT_BYTES)} MB，無法匯入。`,
      invalid: "這個檔案轉換時出了問題，無法匯入。",
    } satisfies Record<ImportFailure, string>,
    losses: {
      titleTruncated: `標題超過 ${MAX_TITLE} 字，已截斷`,
      artistTruncated: `演出者超過 ${MAX_TITLE} 字，已截斷`,
      partNameTruncated: `聲部名稱超過 ${MAX_PART_NAME} 字，已截斷`,
      sectionTruncated: `段落名稱超過 ${MAX_SECTION_NAME} 字，已截斷`,
      textTruncated: `拍點文字超過 ${MAX_BEAT_TEXT} 字，已截斷`,
      lyricTruncated: `歌詞超過 ${MAX_LYRIC} 字，已截斷`,
      chordTruncated: `和弦名稱超過 ${MAX_CHORD_NAME} 字，已截斷`,
      jump: "D.S.、D.C.、Coda、Fine 等跳躍記號，已省略",
      tempoInBar: "小節中途的速度變化，已省略",
      tempoText: "速度文字，已省略",
      tempoOutOfRange: `速度超出 ${TEMPO_RANGE.min}–${TEMPO_RANGE.max}，已改成範圍內最接近的值`,
      timeSignature: "不支援的拍號，已改成 4/4",
      swing: "Swing 等搖擺節奏，已省略",
      fermata: "沒有音符或休止符從那裡開始的延長記號，已省略",
      repeatCount: `反覆超過 ${MAX_REPEAT} 次，已改成 ${MAX_REPEAT} 次`,
      strings: `弦數不在 ${STRING_COUNTS.min}–${STRING_COUNTS.max} 的弦樂器，已改成五線譜聲部`,
      tablatureHidden: "只顯示五線譜的吉他或貝斯，已改成五線譜聲部，不保留調弦與格號",
      capo: "移調夾超出範圍，已改成範圍內最接近的值",
      clef: "不支援的譜號或中途換譜號，已改用第一個譜號或高音譜號",
      staves: `超過 ${MAX_STAVES} 個譜表的聲部，只保留前 ${MAX_STAVES} 個`,
      voices: "第 3 條以後的聲線，已省略",
      transposition: "移調樂器的移調，已省略",
      duration: "短於六十四分音符或長於全音符的拍點，已省略",
      dots: "超過 2 個附點，已改成 2 個",
      tuplet: "不支援的連音，已改成一般拍點",
      grace: "一拍有兩組以上、後面沒有拍點、或這種聲部沒有的裝飾音，已省略",
      cue: "提示音符（小音符），已省略",
      dynamic: "pppp、ffff、sf、fz 等力度，已改成最接近的力度或省略",
      crescendo: "寫在空白處的漸強、漸弱，已省略",
      lyricLines: `第 ${LYRIC_FIELDS.length + 1} 段以後的歌詞，已省略`,
      lyricOnUnpitched: "鼓聲部上的歌詞，已省略",
      chord: "不在拍點開頭的和弦，已移到同一小節最近的拍點；放不下、寫在鼓聲部上或沒有名稱的，已省略",
      chordDiagram: "弦數和聲部不同，或按弦超出五格的和弦指法圖，已省略，保留和弦名稱",
      slashed: "斜線節奏譜，已省略",
      ottava: "八度記號，已省略",
      pedal: "踏板記號，已省略",
      whammy: "搖桿，已省略",
      tremolo: "Tremolo picking，已省略",
      arpeggio: "琶音，已省略",
      fret: `超過第 ${MAX_FRET} 格的音，已省略`,
      pitch: "音高超出範圍或重複的音，已省略",
      drum: "不認得的鼓件，已省略",
      bend: "推弦曲線，已改成最接近的推弦",
      harmonic: "不支援的泛音，已省略",
      slide: "不支援的滑音，已省略",
      trill: "Trill，已省略",
      fingering: "指法，已省略",
      ornament: "裝飾記號，已省略",
      slur: "跨到別的聲線，或和另一條相接、重疊的圓滑線，已省略或接成一條",
      technique: "這種聲部沒有、或不支援的技巧，已省略",
    } satisfies Record<ImportLoss, string>,
  },
  score: {
    unavailable: "無法開啟這份樂譜",
    label: "譜面",
    // The groups of the score's toolbar, named for assistive technology.
    toolbar: { playback: "播放", view: "檢視", edit: "編輯", flags: "標記" },
    sync: { syncing: "同步中…", synced: "已同步", offline: "離線" },
    // The banner while the connection is down (docs/spec/views.md, section 10): in the edit view
    // one types in, and in any other (a Viewer's, the Read view, a guest's).
    offline: {
      editing: "離線中。可以繼續編輯，恢復連線後會自動合併。",
      reading: "離線中，恢復連線後會繼續更新。",
    },
    viewerCannotEdit: "檢視者無法修改",
    // The members on the score now (docs/spec/views.md, section 8): each once, a member who only
    // reads marked so; their names are those they chose.
    presence: {
      members: "正在看這份樂譜的成員",
      reading: "（檢視中）",
    },
    // What a reconnection found changed, said on the score opened anew (docs/spec/collab.md, section 7).
    roleChanged: (role: string) => `你的角色已改為${role}。`,
    // Why nobody may change the score here, whatever their role (docs/spec/views.md, section 10).
    // Locked until the page is loaded again: each says so.
    readOnly: {
      newerSchema: "這份樂譜由較新的版本建立，請重新整理頁面。",
      missingMigration: "伺服器還不能讀這份樂譜，暫時只能檢視；伺服器更新後請重新整理頁面。",
      migrationFailed: "伺服器讀這份樂譜時發生錯誤，暫時只能檢視；問題排除後請重新整理頁面。",
    } satisfies Record<ReadOnlyReason, string>,
    // Locked while open for typing, the score opened anew from the server's document: what this
    // tab wrote and the server never took went with the old one (docs/spec/collab.md, 2.1).
    readOnlyDropped: (why: string) => `已改用伺服器上的版本，這個分頁沒同步到伺服器的修改已經丟掉。${why}`,
    // The server closed this tab's connection for good (docs/spec/collab.md, section 9): what it
    // holds would be refused again at every reconnection. Opening the score anew drops it.
    closed: {
      reasons: {
        tooDeep: "這個分頁裡有伺服器不接受的內容（巢狀太深的資料），已停止同步，之後的修改也不會儲存。重新載入會改用伺服器上的版本，這個分頁還沒儲存的修改會全部丟掉。",
      } satisfies Record<ClosedNotice["reason"], string>,
      reload: "重新載入",
      reloaded: "已重新載入伺服器上的版本，先前那個分頁沒儲存的修改已丟掉。",
    },
    // The 404 page of a member removed from the score, or of a score deleted, while it was open.
    removed: "你已經不是這份樂譜的成員，或樂譜已被刪除。",
    // The box K opens for the chord symbol of a beat, and why a name was not saved.
    chord: CHORD,
    chordTooLong: `和弦名稱最多 ${MAX_CHORD_NAME} 個字元`,
    /** From its box or its dialog: another member took the beat away meanwhile. */
    chordGone: "和弦沒有存進去：那個拍點已經不在了",
    // The box Enter opens for the text over a beat.
    beatText: "拍點文字",
    /** Another member took the beat away while its box was open. */
    textGone: "文字沒有存進去：那個拍點已經不在了",
    // The box of lyrics mode (Shift+Enter), which names its verse, and why a syllable with its - was not saved.
    lyrics: lyricsLabel,
    lyricTooLong: `一個音節最多 ${MAX_LYRIC} 個字元`,
    /** Typed or pasted in the box: another member took the beat away meanwhile. */
    lyricGone: "歌詞沒有存進去：那個拍點已經不在了",
    /** A text pasted in the box was put under the notes, but for its end. */
    lyricsLeft,
    /** The same of the dialog, which keeps the whole text then. */
    lyricsLeftKept: (count: number) => `${lyricsLeft(count)}。整段歌詞還留在「${PASTE_LYRICS}」裡`,
    // A button of the chords, the lyrics or the texts that found none to work on, by what it runs (`EditorAction`).
    nothingThere: {
      chord: "這裡不能放和弦",
      moveChords: "這裡沒有可以移調的和弦",
      chordDiagrams: "這裡沒有找得到指法的和弦",
      text: "這裡沒有可以寫文字的拍點",
      lyrics: "從這裡起沒有可以放歌詞的音",
    },
    // What a key that did nothing tells the member (`SessionHint`).
    hints: {
      oneVoice: "弦樂聲部只有一條聲線",
      endOfScore: "已經到譜尾，要繼續輸入請先加小節",
      tooManyBars: TOO_MANY_BARS,
      lastBar: "至少要留下一個小節",
      tooManyParts: TOO_MANY_PARTS,
      lastPart: "至少要留下一個聲部",
      othersWrote: "這個聲部或小節裡有別人寫的內容，所以留在譜上",
      notATuplet: "這個時值不能分成這種連音",
      insideTuplet: INSIDE_TUPLET,
      pastBar: "連音超出小節，請換短一點的時值",
      noString: "旁邊的弦彈不出這個音，或已經有音",
      gone: PLACE_GONE,
      notEnoughStaves: NOT_ENOUGH_STAVES,
      invalid: "這段內容無法重複",
      otherKind: OTHER_KIND,
      tooManyStrings: STRINGS_NOT_HERE,
      tupletCrossesBar: TUPLET_CROSSES_BAR,
      notDivisible: "有連音或太短的音跨過新的小節線，拆不開，拍號沒有改",
      beatsOverlap: "這一段有重疊的拍點，先處理標記再改拍號",
      barMarksMoved: "有些速度、調號、段落、反覆、跳房子或弱起對不上新的小節線，已經移到最近的小節或拿掉，請檢查",
      timeSigStays: "每個小節都要有拍號：可以換，不能刪除",
      clefStays: "每行譜表都要有譜號：可以換，不能刪除",
      tempoStays: "這是沒有寫速度時的預設值，不能刪除：可以在小節屬性裡改",
      fermataHidden: "這個延長記號寫在沒有顯示的聲部裡，所以留著",
      ...RANGE_HINTS,
    } satisfies Record<SessionHint, string>,
    // What a paste tells the member (docs/spec/phrases.md, section 2; docs/spec/commands.md, 5.6
    // and 5.7): why nothing was pasted, or what was done besides (several are said together).
    clipboard: {
      refused: {
        nothing: NOTHING_TO_PASTE,
        gone: PLACE_GONE,
        // Not a fragment once the session checks it again: as good as none.
        invalid: NOTHING_TO_PASTE,
        otherKind: OTHER_KIND,
        tooManyStrings: STRINGS_NOT_HERE,
        otherStaves: "貼上的內容用到這個聲部沒有的譜表",
        tooManyBars: TOO_MANY_BARS,
        notEnoughStaves: NOT_ENOUGH_STAVES,
        insideTuplet: INSIDE_TUPLET,
        tupletCrossesBar: TUPLET_CROSSES_BAR,
      } satisfies Record<PasteRefusal, string>,
      hints: { ...DROP_HINTS, ...RANGE_HINTS } satisfies Record<PasteHint, string>,
      joiner: "；",
    },
    // A title read as empty (co-editing can empty it; docs/spec/schema.md, section 2).
    untitled: "未命名",
    // The title and the artist, changed in the title bar of the editable view (docs/spec/commands.md, 7.3).
    heading: {
      edit: "修改標題",
      editTitle: "修改標題與演出者",
      title: "標題",
      artist: "演出者",
      artistHelp: "留空表示不寫演出者",
      apply: "套用",
      cancel: "取消",
    },
    // The panel of the parts (docs/spec/commands.md, 7.1 and 7.2): the editable view only.
    parts: {
      panel: "聲部",
      panelKey: (key: string | null) => withKey("新增、刪除、排序聲部，修改聲部屬性", key),
      close: "關閉",
      list: "聲部（拖動可以排序）",
      kinds: { fretted: "弦樂", percussion: "鼓", pitched: "五線譜" } satisfies Record<PartKind, string>,
      strings: (count: number) => `${count} 弦`,
      drag: (name: string) => `拖動「${name}」排序`,
      edit: (name: string) => `修改「${name}」的屬性`,
      moveUp: (name: string) => `把「${name}」往上移`,
      moveDown: (name: string) => `把「${name}」往下移`,
      removeOf: (name: string) => `刪除「${name}」`,
      add: "新增聲部",
      preset: "聲部種類",
      tuning: "調弦",
      atLimit: `聲部已經到上限：最多 ${MAX_PARTS} 個，其中鼓以外最多 ${MAX_NON_PERCUSSION_PARTS} 個`,
      properties: (name: string) => `「${name}」的屬性`,
      fixed: "聲部種類、弦數與譜表數建立後不能改。",
      name: "名稱",
      tuningHelp: "格號不變，所以音高會跟著調弦改變。",
      capo: "移調夾（第幾格，0 是沒有）",
      program: "音色（General MIDI 編號 0–127）",
      clef: (staff: number) => `第 ${staff} 個譜表的譜號`,
      clefs: { treble: "高音譜號", bass: "低音譜號", "treble-8vb": "高音譜號（低八度）" } satisfies Record<PitchedClef, string>,
      clefHelp: "譜號只影響顯示，音高不變。",
      apply: "套用",
      // Asked before a part goes with all it holds: deleting bars asks nothing, deleting a part does (commands.md, 7.1).
      confirmDelete: {
        title: "刪除聲部",
        message: (name: string, bars: number) =>
          `${bars === 0 ? `要刪除「${name}」嗎？它沒有任何內容。` : `要刪除「${name}」嗎？它有 ${bars} 個小節有內容，會一起刪除。`}刪除之後可以用復原找回來。`,
        confirm: "刪除",
        cancel: "取消",
      },
    },
    // Bars inserted and deleted, and the panel of the cursor's bar (docs/spec/commands.md, section 6):
    // the toolbar's buttons say the key of this platform, the panel works on every part.
    bars: {
      insert: "插入小節",
      insertKey: (key: string | null) => withKey("在游標所在的小節之前插入小節", key),
      remove: "刪除小節",
      removeKey: (key: string | null) => withKey("刪除游標所在的小節，或選取的小節", key),
      append: "＋小節",
      appendTitle: "在譜尾加一個小節",
      bar: barLabel,
      range: barRangeLabel,
      allParts: "會改動所有聲部",
      timeSig: "拍號",
      timeSigOnward: "從這個小節到下一個不同的拍號，音樂重新分小節",
      timeSigRange: "只有選取的小節重新分小節，最後一個用休止補滿",
      tempo: "速度（每分鐘四分音符數）",
      tempoHere: "從這個小節起",
      tempoInherited: (tempo: number) => `沒有變化，沿用 ${tempo}`,
      clearTempo: "清除速度",
      keySig: "調號",
      keyMode: "大小調",
      keyModes: { major: "大調", minor: "小調" } satisfies Record<KeySignature["mode"], string>,
      key: "調",
      /** A key by name and by what it writes, such as 「B♭ 大調（2 個降記號）」. */
      keyName: ({ fifths, mode }: KeySignature) => {
        const tonic = KEY_TONICS[mode][fifths + 7];
        const marks = fifths === 0 ? "沒有升降記號" : fifths > 0 ? `${fifths} 個升記號` : `${-fifths} 個降記號`;
        return `${tonic} ${mode === "major" ? "大調" : "小調"}（${marks}）`;
      },
      keySigHere: (bar: number) => `從第 ${bar} 小節起`,
      keySigInherited: (bar: number, name: string) => `第 ${bar} 小節沒有變化，沿用 ${name}`,
      clearKeySig: "清除調號",
      section: "段落名稱",
      sectionHere: (bar: number) => `從第 ${bar} 小節開始的段落，例如「主歌」、「副歌」`,
      clearSection: "清除段落名稱",
      repeat: "反覆",
      repeatTimes: "總共演奏幾次",
      repeatOnBar: "反覆開始與結束都寫在這個小節",
      repeatOnRange: (first: number, last: number) => `反覆開始寫在第 ${first} 小節，結束寫在第 ${last} 小節`,
      repeatStartHere: "這裡是反覆開始",
      repeatEndHere: (times: number) => `這裡是反覆結束，總共演奏 ${times} 次`,
      setRepeat: "設定反覆",
      clearRepeatStart: "清除反覆開始",
      clearRepeatEnd: "清除反覆結束",
      voltas: "跳房子：只在勾選的第幾遍演奏",
      voltaPass: (pass: number) => `第 ${pass} 遍`,
      voltasOnBar: "寫在這個小節",
      voltasOnRange: "寫在選取的每一個小節",
      // Told only, not refused: a repeat set or changed later can make the pass sound (docs/spec/commands.md, section 6).
      voltasUnplayed: (passes: readonly number[], times: number) =>
        `${times === 1 ? "這裡沒有反覆" : `對應的反覆總共只演奏 ${times} 次`}，第 ${passes.join("、")} 遍不會演奏`,
      clearVoltas: "清除跳房子",
      anacrusis: "弱起小節",
      anacrusisHelp: "只有第一小節可以是弱起小節。它的長度是裡面最長的聲線，後面沒有的時間不標出來。",
      apply: "套用",
    },
    dismiss: "關閉",
    settings: "設定",
    versions: VERSIONS,
    // The music font, or the worker that lays out the score, could not be had (#151).
    drawing: {
      failed: "譜面載入失敗",
      retry: RETRY,
    },
    player: {
      loading: "音色載入中…",
      unavailable: "這個瀏覽器無法播放聲音",
      failed: "音色載入失敗",
      retry: RETRY,
      play: "播放",
      pause: "暫停",
      stop: "停止",
      bar: barLabel,
    },
    // The Read view, chosen by a member whose device could be typed on (docs/spec/views.md, section 1).
    viewMode: {
      name: "檢視模式",
      enter: "改用檢視模式：只看譜與播放，不能修改",
      leave: "離開檢視模式",
      offline: "離線中，現在不能切換檢視模式。恢復連線後再試一次。",
    },
    // Playback shared with the others on the score (docs/spec/playback.md, section 8).
    together: {
      name: "一起播放",
      startTitle: "開始一起播放：加入的人會用同樣的進度播放",
      joinTitle: "加入一起播放",
      leaveTitle: "離開一起播放",
      playing: (count: number) => `一起播放（${count}）`,
      others: (count: number) => `有 ${count} 人正在一起播放這份樂譜。`,
      join: "加入",
      // A click on the score, or a key, of who only plays along.
      guestCannot: "一起播放時，播放位置由樂譜的成員控制。離開一起播放就可以自己播放。",
      offline: "離線中，暫時不能控制一起播放。",
    },
    // Each member's own playback settings (docs/spec/playback.md, sections 1 and 3).
    mixer: {
      open: "混音",
      openKey: (key: string | null) => withKey("各聲部的靜音、獨奏、音量，播放速度、節拍器與預備拍", key),
      title: "混音",
      close: "關閉",
      mute: "靜音",
      solo: "獨奏",
      muteOf: (part: string) => `${part}：靜音`,
      soloOf: (part: string) => `${part}：獨奏`,
      volumeOf: (part: string) => `${part}：音量`,
      percent: (value: number) => `${Math.round(value * 100)}%`,
      shared: "和其他聲部共用聲道：靜音、獨奏與音量會一起作用在那些聲部上",
      speed: "播放速度",
      loop: "循環",
      loopNone: "沒有選取範圍（選取小節或拍點就會循環播放）",
      loopBars: barsLabel,
      loopBeats: (first: number, last: number) => `${barsLabel(first, last)}裡選取的拍點`,
      metronome: "節拍器",
      countIn: "預備拍（一小節）",
      whilePlaying: "播放中修改",
      modes: {
        a: "停止輸入後重新產生聲音",
        b: "暫停、停止或循環回頭時才更新",
      } satisfies Record<WhilePlaying, string>,
      // Behaviour (b), while what plays is the score before a change (docs/spec/views.md, section 10).
      behind: "播放的是修改前的內容",
    },
    // How long the sound takes to be heard on this device (docs/spec/playback.md, section 10).
    calibration: {
      open: "校正聲音延遲…",
      openTitle: "用藍牙耳機或喇叭時，譜面可能比聲音早。校正之後，播放位置會和聽到的聲音一致",
      apply: (delay: number) => `套用校正（聲音晚 ${delay} ms）`,
      outdated: "瀏覽器回報的延遲和校正時差很多，可能換了耳機或喇叭，所以暫時不套用。請重新校正。",
      title: "校正聲音延遲",
      close: "關閉",
      cancel: "取消",
      steps: { flash: "第 1 段，共 2 段：跟著閃光打拍子", click: "第 2 段，共 2 段：跟著喀聲打拍子", adjust: "微調" },
      hints: {
        flash: "先接好平常聽的耳機或喇叭。開始後，燈每閃一次就按一次，也可以按空白鍵。這一段沒有聲音。",
        click: "開始後，每聽到一聲喀就按一次。跟著聽到的聲音按就好，這一段沒有閃光。",
        adjust: "閃光和喀聲應該同時出現。閃光比較早就往右拉，比較晚就往左拉。",
      },
      start: "開始",
      tap: "跟著拍子按",
      rest: "收到了",
      counted: (count: number, of: number) => `${count} / ${of}`,
      few: "沒有收到足夠的拍子，請再試一次。聽不到喀聲的話，先檢查音量和輸出裝置。",
      unsteady: "拍子不夠穩，算不出延遲。請再試一次，或直接用拉桿調整。",
      bySlider: "直接用拉桿調整",
      byTaps: "重新打拍子",
      delay: "聲音比畫面晚",
      ms: (delay: number) => `${delay} ms`,
      play: "播放喀聲與閃光",
      stop: "停止",
      save: "套用",
      playing: "樂譜正在播放。請先暫停，或離開一起播放，再校正。",
    },
    // What is wrong in the score, pointed out only (docs/spec/flags.md): how many, the next one, and what each kind is.
    flags: {
      count: (count: number) => `標記 ${count}`,
      next: "下一個標記",
      nextKey: (key: string | null) => withKey("跳到下一個標記", key),
      kinds: {
        overfull: "這條聲線的拍點重疊，或超出小節",
        danglingTie: "連結線前面沒有同一個音可以連接",
        danglingLink: "搥弦、勾弦或連到下一個音的滑音後面沒有音",
        invalidContent: "這裡有讀不懂的內容，已經略過",
      } satisfies Record<Flag["kind"], string>,
    },
    // The phrase sidebar of the editable view (docs/spec/phrases.md, section 6): my phrases, those
    // that fit the cursor's part unless all are asked for, a preview, and a drop on a bar.
    phraseSidebar: {
      open: "樂句側欄",
      openKey: (key: string | null) => withKey("開關樂句側欄", key),
      title: "樂句",
      close: "關閉",
      search: "搜尋樂句",
      showAll: "顯示全部，包含和游標所在聲部不相容的",
      help: "拖到譜面上的小節放下，或選好樂句按 Enter 放到游標所在的小節。",
      empty: NO_PHRASES,
      noneFit: "沒有和游標所在聲部相容的樂句。",
      noMatch: NO_MATCHING_PHRASES,
      library: PHRASE_LIBRARY,
      preview: (name: string) => `「${name}」的預覽`,
      closePreview: "關閉預覽",
      dropAtCursor: "放到游標所在的小節",
      /** Over a part of another kind, while a phrase is dragged over it. */
      cannotDrop: "不能放",
      // What a drop tells, no dialog (docs/spec/commands.md, 5.7).
      hints: DROP_HINTS,
      refused: {
        gone: "要放的小節或聲部已經不在了",
        otherKind: "只能放進同一種聲部",
        tooManyStrings: "樂句用到的弦超過這個聲部的弦數",
        otherStaves: "樂句用到這個聲部沒有的譜表",
        tooManyBars: TOO_MANY_BARS,
        invalid: "這個樂句的內容讀不懂，沒有放入",
      } satisfies Record<DropRefusal, string>,
    },
    // Each member's own display options (docs/spec/views.md, section 6).
    display: {
      parts: "顯示聲部",
      only: "只看",
      onlyPart: (name: string) => `只看「${name}」`,
      // The narrow Read view, on the button: which parts are shown.
      shownParts: (first: string, shown: number, all: number) => (shown === 1 ? first : shown === all ? "全部聲部" : `${first}等 ${shown} 個聲部`),
      zoom: "縮放",
      scale: (scale: number) => `${Math.round(scale * 100)}%`,
      // The narrow Read view: the rest of the options in a drawer.
      options: "選項",
      closeOptions: "收起選項",
    },
    // Export to a file (docs/spec/import-export.md, section 3): any member, in any view; never a guest.
    export: {
      open: "匯出",
      formats: { gp7: "Guitar Pro 7（.gp）", midi: "MIDI（.mid）" } satisfies Record<ExportFormat, string>,
      failed: "匯出失敗，請再試一次",
    },
  },
  // The phrase library (/phrases; docs/spec/phrases.md, section 4).
  phrases: {
    title: PHRASE_LIBRARY,
    newPhrase: "新增樂句",
    empty: NO_PHRASES,
    noMatch: NO_MATCHING_PHRASES,
    kind: "種類",
    allKinds: "全部",
    kinds: { fretted: "弦樂 TAB", percussion: "鼓", pitched: "五線譜" } satisfies Record<PartKind, string>,
    search: "搜尋名稱",
    strings: (count: number) => `${count} 弦`,
    staves: (count: number) => `${count} 個譜表`,
    bars: (count: number) => `${count} 小節`,
    /** What a list says of a phrase besides its name, in the library and in the sidebar: its kind, its strings or its staves (more than one), its bars. */
    details: (phrase: Pick<PhraseSummary, "kind" | "stringCount" | "staffCount" | "barCount">) =>
      [
        strings.phrases.kinds[phrase.kind],
        phrase.stringCount === null ? null : strings.phrases.strings(phrase.stringCount),
        phrase.staffCount !== null && phrase.staffCount > 1 ? strings.phrases.staves(phrase.staffCount) : null,
        strings.phrases.bars(phrase.barCount),
      ]
        .filter((part) => part !== null)
        .join(" · "),
    rename: "改名",
    duplicate: "複製",
    delete: "刪除",
    /** Recognizing images of a TAB (docs/spec/phrases.md, sections 4 and 7): on every device. */
    recognize: "從圖片辨識",
    recognizeHelp: `${IMAGE_TYPES}，${MOST_IMAGES}，依頁序選取。`,
    tooManyImages: `${MOST_IMAGES}圖片。`,
    /** Refused for an upload with no image in it (400 on `images`). */
    noImages: "請至少選擇一張圖片。",
    /** Refused for a body the server could not read as images (400 without fields): the files could not be sent as they are. */
    uploadUnreadable: "無法讀取上傳的檔案，請重新選擇圖片再試一次。",
    /** Refused for its size (413): the limits of docs/spec/recognizer.md, section 4. */
    imagesTooLarge: `檔案太大：每張最多 ${megabytes(recognitionLimits.imageBytes)} MB，合計最多 ${megabytes(recognitionLimits.imagesBytes)} MB。`,
    /** Refused for its type (415): which image, from 1. */
    unsupportedImage: (page: number) => `第 ${page} 張不是 ${IMAGE_TYPES} 圖片（例如 HEIC 要先轉檔）。`,
    /** The recognitions not yet saved nor discarded. */
    pending: "待審核",
    pendingItem: (pages: number, at: string) => `${at} · ${pages} 張圖片`,
    pendingStatus: { running: "辨識中", succeeded: "可以審核", failed: RECOGNITION_FAILED } satisfies Record<RecognitionStatus, string>,
  },
  // The review page of a recognition (/recognitions/:id; docs/spec/phrases.md, section 7, and
  // docs/spec/recognizer.md): progress, why it failed, and the result opened in the phrase editor.
  recognition: {
    title: "辨識結果",
    library: PHRASE_LIBRARY,
    running: "辨識中，完成後會自動顯示結果。辨識一份 TAB 可能要幾分鐘。",
    /** The headline of a failure: that it failed, and why. */
    failed: (reason: string) => `${RECOGNITION_FAILED}：${reason}`,
    /** Why a recognition failed, and what to try (docs/spec/recognizer.md, 5.2). */
    failures: {
      recognition_failed: { reason: "沒有辨識出 TAB。", advice: "請確認圖片是吉他或貝斯的 TAB，拍得清楚、沒有歪斜，再試一次。" },
      timeout: { reason: "辨識超過時間上限。", advice: "請減少一次上傳的張數，或把圖片裁成只有 TAB 的部分再試一次。" },
      unavailable: { reason: "辨識服務暫時無法使用。", advice: "請稍後再試一次。" },
      busy: { reason: "辨識服務正在處理別人的圖片。", advice: "請稍後再試一次。" },
      interrupted: { reason: "伺服器在辨識途中重新啟動，這次辨識沒有完成。", advice: "請重新上傳一次。" },
    } satisfies Record<RecognitionError["code"], { reason: string; advice: string }>,
    /** A page's own reason (docs/spec/recognizer.md, 5.2). */
    pageFailure: (page: number, code: RecognizerPageError["code"]) =>
      `第 ${page} 張：${
        {
          no_staff: "找不到譜表的線，請確認這張是 TAB。",
          no_notes: "找到譜表，但讀不到格號，請拍得更清楚一些。",
          invalid_image: "圖片無法讀取，檔案可能損壞。",
          image_too_large: "圖片太大（超過 40 百萬像素），請縮小後再試。",
        }[code]
      }`,
    /** What the fragment leaves out of what was read (docs/spec/recognizer.md, 7.2). */
    skippedTitle: "略過的項目",
    noneSkipped: "沒有略過任何項目。",
    skipped: (item: RecognitionSkipped): string => {
      switch (item.code) {
        case "grace_notes":
          return `裝飾音 ${item.count} 個，請自行補上`;
        case "capo":
          return `移調夾第 ${item.fret} 格（樂句不帶移調夾）`;
        case "tuning_unrecognized":
          return `讀不懂的調弦「${item.raw}」`;
        case "bend_clamped":
          return `超過 4 個半音的推弦 ${item.count} 個，改成 4 個半音`;
        case "sections":
          return "段落名稱";
        case "tempo":
          return "速度";
        case "repeats":
          return "反覆記號與跳房子";
        case "jumps":
          return "反覆指示（Segno、Coda 等）";
      }
    },
    warningsTitle: "提醒",
    warning: (item: RecognizerWarning): string => {
      switch (item.code) {
        case "rhythm_estimated":
          return `${item.params.bars.map(barLabel).join("、")}的時值是從音符間距估出來的，請檢查`;
        case "overlapping_notes":
          return `第 ${item.params.page} 張有 ${item.params.count} 個同一條弦上重疊的音符被略過`;
        case "staves_ignored":
          return `${item.params.count} 行弦數和其他行不同的譜表被略過`;
        case "bar_too_dense":
          return `第 ${item.params.page} 張有個小節的音太多，這個小節的音都當成 32 分音符`;
        case "fixed_durations":
          return "不是每一行都有小節線，時值用固定長度，請檢查";
        case "other":
          return "辨識時有其他提醒，請仔細檢查結果";
      }
    },
    /** The tuning as read (docs/spec/recognizer.md, section 6). */
    tuningNotFound: "圖片上沒有讀到調弦，先用標準調弦。",
    tuningUnrecognized: (raw: string) => `讀不懂圖片上的調弦「${raw}」，先用標準調弦。請確認調弦，需要時手動選擇。`,
    chooseTuning: "選擇調弦",
    images: "原圖",
    imageAlt: (page: number) => `第 ${page} 張原圖`,
    save: SAVE_PHRASE,
    discard: "捨棄",
    /** The name a phrase saved from a recognition starts with: the day it was recognized. */
    defaultName: (day: string) => `辨識結果 ${day}`,
    edited: `有修改尚未${SAVE_PHRASE}`,
    /** On a phone or a tablet the result is only looked at and played (`canType`). */
    desktopOnly: `請在電腦上審核並${SAVE_PHRASE}`,
    saveDialog: { title: SAVE_PHRASE, name: "名稱", save: "儲存", cancel: "取消", close: "關閉" },
    discardDialog: {
      title: "捨棄辨識結果",
      message: "要捨棄這次辨識嗎？辨識結果與原圖都會刪除，無法復原。",
      confirm: "捨棄",
      cancel: "取消",
    },
    /** Leaving for another page of the app with changes not saved as a phrase. */
    leave: {
      title: `修改還沒有${SAVE_PHRASE}`,
      message: `辨識結果的修改還沒有${SAVE_PHRASE}，離開之後就沒有了（辨識結果本身會保留）。要離開嗎？`,
      confirm: "離開",
      cancel: "留下",
    },
  },
  newPhrase: {
    title: "新增樂句",
    name: "名稱",
    defaultName: "未命名樂句",
    preset: "聲部",
    create: "建立",
    cancel: "取消",
    close: "關閉",
  },
  renamePhrase: {
    title: "樂句改名",
    name: "名稱",
    save: "儲存",
    cancel: "取消",
    close: "關閉",
  },
  deletePhrase: {
    title: "刪除樂句",
    message: (name: string) => `要刪除「${name}」嗎？刪除之後無法復原。`,
    confirm: "刪除",
    cancel: "取消",
  },
  // The phrase editor (/phrases/:id; docs/spec/phrases.md, section 5). Changed elsewhere and too
  // large are said with the texts of their error codes (`errors`).
  phraseEditor: {
    label: "樂句",
    library: PHRASE_LIBRARY,
    rename: "改名",
    parts: "調弦與譜號",
    partsKey: (key: string | null) => withKey("修改樂句的調弦或譜號", key),
    save: { saved: "已儲存", waiting: "尚未儲存", saving: "儲存中…", conflict: NOT_SAVED, unchecked: NOT_SAVED, tooLarge: NOT_SAVED, failed: NOT_SAVED } satisfies Record<SaveState, string>,
    reload: "重新載入",
    saveAsNew: SAVE_AS_NEW_PHRASE,
    /** The server could not be reached, or failed itself: saving is tried again by itself. */
    retrying: "無法儲存，稍後會自動再試。",
    /** Refused for its revision, and the phrase could not be read to tell why: nothing is sent until the member checks again. */
    unchecked: "無法確認這個樂句是否在別處被修改過，修改先留在這一頁。",
    /** Not saved, and not tried again by itself: what the server said, then this. */
    notSaved: (said: string) => `${NOT_SAVED}：${said}`,
    retry: "再試一次",
    /** Leaving the editor for another page of the app with changes the server does not have. */
    leave: {
      title: "還有修改沒有儲存",
      message: "這個樂句還有修改沒有存到伺服器，離開之後就沒有了。要離開嗎？",
      confirm: "離開",
      cancel: "留下",
    },
    /** On a phone or a tablet the phrase is only looked at and played (`canType`). */
    desktopOnly: "請在電腦上編輯",
  },
  // A range of bars of a score saved as a phrase, from either edit view (docs/spec/phrases.md, section 3).
  savePhrase: {
    /** The toolbar's button, and the title of its dialog. */
    open: SAVE_PHRASE,
    openTitle: `把選取的小節存進${PHRASE_LIBRARY}`,
    /** Why the button does nothing: no range of bars selected (a range of beats, bars of several parts, or nothing). */
    barsOnly: "請在一個聲部裡選取小節範圍",
    name: "名稱",
    /** The name offered: the score's title and the bars, one bar by its number alone. */
    defaultName: (title: string, first: number, last: number) => `${title} ${barsLabel(first, last)}`,
    save: "儲存",
    cancel: "取消",
    close: "關閉",
    saved: (name: string) => `已${SAVE_PHRASE}「${name}」。`,
    /** Saved, without what could not be read in those bars (it is flagged in the score). */
    savedSkipping: (name: string) => `已${SAVE_PHRASE}「${name}」；讀不懂的內容已經略過，沒有存進去。`,
  },
  // How a chord is held, in words (docs/spec/schema.md, 6.1): read out in place of the picture.
  chordDiagram: {
    muted: "不彈",
    open: "空弦",
    /** Each string from the lowest: its fret, or that it is open or not played. */
    label: (each: readonly string[], barres: readonly number[]) => `指法：${each.join("、")}${barres.length === 0 ? "" : `；${barres.map(barreLabel).join("、")}`}`,
  },
  // The dialog of a chord and its diagram (docs/spec/commands.md, 5.5).
  chordDialog: {
    title: CHORD_DIAGRAM,
    name: "和弦名稱",
    namePlaceholder: "Am7",
    nameMissing: "請輸入和弦名稱。",
    nameTooLong: (length: number) => `和弦名稱最多 ${MAX_CHORD_NAME} 個字元，現在是 ${length} 個。`,
    shapes: "建議的指法",
    /** What is said in the place of the shapes. */
    noName: "輸入名稱後，這裡會列出常用的指法，例如 Am7、F#m7b5、C/G。",
    notUnderstood: "看不懂這個和弦名稱。它會照原樣顯示，但不會跟著移調，也沒有建議的指法。",
    noShapes: "這個調弦找不到適合的指法，可以在下面自己畫。",
    neck: "指法",
    neckHelp: "點格子按弦，再點一次變空弦；點弦的上端切換空弦與不彈。",
    /** A string over the nut: what it does now. */
    head: (string: number, fret: number) => `第 ${string} 弦：${fret < 0 ? "不彈" : fret === 0 ? "空弦" : `按第 ${fret} 格`}`,
    fret: (string: number, fret: number) => `第 ${string} 弦第 ${fret} 格`,
    firstFret: "起始格",
    firstFretUp: "起始格往高把位",
    firstFretDown: "起始格往低把位",
    barres: "封閉",
    barre: barreLabel,
    clear: "移除指法圖",
    remove: "移除和弦",
    save: "儲存",
    cancel: "取消",
    close: "關閉",
  },
  // The dialog that puts the words of a song under its notes (docs/spec/commands.md, 5.5).
  lyricsDialog: {
    title: PASTE_LYRICS,
    help: "中文一個字放一個音，英文用空格分開單字、用 - 分開音節（hel-lo），_ 讓前一個音節延長一個音。",
    /** Where the first syllable goes; the part of a phrase has no name. */
    start: ({ part, bar, staff, voice }: LyricsStart) => {
      const where = `${part === "" ? "" : `「${part}」`}${staff === null ? "" : `第 ${staff} 個譜表`}${voice === null ? "" : `第 ${voice} 聲線`}`;
      return `從${where}${staff === null && voice === null ? "" : "的"}${barLabel(bar)}開始放。`;
    },
    /** The notes went while the dialog was open, by another member. */
    gone: "歌詞沒有放進去：那些音已經不在了。關掉後選別的地方再打開，這裡的字會留著。",
    verse: "放進",
    verseOf: (field: LyricField) => `${verseLabel(field)}${LYRICS}`,
    text: LYRICS,
    fromFile: "從檔案讀取",
    /** How many syllables there are for how many notes, and what becomes of the rest. */
    noNotes: "從這裡起沒有可以放歌詞的音。",
    waiting: (notes: number) => `有 ${notes} 個音可以放歌詞。`,
    fits: (count: number) => `${count} 個音節，${count} 個音，剛好放完。`,
    fewer: (syllables: number, notes: number) => `${syllables} 個音節，${notes} 個音，後面 ${notes - syllables} 個音的歌詞不變。`,
    /** `from`: the first syllable left over; empty when it holds the one before it on. */
    more: (syllables: number, notes: number, from: string) => `${syllables} 個音節，${notes} 個音，最後 ${syllables - notes} 個音節放不下${from === "" ? "" : `（從「${from}」起）`}。`,
    failures: {
      tooLarge: `檔案超過 ${MAX_LYRICS_FILE_BYTES / 1024} KB，不像是歌詞。`,
      notText: "讀不了這個檔案。只能讀 UTF-8、UTF-16 或 Big5 編碼的文字檔（.txt 或 .lrc），其他編碼請先另存成 UTF-8。",
      unreadable: "讀不了這個檔案，請重新選一次。",
    } satisfies Record<LyricsFileFailure, string>,
    spread: "放進樂譜",
    cancel: "取消",
    close: "關閉",
  },
  saveAsNewPhrase: {
    title: SAVE_AS_NEW_PHRASE,
    name: "名稱",
    save: "儲存",
    cancel: "取消",
    close: "關閉",
  },
  // The part presets (docs/spec/commands.md, section 10).
  presets: {
    guitar6: "吉他 6 弦",
    guitar7: "吉他 7 弦",
    bass4: "貝斯 4 弦",
    bass5: "貝斯 5 弦",
    drums: "鼓",
    keys: "鍵盤",
    vocals: "人聲",
  } satisfies Record<PartPresetId, string>,
  // A score's versions (/scores/:id/versions; docs/spec/collab.md, section 8): every member looks
  // at them, an Owner or an Editor names them.
  versions: {
    title: VERSIONS,
    back: "回到樂譜",
    help: "系統會在所有人離開樂譜時、以及編輯中每 10 分鐘自動存一個版本，最多保留 200 個自動版本。命名的版本不會被自動刪除。",
    empty: "還沒有版本。",
    list: "版本",
    reasons: {
      last_disconnect: "自動（所有人離開時）",
      interval: "自動（每 10 分鐘）",
      before_restore: BEFORE_RESTORE,
      manual: "手動存下",
    } satisfies Record<VersionReason, string>,
    named: "已命名",
    size: (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${megabytes(bytes).toFixed(1)} MB`),
    preview: "預覽",
    previewOf: (when: string) => `${when} 的版本`,
    previewHelp: "預覽只供檢視與播放，不會改動樂譜。",
    choose: "選一個版本來預覽。",
    name: "版本名稱",
    nameRule: `${VERSION_NAME_LENGTH}；清空後儲存會取消命名，它就和自動版本一樣可能被刪除。`,
    nameRuleManual: `${VERSION_NAME_LENGTH}。${VERSION_NAME_REQUIRED}`,
    rename: "命名",
    renameOf: (when: string) => `替 ${when} 的版本命名`,
    saveName: "儲存",
    cancel: "取消",
    save: {
      title: "把目前的內容存成版本",
      help: "存下伺服器上目前的內容，並替它命名。",
      submit: "存成版本",
    },
    // Restoring a version in place (docs/spec/collab.md, 8.5): Owners and Editors.
    restore: {
      action: "還原",
      title: "還原這個版本",
      message: (when: string, undoKey: string | null) =>
        `這會以 ${when} 的版本取代你這個分頁目前看到的內容；伺服器上目前的內容會先存成一個版本（「${BEFORE_RESTORE}」）。其他人在同一時間所做、還沒同步到這裡的修改會保留下來；和這個版本改到同一個地方時，只會留下其中一個。還原之後，可以在樂譜頁${undoKey === null ? "" : `按 ${undoKey} `}復原這次還原。`,
      confirm: "還原",
      notOpen: "樂譜還在載入，或你目前不能修改它。請稍候再試；如果在檢視模式，請先離開。",
      notWritten: "這個版本沒辦法還原到目前的樂譜。目前的內容已經存成一個版本。",
    },
  },
  // A guest's page, opened with a read-only link (/s/:token).
  guest: {
    sync: { syncing: "連線中…", synced: "已連線", offline: "已斷線" },
    gone: "這個唯讀連結已經失效。",
  },
  settings: {
    title: "樂譜設定",
    back: "回到樂譜",
    // Every member sees the list; only the Owner changes it (docs/spec/accounts.md, sections 3 to 6).
    members: {
      title: "成員",
      disabled: "已停用",
      add: {
        help: `輸入完整的帳號名稱。對方不會收到通知，下次打開${HOME}或「${SHARED}」就會看到這份樂譜。`,
        username: "帳號名稱",
        role: "角色",
        submit: "加入成員",
      },
      roleOf: (username: string) => `${username} 的角色`,
      remove: "移除",
      transfer: {
        action: "轉移擁有權",
        title: "轉移擁有權",
        message: (displayName: string) => `要把擁有權轉給 ${displayName} 嗎？轉移之後你會變成編輯者，只有對方能管理成員、唯讀連結與刪除樂譜。`,
        confirm: "轉移",
      },
      leave: {
        action: "離開樂譜",
        title: "離開樂譜",
        message: (title: string) => `要離開「${title}」嗎？離開之後你就打不開這份樂譜，要請擁有者再把你加入。`,
        confirm: "離開",
      },
      cancel: "取消",
    },
    link: {
      title: "唯讀連結",
      help: "拿到連結的人不必登入，就能看譜與播放，但不能修改。重新產生或撤銷之後，舊的連結立刻失效。",
      none: "還沒有唯讀連結。",
      address: "連結網址",
      make: "產生連結",
      copy: "複製",
      copied: "已複製",
      remake: "重新產生",
      revoke: "撤銷連結",
    },
    // Only the Owner deletes the score (docs/spec/accounts.md, section 8).
    delete: {
      title: "刪除樂譜",
      help: `刪除之後所有成員都打不開這份樂譜，唯讀連結也會失效。${DELETED_SCORE_DAYS} 天內你可以在「${TRASH}」還原，之後會永久刪除。`,
      action: "刪除樂譜",
      message: (title: string) => `要刪除「${title}」嗎？${SCORE_TRASHED}`,
      confirm: "刪除",
      cancel: "取消",
    },
  },
  header: {
    logout: "登出",
    account: "帳號設定",
    admin: "後台",
    pages: "主要頁面",
  },
  // /account, and /account/password where a temporary password must be changed first (docs/spec/accounts.md, section 1).
  account: {
    title: "帳號設定",
    username: (username: string) => `帳號名稱：${username}`,
    displayName: {
      title: "個人資料",
      label: "顯示名稱",
      rule: DISPLAY_NAME_RULE,
      save: "儲存",
      saved: "已儲存",
    },
    password: {
      title: "變更密碼",
      current: "目前的密碼",
      new: "新密碼",
      again: "再輸入一次新密碼",
      rule: PASSWORD_RULE,
      mismatch: "兩次輸入的新密碼不一樣。",
      submit: "變更密碼",
      changed: "密碼已變更，其他裝置已登出。",
    },
    forced: {
      title: "請先設定新密碼",
      help: "你是用管理者給的暫時密碼登入的，設定自己的密碼之後才能繼續。",
      submit: "設定密碼",
    },
    logoutAll: {
      title: "登出所有裝置",
      help: "包含這個裝置在內，所有已登入的裝置都會登出。",
      submit: "登出所有裝置",
    },
  },
  // /admin, for admins only (docs/spec/accounts.md, section 2).
  admin: {
    title: "後台",
    accounts: "帳號",
    newAccount: "建立帳號",
    isAdmin: "管理者",
    disabled: "已停用",
    reset: "重設密碼",
    disable: "停用",
    enable: "啟用",
    cancel: "取消",
    close: "關閉",
    rules: {
      username: `帳號名稱只能用小寫英數、- 與 _，長度 ${accountLimits.username.min}–${accountLimits.username.max} 個字元；建立後不能改。`,
      displayName: DISPLAY_NAME_RULE,
      password: PASSWORD_RULE,
    },
    create: {
      title: "建立帳號",
      username: "帳號名稱",
      displayName: "顯示名稱",
      password: "初始密碼",
      help: `初始密碼長度 ${accountLimits.password.min}–${accountLimits.password.max} 個字元。請把它交給本人；首次登入時要先設定自己的密碼。`,
      submit: "建立",
    },
    resetPassword: {
      title: (username: string) => `重設 ${username} 的密碼`,
      help: `設定一組暫時密碼（${accountLimits.password.min}–${accountLimits.password.max} 個字元）交給本人。這個帳號所有已登入的裝置都會登出，下次登入時要先設定自己的密碼。`,
      password: "暫時密碼",
      submit: "重設密碼",
    },
    disableAccount: {
      title: "停用帳號",
      message: (username: string) => `要停用 ${username} 嗎？這個帳號所有已登入的裝置都會登出，啟用之前不能登入。`,
      confirm: "停用",
    },
    // A disabled Owner's scores, which an admin can hand to a member who can log in (docs/spec/accounts.md, section 2).
    orphaned: {
      label: (username: string) => `${username} 擁有的樂譜`,
      members: (title: string) => `「${title}」啟用中的成員`,
      member: (displayName: string, username: string, role: string) => `${displayName}（${username}，${role}）`,
      none: "沒有啟用中的成員，不能轉移擁有權。",
      transfer: "轉移擁有權",
    },
    transfer: {
      title: (scoreTitle: string) => `轉移「${scoreTitle}」的擁有權`,
      help: (owner: string) => `擁有者 ${owner} 已停用。把擁有權轉給一名啟用中的成員；轉移之後 ${owner} 會變成編輯者。`,
      to: "新的擁有者",
      option: (displayName: string, username: string) => `${displayName}（${username}）`,
      submit: "轉移",
    },
    transferred: (scoreTitle: string, username: string) => `已把「${scoreTitle}」的擁有權轉給 ${username}。`,
    created: (username: string) => `已建立帳號 ${username}。`,
    wasReset: (username: string) => `已重設 ${username} 的密碼。`,
    wasDisabled: (username: string) => `已停用 ${username}。`,
    wasEnabled: (username: string) => `已啟用 ${username}。`,
    // Logging in from the karyl-chan bot: the Discord id bound to an account (docs/spec/karyl-login.md, section 4).
    discord: {
      bound: (discordId: string) => `Discord：${discordId}`,
      bind: "綁定 Discord",
      unbind: "解除綁定",
      bindTitle: (username: string) => `為 ${username} 綁定 Discord`,
      field: "Discord ID",
      help: "成員的 Discord 使用者 ID，17–20 位數字。成員用 /studio 登入被拒時，登入頁會顯示自己的 ID。",
      rule: "Discord ID 是 17–20 位數字。",
      submit: "綁定",
      unbindTitle: "解除 Discord 綁定",
      unbindMessage: (username: string, discordId: string) => `要解除 ${username} 與 Discord ID ${discordId} 的綁定嗎？用 Discord 登入的裝置都會登出。`,
      wasBound: (username: string, discordId: string) => `已把 Discord ID ${discordId} 綁定到 ${username}。`,
      wasUnbound: (username: string) => `已解除 ${username} 的 Discord 綁定。`,
    },
  },
  login: {
    username: "帳號名稱",
    password: "密碼",
    submit: "登入",
    help: "帳號由管理者建立；忘記密碼時請找管理者重設。",
    // A page found the session ended (logged out elsewhere, a new password, an account disabled).
    expired: "登入已失效，請重新登入。",
    // Behind the karyl-chan bot, logging in is by a link of its command (docs/spec/karyl-login.md, sections 1 and 7).
    karyl: {
      instructions: "在 Discord 的伺服器頻道輸入 /studio，打開 bot 回覆的連結就能登入。連結 2 分鐘內有效，只能用一次。",
      unbound: (discordId: string) => `這個 Discord 帳號（ID：${discordId}）還沒有綁定帳號。請把這個 ID 交給管理者綁定。`,
      disabled: "綁定的帳號已停用，請找管理者。",
      invalid: "登入連結無效、已過期或已經用過。請在 Discord 重新輸入 /studio。",
      rateLimited: RATE_LIMITED,
    },
  },
  // The palette at the left of the score (docs/spec/views.md, 3.2). The marks are
  // named by `actions`; the search finds the names of the score model too, such as pp or crescendo.
  palette: {
    open: "記號",
    openKey: (key: string | null) => withKey("開關記號面板", key),
    title: "記號面板",
    close: "關閉",
    readOnly: "這份譜現在不能修改",
    search: "搜尋記號",
    noneFound: (query: string) => `找不到「${query}」`,
    sections: {
      dynamics: "力度",
      articulations: "演奏記號",
      lines: "線條",
      graces: "裝飾音",
      texts: "和弦與文字",
      techniques: "弦樂技巧",
      repeats: "反覆與跳房子",
      timeSigs: "拍號",
      keySigs: "調號",
      clefs: "譜號",
    },
    repeat: (times: number) => `反覆，總共演奏 ${times} 次`,
    repeatTimes: (times: number) => `×${times}`,
    volta: (passes: readonly number[]) => `跳房子，第 ${passes.join("、")} 遍`,
    timeSig: ({ numerator, denominator }: TimeSignature) => `拍號 ${numerator}/${denominator}`,
    /** The tonic of a key, and what the key writes: 「B♭」 and 「2♭」. */
    keyTonic: ({ fifths, mode }: KeySignature) => KEY_TONICS[mode][fifths + 7] ?? "",
    keyMarks: ({ fifths }: KeySignature) => (fifths === 0 ? "♮" : `${Math.abs(fifths)}${fifths > 0 ? "♯" : "♭"}`),
    keyMode: "大小調",
    // The tiles that open a dialog.
    chordDialog: `${CHORD_DIAGRAM}…`,
    lyricsDialog: `${PASTE_LYRICS}…`,
    /** The palette puts these on; other values, and none, are the panel's. */
    more: "其他的值與清除在屬性面板",
  },
  // The properties panel at the right of the score (docs/spec/views.md, 3.2): what
  // is selected, its values set at once.
  properties: {
    open: "屬性",
    openKey: (key: string | null) => withKey("開關屬性面板", key),
    title: "屬性",
    close: "關閉",
    readOnly: "這份譜現在不能修改",
    nothing: "沒有選取任何東西。點一個音、休止或小節。",
    sections: { note: "音符", beat: "拍點", bar: "小節" },
    /** What the fields of a section are of, when more than one thing is selected. */
    notes: (count: number) => `選取了 ${count} 個音`,
    beats: (count: number) => `選取了 ${count} 個拍點`,
    noNote: "這裡沒有音",
    string: (string: number) => `第 ${string} 弦`,
    otherDrum: (id: number) => `鼓件 ${id}`,
    /** Beside the name of a row whose value differs between the things selected. */
    mixed: "不一",
    fret: "格號",
    pitch: "音高",
    stringMove: "換弦",
    accidentals: "升降",
    ties: "連結線",
    articulations: "演奏",
    techniques: "技巧",
    slideOuts: "滑出",
    slideIns: "滑入",
    bends: "推弦",
    bendAmount: "推弦幅度",
    semitones: (semitones: number) => `${semitones} 個半音`,
    harmonics: "泛音",
    rest: "休止",
    values: "時值",
    dots: "附點",
    tuplet: "連音",
    tupletOf: (actual: number, normal: number) => `${actual}：${normal}`,
    dynamics: "力度",
    lines: "線條",
    fermata: "延長",
    graces: "裝飾音",
    strokes: "右手",
    chord: CHORD,
    /** The button that opens the dialog of the chord, the diagram there beside it. */
    chordDialog: "指法圖…",
    text: "拍點文字",
    /** One field for each verse, and the whole name of each. */
    verse: (field: LyricField) => (field === "lyric" ? LYRICS : verseLabel(field)),
    lyrics: lyricsLabel,
    lyricsDialog: `${PASTE_LYRICS}…`,
    /** A beat whose lyric is empty holds the syllable before it on. */
    melisma: "延續前一個音節",
    clear: "清除",
    // On the small buttons, whose names say it in words.
    faces: { up: "♪↑", down: "♪↓", octaveUp: "8↑", octaveDown: "8↓", respell: "♯⇄♭", stringUp: "弦↑", stringDown: "弦↓" },
  },
  // What each thing a member can do while editing is called (`actionName` in actionLabels.ts): on
  // the note toolbar, the palette, the properties panel and the drum pads, the key after it.
  actions: {
    withKey,
    plain: {
      nextBeat: "下一個位置",
      previousBeat: "前一個位置",
      nextBar: "下一個小節",
      nextMark: "選取下一個記號",
      previousMark: "選取前一個記號",
      previousBar: "前一個小節",
      barStart: "小節開頭",
      barEnd: "小節結尾",
      scoreStart: "譜的開頭",
      scoreEnd: "譜的結尾",
      noteAbove: "上面的音或譜表",
      noteBelow: "下面的音或譜表",
      selectNextBeat: "選取延伸到下一個位置",
      selectPreviousBeat: "選取延伸到前一個位置",
      selectNextBar: "選取延伸到下一個小節",
      selectPreviousBar: "選取延伸到前一個小節",
      selectStaffAbove: "選取延伸到上面的譜表",
      selectStaffBelow: "選取延伸到下面的譜表",
      selectBarStart: "選取延伸到小節開頭",
      selectBarEnd: "選取延伸到小節結尾",
      selectScoreStart: "選取延伸到譜的開頭",
      selectScoreEnd: "選取延伸到譜的結尾",
      selectAll: "全選",
      input: "輸入音符",
      escape: "離開輸入模式，或取消選取",
      rest: "休止",
      shorter: "時值減半",
      longer: "時值加倍",
      shorterDotted: "時值縮短一級，含附點",
      longerDotted: "時值加長一級，含附點",
      removeTuplet: "取消連音",
      tie: "連結線",
      repeat: "重複選取的內容",
      delete: "刪除，留下休止",
      up: "往上移",
      down: "往下移",
      octaveUp: "升八度",
      octaveDown: "降八度",
      stepUp: "依調號升一級",
      stepDown: "依調號降一級",
      stringUp: "移到上面的弦，音高不變",
      stringDown: "移到下面的弦，音高不變",
      respell: "換同音異名的寫法",
      slideOut: "滑出",
      slideIn: "滑入",
      bend: "推弦",
      harmonic: "泛音",
      stroke: "刷弦",
      slapPop: "Slap、Pop",
      nextDynamic: "力度",
      fermata: "延長記號",
      slur: "圓滑線",
      chord: CHORD,
      chordDiagrams: "顯示或移除指法圖",
      text: "拍點文字",
      lyrics: LYRICS,
      insertBarBefore: "在前面插入小節",
      insertBarAfter: "在後面插入小節",
      appendBar: "在譜尾加小節",
      deleteBars: "刪除小節",
      undo: "復原",
      redo: "重做",
      dead: "悶音",
      ghost: "Ghost note",
      accent: "重音",
      staccato: "斷奏",
      vibrato: "揉弦",
      palmMute: "手掌悶音",
      letRing: "Let ring",
      tap: "點弦",
      legato: "搥弦、勾弦",
    } satisfies Record<PlainEffect | OnOffTechnique, string>,
    values: {
      1: "全音符",
      2: "二分音符",
      4: "四分音符",
      8: "八分音符",
      16: "十六分音符",
      32: "三十二分音符",
      64: "六十四分音符",
    } satisfies Record<NoteValue, string>,
    dots: { 1: "附點", 2: "雙附點" },
    /** By how many notes it has, 2 to 9; any other number is told in digits. */
    tuplet: (actual: number) => `${"二三四五六七八九"[actual - 2] ?? ` ${actual} `}連音`.trimStart(),
    voice: (voice: number) => `第 ${voice} 聲線`,
    fretDigit: (digit: number) => `格號 ${digit}`,
    fret: (fret: number) => (fret === 0 ? "空弦" : `第 ${fret} 格`),
    pitch: (letter: string) => `輸入 ${letter}`,
    pitchToChord: (letter: string) => `把 ${letter} 加進和弦`,
    drumToBeat: (piece: string) => `同一拍加上${piece}`,
    drums: {
      kick: "大鼓",
      snare: "小鼓",
      sideStick: "鼓邊",
      rimShot: "框擊",
      hiHatClosed: "閉合腳踏鈸",
      hiHatHalf: "半開腳踏鈸",
      hiHatOpen: "開放腳踏鈸",
      hiHatPedal: "腳踏鈸踏板",
      tomHigh: "高音中鼓",
      tomMid: "中音中鼓",
      tomLow: "低音中鼓",
      tomFloor: "落地鼓",
      crash: "碎音鈸",
      ride: "疊音鈸",
      rideBell: "疊音鈸鈸心",
      china: "中國鈸",
      splash: "水鈸",
      cowbell: "牛鈴",
    } satisfies Record<DrumPieceName, string>,
    /** By how many steps it spans, both ends counted: 2 to 8. */
    interval: (interval: number) => `往上加${"二三四五六七八"[interval - 2] ?? ` ${interval} `}度音`,
    accidentals: { sharp: "升記號", flat: "降記號", natural: "還原記號" } satisfies Record<Accidental, string>,
    articulations: { staccato: "斷奏", tenuto: "保持音", accent: "重音", marcato: "加強重音" } satisfies Record<Articulation, string>,
    dynamic: (dynamic: string) => `力度 ${dynamic}`,
    hairpins: { crescendo: "漸強", decrescendo: "漸弱" } satisfies Record<Hairpin, string>,
    graces: { acciaccatura: "短倚音", appoggiatura: "長倚音" } satisfies Record<GraceType, string>,
    slideOuts: { legato: "滑到下一個音，不再撥弦", shift: "滑到下一個音，再撥弦", outUp: "向上滑出", outDown: "向下滑出" } satisfies Record<SlideOut, string>,
    slideIns: { inBelow: "從下方滑入", inAbove: "從上方滑入" } satisfies Record<SlideIn, string>,
    bends: { bend: "推弦", bendRelease: "推弦後放回", preBend: "預先推弦", preBendRelease: "預先推弦後放回" } satisfies Record<BendType, string>,
    harmonics: { natural: "自然泛音", pinch: "Pinch 泛音", artificial: "人工泛音" } satisfies Record<Harmonic, string>,
    strokes: { down: "向下刷弦", up: "向上刷弦" },
    slapPops: { slap: "Slap", pop: "Pop" },
    chordsUp: "和弦升半音",
    chordsDown: "和弦降半音",
    /** A chord symbol where it is drawn, by its name. */
    chord: (name: string) => `${CHORD} ${name}`,
    // Marks of a bar, as they are called where they are drawn (`markName`).
    section: (name: string) => `段落「${name}」`,
    tempo: (tempo: number) => `速度 ${tempo}`,
    repeatStart: "反覆開始",
    // Taking a mark away.
    clear: {
      dynamic: "清除力度",
      setSlideOut: "清除滑出",
      setSlideIn: "清除滑入",
      setHarmonic: "清除泛音",
      setBend: "清除推弦",
      setStroke: "清除刷弦",
      setSlapPop: "清除 Slap、Pop",
    },
  },
  // The note toolbar over the score (docs/spec/views.md, 3.2).
  noteToolbar: {
    label: "音符工具列",
    groups: { mode: "輸入模式", durations: "時值", rhythm: "附點、休止與連結線", accidentals: "升降記號", tuplet: "連音", voices: "聲線", texts: "和弦與文字", history: "復原與重做" },
    tuplets: "連音",
    /** A button that cannot be used now, and why. */
    unavailable: (title: string, why: string) => `${title}：${why}`,
    why: {
      readOnly: "目前不能修改",
      pitchedOnly: "只有五線譜聲部能用",
      oneVoice: "弦樂聲部只有一條聲線",
      noTuplet: "選取的地方沒有連音",
      noWords: "鼓聲部沒有和弦與歌詞",
    },
  },
  // The drum pads under the score of a percussion part.
  drumPads: {
    open: "鼓墊",
    openKey: (key: string | null) => withKey("開關鼓墊", key),
    title: "鼓墊",
    close: "關閉",
    toBeat: "加進同一拍",
    toBeatHelp: "開著時，按下的鼓件加進剛輸入的那一拍。也可以按住 Shift 再按鼓件。",
  },
  notFound: {
    title: "找不到這個頁面",
    message: "網址可能打錯了，或這個頁面已經不存在。",
    home: `回到${HOME}`,
  },
  // Messages for the codes the API answers with (docs/spec/routes.md, section 4); a code without
  // one of its own shows `unknownError`.
  errors: {
    invalid_credentials: "帳號名稱或密碼錯誤。",
    rate_limited: RATE_LIMITED,
    wrong_current_password: "目前的密碼不正確。",
    password_change_required: "請先設定新密碼。",
    forbidden: "你的角色不能做這件事。",
    account_not_found: "找不到這個帳號名稱。",
    already_member: "這個帳號已經是成員。",
    owner_cannot_leave: "擁有者要先轉移擁有權。",
    username_taken: "這個帳號名稱已經有人使用。",
    cannot_disable_self: "不能停用自己的帳號。",
    identity_taken: "這個 Discord ID 已經綁定別的帳號，或這個帳號已經綁定了一個。",
    revision_conflict: "這個樂句在別處被修改過。",
    phrase_too_large: "樂句太大。",
    score_read_only: "伺服器暫時不能讀這份樂譜，無法存成版本。",
    version_unreadable: "伺服器讀不了這個版本，無法預覽。",
    version_name_required: VERSION_NAME_REQUIRED,
    recognition_in_progress: "你已經有一件辨識在進行，請等它完成再上傳。",
    recognizer_busy: "辨識服務正在處理別人的圖片，請稍後再試。",
    recognition_not_succeeded: `這次辨識沒有結果可以${SAVE_PHRASE}。`,
    unsupported_image: `只能上傳 ${IMAGE_TYPES} 圖片。`,
  } satisfies Partial<Record<ErrorCode, string>>,
  unknownError: "發生錯誤，請稍後再試。",
  loading: "載入中…",
  /** The close button of a sheet that a menu or a select is on a phone. */
  close: "關閉",
} as const;

/** What to tell the person about an error answer. */
export function errorText(code: ErrorCode): string {
  return (strings.errors as Partial<Record<ErrorCode, string>>)[code] ?? strings.unknownError;
}
