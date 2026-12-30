# 樂譜文件的 schema

樂譜的 Yjs 文件與它的純資料形式 `ScoreJSON`。設計理由見 ADR 0002 與它的增補；拍點以小節內的位置為鍵的理由見 [ADR 0007](../adr/0007-overwrite-rhythm-with-beats-keyed-by-position.md)，它取代 ADR 0002 裡「聲線是 `Y.Array`」的部分。

- 程式裡唯一的真相是 `packages/score-model` 的 zod schema；TypeScript 型別由 zod 推出，`packages/contracts` 只 re-export。
- 本檔與 zod schema 必須一致。改了其中一個，同一個 PR 也要改另一個（規則見 [`README.md`](README.md)）。
- 標「補充」的是設計對質沒有逐條指定、由 spec 撰寫者保守補上的細節。

## 1. 文件的結構

```text
Y.Doc
├── meta   : Y.Map   schemaVersion, title, artist?
├── restores : Y.Map<還原 id, 時間>       還沒被復原的還原（1.2）
├── divisions : Y.Map<id, { at, from, last }>  還沒被復原的重新分小節（1.2）
├── bars   : Y.Map<小節 id, Y.Map>        每個小節的欄位
└── parts  : Y.Map<聲部 id, Y.Map>        每個聲部的欄位
              └── content : Y.Map<小節 id, Y.Map<"譜表:聲線", Y.Map<位置, 拍點>>>
                                                             └── 拍點（Y.Map）
                                                                  └── notes : Y.Map<音符鍵, NoteJSON>
每個小節與聲部的 Y.Map 還有 out : Y.Map<步驟 id, { out?, at, seen? }>（1.2）
```

- 小節、聲部的屬性是 `Y.Map` 的欄位，每個欄位各自後寫者勝。
- 拍點層級的欄位直接放在拍點的 `Y.Map` 上，各自後寫者勝。
- 音符是整顆 JSON（`NoteJSON`），以位置為鍵，同一個音符的同時修改是後寫者勝。
- 每個聲部、每個小節、每條聲線是一個 `Y.Map<位置, 拍點>`。
  - **位置**是拍點起點離小節開頭多遠，以全音符的分數表示，約到最簡：`"0"`、`"1/4"`、`"3/8"`、三連音的 `"1/12"`。一個位置只有一種寫法（`positions.ts` 的 `positionKey`）；別的寫法（`"2/8"`、`"01"`）讀不懂（`positionOf`）。
  - 算位置與長度只用整數：一個全音符是 `UNITS` = 256 × 27720 單位（附點 64 分音符的最小格 × 2 到 12 的最小公倍數），任何音值、附點與連音的長度都除得盡，沒有捨入。
  - **沒有寫任何東西的時間就是休止**，不存進文件；要畫、發聲或匯出時才補（「補上的休止」，第 6 節）。刻意寫下的休止可以存（沒有音符的拍點）。
  - 兩個拍點重疊、或拍點超出小節結尾，都是合法的文件：只有同時修改、匯入或放置會產生，標成 Flag（[`flags.md`](flags.md)），系統不自動改。
  - 位置沒有上限，匯入或別的客戶端可以把拍點放在很遠的地方。取出片段時（複製、存成樂句、`R`），站在最長的小節（32/1）之後的拍點往前拉到彼此不到一個全音符，不把整段空白寫成休止（`timedVoice.ts` 的 `withoutVoids`）。
- 小節與聲部的順序由各自的 `order` 欄位決定：fractional index 排序鍵，同鍵時依 id 排（`schema.ts` 的 `ordered`）。
  - **補充**（#22）：fractional-indexing 在兩個鍵之間產生的鍵是確定的，兩個人同時插在同一個地方（例如都在同一個小節前按 `Insert`、同時新增聲部）會拿到相同的鍵，而兩個相同的鍵之間產生不出鍵。所以指令產生的鍵一律經過 `order.ts` 的 `keysAfter`，在產生的鍵後面加 5 個隨機的 base-62 字元（`withSuffix`；最後一個字元不是 `0`，因為鍵的小數部分不能以 `0` 結尾）。加了之後仍嚴格介於前後兩個鍵之間。產生的鍵是後一個鍵的前綴時（例如 `a1` 在 `a1Y…` 之下；後一個鍵帶後綴時常見），加了後綴可能超過後一個鍵：這時先在兩者之間再產生一個鍵，直到加上後綴放得下，所以每個鍵都帶後綴。指令不改寫其他項目的 `order`。
    - 舊的資料裡同鍵的項目照樣依 id 排：插在其中一個之後時，新項目排在這一群同鍵的項目之後，不丟例外。
    - `jsonToDoc` 從零依序產生鍵，不加後綴。
    - 不在樂譜裡的小節與聲部（1.2）也有鍵：新的鍵放在它們後面、下一個看得到的項目正前面（`boundsAfter`），所以帶回來時站在原本的地方。
    - 一次放進好幾個小節或聲部時，用一串連續的鍵（`keysOfARun`）：先像 `keysAfter` 一樣產生第一個鍵再加上隨機後綴當作「字根」（`a0` 加 5 個隨機字元），每個鍵是字根接上 `a0` 與 `a1` 之間依序產生的鍵的小數部分。整串都排在字根之後、任何別的字根之前，所以兩人同時放進的兩串不會交錯。直接用 `keysAfter` 不行：它的每個鍵各有自己的後綴，兩串從零產生的鍵會輪流排列（`a0x`、`a0y`、`a1x`、`a1y`…）。`insertBars` 的字根取在插入位置前後兩個小節的鍵之間。
    - **補充**（#68）：還原版本（`replaceScore`）保留文件裡已經照版本順序遞增的鍵，只替其間的小節與聲部產生新的一串（`build.ts` 的 `arrange`）。
    - 測試在 `packages/score-model/tests/bars.test.ts`：兩人同時插在同一處；一人插在 X 之後、另一人同時插在 Y 之後，跑 200 次；三人同時插在同一處，抵達順序不同；產生的鍵是後一個鍵的前綴，跑 50 次；舊的同鍵資料；同時新增聲部。每個測試都斷言插入落在指定的位置、各份文件順序一致，之後在任何位置插入都不丟例外。
- id 用 `nanoid(10)`（`order.ts` 的 `newId`）。拍點沒有 id：它以位置為鍵。

### 1.1 內容容器

- 每個聲部對每個小節都有一個「小節內容」`Y.Map`，鍵是 `"<譜表>:<聲線>"`，值是那條聲線的 `Y.Map`。
- **補充**：容器預先建好聲部每個譜表的兩條聲線（`"0:0"`、`"0:1"`；兩個譜表時再加 `"1:0"`、`"1:1"`）。理由：兩個人同時「第一次寫進第二聲線」時，各自建立的 `Y.Map` 會互相覆蓋，一方的拍點無聲消失（ADR 0002 增補）。空的聲線讀起來就是整小節休止，投影時不產生第二聲線。
- 建立小節的人，在同一筆交易裡替所有聲部建好容器；建立聲部的人，在同一筆交易裡替所有小節建好容器（ADR 0002:21，`parts.ts` 的 `addPart`、`bars.ts` 的 `insertBars`）。
- 缺少的容器（含缺少的聲線）只由伺服器補齊：在 debounce 過的 `onChange` 裡以參與者身分執行 `fillMissingContent`（`bars.ts`）。客戶端不補。見 [`collab.md`](collab.md)。
- 新樂譜的初始內容（聲部、小節、拍號、速度）由伺服器以參與者身分建立，客戶端不建。

### 1.2 不在樂譜裡的小節與聲部

刪除小節或聲部、還原一個沒有它的版本，都不刪它的 `Y.Map`，只標成不在樂譜裡（`takenOut.ts`）。這樣同時送到的內容總有地方落，復原時整個回來（[`commands.md`](commands.md) 第 9 節）。

- 標記放在 `out`：鍵是做這件事的步驟的 id（`newId`），值是 `{ out?, at, seen? }`。每個步驟只寫自己的鍵：兩人同時說的都留著，收回一個不影響另一個。只用一個欄位時，兩人交錯還原與復原會把聲部永遠留在外面。
  - `at` 是時間（毫秒），寫入時一定比已有的都晚。有 `out` 的標記裡最晚的算數，同時的比鍵；一個都沒有就是在樂譜裡。不是安全整數的（`Infinity`、`NaN`、小數、字串）不算標記：它沒有先後，會讓每個人讀到的不同。`restores` 與 `divisions` 的時間相同。
  - `out` 是 `true`（不在）或 `false`（放回來）。
  - `seen` 是復原拿掉的、與改拍號拿掉的才有：那個人看過裡面每個客戶端寫到哪裡。伺服器靠它認出之後才送到的內容（[`collab.md`](collab.md) 第 4 節）。只有 `seen`、沒有 `out` 的標記不說在不在，由其他標記決定。
- `out` 這個 `Y.Map` 和小節、聲部在同一筆交易裡建立，理由和內容容器相同。
- **讀取只經過 `barsOf`、`partsOf`**：它們回傳唯讀的 `InScore`，沒有不在樂譜裡的項目。所以 `readScore`、`docToJson`、版本、匯出、數量上限、聲部編號、在場、Flag 都看不到它們。`allBars`、`allParts` 是整張表，只給建立、排序、補齊、清理、觀察改動與復原用。
- **`restores`**：每次還原版本寫一格，值是時間（毫秒，一定比已有的都晚），復原它時拿掉。最晚的一格是現在的譜所在的那一版（`parts.ts` 的 `lastRestore`），復原堆疊用它判斷哪些步驟要等（[`commands.md`](commands.md) 第 8 節）。也是一次一格，理由相同。
- **`divisions`**：每次改拍號重新分小節（[`commands.md`](commands.md) 6.1）寫一格，復原時拿掉：`at` 是時間，`from` 是那一段第一個小節的 `order`，`last` 是分之前與分之後最後一個小節的 `order`：存排序鍵，小節被清掉之後仍然知道是哪一段。碰到某個小節的最晚一格，說出那裡的位置照哪一次分法（`timeSig.ts` 的 `lastDivision`），復原堆疊用它判斷哪些步驟要等，選取的記號用它判斷要不要結束。還有效的紀錄不清掉，每次改拍號留下一小格。
- `docToJson` 不輸出 `out`、`restores` 與 `divisions`。

## 2. meta

| 欄位 | 形狀 | 說明 |
|---|---|---|
| `schemaVersion` | integer | 系統欄位，指令不改它；見第 9 節 |
| `title` | string，100 字元以內 | 可以共編；伺服器鏡射到 `scores.title` |
| `artist?` | string，1–100 字元 | 可以共編；伺服器鏡射到 `scores.artist`；空字串表示移除 |

- 使用者看得到、可以改的只有 `title` 與 `artist` 兩個欄位。不放作曲者、調性、備註。
- **補充**：`title` 讀取時允許空字串（共編可能把它改空），介面顯示「未命名」；建立樂譜與改標題的指令要求 1–100 字元。

## 3. 小節（Bar）

| 欄位 | 形狀 | 語意 |
|---|---|---|
| `id` | string | `bars` 的鍵，不另存成欄位。**補充**：不得是 `__proto__`：小節 id 是 `ScoreJSON` 裡每個聲部 `content` 物件的鍵，而 zod 的 `z.record` 與用賦值建立的物件都不保留這個鍵（`JSON.parse` 會保留）。讀取時略過這樣的小節（所有聲部一起），並標 `invalidContent`（`bar`） |
| `order` | string | fractional index 排序鍵 |
| `timeSig` | `{ numerator, denominator }` | 每個小節都有，必填 |
| `tempo?` | number | 每分鐘幾個四分音符，「從這小節起」；不寫表示不變；第一小節沒寫時用 120（`schema.ts` 的 `DEFAULT_TEMPO`） |
| `keySig?` | `{ fifths: -7..7, mode: "major" \| "minor" }` | 「從這小節起」；不寫表示不變；全團共用，不做移調樂器 |
| `repeatStart?` | `true` | 反覆開始 |
| `repeatEnd?` | integer ≥ 2 | 反覆結束；值是總共演奏幾次 |
| `voltas?` | `number[]` | 這個小節只在第幾遍演奏 |
| `section?` | string | 段落名稱 |
| `anacrusis?` | `true` | 弱起小節；只在第一小節有意義 |

範圍（補充的數字標在括號裡）：

- `timeSig.numerator`：integer 1–32（補充）；`timeSig.denominator`：1、2、4、8、16、32 之一（補充）。
- `tempo`：20–400 的數字（補充）。
- `keySig.fifths`：integer −7..7，負數是降號數、正數是升號數。
- `repeatEnd`：integer 2–32（下限是設計決定，上限補充）。
- `voltas`：非空、遞增、不重複的 integer，每個 1–8（補充）。
- `section`：1–64 字元（補充）。
- `anacrusis`：出現在第一小節以外時，讀取時忽略（不標 Flag，因為插入小節或同時修改都可能造成）；在最前面插入小節的指令，在同一筆交易裡移除原第一小節的 `anacrusis`（補充）。

不做：D.S.、D.C.、Coda、Fine 等跳躍；小節中途變速或變拍；swing feel；速度文字；多小節休止的資料表示。匯入時遇到這些，列進匯入報告（[`import-export.md`](import-export.md)）。

## 4. 聲部（Part）

| 欄位 | 形狀 | 建立後可否修改 |
|---|---|---|
| `id` | string | `parts` 的鍵 |
| `order` | string | 由 `movePart` 修改 |
| `name` | string | 可改（Command） |
| `kind` | `"fretted" \| "percussion" \| "pitched"` | 不可改 |
| `tuning` | `number[]`：各空弦的 MIDI 音高，第 1 弦（最高）在前；非 fretted 是 `[]` | 可改（Command）。格號不變，所以音高跟著變；弦數不可改 |
| `capo` | integer | 可改（Command） |
| `program` | General MIDI program | 可改（Command） |
| `staves` | `[{ clef }]` | 譜表數不可改；clef 可改（Command，只影響顯示，因為音符以 MIDI 音高為鍵） |
| `content` | 小節 id → `"譜表:聲線"` → 位置 → 拍點 | 見 1.1 |

各種類的限制：

| | fretted | percussion | pitched |
|---|---|---|---|
| `tuning` | 4–7 個 integer，各 0–127（補充：4–7 弦，和預設表與辨識服務一致） | `[]` | `[]` |
| `capo` | integer 0–24（補充） | `0` | `0` |
| `program` | integer 0–127 | `0`（打擊樂聲道） | integer 0–127 |
| `staves` | 恰好 `[{ clef: "tab" }]` | 恰好 `[{ clef: "neutral" }]` | 1–2 個（補充），clef 是 `"treble"`、`"bass"`、`"treble-8vb"` 之一 |
| 聲線 | 每個譜表 2 條（schema 允許）；介面不提供第二聲線 | 預設一條，允許第二條（手、腳分開） | 每個譜表最多 2 條 |

- `name`：1–64 字元（補充）。**補充**：和 `title` 一樣，讀取時允許空字串（讀不懂的名稱讀成空字串，見第 11 節），所以 `ScoreJSON` 的 `name` 是 0–64 字元；新增聲部與改名的指令要求 1–64 字元。理由：`docToJson` 的結果要能直接存成版本、再用 `jsonToDoc` 還原。
- 譜表數與譜號由 `staves` 決定，不從 content 推出。
  - **補充**（#47）：投影的譜表數是 `staves.length`，每個譜表的譜號取 `staves[i].clef`：`treble` → alphaTab 的 G2、`bass` → F4、`treble-8vb` → G2 加 `clefOttava = _8vb`（音符畫高一個八度）；每個譜表的聲線數仍由 content 推出。寫法是 `projection.ts` 的 `staffVoiceCounts` 與 `clefOf`。這次實際的改變只有譜號（F4 與 `_8vb`，以前每個非鼓譜表都是 G2）：讀取（`read.ts` 的 `readVoices`）與 `emptyBarContent` 本來就替每個譜表放了 `"<譜表>:0"` 鍵，所以以前從 content 推出的譜表數也和 `staves` 一樣，就地換小節的行為不變。改譜號是聲部欄位的修改（`observeScore` 的 `structure`），照舊整份重投影；`replaceBars` 沒有新增整份重投影的情況。測試：`projection.test.ts` 的「each staff of a part has the clef its `staves` give it …」與「a bar replaced on a bass staff, or on a staff an octave down, keeps its clef …」。
- 聲部總共最多 16 個，其中非鼓聲部最多 15 個（理由見 [`playback.md`](playback.md) 的 MIDI 聲道）。
- 弦樂聲部固定只顯示 TAB 加節奏符桿，不做「五線譜＋TAB」並列。

## 5. 聲線鍵

- 形狀 `"<譜表>:<聲線>"`，兩者都從 0 起算；`"0:0"` 是第一個譜表的第一條聲線（`MAIN_VOICE`）。
- 譜表的範圍是 `0..staves.length-1`，聲線是 `0` 或 `1`。超出範圍的聲線鍵，讀取時略過並標 `invalidContent`。

## 6. 拍點（Beat）

| 欄位 | 形狀 | 適用的聲部 |
|---|---|---|
| `at` | 位置（第 1 節） | 全部；是聲線 `Y.Map` 的鍵，不另存成欄位 |
| `value` | `1 \| 2 \| 4 \| 8 \| 16 \| 32 \| 64`（全音符的幾分之一） | 全部 |
| `dots` | `0 \| 1 \| 2` | 全部 |
| `tuplet?` | `{ actual, normal, start, end }`：`actual` 個音占 `normal` 個音的時間；這組連音在小節裡從 `start` 到 `end` 之前 | 全部 |
| `notes` | `Y.Map<音符鍵, NoteJSON>`；空的表示休止 | 全部 |
| `stroke?` | `"down" \| "up"` | fretted |
| `slap?`、`pop?` | `true` | fretted |
| `dynamic?` | `"pp" \| "p" \| "mp" \| "mf" \| "f" \| "ff"` | 全部 |
| `text?` | string，1–64 字元；自由文字，系統不解析也不移調 | 全部 |
| `chord?` | `{ name, diagram? }`：和弦記號（6.1） | 全部；指令不寫在 percussion |
| `lyric?`、`lyric2?`、`lyric3?`、`lyric4?` | string，0–32 字元；第 1 到第 4 段歌詞，一拍一個音節 | 全部；指令不寫在 percussion |
| `fermata?` | `true`：延長記號 | 全部 |
| `hairpin?` | `"crescendo" \| "decrescendo"` | 全部 |
| `slur?` | `true`：圓滑線從這個拍點連到同一條聲線的下一個拍點 | 全部 |
| `grace?` | `{ type: "acciaccatura" \| "appoggiatura", notes }`：拍點前的一個裝飾和弦，至少一個音 | 全部 |

- **被分走的拍點**：改拍號重新分小節時，舊的位置上的拍點不刪，清空後寫上 `moved:<分法的 id>`: `true`（`read.ts` 的 `leftBy`；每次分法一個欄位，收回一個不影響另一個）。帶著它、又只剩時值的拍點當作不存在（`isMoved`），也不標記；別人同時在上面寫了東西時，它就是一般的拍點。在那個位置寫拍點時拿掉這些欄位，用的是同一個 `Y.Map`。
- `tuplet`：`actual` integer 2–12、`normal` integer 1–12、兩者不相等（補充）。`start`、`end` 是位置（第 1 節）。介面提供 2 到 9 連音，`normal` 由要分的時間算出（[`commands.md`](commands.md) 5.3）。
- **一組連音由它的拍點各自記著**：`tuplet` 四個值都相同的相鄰拍點是同一組（`timedVoice.ts` 的 `sameTuplet`、`tupletsIn`），不從時值推測。所以兩組相鄰、比例相同的連音分得開，第一個拍點被改寫、或兩人同時寫同一組的不同位置時，剩下的拍點仍然知道自己的組。沒寫的時間照組的 `start`、`end` 補休止。
  - 存起點與終點，不存單位音值：終點不必換算，整組可以是任何長度，例如加上附點的三連音占 3/8。
  - 沒有記組的資料只有兩種來源：匯入的檔案沒說的部分（[`import-export.md`](import-export.md) 2.2）與辨識的結果（[`recognizer.md`](recognizer.md) 7.2）。它們進來時由 `grouping.ts` 的 `grouped` 推出一次、寫進每個拍點，之後不再推測。
  - 推測的規則：同一比例的拍點一個接一個，從不需要連音就到得了的位置開始，加起來等於 `normal` 個同一種音值時是一組。長度都相同的要滿 `actual` 個：六個十六分的 6:4 是一組，不是兩組；長短不一的到第一個這樣的長度為止。前幾個先湊成較短的一組、但剩下的不成一組時，繼續到整組完整。被截斷的一組，補到它該有的長度，最多到小節結尾；那段時間裡隔著空白、同比例的拍點也是同一組。只有中間的（其他的在另一個譜表）往前往後補到一整組。
- 長度的單位是第 1 節的 `UNITS`（`positions.ts` 的 `lengthOf`、`barLength`）；附點倍數 1、1.5、1.75，連音乘 `normal / actual`。換成 alphaTab 的 tick（四分音符 960）只在 `score-render` 裡（`projection.ts` 的 `ticksInto`）。
- **補上的休止**（`timedVoice.ts` 的 `filledBeats`）：畫、發聲、匯出、游標站的地方都用它。
  - 沒有任何拍點的聲線保持是空的：第一條聲線是整小節休止，第二條什麼都不畫。
  - 有拍點的聲線，拍點之間、第一個之前、最後一個之後到小節結尾，都補休止，讓每條聲線剛好填滿小節。每個休止站在自己長度的倍數上（四分休止只在四分的位置），6/8、9/8、12/8 裡不跨過附點的拍。
  - 缺口落在一組連音裡時，補那個連音的休止。
  - 弱起小節只補到最後一個拍點為止，因為它的長度就是裡面的內容；最後一個拍點的結尾仍是游標可以站、可以繼續輸入的位置（`pickupEnd`）。
  - 不補超出小節結尾的時間。少於 64 分音符、沒有休止可以表示的零頭（只有同時修改，或別人改過同一組連音之後復原，才會留下）留空。
- `hairpin`：連續帶同一種的拍點是同一個漸強或漸弱。`slur`：連續帶著的拍點是同一條圓滑線，畫到最後一個帶 `slur` 的拍點的下一個拍點為止；下一個拍點沒有音時不畫過去。
- `grace` 不佔小節的時間，一個拍點只有一個。它的音符和拍點自己的音符用同一種鍵、同一套規則，讀取時逐個驗證；沒有一個音讀得懂時，整個裝飾和弦略過。
- `lyric` 到 `lyric4` 的空字串表示延長（melisma），沒寫是那一段在這裡沒有歌詞。
- **補充**（和弦與歌詞）：四段歌詞是四個欄位（`schema.ts` 的 `LYRIC_FIELDS`），不是一個陣列：兩人同時在同一個拍點打不同的段，兩段都留著。
- **補充**（和弦與歌詞）：`chord` 與歌詞在 schema 裡不分聲部種類，只有指令分（`takesWords`：fretted 與 pitched）。理由：把欄位限在某幾種，之後要再放寬時，還沒重新整理的舊分頁會略過整個拍點，不只略過那個欄位。
- 音節結尾帶 `-` 表示字還沒結束；照原樣存、照原樣投影。alphaTab 照原樣畫出 `-`（`LyricsGlyph.paint`，`alphaTab.core.mjs:57310-57315`），沒有跨音符的連字號圖形；它自己讀 GP 歌詞時也保留 `-`（:12522-12597）。
- `text` 的空字串表示移除，所以存下來的 `text` 至少 1 個字元。
- `slap` 與 `pop` 同一拍點只能有一個：指令保證；兩者同時出現時，讀取時保留 `slap`、略過 `pop` 並標 `invalidContent`（補充）。

### 6.1 和弦記號

**補充**（和弦與歌詞）。

```ts
chord?: {
  name: string;        // 1–32 字元
  diagram?: {
    frets: number[];   // 每條弦一個，第 1 弦（最高音）在前，和 tuning 相同；-1 不彈、0 空弦、1–36 格號
    firstFret: number; // 圖的第一格是第幾格，1–36
    barres?: number[]; // 一根手指按住好幾條弦的格號，由小到大，最多三個
  };
}
```

- **名稱**照成員打的存，看不懂的（`N.C.`、`Riff A`）也能存。從介面打的先經 `normalChordName`：去掉前後空白；看得懂時根音與低音改成大寫、升降記號改成 `#` 與 `b`（`am7` → `Am7`、`B♭` → `Bb`），根音後面的寫法不變。看不懂的照原樣。
- **看得懂的名稱**（`chordNames.ts` 的 `parseChordName`）：根音、種類、可以有的低音（`/`）。整個名稱都讀得懂才算，所以 `Coda`、`Bass` 不是和弦。`△`、`ø`、`°`、`−` 等譜上的寫法也懂；`C2` 是 `Cadd9`、`C4` 是 `Csus4`、`alt` 是 `7#5#9`。
- **指法圖**：
  - `frets` 有 4 到 7 個，至少一條弦要彈；按住的格都在圖畫得出的 5 格內（`DIAGRAM_FRETS`：`firstFret` 到 `firstFret + 4`）。`barres` 的每一格上至少有兩條弦按著。格號和音符一樣從琴枕（或移調夾）算起，不是從 `firstFret` 算起。
  - 沒有 `barres` 就不寫這個欄位；指令寫的一律經 `chordShapes.ts` 的 `chordDiagram` 整理。
  - **弦數不和聲部比對**，驗證與讀取都不管：放置、貼上可能把六弦的圖帶到四弦貝斯。要畫的時候用 `diagramFor(chord, { kind, tuning })`：弦數和 `chordTuning` 相同才有圖，不同時只畫名稱，圖留在文件裡。
  - `chordTuning`：fretted 是聲部自己的調弦；pitched 沒有弦，用標準調弦的吉他；percussion 沒有。
- **由名稱找指法**（`chordShapes(name, tuning, limit)`）：4 到 7 弦的任何調弦都從頭找，不查表。最低的音是根音（或 `/` 後面的低音），在最低的那條彈的弦上；調弦不是由低到高時（例如 ukulele）可以在任何一條弦上；和弦的音都在，只有四個音以上的和弦可以少純五度、有 11 或 13 的可以少 9、有 11 的可以少大三度；空弦以外的在 4 格以內，最多用 4 根手指（一個封閉算一根）；兩條彈的弦之間不隔著不彈的弦，緊接在低音上面的那一條除外。
  - 順序是常用的在前：靠近琴枕、手指少、彈的弦多、有空弦的優先，大家都會的形狀（`MOVABLE`、`AT_THE_NUT`）再往前。5 和弦（`C5`）是低音弦上的三個音優先，高音側不彈的弦不算缺點。標準調弦的結果由 `chordShapes.test.ts` 逐一比對，改權重時看它。
  - 音比弦多時（例如四弦貝斯上的 `C7(b9,#11)`）沒有結果。

## 7. 音符鍵

| 聲部 | 鍵 | 範圍 |
|---|---|---|
| fretted | `s<弦>` | 1 到弦數；第 1 弦是最高音的弦 |
| percussion | `p<id>` | id 是 alphaTab 的 percussion articulation id（Guitar Pro 7 的編號），integer 0–127（補充）。可以是任何一個；介面只提供 18 個（見 7.1） |
| pitched | `n<MIDI 音高>` | integer 0–127 |

- 鍵的格式或範圍不合，或鍵的字首和聲部種類不合：讀取時略過該音符並標 `invalidContent`。
- `n<音高>` 以音高為鍵，所以同一拍點上不能同時有 C♯ 和 D♭（`docs/spike-report.md:312`）。
- 鼓的鍵是 articulation id，所以 snare（`p38`）和 rim shot（`p91`）是不同的鍵，可以同時在一個拍點上。

### 7.1 介面提供的 18 個鼓件

id 對照 `packages/score-model/src/drums.ts` 的 `DRUM_PIECES`；譜表位置（0 是最上面那條線，一格是半個間距）與符頭是 alphaTab 內建表的值（`spike-report.md` S6）。

| 鼓件 | 鍵 | 發出的 MIDI 音 | 譜表位置 |
|---|---|---|---|
| kick | `p36` | 36 | 7 |
| snare | `p38` | 38 | 3 |
| side stick | `p37` | 37 | 3 |
| rim shot | `p91` | 38 | 3 |
| hi-hat closed | `p42` | 42 | −1 |
| hi-hat half open | `p92` | 46 | −1 |
| hi-hat open | `p46` | 46 | −1 |
| hi-hat pedal | `p44` | 44 | 9 |
| tom high | `p48` | 48 | 2 |
| tom mid | `p47` | 47 | 4 |
| tom low | `p45` | 45 | 5 |
| tom floor | `p43` | 43 | 6 |
| crash | `p49` | 49 | −2 |
| ride | `p51` | 51 | 0 |
| ride bell | `p53` | 53 | 0 |
| china | `p52` | 52 | −3 |
| splash | `p55` | 55 | −2 |
| cowbell | `p56` | 56 | 0 |

- 輸入時寫在哪條聲線（`DRUM_PIECES` 的 `voice`，照 MuseScore 的鼓組）：kick 與 hi-hat pedal 是第二聲線，其他是第一聲線。規則見 [`commands.md`](commands.md) 5.1；讀取時不限制，任何鼓件都可以在任一條聲線。

**補充**（#44 改寫）：`EditorSession` 需要「鼓件 → 譜表位置」才能處理鼓的 `Delete` 與游標位置，但它不能依賴 alphaTab。做法：這張表（id、發出的 MIDI 音、譜表位置）只有一份，放在 `score-model` 的 `drums.ts`（`DRUM_PIECES`、`drumLineOf`、`drumLineOfKey`），編輯器、`score-render` 的測試與量測都讀它；`score-render` 不再有自己的一份，殼也不必轉交。表的值以 alphaTab 為準：`packages/score-render/tests/geometry.test.ts` 的「each of the 18 drum pieces is drawn on the line the table gives it」逐一畫出 18 個鼓件，確認符頭落在表上那條線的游標裡；`sound.test.ts` 確認發出的 MIDI 音。表裡沒有的 id 沒有線，游標站在哪條線上按 `Delete` 都刪不到它：要選取那個拍點再 `Delete`，或在一般模式把拍點變成休止（`0`）。

## 8. 音符（NoteJSON）

| 欄位 | 形狀 | 適用的聲部 | 投影到 alphaTab |
|---|---|---|---|
| `fret?` | integer 0–36 | fretted；只有 `dead` 時可以省略 | `Note.fret`、`Note.string`（alphaTab 從最低弦數起：`弦數 − 弦 + 1`） |
| `dead?` | `true` | fretted | `isDead` |
| `tie?` | `true` | 全部 | `isTieDestination`；鼓連到前面同一個鼓件的音 |
| `ghost?` | `true` | fretted、percussion | `isGhost` |
| `accent?` | `true` | 全部 | `accentuated`：`Normal` |
| `marcato?` | `true` | 全部 | `accentuated`：`Heavy` |
| `tenuto?` | `true` | fretted、pitched | `accentuated`：`Tenuto` |
| `staccato?` | `true` | fretted、pitched | `isStaccato` |
| `legato?` | `true` | fretted；記在起點音上（搥弦、勾弦） | `isHammerPullOrigin` |
| `slideOut?` | `"legato" \| "shift" \| "outUp" \| "outDown"` | fretted | `slideOutType`：`Legato`、`Shift`、`OutUp`、`OutDown` |
| `slideIn?` | `"inBelow" \| "inAbove"` | fretted | `slideInType`：`IntoFromBelow`、`IntoFromAbove` |
| `bend?` | `{ type: "bend" \| "bendRelease" \| "preBend" \| "preBendRelease", semitones: 1..4 }` | fretted | `bendType`：`Bend`、`BendRelease`、`Prebend`、`PrebendRelease`，加上對應的 bend points |
| `vibrato?` | `true` | fretted | `vibrato` |
| `palmMute?` | `true` | fretted | `isPalmMute` |
| `letRing?` | `true` | fretted | `isLetRing` |
| `tap?` | `true` | fretted | 拍點上任一音符有 `tap` 時，`Beat.tap = true` |
| `harmonic?` | `"natural" \| "pinch" \| "artificial"` | fretted | `harmonicType`：`Natural`、`Pinch`、`Artificial`；`artificial` 的 `harmonicValue` 是 12（補充）；`natural` 的 `harmonicValue` 是自己的格號、`pinch` 是 12（補充，#29） |
| `spell?` | 見 8.1 | pitched | `accidentalMode`（`projection.ts` 的 `accidentalModeOf`） |

- 欄位出現在不適用的聲部種類，或值超出範圍：讀取時略過整個音符並標 `invalidContent`。
- `accent`、`marcato`、`tenuto` 互斥，一個音最多一個（`EXCLUSIVE_ARTICULATIONS`）：指令保證。兩人同時各加一種時可能同時出現，讀取時依 marcato、accent、tenuto 的順序只留第一個，不標 Flag；版本、匯入與 phrase fragment 的 JSON 同時帶兩個時驗證不通過。`staccato` 可以和它們任何一個並存。
- 沒有 `fret` 而且沒有 `dead` 的 fretted 音符：讀不懂，略過並標記。投影時，沒有格號的 dead note 用格號 0：畫成那條弦上的 X，發出空弦的短音（#26，`projection.ts` 的 `projectNote`）。
- **補充**（#27）：`legato` 與 `slideOut` 的 `legato`、`shift` 是連奏，連到「下一個音」：同一條聲線緊接在後的拍點上同一條弦的音，可以是下一個小節的第一個拍點（[`flags.md`](flags.md) 第 1 節，`flags.ts` 的 `beatAfter`）。投影只在那裡有音時設 `isHammerPullOrigin` 或 `slideOutType`；沒有時不設，那個音是 `danglingLink`。理由：alphaTab 自己找目的音時會跳過休止往後找最多 3 個小節（`Note.nextNoteOnSameLine`），畫出、發出樂譜沒有的連奏；完全找不到時它也會自己清掉這兩個欄位。`outUp`、`outDown`、`slideIn` 不連到別的音，一律照設。alphaTab 的目的音由它自己在 `finish` 時找，和「下一個音」是同一個音。
  - **補充**（#27）：`replaceBars` 重建一個小節時，連奏跨過的小節線（重建前的 alphaTab 模型裡，或新的 `ScoreJSON` 裡）兩邊的小節也一起重建，連續跨過的一路重建下去：連奏由兩個音各自指向對方，而且是 alphaTab 在 finish 起點音那個小節時才建立的。所有要重建的小節先建好、放進模型，再依序 finish，讓每個連奏都建立在新的音之間。測試：`packages/score-render/tests/projection.test.ts` 比對部分重建與整份重新投影的連奏。
  - 聲音（alphaTab 1.9 的 `MidiFileGenerator`）：搥弦、勾弦的目的音比較小聲；`legato` 滑音把起點音滑到目的音，目的音不再撥一次；`shift` 滑音也滑過去，但目的音照樣撥；`outUp`、`outDown`、`inBelow`、`inAbove` 在音的結尾或開頭彎一下音高。測試：`packages/score-render/tests/sound.test.ts`。
- `bend.semitones`：integer 1–4。新設定的 bend 預設 2 個半音（補充，見 [`commands.md`](commands.md) 5.4）。
  - **補充**（#28）：型與範圍在 `schema.ts` 的 `BEND_TYPES`、`BEND_SEMITONES`（`min` 1、`max` 4、新的 bend 用 `initial` 2）。
  - **補充**（#28）：投影是 `projection.ts` 的 `BENDS`。bend point 的 offset 是 alphaTab 的 0–60（整個音符的長度），值是 alphaTab 的四分之一音（`BendPoint.value`，1 個半音是 2）；下面的 `q` 是 `semitones × 2`，推到頂的值：
    - `bend` → `BendType.Bend`：`(0, 0)`、`(15, q)`：在音符的前四分之一推上去，之後保持。
    - `bendRelease` → `BendType.BendRelease`：`(0, 0)`、`(15, q)`、`(45, q)`、`(60, 0)`：前四分之一推上去，保持，最後四分之一放回來。
    - `preBend` → `BendType.Prebend`：`(0, q)`、`(60, q)`：先推好再撥，保持。
    - `preBendRelease` → `BendType.PrebendRelease`：`(0, q)`、`(15, 0)`：先推好再撥，在前四分之一放回來。
    - 點數照 alphaTab 1.9 畫推弦的方式：除了 `BendRelease` 讀四個點裡的第 1、2、4 個，其他型只讀前兩個點（`TabBendGlyph` 的 `_createRenderingPoints`）；多給的點會畫錯。點先加，型後設：沒有型的音加上點時，alphaTab 會把它當成自訂（`Custom`）。
    - 聲音（`MidiFileGenerator`，GuitarPro 記譜模式）照這些點送出音符自己的 pitch bend（MIDI 2.0 的 per-note pitch bend，32 位元，`2^31` 是不推）；聲道的 pitch bend range 是 alphaTab 設的 16 個半音。最高點就是 `semitones` 個半音。測試：`packages/score-render/tests/sound.test.ts`。聽起來如何由人工判定（[`testing.md`](testing.md) 第 6 節第 2 項，#41）。
- **補充**（#29）：`harmonic` 的值在 `schema.ts` 的 `HARMONICS`，投影是 `projection.ts` 的 `HARMONIC_TYPES`。`harmonicValue` 是「在弦上哪一格碰出泛音」（alphaTab 的格數）：
  - `natural` → `HarmonicType.Natural`，`harmonicValue` 是音符自己的格號。alphaTab 1.9 的自然泛音發出「那一格的節點」在空弦上的音（`Note.calculateRealValue` 與 `ModelUtils.harmonicValueToPitch`）：12 格高一個八度、7 格高一個八度加五度（19 個半音）、5 格高兩個八度（24 個半音），其他格照它的表；表裡對不到音程的整數格（0、1、2、11、13、18、20、21，以及 25 以上）發出空弦的音。2 格也在其中：表裡靠近它的節點是 2.4（兩格之間，Guitar Pro 匯入時才會用到），而這裡給的是整數格號 2（`sound.test.ts` 實測 0、1、2、11、13、25）。TAB 上把這個值畫成 `<格號>`，所以給的是格號本身；不給（0）時發出空弦的音。沒有節點的格不標 Flag。
  - `pinch` → `HarmonicType.Pinch`、`artificial` → `HarmonicType.Artificial`，`harmonicValue` 都是 12（`HARMONIC_OCTAVE`）：發出比按的音高一個八度的音，和 alphaTab 匯入 Guitar Pro 檔時一樣。`pinch` 不給值時，alphaTab 發出和沒有泛音相同的音。
  - 測試：`packages/score-render/tests/projection.test.ts` 比對型與值；`sound.test.ts` 比對 MIDI 音高（12 格的自然泛音比空弦高 12 個半音，pinch、artificial 和沒有泛音的音不同）。聽起來如何由人工判定（[`testing.md`](testing.md) 第 6 節第 2 項，#41）。
- 拍點層級的投影對照：`stroke` → `Beat.brushType`（`down` → `BrushDown`、`up` → `BrushUp`）；`slap`、`pop` → `Beat.slap`、`Beat.pop`；`dynamic` → `Beat.dynamics`；`text` → `Beat.text`；`chord` → `Beat.chordId` 與 `Staff.chords`；`lyric` 到 `lyric4` → `Beat.lyrics`（一段一個）；`hairpin` → `Beat.crescendo`；`slur` → `Beat.isLegatoOrigin`；`grace` → 前面多一個 alphaTab 的裝飾音拍點（`acciaccatura` → `GraceType.BeforeBeat`、`appoggiatura` → `GraceType.OnBeat`）；`fermata` → `Beat.fermata`。
  - **補充**（和弦與歌詞）：和弦的指法圖經 `diagramFor`（6.1），弦數不合時只有名稱；圖畫在拍點上方，不列在譜的最前面（`projectScore` 設 `globalDisplayChordDiagramsOnTop = false`、`globalDisplayChordDiagramsInScore = true`）。`lyric` 到 `lyric4` 是第 1 到第 4 行，中間沒有字的段留空，保住每一段的行；每一段都沒有字時不設 `Beat.lyrics`。鼓上已有的和弦與歌詞（匯入或舊資料）也照畫，和弦只有名稱：文件裡有的記號在譜上都看得到、選得到。
  - **補充**（和弦與歌詞）：alphaTab 1.9 的畫法改了幾處，都在 `alphaTabModel.ts`（頁面、worker、縮圖與匯出載入同一份）：
    - 有圖的和弦畫圖，沒有的只畫名稱、只佔名稱的高度；alphaTab 是整份譜一種畫法。
    - 圖由 `withDiagram` 畫，尺寸照 alphaTab 的。弦上方只有 `×` 與 `○`：alphaTab 在那裡寫的格數是從圖的第一格算起，讀起來像手指編號。
    - 封閉的橫線從按在那一格的第一條弦畫到最後一條；中間有弦按得比較低或是空弦時在那裡斷開，不彈的弦與按得比較高的弦不斷開；只剩一條弦的一段不畫。例如 `x32333` 在第 3 格的封閉只畫在最高的三條弦上。
    - 和弦依自己的寬度把拍點隔開，和歌詞一樣；一個小節比整行還寬時（例如手機），alphaTab 會把它壓進一行，這時那個小節的圖一起縮小（`sizeIn`）：小到每個都不相疊為止，最小是一半；名稱與預留的高度不變，太長的名稱仍會重疊。
    - 和弦名稱是直立的粗體（13 px），和斜體的拍點文字分開。
    - TAB 譜的歌詞畫在譜下方，和其他譜表一樣；alphaTab 原本畫在上方。
    - 歌詞每一段的行高固定，同一段在每個拍點都在同一條線上；alphaTab 照那個拍點自己的字高排，中文與英文混用時會高低不齊。
    - 測試：`packages/score-render/tests/chords.test.ts`、`marks.test.ts`。
  - 每個拍點與補上的休止都站在自己的位置發聲（`projection.ts` 的 `settleTimes`）：alphaTab 自己把拍點一個接一個排，七連音會少幾個 tick。重疊的拍點在 alphaTab 裡是一個接一個，後面的拍點以 `overrideDisplayDuration` 對齊其他譜表。
  - `fermata` 停住整個樂團，和 alphaTab 一樣（它記在 `MasterBar` 上）：畫在每個在那個位置有第一聲線拍點的譜表。
  - `slur` 只在下一個拍點有音時投影；跨小節線、跨過弱起小節補上的休止時照畫。
  - `acciaccatura` 在前一個拍點的結尾發聲，全譜第一個拍點上的除外；`appoggiatura` 在拍點上發聲，拍點自己的音接在它之後。裝飾和弦最長 120 tick，最多佔被借走的拍點的三分之一。
  - 音符之間補上的休止沿用前面那個音的 let ring 與 palm mute 標記，後面的音沒有時除外，這是 alphaTab 自己的規則。
  - TAB 上 alphaTab 不畫圓滑線、重音與 tenuto：這些記號照樣存、照樣匯出。
  - **補充**（#30）：`stroke` 另外設 `Beat.brushDuration` 為 60 tick（`projection.ts` 的 `STROKE_TICKS`，64 分音符，120 BPM 時約 30 ms），短的拍點最多是拍點長度的四分之一：alphaTab 在 `brushDuration` 是 0 時所有弦同時發聲。down 從最低的弦開始，up 從最高的弦開始（alphaTab 的 `_fillBrushInfo`）。聽起來如何由人工判定（[`testing.md`](testing.md) 第 6 節第 2 項，#41）。
  - **補充**（#30，host 在 2026-11-14 的兩次裁定）：`dynamic` 表示「從這個拍點起」，和樂譜的寫法一樣：在同一個聲部、同一條聲線（`"譜表:聲線"`）裡往後延續，跨小節也延續，直到下一個寫著 `dynamic` 的拍點；在那之前沒有任何 `dynamic` 時是 alphaTab 的 `F`。投影時每個 alphaTab 拍點（包括補滿小節的休止）的 `Beat.dynamics` 都是當時生效的力度，所以後面沒寫的拍點聲音一樣小（`projection.ts` 的 `projectBar`：每條聲線以前一小節同一條聲線最後一個拍點的力度開始）。`replaceBars` 重建一個小節之後，若它留給下一小節的力度和原本不同，就連下一小節一起重建，直到某個小節的每條聲線都和原本接得上，也就是下一個寫著力度的地方。
  - **補充**（#30）：力度記號只畫在寫著 `dynamic` 的拍點上：每個拍點的 `Beat.showDynamics` 是「這個拍點寫著 `dynamic`」（alphaTab 1.9 的欄位；有設定時直接決定畫不畫，`shouldCreateDynamicsGlyph`）。不設的話，alphaTab 會在力度改變的地方畫，而且在每個譜表第一條聲線的第一個非休止拍點畫它預設的 `f`，從沒寫過力度的樂譜也會出現 `f`。寫在休止拍點上的 `dynamic` 照樣往後延續，但 alphaTab 從不在休止上畫力度記號，所以改畫在後面的拍點（下一條 #97 補充）。測試：`packages/score-render/tests/dynamics.test.ts` 以 SVG 畫出整份譜，數力度記號。
  - **補充**（#97，使用者在 2026-11-17 的裁定）：寫在休止拍點上的 `dynamic`，記號畫在同一個聲部、同一條聲線裡下一個非休止拍點（投影後的 alphaTab `Beat.isRest` 為假，也就是至少投影出一個音），同一小節或之後的小節都可以：那個拍點的 `Beat.showDynamics` 設成 true，畫的是它的 `Beat.dynamics`，也就是當時生效的力度。所以那個拍點、或它之前的休止拍點自己也寫著 `dynamic` 時，只畫最後寫的那一個，休止上的被覆蓋，不重複畫。到譜尾都沒有非休止拍點就不畫。各聲線、各聲部各自獨立。只改繪製：文件內容不變，聲音照上面兩條從休止拍點開始生效。做法在 `projection.ts` 的 `projectBar`：每條聲線帶著「還沒畫的力度」，跨小節時從前一小節讀（`dynamicsUndrawn`，存在以 alphaTab `Bar` 為鍵的 `WeakMap`）；`replaceBars` 重建一個小節後，這個狀態和原本不同時也重建下一小節。測試：`dynamics.test.ts`（數 SVG 的力度記號）、`projection.test.ts`（部分重建與整份投影相同）、`sound.test.ts`（發聲和寫在休止後第一個音上相同）。
  - **補充**（#45，#30 留下的）：同一個聲部、同一個譜表、同一個小節裡，第二條聲線在和第一條聲線同一個位置（小節內的 tick）畫出同樣的力度時，只畫一次：第二條聲線那個拍點的 `Beat.showDynamics` 設成 false。不同的力度、或不同的位置，各自照畫；不同聲部也各自照畫。理由：設了 `showDynamics` 之後，alphaTab 跳過它自己「同位置、同力度，前面的聲線畫過就不畫」的檢查（`shouldCreateDynamicsGlyph`），兩條聲線會在同一處畫出兩個一樣的記號。只改繪製：聲音照舊，每條聲線各自從它的力度開始。做法在 `projection.ts` 的 `projectBar`（以小節為單位，`replaceBars` 重建小節時一起重算）。測試：`dynamics.test.ts` 的「the same dynamic written at the same place in both voices of a staff is drawn once …」。
- 小節層級的投影對照：`keySig` → 每個聲部每個 `Bar` 的 `keySignature` 與 `keySignatureType`（`MasterBar` 上的同名欄位在 1.9 已 deprecated，`alphaTab.d.ts:11229-11250`）；`repeatStart` → `MasterBar.isRepeatStart`；`repeatEnd` → `repeatCount`；`voltas` → `alternateEndings` 的位元；`section` → `MasterBar.section`；`anacrusis` → `isAnacrusis`；`tempo` → 小節開頭的速度 automation。
  - **補充**（#23）：寫法在 `projection.ts` 的 `projectScore`。`keySig` 投影成該小節「生效的調號」（`keySigsOf`），所以 alphaTab 在調號改變的地方畫新調號；鼓聲部的 `Bar` 一律是 C 大調，不畫升降記號。`voltas` 的第 n 遍是 `alternateEndings` 的第 n−1 個位元；`section` 是 `Section` 的 `text`（`marker` 空白）。
  - **補充**（#23）：弱起小節（第一小節帶 `anacrusis`）的長度是它在所有聲部、所有聲線裡最長的那一條（不超過拍號；全部是空的時就是拍號的長度）：每條聲線只用休止補到這個長度，空的第一條聲線也是，不畫整小節休止；下一小節緊接在它之後發聲。這個長度由樂譜算出（`pickupOf`），經一個小的 `MasterBar` 子類別 `PickupBar` 告訴 alphaTab：alphaTab 自己會把超出拍號的拍點也算進去。
  - **補充**（#24）：多個 fretted 聲部一起顯示時，alphaTab 預設把每個聲部的調弦列在譜的上方，會疊在一起（`spike-report.md` 的「其他意外」）。投影設 `score.stylesheet.tuningDisplayMode = TuningDisplayMode.Staff`：調弦的音名寫在各自 TAB 譜的弦旁，只在第一行譜（`projection.ts` 的 `projectScore`）。
  - **補充**（#23）：ADR 0003 只在小節、聲部或聲線數變動時整份重新投影；這裡多一個例外：**弱起小節的長度改變時**。長度變了，後面每個小節的起點都跟著移動，alphaTab 只在整份 `finish` 時重算，所以 `replaceBars` 在修改前後兩份樂譜的弱起長度（`pickupOf`）不同時回傳 null。長度不變的修改（例如改一條比最長聲線短的聲線）照常就地換小節，避免大譜在第一小節每打一個音都整份排版。測試：`projection.test.ts` 的「a change that keeps the length of a pickup bar …」與「a change of the length of a pickup bar …」。
  - `replaceBars` 回傳「第一個畫法改變的小節」，可以比第一個重建的小節早：重建的小節前面若是補上的休止，它們的 let ring、palm mute 標記跟著後面的音改變（`settleRests`），部分繪製就從那些休止所在的小節開始。跨小節線的圓滑線或連結改變時，線兩邊的小節一起重建（`overLine`）。測試：`patching.test.ts`（隨機修改，部分重建與整份投影相同）。
- 以上每一項 alphaTab 1.9 都有對應的欄位：`Beat` 的 `slap`、`pop`、`tap`、`brushType`、`dynamics`、`text`、`lyrics`（`alphaTab.d.ts:5018-5062,5203`），`Note` 的 `accentuated`（:13283）等，`MasterBar` 的 `isAnacrusis`（:11331）、`repeatCount`、`alternateEndings`、`section`。

不做：

- 全部：一個拍點前一個以上的裝飾和弦、每個譜表的第 3、4 聲線、巢狀連音。
- fretted：搖桿、tremolo picking、trill、自由推弦曲線、指法。
- percussion：roll、choke（flam 可以用一個裝飾和弦寫）。
- pitched：踏板、ottava、跨譜表連桿、斜線節奏譜。
- 和弦指法圖（補充，和弦與歌詞）：手指編號。

### 8.1 Pitched 的拼寫

- `spell` 的格式：一個大寫音名 `A`–`G`，後面接 `""`、`"#"`、`"b"`、`"##"`（或 `"x"`）、`"bb"` 之一，例如 `"C#"`、`"Db"`、`"F##"`、`"Cx"`、`"Bbb"`。讀取時 `"x"` 與 `"##"` 同義；指令寫入時用 `"##"`（補充）。
- 拼寫必須和音符鍵的音高相符（音名加升降後的 pitch class 等於 `音高 mod 12`）。不相符時，投影忽略 `spell`、改用預設拼寫，不標 Flag（補充）。
- **預設拼寫**（沒有 `spell` 時，投影依該小節生效的 `keySig` 決定黑鍵怎麼寫）：`fifths > 0` 寫成升，`fifths < 0` 寫成降。**補充**：`fifths = 0`（C 大調、A 小調）寫成升。
- **補充**：從介面輸入的 pitched 音一律寫入 `spell`，所以之後改調號不會改變已經寫好的音；只有匯入或其他來源的音可能沒有 `spell`。
- **補充**（#48）：預設拼寫是 `pitch.ts` 的 `defaultSpelling(pitch, keySig)`：白鍵寫成本位，黑鍵依上一條寫成升或降。一個音畫在哪個譜表位置（`lineOfPitch(clef, pitch, spell, keySig)`）由它拼出的音名決定：`spell` 和音高相符時用它，否則用預設拼寫。投影照同一個規則畫（`pitch.ts` 的 `drawnAccidentalOf`，`projection.ts` 的 `accidentalModeOf`）：`spell` 相符時強制它的升降，本位也強制（`ForceNatural`）；沒有相符的 `spell` 時，白鍵強制本位，黑鍵交給 alphaTab 依調號決定（`Default`，和 `defaultSpelling` 相同）。理由：alphaTab 自己決定時會優先選調號裡有的拼法，六、七個升號時把 F（`n65`）畫成 E♯、六、七個降號時把 B（`n71`）畫成 C♭，畫的位置就和編輯器找的線不一樣（#48 審查）。測試：`packages/score-render/tests/spelling.test.ts`。八度跟著音名：B♯3（`n60`、`"B#"`）畫在 B3 的位置，C♭5（`n71`、`"Cb"`）畫在 C5 的位置。編輯器用它找「游標那條線上的音」（[`commands.md`](commands.md) 5.8 的補充）。

## 9. `schemaVersion` 與加法規則

- 目前是 `schemaVersion: 2`（`schema.ts` 的 `SCHEMA_VERSION`）：拍點以位置為鍵（ADR 0007，使用者在 2026-12-27 核准）。正式啟用之前沒有任何樂譜要保留，所以沒有更早的版本要遷移；啟用之前 schema 2 的形狀還可以改，不另外升版。**補充**（和弦與歌詞）：`lyric` 從只有 pitched 放寬到全部的聲部就是這樣改的。
- 新增 optional 欄位屬於加法改動，**不升** `schemaVersion`。條件：同一個 PR 也改本檔、ADR 0002 的增補（形狀有變時）與 zod schema。
- 讀到不認得的欄位：忽略，不標 Flag，並原樣保留。改寫音符的指令以儲存的原值為底（`{ ...原值, 修改 }`），不以 zod 解析後的值為底；否則部署新版之後還開著的舊分頁，會把新欄位刪掉。
  - **補充**（#103）：「原值」指它自己的欄位，和第 11 節的 `parsePlain` 一樣不算名為 `__proto__` 的欄位。做法是 score-model 的 `ownFields`：指令先把原值複製成只有這些欄位的新物件，再從它判斷（例如「已經是 ghost 了嗎」）、以它為底寫入。理由：寫入者手上 `__proto__` 是普通的鍵，其他成員解碼後它是 prototype，直接讀原值時兩邊的判斷不同（接收者以為已經是 ghost 而不寫入），寫入者還會把 `__proto__` 寫回去。複製是有界的遞迴，每一層都去掉 `__proto__`，所以 `__proto__` 欄位改寫後消失，不論誰寫，存下的值都相同。**更正**（#102）：原本只複製到 `PLAIN_DEPTH`（2）層、再往下原樣保留；現在複製到底，因為值的深度有上限（第 13 節），複製最多走 `MAX_VALUE_DEPTH` 層，巢狀再深也不會丟例外。會讓音符超過上限的欄位（不論認不認得）改寫時丟掉，所以指令寫出的音符一律在上限內。不認得的欄位照樣保留：`__proto__` 本來就不算欄位（#78），丟掉它不違反上面的「原樣保留」。原值不是物件（數字、字串、陣列、Y 型別）時沒有欄位可保留，`setFret` 寫成 `{ fret }`。
- 非加法的改動（改名、改形狀、改語意、刪欄位）要升 `schemaVersion` 並寫遷移。agent 不得自行決定，要開 `ready-for-human` 票。
- 客戶端遇到比自己新的 `schemaVersion`：以唯讀開啟（`EditorSession` 的唯讀旗標），並顯示「這份樂譜由較新的版本建立，請重新整理頁面」（ADR 0002:22）。
- **補充**：伺服器載入時發現文件比自己新：不遷移、不執行 `fillMissingContent`，這份文件的所有連線都設成 readOnly，並寫 log。伺服器怎麼做、怎麼告訴客戶端，見 [`collab.md`](collab.md) 2.1。

## 10. 遷移

遷移做兩面，M1a 就建好掛點。

- **遷移清單**：`score-model` 裡一份依版本排序的清單，每一項是 `{ from, to, doc(doc: Y.Doc): void, json(json: unknown): unknown }`。`doc` 與 `json` 兩面的語意必須相同。
- **`Y.Doc` 那一面**：伺服器在 `onLoadDocument` 載入狀態之後，以參與者身分、在一筆交易裡依序跑 `doc` 遷移，最後把 `meta.schemaVersion` 設成目前的版本。不要在 `onStoreDocument` 裡改文件，否則會再觸發一次儲存。
- **`ScoreJSON` 那一面**：版本存的是 `docToJson` 的結果，帶著當時的 `schemaVersion`。讀取版本時，伺服器先依序跑 `json` 遷移，回傳目前版本的 JSON（補充：由伺服器遷移，客戶端拿到的一律是目前的版本）。還原、預覽都用遷移後的 JSON。
- **補充**：`schemaVersion` 沒寫或讀不懂（不是 0 以上的整數）時，兩面都當成目前的版本，和讀取時（第 11 節）相同：不遷移，也不會因此被判定為較新。
- **補充**：找不到某一步的遷移（部署漏了遷移，或文件被寫成一個沒有遷移可走的舊版本）時，`migrateDoc` 丟例外、不改文件；伺服器寫 error log，這份文件比照「比自己新」處理：不執行 `fillMissingContent`，所有連線設成 readOnly，直到部署補上那一步（[`collab.md`](collab.md) 2.1）。**補充**（#12）：缺步驟時丟的是 `MissingMigration`；遷移步驟自己丟出的例外原樣往外丟，伺服器同樣凍結這份文件，回報的原因是 `migrationFailed`。`migrateJson` 同樣丟例外：伺服器對那個版本回應錯誤，不能預覽或還原。
- **`jsonToDoc`**：放在 `score-model`，把 `ScoreJSON` 寫進一份 `Y.Doc`。匯入與還原共用；保留 JSON 裡的 id，依陣列順序產生 `order`，建好所有內容容器。兩者都是 `build.ts` 的 `writeScore`：只寫和文件現況不同的地方。
- **測試**（M1a）：一份假的舊版 fixture（`packages/score-model/tests/fixtures/olderScore.ts`）與只在測試裡註冊的遷移步驟，兩面都要測：`Y.Doc` 從舊狀態遷移後的 `docToJson`，等於 JSON 遷移後的結果。測試在 `migrations.test.ts`；伺服器那一面在 `apps/server/tests/`，以同一種假的步驟測。
- **目前的清單**（`migrations.ts` 的 `MIGRATIONS`）是空的：第一次非加法的改動才有第一步。

## 11. 讀取時容錯

伺服器不做語意驗證（Editor 視為可信任，見 ADR 0002 增補）；**補充**（#102）：唯一的例外是值的巢狀深度（第 13 節），這是結構而不是語意。容錯在讀取時做：

- `docToJson` 對每個拍點、每個音符用 zod 的 `safeParse`：讀不懂的跳過，記成 `invalidContent` Flag，永遠不丟例外。
- 小節：
  - `order` 不是字串：整個小節略過並標記。小節是全域的，所以所有聲部一起略過這個小節，不會錯位。
  - `timeSig` 讀不懂：當成 4/4，並標記。
  - `tempo`、`keySig`、`repeatStart`、`repeatEnd`、`voltas`、`section` 讀不懂：當成沒寫，並標記（補充）。
- 聲部：
  - `kind` 讀不懂：整個聲部略過，並標記。
  - fretted 的 `tuning` 讀不懂：整個聲部略過，並標記（補充：沒有調弦就無法放置音符）。
  - `name` 讀不懂當成空字串、`capo` 當成 0、`program` 當成該種類的預設、`staves` 當成該種類的預設，各自標記（補充）。種類的預設（補充）：`program` 是 fretted 25、percussion 0、pitched 0；`staves` 是一個譜表：`tab`、`neutral`、`treble`。非 fretted 的 `tuning` 讀不懂時當成 `[]`，並標記。
  - `order` 不是字串：整個聲部略過，並標記（補充，和小節相同）。
  - `content` 不是 `Y.Map`：讀成沒有內容，並標記；某個小節的內容不是 `Y.Map`：那個小節讀成沒有內容，並標記（補充）。
- 聲線鍵超出範圍：該聲線略過，並標記。
- 聲線的值不是 `Y.Map`（schema 2 文件裡的 `Y.Array` 也是）：該聲線略過，並標記 `voice`；伺服器之後把 `Y.Array` 換成 `Y.Map`（1.1）。
- 拍點讀不懂，或它的鍵不是位置：略過該拍點（其他拍點照常讀），並標記 `beat`，Flag 的 `at` 是那個鍵。音符讀不懂：略過該音符，並標記。裝飾和弦的音符讀不懂：略過那個音，並標記 `beat.grace`；一個都讀不懂時整個裝飾和弦略過。
- **補充**（和弦與歌詞）：和弦記號讀不懂時拍點照常讀，並標記 `beat.chord`：只有指法圖讀不懂時留下名稱，名稱讀不懂時整個和弦記號略過。歌詞和 `text` 一樣，讀不懂時整個拍點略過。
- 連音的 `tuplet` 形狀對、但不成一組時，不略過也不標記：`start` 或 `end` 不是不需要連音就到得了的位置、拍點在這段時間之外、`end` 不在 `start` 之後，或這段時間裡有別的拍點（兩人同時寫，或其中一人復原時才會這樣）。這時只把記著相同 `tuplet` 的相鄰拍點自己的時間當成一組（`TupletGroup.whole` 是 false），不替它補休止到 `end`；時值仍照比例算。
- `out`、`restores`、`divisions` 裡讀不懂的一格（1.2）：當成沒有，不標記。
- 不認得的欄位：忽略，不標記（第 9 節）。
- **補充**（#78）：文件裡的 JSON 值（音符、`tuplet`、`timeSig`、`keySig`、`staves`、`tuning` 等）只讀它自己的欄位，名為 `__proto__` 的欄位一律不算。理由：寫入者手上它是一個普通的鍵，其他成員經 lib0 `readAny` 解碼後它卻成了那個值的 prototype，zod 會讀到繼承來的欄位，各成員讀到的就不一樣。做法是所有讀取都經過 score-model 的 `parsePlain(schema, value)`（`docToJson`、`durationOf`、`staffCountOf`、`stringCountOf`、游標量小節長度都一樣）：先把值複製成只有自有欄位的物件，再交給 zod。
- **補充**（#102，取代 #78 原本「更深的值落在不認得的欄位下照樣忽略」的寫法）：巢狀超過 `MAX_VALUE_DEPTH`（64 層，第 13 節）的值讀不懂，不論深度落在認得或不認得的欄位下，照上面各條標記（音符、拍點、`timeSig` 等）。`parsePlain` 的複製每一層都去掉 `__proto__`，最多走 65 層，所以巢狀再深（實測 20000 層）也不丟例外。拍點的欄位（`readBeatFields`、`durationOf`）各自是一個值，各自算深度（`parsePlainFields`：收集欄位那一層不算）；任一欄位超過上限，整個拍點讀不懂。上限內的不認得欄位照樣忽略、不標記、原樣保留。理由：lib0 的 `readAny` 解碼時每一層遞迴一次，幾千層的值寫入者讀得到，其他成員的 `Y.applyUpdate` 卻丟 `RangeError`，而且門檻隨瀏覽器的 stack 大小而不同；上限讓所有成員對「讀得懂」的判斷一致，伺服器也不放行、不送出這樣的值（[`collab.md`](collab.md) 第 2、9 節）。
- **補充**（#78）：`ScoreJSON` 與 phrase fragment 裡的 record（聲部的 `content`、小節的聲線、拍點的 `notes`、fragment 的 `voices`）帶有自有的 `__proto__` 鍵時，驗證不通過（匯入與儲存樂句會被拒絕）；zod 的 `z.record` 本來會不經驗證就把這個鍵丟掉。
- `meta`（補充）：`schemaVersion` 讀不懂當成目前的版本，`title` 讀不懂當成空字串，`artist` 讀不懂當成沒寫，讀不懂時各自標記。沒寫的欄位不標記：`schemaVersion` 沒寫當成目前的版本、`title` 沒寫當成空字串（還沒建立樂譜的空文件就是這樣）。
- 讀取的結果另外附上 `invalidContent` 的清單（`readScore`）；`docToJson` 只回傳 `ScoreJSON`。Flag 的 `what` 是讀不懂的那一層：`meta.<欄位>`、`bar`、`bar.order`、`bar.<欄位>`、`part`、`part.order`、`part.<欄位>`、`content`、`voice`、`beat`、`beat.pop`、`beat.chord`、`beat.grace`、`note`（補充）。
- 驗證結果用 `WeakMap` 快取，鍵是拍點的 `Y.Map`；某個小節有變動時，作廢那個小節的快取，只有變動的小節重新驗證。**補充**：作廢在交易結束、任何 observer 被呼叫之前做（Yjs 的 `beforeObserverCalls`，依 `transaction.changed`），所以在 observer 裡讀取也看得到這次的修改；交易進行中讀取時不用快取。
- 伺服器端的讀取（建立版本、鏡射標題）用同一個函式。
- 實測（Node 24、i9 桌機）：不快取時，4,000 個拍點逐一 `safeParse` 中位數 6.5 ms、p95 7.2 ms、第一次 20 ms，是 `docToJson` 本身 1.8 ms 的 3.6 倍。

`invalidContent` Flag 的形狀見 [`flags.md`](flags.md)。

## 12. `ScoreJSON`

`docToJson` 的輸出，依小節順序與聲部順序排列；版本、匯出、匯入、測試都讀寫這個形狀。`order` 不出現（由陣列順序表示）。

```ts
interface ScoreJSON {
  schemaVersion: number;
  title: string;
  artist?: string;
  bars: BarJSON[];
  parts: PartJSON[];
}

interface BarJSON {
  id: string;
  timeSig: { numerator: number; denominator: number };
  tempo?: number;
  keySig?: { fifths: number; mode: "major" | "minor" };
  repeatStart?: true;
  repeatEnd?: number;
  voltas?: number[];
  section?: string;
  anacrusis?: true;
}

interface PartJSON {
  id: string;
  name: string;
  kind: "fretted" | "percussion" | "pitched";
  tuning: number[];
  capo: number;
  program: number;
  staves: { clef: "tab" | "neutral" | "treble" | "bass" | "treble-8vb" }[];
  /** 小節 id → "譜表:聲線" → 存著的拍點，依位置排序。空的聲線可以省略。 */
  // docToJson 的寫法（補充）：每個有內容容器的小節都在；每個譜表的第一條聲線（"0:0"、"1:0"）一律寫出，
  // 空的就是 []；第二條聲線只在有拍點時寫出，所以空的第二聲線投影時不產生聲線。
  content: Record<string, Record<string, BeatJSON[]>>;
}

interface BeatJSON {
  at: string; // 位置（第 1 節）
  value: 1 | 2 | 4 | 8 | 16 | 32 | 64;
  dots: 0 | 1 | 2;
  tuplet?: { actual: number; normal: number; start: string; end: string };
  notes: Record<string, NoteJSON>;
  stroke?: "down" | "up";
  slap?: true;
  pop?: true;
  dynamic?: "pp" | "p" | "mp" | "mf" | "f" | "ff";
  text?: string;
  chord?: { name: string; diagram?: { frets: number[]; firstFret: number; barres?: number[] } }; // 6.1
  lyric?: string; // 第 1 段
  lyric2?: string;
  lyric3?: string;
  lyric4?: string;
  fermata?: true;
  hairpin?: "crescendo" | "decrescendo";
  slur?: true;
  grace?: { type: "acciaccatura" | "appoggiatura"; notes: Record<string, NoteJSON> };
}
```

- 一條聲線的拍點依位置排序，兩個拍點不能在同一個位置，否則驗證不通過。陣列裡只有存著的拍點：沒寫的時間不出現，讀的人自己用 `filledBeats` 補。重疊或超出小節的拍點可以在裡面。
- `scoreSchema` 不收 `schemaVersion` 以外的舊形狀：舊版本先經 `migrateJson`（第 10 節）。

`NoteJSON` 的欄位見第 8 節。Phrase fragment 的形狀見 [`phrases.md`](phrases.md)。

## 13. 長度與數量上限

所有上限都用 zod 檢查。字元數以 JavaScript 字串的 `length` 計算（補充）。1 MB 是 1,048,576 bytes（補充）。

| 項目 | 上限 |
|---|---|
| `title`、`artist` | 各 100 字元 |
| 拍點的 `text` | 64 字元 |
| 歌詞音節 `lyric` 到 `lyric4` | 各 32 字元 |
| 和弦名稱（補充，和弦與歌詞） | 32 字元 |
| 指法圖（補充，和弦與歌詞） | 5 格、4 到 7 條弦、最多三個封閉 |
| `section`（補充） | 64 字元 |
| 聲部的 `name`（補充） | 64 字元 |
| 聲部 | 總共 16 個，其中非鼓聲部最多 15 個 |
| 小節 | 1000 個。匯入用這個上限；**補充**：插入小節、放置樂句的指令也不得讓總數超過 1000 |
| 匯入的 `ScoreJSON` | 5 MB（UTF-8 序列化後；`importedScoreSchema`） |
| 單一樂句的 JSON | 1 MB |
| WebSocket 單則訊息 | 8 MB |
| 文件裡 JSON 值的巢狀深度（補充，#102） | 64 層（`MAX_VALUE_DEPTH`）：每一個陣列或物件算一層，數字、字串、bytes 不算一層，`{"a":[1]}` 是兩層。合法的值最多四層（裝飾和弦裡帶 `bend` 的音符），其餘留給日後的加法欄位 |

- **補充**（#102，使用者裁定：寫入端限制深度）：深度上限由 score-model `depth.ts` 定義，所有入口一起守：讀取（`parsePlain`，第 11 節）讀不懂超過上限的值；指令不寫出超過上限的值（[`commands.md`](commands.md) 第 1 節）；伺服器不放行含有這種值的更新，載入時把儲存的狀態裡這種值拿掉（[`collab.md`](collab.md) 第 2、9 節）。zod 驗證過的入口（`jsonToDoc` 的匯入與還原、phrase fragment、awareness）只留下 schema 認得的欄位，深度本來就在上限內，不另外檢查。名為 `__proto__` 的欄位不算深度，在每一個檢查都一樣（`parsePlain`、`ownFields`、`writableCopy` 複製時去掉它；伺服器檢查更新的 `updateWithinDepth` 也不算它），也不會被寫出（第 11 節 #78）：其他成員與伺服器解碼後它是 prototype，不是欄位，重新編碼時也不會帶出去。
- **補充**（#102）：值裡面的 shared type（`Y.Map` 等）不是值。`writableCopy`（指令寫入呼叫端給的值）遇到它就不寫入；`ownFields`（改寫儲存的音符）丟掉含有它的欄位；`parsePlain` 把它讀成沒有 schema 讀得懂的東西（在認得的欄位上就是讀不懂）。bytes（`Uint8Array` 等 ArrayBuffer view）是純值、不算一層，也不是「欄位物件」：`ownFields` 對它回傳沒有欄位，和數字、字串、陣列一樣。
- **補充**（host 在 2026-11-13 的裁定）：**聲部與小節的數量上限只約束指令與匯入**。兩人同時新增小節或聲部，總數可能超過上限；這樣的樂譜照常讀取，它的版本也必須能預覽、還原。所以 `scoreSchema`（版本、`migrateJson`、`jsonToDoc` 用的）不檢查數量，`importedScoreSchema`（匯入用）才檢查數量與 5 MB。指令端的拒絕在插入小節與聲部管理的票裡做（#22、#24）。
