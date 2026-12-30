# Command、Cursor、Selection

編輯模型：兩種模式、游標、選取、每一個 Command 的語意、復原。鍵位見 [`keymap.md`](keymap.md)，文件的形狀見 [`schema.md`](schema.md)；輸入規則為什麼照 MuseScore、和它差在哪裡，見 [`musescore-editing.md`](musescore-editing.md)。標「補充」的是 spec 撰寫者保守補上的細節。這份文件提到的鍵用 Windows、Linux 的寫法；macOS 的對應鍵見 [`keymap.md`](keymap.md)。

## 1. 通則

- Command 是 `score-model` 裡的純函式 `(doc, cursor 或 selection, args) → cursor`，或同一形狀、回傳更多資訊的函式（例如 `writeBeat` 回傳寫了哪裡、接下來到哪裡）。
- 每一個 Command 是一筆 Yjs 交易（origin 是 `LOCAL`）、一個復原步驟。
- Command 不碰 DOM，也不碰 renderer。
- `EditorSession`（`packages/score-editor`）把按鍵、按鈕與滑鼠都變成同一種動作（`EditorAction`，`actions.ts`），再依模式與聲部種類分派到 Command（`commands.ts` 的 `createCommands`）：按鈕做的事和它的鍵完全相同（`EditorSession.run`、`press`）。它帶著唯讀旗標：唯讀時，任何會改動文件的 Command、以及只為了改動文件的動作（進輸入模式、開文字、和弦與歌詞的框）都被拒絕（見 [`views.md`](views.md)）。
- **節奏是覆蓋，不是插入**（[ADR 0007](../adr/0007-overwrite-rhythm-with-beats-keyed-by-position.md)）：
  - 沒有寫東西的時間就是休止，畫的時候才補（[`schema.md`](schema.md) 第 6 節「補上的休止」）。所以小節永遠看起來是滿的，沒有「時值不足」。
  - 寫入一個長度，就取代那段時間原有的內容；後面的內容不移動（5.1）。
  - 寫到小節結尾就切開，用連結線接到下一小節；寫到譜尾就停，不自動加小節。
- **兩種模式**（`EditorSession.input` 的 `InputState { mode, value, dots, accidental }`）：

  | | 一般模式（`"normal"`） | 輸入模式（`"input"`） |
  |---|---|---|
  | 位置 | 選取的音或範圍就是作用的對象 | 有輸入游標，下一個音寫在那裡 |
  | 時值、附點、升降記號的鍵 | 改選取的音 | 設定下一個音的，不改文件（`Shift+Q`、`Shift+W` 除外，見 5.3） |
  | `0`（TAB 是 `;`） | 選取的東西變成休止 | 寫入一個休止，前進 |
  | 進出 | `Esc`、`N`；選取任何東西也會回到一般模式 | `N`，或直接輸入一個音（音名、鼓件、TAB 空弦上的格號） |

  - 模式、時值、附點、升降記號是每個成員自己的狀態，不存進文件，也不送出 presence。打開樂譜時是一般模式。
  - 一般模式的時值跟著游標：等於游標那個拍點的時值；空小節是四分音符（小節比四分音符短時是小節的長度）。進輸入模式時從這個時值開始，從選取的開頭開始。
  - 離開輸入模式時，游標停在剛輸入的音上。
  - **剛輸入的拍點**（`places.ts` 的 `Typed`）：五線譜與鼓在輸入後游標前進，但在游標移動之前，`Shift`＋音名（疊和弦）、`↑`／`↓`、`Alt+↑/↓`、技巧與記號、`Shift+Q`、`Shift+W`、`Delete`、`T`、`R`、`Enter`、`K`、`Shift+Enter` 仍作用在剛輸入的那個拍點上，按鈕與面板也是。`EditorSession.target` 說出這個拍點（沒有時是游標），面板照它顯示。建立一組連音之後，作用的對象是那組連音。TAB 輸入後游標不前進，剛輸入的拍點就是游標那個（`Typed.stays`）；一樣記著，因為它可能切成好幾段（5.1）。它被別人刪掉、被復原、或游標走開後就沒有了。
  - 唯讀編輯視圖只有一般模式。
- 指令改寫音符時，以儲存的原值為底，保留不認得的欄位（[`schema.md`](schema.md) 第 9 節）。**補充**（#103）：原值是它自己的欄位（`ownFields`，不算 `__proto__`），判斷與寫入都從這份複本來，所以每個成員做出相同的改寫。
- **補充**（#102）：指令不寫出巢狀超過 `MAX_VALUE_DEPTH`（64 層，[`schema.md`](schema.md) 第 13 節）的值。改寫儲存的音符時，`ownFields` 丟掉會讓音符超過上限的欄位，所以改寫順便把它修好；讀不懂的音符照舊不被技巧鍵改動（5.4）。呼叫端給的值經 `writableCopy` 複製（每一層去掉 `__proto__`），超過上限時整個 Command 不寫入，回傳值和其他「不做事」的情形相同；`insertBars` 的拍號超過上限時回傳空陣列。`addPart` 沒有「不做事」的回傳值，調弦或譜表超過上限時丟 `RangeError`、不建立聲部。小節、聲部、樂譜欄位的指令寫入 zod 驗證後的值，深度本來就在上限內。`createScore` 的標題、`setTitle`、`setArtist`（只檢查長度）與 `addPart` 的 `name`、`kind`、`capo`、`program` 是照型別直接寫入的字串或數字：純值沒有巢狀。萬一呼叫端傳了別的東西，伺服器的深度檢查（[`collab.md`](collab.md) 第 9 節）仍會擋下過深的值。

Command 分三類：

| 類別 | 作用範圍 | 例子 |
|---|---|---|
| **內容操作**（content operation） | 游標所在的譜表，或選取蓋到的譜表 | 輸入音符、技巧、時值、連音、清空、剪下、貼上、存成樂句、放置 |
| **結構操作**（structural operation） | 整份樂譜的小節，所有聲部一起 | 插入或刪除小節、改拍號、速度、調號、段落名稱、反覆、volta、弱起 |
| **設定**（補充：設計對質沒有把聲部管理歸類） | 聲部或樂譜本身 | 新增、刪除、排序聲部；改聲部名稱、調弦、capo、音色、譜號；改標題、演出者；還原版本 |

結構操作在介面上要看得出它影響所有聲部，例如選取框以虛線橫跨所有聲部。

## 2. Cursor

```ts
interface Cursor {
  partId: string;
  barId: string;
  voice: string; // "譜表:聲線"
  at: string;    // 小節裡的位置（schema.md 第 1 節），例如 "0"、"1/4"
  line: number;
}
```

- **游標可以站的位置**（`navigation.ts` 的 `placesOf`、`timedVoice.ts` 的 `placesIn`）：那條聲線每個拍點與每個補上的休止的開頭。沒有「附加位置」，因為小節沒有不足的時候。例外：
  - 弱起小節最後一個拍點的結尾也是一個位置（後面還有空間時）：那裡什麼都不畫，但可以接著輸入。
  - 沒寫過東西的第二聲線不畫休止，它的位置取同一個譜表第一聲線的位置。
  - 沒寫過東西的第一聲線只有 `"0"`（整小節休止）。
- 滑鼠放音符時（`placeNote`）的 `at` 可以在一個休止中間（[`views.md`](views.md) 第 2 節）。
- `line`：
  - fretted：弦，1 到弦數，1 是最高音的弦。
  - percussion、pitched：譜表位置，範圍 −4..12；0 是最上面那條線，8 是最下面那條，一格是半個間距（`schema.ts` 的 `lineRange`、`geometry.ts` 的 `lineOffset`）。音符本身可以畫在這個範圍之外，那時游標跟著它。
- **一般模式的游標在音上**：每次移動之後 `line` 落在那個拍點最近的音上（`navigation.ts` 的 `onNote`；一樣近時取高的），休止上不變。成員自己走到沒有音的線（TAB 的空弦、和弦裡沒有音的線）時留在那裡，別人的修改不會把它拉走。
- **別人修改或自己復原之後**，用 `settleCursor` 重新解析：落在「開頭在原本位置、或在它之前的最後一個位置」。一般模式裡再落到那個拍點最近的音上。聲部、小節或聲線不在了，`settleCursor` 回傳 null，`EditorSession` 改用 `startOfScore(doc, lines)`：第一個畫得出來（種類讀得懂）而且顯示中的聲部的第一小節開頭。隱藏的聲部見 [`views.md`](views.md) 第 6 節。
- 其他人的游標在修改之後，同樣用 `settleCursor` 重新解析。位置是絕對的，所以兩邊解析出來的結果相同。
- **補充**：`EditorSession` 記住每個聲部上次的 `line`；第一次進入某個聲部時用 `schema.ts` 的 `startLine(kind)`：fretted 是 1，其他種類是 4（中間那條線；讀不懂種類的聲部當成譜表）。換到弦數較少的聲部時夾在範圍內。

**同時輸入**：拍點以位置為鍵，所以兩個人在同一小節的不同位置輸入，兩邊的拍點都留在各自的位置，不會交錯、也不會擠開對方。同一個空位置上同時建立拍點，只留下一個（第 9 節）。測試：`packages/score-model/tests/coediting.test.ts`。

## 3. 移動

移動游標**永遠不產生 Command**，也不改動文件；選取在不帶 `Shift` 的移動後取消。

| 動作 | 規則 |
|---|---|
| `→` | 到下一個位置，最後一個之後到下一小節的第一個位置。譜尾：不動 |
| `←` | 到上一個位置，第一個之前到上一小節的最後一個位置。譜首：不動 |
| `Home` `End` | 小節的第一個、最後一個位置 |
| `Ctrl+Home` `Ctrl+End` | 自己那條聲線在全譜的第一個、最後一個位置 |
| `Ctrl+←` `Ctrl+→` | 上一個／下一個小節的第一個位置 |
| `Alt+↑` `Alt+↓` | 和弦裡上一個／下一個音；過了最後一個，到相鄰的譜表或聲部（`moveByNote`） |
| `↑` `↓` | 鼓：上／下一條線。TAB 的輸入模式：上／下一條弦。五線譜與 TAB 的一般模式：改音高或格號，不是移動（5.8） |
| `Ctrl+Alt+1` `Ctrl+Alt+2` | 到目前譜表的第 1／第 2 條聲線。一般模式裡，選取的音一起移過去（5.9） |
| 點擊譜面 | 一般模式：游標到點到的地方（`hitTest`，由 Vue 殼轉成 Cursor）。輸入模式：放一個音（[`views.md`](views.md) 第 2 節） |

- 新增小節一律要明確操作（`Insert`、`Ctrl+B`，或譜尾的「＋小節」按鈕）。
- **換譜表**（`moveByStaff`，`Alt+↑/↓` 走出和弦時，以及 `Shift+↑/↓`）：依 `staves` 的順序經過聲部的各個譜表，再到相鄰聲部；留在同一個小節，落在「開頭在目前位置或之前的最後一個位置」。聲線的編號不變，目標聲部不提供時（fretted）落在第一聲線。`line` 用 `EditorSession` 記下的那個聲部的 `line`。讀不懂種類的聲部不畫出來，跳過；成員隱藏的聲部也跳過。譜的上下兩端不動。
- 移動都先用 `settleCursor` 解析游標；游標的聲部或小節不在了就不動。
- 切換聲線（`moveToVoice`）一樣留在同一個時間；輸入模式與唯讀時只移動游標，一般模式還會搬音符（5.9）。fretted 聲部只提供第一聲線（`schema.ts` 的 `voicesOffered`）：`Ctrl+Alt+2` 不動，`EditorSession` 的 `onHint` 送出 `"oneVoice"`，殼顯示 `strings.ts` 的 `score.hints.oneVoice`；選取也不變。

## 4. Selection

選取是「一段時間 × 一串連續的譜表」，可以跨小節、跨聲部，包含那些譜表的**所有聲線**。

```ts
type Selection =
  | { kind: "beats"; anchorPartId: string; anchorVoice: string; anchorBarId: string; anchorAt: string;
      focusPartId: string; focusVoice: string; focusBarId: string; focusAt: string }
  | { kind: "bars"; anchorPartId: string; anchorVoice: string; anchorBarId: string;
      focusPartId: string; focusVoice: string; focusBarId: string };
// 兩種都可以帶 hidden?: readonly string[]
```

- `hidden`：選取的成員沒有顯示的聲部（[`views.md`](views.md) 第 6 節）。夾在兩端之間的不算在選取裡，由 `selection.ts` 的 `selectionRange` 一處濾掉，所以每個作用在選取上的 Command 與選取框都一致。`EditorSession` 寫入，沒有隱藏的聲部時沒有這個欄位；不送出 presence。

| 種類 | 範圍 | 怎麼來 |
|---|---|---|
| **Beat range（拍點範圍）** | 從一端的位置到另一端那個拍點的結尾 | `Shift+←/→`（一次一個位置，越過小節線）、`Shift+Home/End`（到小節的頭尾）、`Ctrl+Shift+Home/End`（到譜的頭尾）、`Shift`＋點擊 |
| **Bar range（小節範圍）** | 整個小節 | 點空小節、`Ctrl+Shift+←/→`（一次一個小節）、`Ctrl+A`（`selectAll`：每個顯示中的聲部的每個小節，游標不動） |

- 選取有起點（anchor）與終點（focus），終點跟著游標。沒有選取時從游標開始。
- **換譜表**：`Shift+↑/↓` 把終點移到相鄰的譜表，時間範圍不變：游標在那個譜表可能落到比較早開始的拍點上，選取仍從原本的時間算（`selection.ts` 的 `endsOf`）。所以選兩個譜表的同一小節後，再 `Shift+→`，兩個譜表一起延伸。
- 一旦依小節延伸過，就一直是小節範圍：`Shift+←/→` 照樣移動游標，終點是游標的小節。拍點範圍跨過小節線不會變成小節範圍。
- 選取範圍有多少由 `selectionRange` 給出（文件或讀出的 `ScoreJSON` 都可以問）；`beatsIn` 給出範圍裡存著的拍點。
- 選取只在一般模式：任何選取（包括從輸入模式按 `Shift+方向鍵`）都離開輸入模式。
- 結束選取：不帶 `Shift` 的移動、`Esc`、點擊、`N`、復原與重做、插入與刪除小節、放置樂句、聲部與樂譜的設定，以及歌詞模式。作用在選取上的 Command 之後選取保留；`R` 與貼上之後，選取的是新寫入的內容（貼上整個聲部的小節除外，那是放置，選取結束）。被唯讀拒絕的 Command 沒有執行，選取不變。
- 兩端的聲部、小節或聲線不在了（別人刪除、自己復原），選取結束（`settleSelection`）；只是拍點變了時，端點落到涵蓋那個時間的位置。
- 唯讀編輯視圖也可以選取（[`views.md`](views.md) 第 4 節）。
- 選取框：每一行譜（system）一個框，從那一行第一個選取的位置到最後一個，蓋住選取的譜表，上下延伸到外側的線上游標所及之處。位置由 `ScoreRenderer.boundsOfSelection` 給出（`geometry.ts` 的 `selectionRects`），殼照 [`views.md`](views.md) 第 9 節避開保留區域。
- 測試：`packages/score-model/tests/selection.test.ts`、`packages/score-editor/tests/selection.test.ts`。

### 4.1 選取一個記號

一般模式裡還可以選取**一個記號**（`EditorSession.mark`、`selectMark`）：點它畫出來的樣子（[`views.md`](views.md) 2.1），或用 `[`、`]` 一個一個走過去。有哪些記號、每個包含哪些拍點見 5.10。

- 記號以樂譜的 id 指：聲部、小節、聲線、位置、種類，每個音各有一個的（連結線、滑音、推弦）再加音的鍵。跨好幾個拍點的，是它的第一個拍點。
- 選取記號時，游標在它的第一個拍點上（記號屬於某個音時在那條線上；和弦裡只有幾個音帶著它時，在其中離原本的線最近的那個音上）。拍點與小節的選取結束；兩者不會同時存在。
- **結束**：移動、`Esc`、點別的地方（包括譜紙上沒有小節的標題、左右邊與聲部名稱）、選取、進輸入模式，以及不作用在它上面的 Command。它不在了也結束，不論是誰拿掉的；別人把它那一段重新分了小節（6.1）、或復原了那次時也結束，因為同一個位置上可能是另一個同種的記號；別人把線條加長到前面的拍點時，游標跟到新的開頭。
- 不送出 presence：其他成員只看到游標在那個拍點上。唯讀編輯視圖也可以選取，任何修改照樣被拒絕。
- **`Delete`、`Backspace`** 只拿掉那個記號，音留著，是一個 Command、一個復原步驟。復原後記號又被選取。連結線與 fermata 被選取時，`T` 與 fermata 按鈕也只拿掉它。
- **換成別的值**：鍵、記號面板、屬性面板設定同一類的東西時，作用在記號的所有拍點或音上，不是只有游標那一個，而且記號仍被選取：力度換成另一個，漸強換成漸弱，accent 換成 marcato，slap 換成 pop。
- **補充**（和弦與歌詞）：選著和弦記號時，`K` 開它的框，升降半音與指法圖的按鈕只作用在它上面；選著某一段歌詞時，`Shift+Enter` 從那一段開始。
- 其他記號的動作照舊作用在游標的音或拍點上。改音、寫音的**鍵**（時值、音名、格號、升降、換弦、`R`…）在選著記號時沒有作用，因為畫面上選的不是音；按鈕寫明了要做什麼，照常作用在游標的音上。
- 選著記號時沒有東西可以複製或剪下。
- `[`、`]` 的順序：游標的音，然後是這個拍點開始的記號（譜號、小節上的、拍點的、音符的），再到下一個拍點的音。沒有畫出來的不停。
- 測試：`packages/score-editor/tests/marks.test.ts`。

## 5. 內容操作

### 5.1 輸入音符

| 聲部 | 鍵 | 語意 |
|---|---|---|
| pitched | `A`–`G` | 那個音名，取離前一個音最近的八度，套用升降，寫在游標的位置，前進 |
| pitched | `Shift+A`–`Shift+G` | 加進剛輸入的拍點，或游標的拍點，永遠在最高音上面；拍點長度不變，游標移到新音 |
| pitched | `Alt+2`–`Alt+9` | 在拍點最高音上方加二度到九度，依調號（`addInterval`）；有選取時每個拍點各加一個。休止上不動 |
| fretted | `0`–`9` | 游標那條弦的格號，**不前進**，好換弦疊和弦 |
| percussion | `A`–`H` | 寫入那個鼓件，前進；`line` 到它的譜表位置，聲線是鼓件自己的（[`schema.md`](schema.md) 7.1） |
| percussion | `Shift+A`–`Shift+H` | 在剛輸入的拍點或游標的拍點加上那個鼓件，不論它自己的聲線；已經有就不變 |

- 在一般模式按音名、鼓件或（TAB 空弦上的）格號，會進入輸入模式：寫入的長度是游標那個拍點的長度。休止上的 `Shift`＋音名等於不帶 `Shift`。
- **覆蓋**（`overwrite.ts` 的 `writeBeat`）：在位置 t 寫入長度 L，取代 `[t, t+L)`：
  1. 從 t 之前開始、延伸進來的拍點縮短到 t；一個音值寫不下的長度切成幾個，以連結線接起來。
  2. 從 `[t, t+L)` 裡開始、結尾在 t+L 之後的拍點，剩下的時間保留原本的音（不接連結線）；若那只是沒有記號的休止就不存。
  3. 正好在 t 的拍點換掉音符與長度，它的記號（力度、文字、和弦、歌詞、延長記號等）留著，裝飾音除外。漸強漸弱與圓滑線帶到寫入的每一段。
  4. 蓋到一組連音的中間，整組拿掉；在連音裡輸入時，寫入的長度不超出那組連音（組內的時值照它的比例）。
  5. 超出小節就切開，用連結線接到下一小節；到譜尾就停，不加小節。鼓也是。
  6. 因此接不上的連結線，由同一個 Command 拿掉（`ties.ts` 的 `looseningTies`）。弱起小節的結尾是它內容的結尾，連到下一小節的音也算。
- **跨小節的音是一個音**：第 5 點切成幾段的音，輸入模式裡的 `R`、`T`、`Shift+Q`、`Shift+W`、`Delete` 與複製都當成一個（`beatsWritten`）：從最後一段的結尾接著寫，長度是各段的總和，刪除時整個拿掉。
  - 只有剛輸入的那個音（第 1 節的 `Typed`，TAB 也是）才這樣算：寫到哪裡由這次輸入記住，不從目前選的時值推測，所以輸入後換一個時值不影響。之後用 `T` 接上的是另一個音，不算在內；游標移開再回來，作用的只有游標那個拍點。
  - 起點在小節結尾之後、或不在任何音值能到的格子上時，不寫入（回傳 null）。
- **輸入後**：五線譜與鼓前進到下一個位置；寫到譜尾時游標停在最後一個音上，再輸入則不寫入並提示 `endOfScore`。`0`（TAB 是 `;`）寫入一個休止，三種聲部都前進。升降記號只作用在下一個音，用過就清掉。
- **鼓件的聲線**：和 MuseScore 一樣，腳踩的 kick 與 hi-hat pedal 寫在第二聲線，其他寫在第一聲線（`DRUM_PIECES` 的 `voice`），按鍵、鼓墊與滑鼠都是。所以在寫好的 hi-hat 底下補大鼓，不會蓋掉它。那個時間任一條聲線有連音時留在游標的聲線，因為連音的拍點不是另一條聲線的位置（`inTuplet`：連音蓋過那個時間就算，不必有拍點從那裡開始）。
- **TAB 的格號**：
  - 一般模式、游標（或選取）的弦上有音：改那個音的格號，不前進、不進輸入模式。和它以連結線相連的音一起改（`setFret`）。
  - 屬性面板的格號（動作 `fret`）只改已經有的音，選取的或作用中的那一個；只選到一個沒有格號的 dead note 時，給它格號；不輸入、不覆蓋，輸入模式也是，也不算「上次輸入的格號」。
  - 其他情況是輸入：拍點存著而且長度等於選的時值，就加進和弦；長度不同就照上面的規則覆蓋。
  - **兩位數格號**：`TWO_DIGIT_WINDOW`（600 ms）內在同一個位置、同一條弦輸入的兩個數字合成一個格號、一個復原步驟；合起來超過 36（`MAX_FRET`）時，第二個數字當成新的一次輸入。其他任何動作（包括點譜面、面板）都結束等待；別人的修改不影響。
- **pitched 的音高**（`pitch.ts` 的 `enteredPitch`）：先決定音名落在哪條線，再套用升降。
  - 八度：離「前一個音」最近的那個（7 個音名不會等距，所以沒有平手）。前一個音是同一條聲線裡、游標之前最近的有音拍點的**最低**音，中間隔著休止、小節線或這條聲線沒有東西的小節也算（`notesBefore`）；前面沒有音時，從游標的線算。`Shift`＋音名是最高音上面的第一個。
  - 升降：給了記號用記號；否則和樂譜的讀法相同，同一小節裡、同一條線上前面的臨時記號繼續有效（兩條聲線都算；連結線接過來的音不算，因為它不顯示記號）；都沒有時依該小節生效的調號，`mode` 不影響。
  - `spell` 一律寫入（[`schema.md`](schema.md) 8.1）。調號從文件讀，讀不懂當成沒寫；`staves` 讀不懂時是預設的高音譜表。
  - 「clef 加譜表位置」：最上面那條線在 `treble` 是 F5、`bass` 是 A3、`treble-8vb` 是 F4，往下每一格一個音級。
  - 一個拍點不能有兩個同音高的音：C♯ 之後在同一拍點加 D♭，後輸入的取代前一個，保留原值的其他欄位、換成新的 `spell`。
  - 音高超出 0–127 時不輸入（防呆，從 −4..12 的位置輸入到不了那裡）。
- **滑鼠放音符**（`EditorSession.placeNote(cursor, { replace? })`，只在輸入模式）：TAB 放上次輸入的格號（還沒有時是 0），鼓放畫在那條線上的鼓件，五線譜放那條線的音、升降同上。拍點長度等於選的時值時加進和弦，不同時照上面的規則覆蓋；`Shift`＋點（`replace`）一律覆蓋，和 MuseScore 相同，用來換掉打錯的音。之後和鍵盤輸入相同：五線譜與鼓前進。
  - 一條線有好幾個鼓件時，放最近用**鍵或按鈕**輸入的那個，沒有時是那條線的第一個；滑鼠放的不算，因為那是線決定的，不是成員選的。
  - 會放哪個格號或鼓件由 `EditorSession.noteOn(cursor)` 說，預覽音符就照它畫（[`views.md`](views.md) 2.1），殼不自己記。
- **`R` 重複**（`repeatAt`）：沒有選取時，把剛輸入的（或游標的）音再寫一次、接在它後面，不帶記號與連結線；長度在輸入模式是選的時值，在一般模式和原本的相同，停在連音的結尾；游標在休止上時，重複它之前的最後一個音。有選取時，把整段接在它的結尾之後再寫一次，新寫入的成為選取。到譜尾沒有空間時提示 `endOfScore`。
- **`T` 連結線**：輸入模式裡，在下一個位置以選的時值寫入同樣的音並接上（`writeTied`）；前一個音要剛好在那裡結束，隔著空白（第二聲線、弱起小節）時不寫。一般模式見 5.4。

### 5.2 插入與刪除

沒有「插入拍點」：覆蓋式輸入不會把後面的內容往後推。要空出時間就插入小節（第 6 節），或複製後貼到後面。

**`Delete`、`Backspace`**（`deleting.ts` 的 `deleteAt`、`deleteSelection`）：

- 沒有選取：刪掉游標那條線上的音：fretted 是那條弦；pitched 是畫在那條線上的所有音（`noteKeysAt`）；percussion 是畫在那條線上的**所有**鼓件，因為好幾個鼓件畫在同一條線上（`spike-report.md:287-301`），只刪一個會有歧義；表裡沒有的 id 沒有線，不刪。
  - 最後一個音刪掉後，留下同樣長度的休止，拍點的記號留著，裝飾音與圓滑線除外。
  - 游標在存著的休止上：把它從文件拿掉（那段時間變回補上的休止）；連音裡的休止留著，因為一組連音記在它的拍點上，拍點都沒有了就沒有連音。
  - 拍點有音、但游標那條線上沒有音：不動。補上的休止上：不動。
- 有選取：選到整個小節的，清成整小節休止；其餘的拍點變成同樣長度的休止，整組選到的連音變成一個休止。範圍裡存著的已經都是休止時，再按一次把它們拿掉（連音裡的除外）。
- 輸入模式裡，刪掉剛輸入的拍點，游標回到它那裡，可以重打。

### 5.3 時值

| 動作 | 鍵 | 語意 |
|---|---|---|
| 選一個時值 | `1`–`7`（TAB：`Shift+1`–`7` 或數字鍵盤） | 64 分到全音符；去掉附點 |
| 時值減半、加倍 | `Q`、`W` | 到 64 分或全音符就不動（`durationStep`） |
| 依附點逐級 | `Shift+Q`、`Shift+W` | 加上或去掉附點，再到相鄰的時值（`dottedStep`）；輸入模式裡改剛輸入的拍點 |
| 附點 | `.` | 一個附點，已經有時去掉；工具列另有雙附點（`dotToggle`） |
| 連音 | `Ctrl+2`–`Ctrl+9` | 把時間分成幾份（`makeTupletAt`） |

- 輸入模式：設定下一個音的時值（`InputState`），不改文件。
  - 例外：`Shift+Q`、`Shift+W` 和 MuseScore 一樣，改剛輸入的（或游標上存著的）那個拍點（`changeLengthTyped`），下一個音的時值跟著變，從改過的拍點後面接著輸入。切成幾段的音，總長不是單一時值時，`Shift+W` 改成比總長長的下一個時值，`Shift+Q` 改成比總長短的上一個。被譜尾截掉的音已經不能更長：`Shift+W` 不改那個音，只改下一個音的時值。那裡什麼都沒寫時，只改下一個音的時值。
- 一般模式：改選取的拍點，沒有選取時是游標的拍點（`changeLengthAt`）。改短，空出來的時間變成休止；改長，照 5.1 覆蓋後面，被蓋掉的拍點不再改。空小節從四分音符開始算。
- **有選取時，選一個時值與附點**（`changeLengths`）：每個拍點各自在原地改成那個長度；`.` 依範圍裡全部的拍點決定加或去掉，再逐一套用。讀取時略過的拍點不算、也不改。沒寫的休止只有在範圍裡沒有任何存著的拍點時才改。
- **有選取時，`Q`、`W`、`Shift+Q`、`Shift+W`**（`scaleLengths`）：和 MuseScore 一樣，整段一起縮放，不是每個拍點在原地改，所以選取的音不會互相蓋掉。
  - 從選取的開頭起，一個接一個寫下縮放後的拍點，每條聲線一致；連音整組縮放，記號、連到選取外的連結線與圓滑線留著。
  - 倍數是第一個會變的拍點走一級的倍數。拍點的附點數不同（`Shift+Q`、`Shift+W`），或任一個拍點、任一組連音的起點或終點會短於 64 分、停在兩個 64 分之間時，整個不動。例如裝著兩個附點八分音符的三連音，`Shift+Q` 與 `Shift+W` 都不動它。
  - 縮短後空出來的時間是休止。加長時照貼上的規則（5.6）覆蓋後面、跨小節切開、到譜尾截掉並提示 `cutAtEnd`、連音會跨小節時不做；一個時值寫不下的用連結線接起來。選取結尾沒寫東西的時間不跟著加長，不蓋掉後面的音樂（和 MuseScore 不同）。
  - 之後選取的是縮放後的那一段，所以 `Q` 再 `W` 回到原樣。範圍裡沒有寫下任何拍點時，照上一條改那個休止。
- 時值照 MuseScore 只到 64 分音符，附點不讓拍點停在兩個 64 分之間（`positions.ts` 的 `onGrid`）。
- **連音**：先選整組的時值，再分成 n 份。
  - n 份占幾份的時間由 `positions.ts` 的 `tupletOver` 推算：四分音符分三個是 3:2、附點四分音符分兩個是 2:3。等於沒有連音（四分音符分四個）、比 64 分音符還短、或 `normal` 超過 12 時不做，提示 `notATuplet`。
  - 組內先寫成休止，原本在那裡的音留在第一個。輸入模式在輸入的位置建立；一般模式每個選取的拍點（沒寫的休止也算）各自分。
  - 游標在一組連音裡時提示 `insideTuplet`（不做巢狀連音）；要分的時間超出小節時提示 `pastBar`。
  - 移除連音只有工具列的按鈕（`removeTuplet`）：第一個音延長成整組的時間。不成一組的連音（[`schema.md`](schema.md) 第 11 節）也可以移除：只用別的拍點沒有占走的時間；那段時間的起訖不是一般的音到得了的位置時不動。
  - 哪些拍點是一組記在每個拍點上（`tuplet` 的 `start`、`end`，[`schema.md`](schema.md) 第 6 節）。移除、覆蓋、複製與縮放都以那一組為單位，緊接在旁邊、比例相同的另一組不受影響；整段縮放與移到別的位置時，組的時間跟著算。
  - 測試：`packages/score-model/tests/tuplets.test.ts`、`unfinishedTuplets.test.ts`；`adjacentTuplets.test.ts` 把每一種比例能寫的節奏兩兩相鄰，逐對確認移除、覆蓋與複製只動到其中一組。

### 5.4 技巧與拍點記號

鍵見 [`keymap.md`](keymap.md)；沒有鍵的從工具列、記號面板或屬性面板。每一次切換是一個 Command。

- **音符層級**（tie、legato、slideOut、slideIn、bend、vibrato、palmMute、letRing、dead、ghost、harmonic、tap，以及 staccato、tenuto、accent、marcato）作用在游標那條線上的音符，或剛輸入的拍點上的音；不適用於該聲部種類的，不動。
- **拍點層級**（stroke、slap、pop、dynamic、fermata、hairpin、slur、grace）作用在拍點。補上的休止也可以帶記號：設上時先把那個休止存進文件。
- 開關型的欄位：有就移除，沒有就設成 `true`。多值的欄位依序切換，最後回到「沒有」：
  - `slideOut`：`legato` → `shift` → `outUp` → `outDown` → 沒有。
  - `slideIn`：`inBelow` → `inAbove` → 沒有。
  - `bend.type`：`bend` → `bendRelease` → `preBend` → `preBendRelease` → 沒有；從沒有切到 `bend` 時 `semitones` 是 2（補充）。切換型時保留原本的 `semitones`。
  - `harmonic`：`natural` → `pinch` → `artificial` → 沒有。
  - `stroke`：`down` → `up` → 沒有。
  - slap／pop：slap → pop → 沒有（兩者互斥；切到 pop 時同一筆交易移除 slap）。
  - `dynamic`（`Ctrl+D`）：沒有 → `pp` → `p` → `mp` → `mf` → `f` → `ff` → 沒有。
  - 面板可以直接設成其中一個值或清除（`marks.ts` 的 `noteSetter`、`strokeSetter`、`slapPopSetter`，力度是 `setDynamic`）。
- **bend 的半音數**（補充）：1–4，沒有鍵，在屬性面板選（`setBend`）；超出範圍的不寫。
- **staccato、tenuto、accent、marcato**（`articulationToggle`）：後三個互斥，設上一個就拿掉另外兩個；移除時三個一起拿掉（兩人同時各設一個時，文件裡可能同時有，讀取時只看得到一個，見 [`schema.md`](schema.md) 第 8 節）。
- **dead note**（`Shift+X`）：在有音的弦上切換 `dead`，保留格號。**補充**：在沒有音的弦上，和輸入格號一樣寫入一個沒有格號的 dead note `{ dead: true }`（輸入模式照選的時值；一般模式照那裡的長度，模式不變）。在沒有格號的 dead note 上關掉 `dead`，移除這個音，因為 fretted 音符要有 `fret` 或 `dead`。
- **tie**（一般模式的 `T`；輸入模式見 5.1）：
  - 和 MuseScore 一樣，從選取的每一個音（沒有選取時是游標那條線上的音）連到**緊接在後**的同一個音：pitched 看音高，percussion 看鼓件，fretted 看同一條弦、同一個格號（`tieNotes`）。文件裡 `tie` 記在後面那個音上。
  - 不改任何音的音高、格號與長度，也不建立音。後面是別的音、休止（補上的也算）或沒有音時，那個音不動。
  - 後面有同一個音的都已經連著時，移除這些連結線。一個也沒有時，移除選取的音自己帶著的 `tie`：連結線的最後一個音，或懸空的連結線。
  - `isTied` 說 `T` 現在是不是移除，按鈕照它顯示按下。
  - 輸入模式的 `T`（`writeTied`）寫進另一個小節時，音帶 `spell`：前一個音自己的 `spell`，兩個小節的調號會畫成不同拼法時改寫成它在自己小節被畫出的拼法（`pitch.ts` 的 `spellCarriedTo`，#182），所以畫在同一條線上。
- **fermata**（`fermataToggle`）：開關。
- **漸強、漸弱**（`hairpinToggle`）：範圍裡每個拍點與休止（沒寫的也算，寫下去）都設成這一種，全部已經是時移除。
- **圓滑線**（`slurToggle`）：從每條聲線選到的第一個音連到最後一個音，中間的休止也帶著；沒有選取時連到下一個音。已經連著時拿掉，從最後一個音往選取外連出去的那一段留著。連不起來（沒有兩個音）時，只拿掉原有的。
- **裝飾音**（`graceToggle`）：在每個有音的拍點前放一個裝飾和弦：新的是那個拍點的最高音（只有音高或格號），之後由成員改；已經有另一種時換種類、音不變；全部都有時移除。
- **有選取時**（補充）：音符層級的切換作用在範圍內**每一個**音符；拍點層級作用在每一個拍點。一次決定、逐一套用：全部都已經有該值時移除，否則全部設上；循環型的全部走到「看到的第一個值」的下一個。是一個 Command，只寫入有改變的。
  - 選取蓋到好幾種聲部時，沒有那個欄位的種類整個跳過（`NoteToggle.field`、`BeatChange.field`）。
  - 讀取時略過的拍點與音符不算進「看到的」，也不改；聲部沒有的譜表、或存成別的形狀的聲線也是（`schema.ts` 的 `readableVoicesOf`）。選取時不建立音符：`Shift+X` 只切換已經有的音。
  - **力度例外**（`BeatChange.fromStart`）：和 MuseScore 一樣只放在選取的開頭，不是每個拍點都放，因為力度會延續到下一個力度（[`schema.md`](schema.md) 第 8 節）。放在每條聲線選到的第一個音上；選取裡沒有音時是第一個休止。設定、`Ctrl+D` 的循環、清除與按鈕的按下狀態都只看這些拍點，範圍中間原有的力度不動。
  - 沒寫的休止只有 hairpin、slur 算進去（`overRests`），其他記號只在範圍裡沒有任何存著的拍點時才作用在它們上面。
- 寫法（`packages/score-model`）：
  - 音符層級的技巧是一個 `NoteToggle<D>`（`notes.ts`）：`decide(seen)` 從看得到的音一次決定目標狀態；`turn(stored, decided)` 把每個音符轉成那個狀態，`stored` 是儲存的原值自己的欄位（#103），回傳 `null` 表示移除，回傳 `stored` 本身表示不變。由 `toggleKeysAt`（游標）與 `toggleOnSelection`（選取）套用，鍵由 `noteKeysAt` 給出。tie 是兩個音之間的事，不是 `NoteToggle`。開關型的是 `ON_OFF_TECHNIQUES` 加 `techniqueToggle`。
  - 拍點層級的是一個 `BeatChange<D>`（`beatMarkings.ts`）：同樣的 `decide`、`turn`，由 `changeBeatAt`、`changeBeatsOnSelection` 套用。寫入不適用於該聲部種類的欄位時不寫（`schema.ts` 的 `beatFieldFits`）。
  - 改變一個音的格號或音高時，和它以連結線相連的音一起改，選取外面、前面的也是（它們是一個聲音）；拿掉音時，接不上的連結線一起拿掉（`ties.ts` 的 `looseningTies`）。
  - 連奏（`Shift+H`、`slideOut`）不檢查有沒有「下一個音」：沒有時照樣寫入，之後被標成 `danglingLink`（[`flags.md`](flags.md)）。`harmonic` 可以設在任何格號上（聲音見 [`schema.md`](schema.md) 第 8 節）。
- 測試：`packages/score-model/tests/` 的 `techniques`、`articulations`、`beatMarkings`、`linesAndGraces`、`staff`；`packages/score-editor/tests/` 的 `techniques`、`beatMarkings`。

### 5.5 文字、和弦與歌詞

- `setText`：在拍點開內嵌輸入框，`Enter` 存入；空字串表示移除。一次存入是一個 Command。
  - **補充**（#30）：`setText(doc, cursor, text)` 超過 64 字元（`MAX_BEAT_TEXT`）時回傳 false、不寫入；和原本相同時不寫入。不修剪空白，照原樣存。補上的休止也可以帶文字：存入時先把那個休止存進文件。
  - **補充**（#30）：開框與存入分在兩邊。`EditorSession` 以 `onEditText` 送出 `{ cursor, text }`（`textAt`：現有的文字，沒有時是空字串），輸入模式裡是剛輸入的拍點；沒寫過東西的第二聲線不送。唯讀時被拒絕。殼開框，`Enter` 時呼叫 `EditorSession.setText(cursor, text)`，存在開框時的那個拍點上。開框與存入都不改變游標與選取；`Esc` 或焦點離開輸入框時不存。
  - **補充**（和弦與歌詞）：框開著時那個拍點被別人拿掉，`EditorSession.setText` 回傳 false，殼提示 `strings.score.textGone`。文字沒改過時殼不存，也不提示。
  - **補充**（和弦與歌詞）：和弦有自己的欄位與指令（下一條）。已經寫成拍點文字的和弦名稱仍是文字，不自動轉換。
- **補充**（和弦與歌詞）：**和弦記號**（[`schema.md`](schema.md) 6.1），pitched 與 fretted 都有，percussion 沒有。寫法在 `beatMarkings.ts`、`chordNames.ts`、`chordShapes.ts`。
  - `setChord(doc, cursor, chord | null)`：整個換掉拍點上的和弦記號，`null` 移除。名稱是空的或超過 32 字元（`MAX_CHORD_NAME`）、指法圖不合 schema、在 percussion 上、或那裡沒有畫任何東西時，回傳 false、不寫入；和原本相同時不寫入。補上的休止也可以帶，先存進文件。`chordAt` 讀出來：沒有和弦是 `undefined`，沒有畫任何東西是 `null`。
  - 成員打的名稱由 `renamedChord(chord, typed, tuning)` 變成和弦記號：空的是移除；名稱不變時指法圖留著（經 `normalChordName` 後相同就算，例如檔案帶來的 `B♭`）；換了名稱而原本顯示著指法圖時，換成新名稱最常用的那一個，找不到就沒有圖。
  - `moveChords(1 | -1)`：升、降半音，是一個 `BeatChange`（5.4），作用在選取的每個和弦、游標的拍點或選取的記號。根音與低音移動，中間的寫法不變；看不懂的名稱不動。
    - 拼法照那個小節生效的調號（`transposedChordName`）：白鍵寫本位；黑鍵在升記號的調寫升、降記號的調寫降，C 大調升的時候寫升、降的時候寫降。例外是 D♯、A♯ 寫成 E♭、B♭，除非調號裡有它們。低音照它和根音的音程寫（`B/D#`）。
    - 指法圖沒有空弦時整個平移一格（第 1 格往下成為空弦）；有空弦或到了盡頭時，換成新名稱最常用的那一個，找不到就拿掉。指法圖不會和名稱不同。
  - `toggleDiagrams()`：顯示、移除指法圖，也是 `BeatChange`。看到的和弦都有圖時全部拿掉，否則替沒有的加上最常用的那一個。名稱找不到指法的不算、也不改；弦數不合、沒有顯示的圖當成沒有。
  - `EditorSession` 這一邊：`K` 開輸入框（[`keymap.md`](keymap.md) 6.3；`onEditChord`、`pressChord`），屬性面板與對話框用 `nameChord`、`setChord`、`chordAt`；存入都是一個 Command，不改變游標與選取。動作 `moveChords`（`by` 是 1 或 -1）與 `chordDiagrams` 作用在選取、游標的拍點（輸入模式是剛輸入的）或選取的和弦記號；那裡沒有和弦時不做事，`run` 回傳 false。都沒有鍵。
  - 測試：`packages/score-model/tests/` 的 `chordNames`、`chordShapes`、`chordsAndLyrics`；`packages/score-editor/tests/chords.test.ts`。
- `setLyric`：歌詞模式，見 [`keymap.md`](keymap.md) 6.2。每存一個音節是一個 Command。空字串表示延長；音節結尾的 `-` 表示字還沒結束。**補充**（和弦與歌詞）：pitched 與 fretted 都有，四段，`setLyric`、`lyricAt` 的最後一個參數是哪一段（`LyricField`，不寫是第 1 段）。
  - **補充**（#50）：`setLyric(doc, cursor, lyric)`：字串照原樣存（空字串是延長），`null` 移除歌詞；超過 32 字元（`MAX_LYRIC`）或在 percussion 上時回傳 false、不寫入；和原本相同時不寫入（空字串和沒有不算相同）。歌詞模式的移動是 `sungBeatFrom(doc, cursor, "here" | "next")`：同一聲線、可以跨小節的下一個非休止拍點，沒有時是 null。
  - **補充**（和弦與歌詞）：**整段歌詞**一次放上去是一個 Command。
    - `splitLyrics(text)`（`lyrics.ts`）把文字切成音節：空白（全形空白、換行也是）結束一個字；字裡或字尾的 `-` 結束一個音節並留在它後面；中文字、假名（小字與長音和前一個一起，`っ` 除外）、韓文字各是一個音節；夾在中間的英文照字切。標點跟著前一個音節，開頭的括號與引號跟著後一個；`～`、`♪`、`|` 這類不唱的符號也當標點。單獨的 `&` 唱作 and，是一個字，不是標點。`_` 後面的標點跟著它延長的音節。`_` 是延長，單獨的 `-` 不算。超過 32 字元的音節切成幾個，不切開一個看得到的字。
    - `lyricsFromFile(text)` 去掉檔案裡不唱的部分：BOM、LRC 的時間（`[01:23.45]`、`<01:23.45>`）與說明行（`[ar:…]`，以及中文播放器的 `[hash:…]`、`[total:…]` 等）。
    - `spreadLyrics(doc, cursor 或 selection, syllables, field)`：從游標的拍點起，在同一條聲線裡一個音一個音節往後放，可以跨小節；有選取時只放在選取裡，聲線是選取開始的那一條（全選時見下面的 `lyricsPlace`）。休止、以及所有的音都從前面連結過來的拍點跳過。原本那一段的歌詞被取代，最後一個音節之後的不動。回傳放了幾個（`written`）、剩幾個（`left`）、最後放的位置（`last`）與下一個可以放的位置（`next`），沒有時是 null。任一個音節超過 32 字元時整個不寫入。
    - `countSung(doc, from)` 是從那裡起有幾個拍點可以放，走法相同；`firstSung(doc, from)` 是其中第一個，沒有時是 null。歌詞模式的 `sungBeatFrom` 只跳過休止，仍然停在連結過來的拍點上，因為成員可能要在那裡寫字。歌詞框開在這樣的拍點上時，打的或貼上的第一個音節就放在那裡，其餘放在後面有音開始的拍點（`countSung`、`spreadLyrics` 的最後一個參數 `onTied`）；整段歌詞的對話框仍然跳過它。
    - 歌詞框裡一次打進好幾個字（輸入法常常一次送出一整個詞）時，`sungApart(typed)` 判斷要不要分開：有一個字一個音的字（中文字、假名、韓文字）、又不只一個音節時分開，其他的照打的樣子是一個音節。那個拍點原本就有好幾個這樣的字時（檔案帶來的，或音不夠時堆在那裡的）不分開：成員是在改它，後面的音的歌詞不該被取代。
    - `EditorSession` 這一邊：歌詞框裡的貼上是 `pasteLyrics(request, text)`，不只一個音節才放（[`keymap.md`](keymap.md) 6.2），游標跟著框走，選取結束；拍點已經被別人拿掉時，它和 `pressLyric` 都回傳 `"gone"`。整段歌詞的對話框先用 `lyricsPlace()` 問放在哪裡：有選取時是選取，否則從 `target` 起；`from` 是那個地方，`notes` 是有幾個音，`start` 是第一個音的位置（聲部、聲線與小節；沒有音時是 null），對話框的說明寫出它；鼓與沒有游標時整個是 null。全選（`Ctrl+A`）時選取從第一個聲部開始，不是成員選的，所以放在游標的那條聲線；游標在鼓上時才照選取。再用 `spreadLyrics(from, text, field)` 放上去，游標與選取不變，回傳 `{ written, left }`，唯讀時是 null；`written` 是 0 時（那些音已經被別人拿掉）對話框留著說明，見 [`views.md`](views.md) 3.2。
    - 測試：`packages/score-model/tests/` 的 `lyrics`、`chordsAndLyrics`；`packages/score-editor/tests/lyrics.test.ts`。
- 屬性面板可以直接改選到的那一個拍點的文字、和弦與歌詞（`EditorSession.setText`、`nameChord`、`setLyric`），規則相同；寫在選到的那個拍點，不論游標在哪裡（例如弱起小節的結尾、沒有東西的第二聲線），選取不變。
- 段落名稱（`section`）從屬性面板的小節欄位編輯，是結構操作（第 6 節）。

### 5.6 清空、複製、剪下、貼上

| | 沒有選取 | 有選取 |
|---|---|---|
| `Delete` | 見 5.2 | 見 5.2 |
| 複製 | 游標的音（輸入模式裡是剛輸入的） | 選取的內容成為片段：一個聲部的所有譜表、整個小節時是**小節段**（bars），其他都是**時間段**（range，見 [`phrases.md`](phrases.md) 1.2） |
| 剪下 | 同上，加上 `Delete` | 複製加上 `Delete`，一個復原步驟 |
| 貼上 | 依剪貼簿的片段種類，貼在游標 | 貼在選取的開頭（最上面的譜表） |

- Viewer 只能複製，不能剪下或貼上。
- **沒有選取時的複製**（`fragmentOfNote`）：游標那條線上的音（輸入模式裡是剛輸入的拍點上、游標現在那條線的音，和 `Delete` 拿掉的是同一個），長度是它的拍點，帶音符的技巧，不帶拍點的記號，成為標著 `single` 的時間段。貼上時寫在游標自己的聲線。游標那條線上沒有音時（休止、空弦），沒有東西可以複製，剪貼簿不變。
- **貼在選取的開頭**（`pasteStart`）：和複製時取的起點相同，所以剪下後立刻貼上會放回原處。
  - 起點是選取的時間，寫在最上面的譜表；那個譜表在那時正響著一個更早開始的音時，照覆蓋的規則切短它，不往前移。
  - 起點在一組連音中間時，從整組連音的開頭貼，因為複製也是取整組。沒有選取、游標在連音中間時仍然拒絕（`insideTuplet`）。
- **貼上小節段**：語意和放置（5.7）相同，是取代；目標是上面說的聲部與小節，套用 5.7 的所有規則。
- **貼上時間段**（`ranges.ts` 的 `pasteRange`）：從那個位置起，把片段的每個譜表依序寫到目標譜表與它下面的譜表，像輸入一樣覆蓋那段時間：
  - 跨小節線時切開並接上連結線；到譜尾截掉，提示 `cutAtEnd`，不加小節。片段沒有帶的第二聲線不碰。
  - 每個譜表的種類要相同；fretted 片段用到的弦不能超過目標的弦數；調弦不同時照抄格號並提示 `tuningDiffers`。
  - 貼上之後，選取的是新寫入的內容；輸入模式裡，游標到它的結尾繼續輸入。
  - 拒絕（文件、游標與選取不變）：`gone`（位置不在了）、`notEnoughStaves`、`invalid`、`otherKind`、`tooManyStrings`、`insideTuplet`（從一組連音的中間開始）、`tupletCrossesBar`（片段裡的連音會跨過小節線）。
- 剪貼簿的格式與實作見 [`phrases.md`](phrases.md) 第 2 節。
- 唯讀（Viewer）：`copy` 照常；`cut`、`paste` 被拒絕，和其他會改動文件的鍵一樣只提示一次「檢視者無法修改」（`onRefused`），不寫入剪貼簿，文件不動。
- 提示：拒絕的原因與 hints 依 `strings.ts` 的 `score.clipboard` 顯示；同時有兩個 hints 時接起來一次顯示。
- 測試：`packages/score-model/tests/ranges.test.ts`、`clipboard.test.ts`，`packages/score-editor/tests/clipboard.test.ts`。

### 5.7 放置（Drop）

把一個小節段（樂句或剪貼簿）放進目標聲部，從目標小節起取代 N 個小節。

1. 只能放進同一種 kind 的聲部。
2. 以片段的 N 個小節內容，覆寫目標聲部從目標小節起的 N 個小節；所有聲線都覆寫。目標聲部有、片段沒有的聲線，清空。
3. **怎麼覆寫**：在既有每條聲線的 `Y.Map` 上清空再依位置寫入，不要整個換掉小節內容的 `Y.Map`。片段沒有帶位置，每個拍點的位置是它前面所有拍點的長度加起來。同時在別的位置輸入的人，拍點會保留下來（重疊時標成 overfull），不會無聲消失。
4. 樂譜的小節不夠時，在譜尾附加小節。這是結構變更，所有聲部都會多出小節。**補充**：附加的小節照 `insertBars` 的規則沿用前一個小節的拍號，不用片段的拍號；附加後總數不得超過 1000，超過就拒絕整個放置。
5. 拍號以樂譜為準；放進來的拍點超出小節就標 Flag（`overfull`），不改寫；不夠長的部分是休止。
6. fretted 的調弦不同時，照抄格號，並提示「調弦不同，格號照原樣放入」。
7. 片段用到的弦（有音的最大弦號，裝飾和弦也算）超過目標聲部的弦數時，拒絕。
8. pitched：片段用到目標聲部沒有的譜表時，拒絕；目標聲部有、片段沒有的譜表，清空。
9. 之後的小節裡，從被取代的小節接過來、現在接不上的連結線一起拿掉；放進來的小節開頭從前面接過來的連結線（複製時前一個小節沒有一起複製），接不上的也拿掉（`ties.ts` 的 `dropLooseTies`），接得上的留著。
10. 整個動作是一筆交易、一個復原步驟。
11. 不跳對話框；用提示加上 Flag 告知。
12. **補充**（和弦與歌詞）：和弦的指法圖照原樣帶過去，弦數不同也不拒絕、不改寫：在那個聲部只顯示名稱（[`schema.md`](schema.md) 6.1）。貼上時間段（5.6）也是。

- **補充**（#56）：寫法在 `packages/score-model` 的 `drop.ts`，測試在 `packages/score-model/tests/drop.test.ts`。
  - `dropFragment(doc, { partId, barId }, fragment)`：目標是聲部與小節，不是游標（拖曳的目標由 `hitTest` 給出，可以不是游標所在的聲部）；游標由殼或 `EditorSession` 之後用 `settleCursor` 處理。成功時回傳 `Dropped`：`barIds`（寫入的小節，依順序，附加的在最後）與 `hints`（`DropHint`：`"tuningDiffers"`、`"barsAppended"`），殼依 `hints` 顯示提示。
  - 拒絕時回傳 `DropRefusal`，文件不動、不開交易：`"gone"`（聲部或小節不在，或聲部讀不懂）、`"otherKind"`（第 1 點）、`"tooManyStrings"`（第 7 點）、`"otherStaves"`（第 8 點）、`"tooManyBars"`（第 4 點）、`"invalid"`（片段不合 `barsFragmentSchema`：指令自己再驗一次，所以不合 schema 的值不會進文件）。
  - 「用到的譜表」是有拍點（休止也算）的聲線所在的最後一個譜表；片段帶了目標沒有的譜表、但那些聲線是空的，照樣接受。「用到的弦」同第 7 點，只看有音的弦，所以 6 弦的片段只用到第 1–4 弦時可以放進 4 弦貝斯（照樣提示調弦不同）。
  - 調弦「不同」：目標聲部的 `tuning` 讀不懂、弦數不同或任一條弦不同。`tuning` 讀不懂時不知道有幾條弦，所以略過第 7 點的弦數檢查，照樣放入並提示調弦不同（host 裁定，#56 審查）。
  - 覆寫的聲線是 `readableVoicesOf` 讀得到的那些；文件裡缺少的聲線容器不在這裡建立（第 9 節：只有伺服器補），片段在那條聲線的拍點不寫入。
  - 附加小節用 `insertBars`，與覆寫在同一筆交易裡（Yjs 的巢狀 `transact` 併入外層），所以整個放置、包含附加的小節，是一個復原步驟。
  - 片段裡不認得的欄位在驗證時已經去掉（[`phrases.md`](phrases.md) 1.1），寫進文件的是驗證後的值，再經 `writableCopy`（#102）。放置不改寫既有的值，所以不經 `ownFields`（#103）。
  - 兩位成員同時放置在同一個小節：同一個位置的拍點留下其中一個，不同位置的都在，小節可能重疊而標成 overfull。
  - 附加的小節用 `keysOfARun` 的排序鍵（#58）：兩人同時在譜尾附加的兩串小節不交錯。

### 5.8 Pitched 的升降與八度

改音高的鍵作用在：選取的音；沒有選取時是游標那條線上的音，或剛輸入的音。全部移得動才移，任一個會超出範圍（MIDI 0–127、格號 0–36、弦）就整個不動。以連結線相連的音一起移。寫法是 `noteMoves.ts` 的 `NoteMove`（`moveNotesAt`、`moveNotesOnSelection`）。

| 鍵 | pitched | fretted（一般模式） |
|---|---|---|
| `↑` `↓` | 半音：結果是黑鍵時，`↑` 拼成升、`↓` 拼成降；白鍵拼成本位 | 格號 ±1 |
| `Ctrl+↑` `Ctrl+↓` | 八度，拼寫不變 | 音高不變，移到上／下一條弦；沒有弦、那條弦有別的音、或那條弦發不出這個音高時不動，提示 `noString` |
| `Alt+Shift+↑` `Alt+Shift+↓` | 依調號移一級，從它畫出的位置算 | — |
| `+` `-` `=` | 升、降、還原，留在它畫出的那一級；選取的音都已經有這個記號時拿掉它，回到那條線在小節裡的音高（前面的臨時記號，沒有時是調號）。輸入模式：設定下一個音的記號 | — |
| `J` | 換成同音高的下一種寫法（C♯、D♭） | — |

- 一條線上同時有好幾個音（例如 D 與 D♯）時，作用在那條線上的每一個音（補充）。「畫在那條線上的音」是 `noteKeysAt`：依譜號與它的拼寫（`spell` 和音高相符時用它，否則用調號的預設拼寫，[`schema.md`](schema.md) 8.1）算出的譜表位置等於 `line` 的那些。所以 C 與 C♯ 在同一條線，D♭ 在 D 的線；B♯3（音高同 C4）畫在 B3 的位置。
- 改寫以原值的自有欄位（`ownFields`）為底，只換音符鍵（fretted 是格號或弦）與 `spell`。一筆交易：先刪掉所有被移動的鍵，再寫入新鍵（D 與 D♯ 一起升半音時不會互相蓋掉）。新鍵上已經有拍點上別的音：被移動的音取代它。值經 `writableCopy`（#102），超過深度上限時整個不寫入。
- **補充**（和弦與歌詞）：和 MuseScore 一樣，移動音符不改上面的和弦記號；和弦自己移（5.5 的 `moveChords`）。
- 游標跟著移動後**最低**的那個音，讓連按時留在原本那個音上；音可以畫在 −4..12 之外。
- 測試：`packages/score-model/tests/pitch.test.ts`（純函式，含 fast-check）、`staff.test.ts`、`noteMoves.test.ts`；`packages/score-editor/tests/staff.test.ts`；`packages/score-render/tests/spelling.test.ts`（畫出來的位置等於 `lineOfPitch`）。

### 5.9 換聲線

一般模式的 `Ctrl+Alt+1`、`Ctrl+Alt+2`（`voiceMoves.ts` 的 `moveNotesToVoice`）和 MuseScore 一樣，把選取的音（沒有選取時是游標那條線上的音）移到同一個譜表的第 1、第 2 聲線，是一個 Command。

- 目標聲線在那段時間：
  - 沒有音：寫進去。拍點的音全部移走時，記號、文字、和弦與歌詞也跟著；連音整組帶過去，沒有移走的部分是休止。
  - 有一個開始與長度都相同的拍點：加進它的和弦。同一個鍵已經有音時，留著原本在那裡的。
  - 節奏不同：那些音不移，其他的照移。
- 原本的位置變成休止；因此接不上的連結線拿掉。一起移走的一串連結音，連結線留著。
- 游標跟著到那條聲線；選取的時間範圍不變。沒有音可以移時（休止上、已經在那條聲線），只移動游標，不產生 Command。
- fretted 聲部只有一條聲線：不動，提示 `oneVoice`；選取跨聲部時跳過 fretted 的部分。
- 測試：`packages/score-model/tests/voiceMoves.test.ts`、`packages/score-editor/tests/navigation.test.ts`。

### 5.10 一個一個的記號

`packages/score-model/src/marks.ts` 從 `ScoreJSON` 讀出每個記號（`readMarks`），給選取（4.1）與找出它畫在哪裡（[`views.md`](views.md) 2.2）用。只算 alphaTab 畫得出來的，所以下面這些寫了也不算：

- 接不上的連結線、滑音與 hammer-on／pull-off，包括跨小節連到帶著裝飾音、而那個裝飾音不在同一條弦上的拍點；接在連結線後面的 pre-bend；從推弦連過來、自己也推弦的音的 vibrato。
- 休止上的力度，除非它是下一個音的力度，也就是到那個音為止沒有別的力度。
- 第一聲線在同一個時間沒有拍點時，第二聲線的 fermata。
- 從休止開始的圓滑線，除非它跨到下一個 system：alphaTab 只在後面的 system 畫出來。從 `ScoreJSON` 看不出會不會換行，所以 `[`、`]` 不停在它上面；畫出來的那幾段點得到。
- TAB 上的圓滑線與演奏記號，和前一小節相同的拍號與調號。

| 記號 | 一個是什麼 | 拿掉它（`removeMark`） |
|---|---|---|
| 漸強漸弱、圓滑線、vibrato、let ring、palm mute | 連續帶著它的拍點，也就是畫出來的一條線；漸強與漸弱各是一條 | 整條一起拿掉，點在哪一段都一樣 |
| 連結線、滑入、滑出、推弦 | 一個音的 | 只拿掉那個音的 |
| 演奏記號、tap、hammer-on／pull-off、泛音 | 拍點上所有帶著它的音，因為只畫一個；連續的 hammer-on／pull-off 與泛音畫成一條線，但每個拍點各是一個，點離它最近的那一段（[`views.md`](views.md) 2.2） | 那個拍點的都拿掉，其他拍點的留著 |
| fermata | 那個時間所有譜表的 | 顯示中的聲部都拿掉；只寫在沒有顯示的聲部裡時不動，提示 `fermataHidden` |
| 連音的數字與括號 | 一組連音 | 和 MuseScore 一樣，連同裡面的音一起拿掉，留下同樣長的休止（5.2） |
| 力度、裝飾音、文字、和弦（連同指法圖）、歌詞（每一段各是一個）、刷弦、slap、pop | 一個拍點的 | 只拿掉那一個 |
| 速度、段落名稱、調號、反覆的開頭與結尾 | 一個小節的 | 和第 6 節的清除相同；沒有寫、只是預設值的第一小節速度不動，提示 `tempoStays` |
| 跳房子 | 遍數相同的一串小節 | 整串一起拿掉 |
| 拍號、譜號 | 小節的、譜表的 | 不能拿掉（每個小節都有拍號，每行譜表都有譜號），提示 `timeSigStays`、`clefStays` |

- dead note 與 ghost note 不是另外的記號：它們就是音符頭，選到的是音。
- 每行譜開頭重畫的調號，是最近一個寫了調號的小節的。
- 兩條聲線在同一個時間有同樣的力度時，alphaTab 只畫一個，算第一聲線的；拿掉之後第二聲線的就畫出來。TAB 上兩條聲線的連音括號完全重疊時，點到的也是第一聲線的。
- 測試：`packages/score-model/tests/marks.test.ts`。

## 6. 結構操作

每一項都是一個 Command、一個復原步驟，作用於整份樂譜的小節。

| Command | 鍵或介面 | 語意 |
|---|---|---|
| `insertBars` | `Insert`（macOS `Shift+I`）：在游標小節**之前**插入 1 個空小節。工具列的按鈕也可以插在**之後**。`Ctrl+B` 與譜尾的「＋小節」按鈕：附加 1 個 | 新小節沿用前一個小節的拍號；插在最前面時沿用後一個小節的拍號（`bars.ts` 的 `insertBars`）。只寫 `timeSig`，不複製速度、調號等變化點。同一筆交易裡替所有聲部建好容器。游標移到新小節的第一個位置（補充） |
| `deleteBars` | `Ctrl+Delete`、`Ctrl+Backspace`：有選取時刪除選取碰到的小節（所有聲部），否則刪除游標小節 | 不跳確認對話框，可以復原，連同別人同時寫在裡面的內容（第 9 節）。至少留下 1 個小節（補充） |
| `setTimeSig` | 小節欄位、記號面板 | 照新拍號**重新分小節**（6.1）。選取碰到兩個以上的小節時，只分那些小節；否則從選取的或游標的小節起，到下一個拍號和原值不同的小節之前，或到譜尾 |
| `setTempo` | 小節欄位 | 只寫在游標所在的小節；「清除」就是移除這個變化點 |
| `setKeySig` | 小節欄位、記號面板 | 同上 |
| `setSection` | 小節欄位 | 同上；1–64 字元 |
| `setRepeat` | 小節欄位、記號面板 | `repeatStart` 寫在範圍的第一個小節，`repeatEnd`（總共演奏幾次，2–32）寫在最後一個小節；沒有範圍時，游標小節同時是第一個與最後一個（補充）。面板可以分別清除兩者 |
| `setVoltas` | 小節欄位、記號面板 | `voltas` 寫在範圍內的每個小節；空陣列表示清除 |
| `toggleAnacrusis` | 小節欄位 | 只能在第一小節切換 |

- 範圍：結構操作讀選取時，取選取碰到的所有小節，不論幾個譜表（補充）。
- 插入小節、刪除小節、改拍號、切換弱起之後，從那些小節接到下一小節、現在接不上的連結線由同一個 Command 拿掉，所有聲部都算（`ties.ts` 的 `looseningTiesOver`）；仍然接得上的留著。在弱起的第一小節前插入也算：它不再是弱起，結尾變了。
- **補充**（#22）：寫法在 `packages/score-model` 的 `bars.ts`（`setTimeSig` 在 `timeSig.ts`，見 6.1），測試在 `packages/score-model/tests/bars.test.ts`、`packages/score-editor/tests/bars.test.ts`。
  - 選取的範圍由 `structuralRange(doc, selection)` 給出：選取碰到的小節，沒有選取是 null（由各指令決定）。
  - `insertBars` 讀相鄰小節的拍號經過 `parsePlain`，讀不懂就用 4/4；`after` 指的小節不在、或插入後超過 1000 個小節（`MAX_BARS`，樂譜裡的小節數，刪掉的不算）時不做事、回傳空陣列。插在最前面時，同一筆交易移除原第一小節的 `anacrusis`（[`schema.md`](schema.md) 第 3 節）。
  - `insertBarAt(doc, cursor, "before" | "after")`、`appendBar(doc, cursor)`（「＋小節」）：插入 1 個小節，游標移到新小節裡**自己那條聲線**的第一個位置（`"0"`），`line` 不變。游標的小節不在時不動。已經 1000 個小節時回傳 `"tooManyBars"`（`BarRefusal`），`EditorSession` 以 `onHint` 告訴成員（`strings.ts` 的 `score.hints.tooManyBars`）。
  - `deleteBarsAt(doc, cursor, selection)`：刪除 `structuralRange` 的小節，沒有選取時是游標小節；在同一筆交易裡把那些小節標成不在樂譜裡（[`schema.md`](schema.md) 1.2），內容留在文件裡。游標移到刪除範圍之後那個小節裡自己那條聲線的第一個位置，範圍在譜尾時移到它之前的小節。範圍包含所有小節時整個拒絕，回傳 `"lastBar"`（提示「至少要留下一個小節」），不是只留下一個。刪除之後選取結束；被拒絕時選取不變。
  - `setTempo(doc, cursor, tempo | null)`：20–400 以外（含 `NaN`、無限大）回傳 false；和原值相同、或清除一個沒有的變化點時不寫入。選取在之後保留。
  - 一個小節「生效的速度」是 `schema.ts` 的 `tempoAt(score, barId)`：到它為止最後一個寫著 `tempo` 的小節的值，沒有時是 `DEFAULT_TEMPO`（120，`score-render` 的投影也用它）。
  - `EditorSession` 的動作是 `insertBarBefore`、`insertBarAfter`（沒有鍵）、`appendBar`、`deleteBars`（[`keymap.md`](keymap.md) 第 2 節）；工具列與面板不經按鍵，呼叫 `insertBar(side)`、`appendBar()`、`deleteBars()`、`setTimeSig(timeSig)`、`setTempo(tempo)`。它們和按鍵走同一條路：唯讀時拒絕並提示一次，各是一個復原步驟（第 8 節），也結束兩位數格號的等待。
  - 小節欄位（#22 先做拍號與速度，其餘在 #23 加上）：`apps/web/src/components/BarPanel.vue`，是屬性面板（`F8`，[`views.md`](views.md) 3.2）裡的一段，只在可編輯視圖。標題是游標小節，有選取時是選取的小節；拍號與速度各有「套用」，`Enter` 在欄位裡就是套用；速度欄留空並套用、或按「清除速度」，就是移除這個變化點。開關的鍵與焦點見 [`keymap.md`](keymap.md) 第 5 節。
  - **補充**（#23）：其餘欄位的指令也在 `bars.ts`，測試在同兩個 `bars.test.ts`。每一個是一筆交易、一個復原步驟；讀到的值和要寫的相同（經 `parsePlain`）時不寫入，讀不懂的值照樣覆寫；游標的小節不在時回傳 false、不寫入。選取在之後保留。
    - `setKeySig(doc, cursor, keySig | null)`：只寫在游標小節，`null` 移除；不合 `keySigSchema` 時回傳 false。一個小節「生效的調號」是 `schema.ts` 的 `keySigAt(score, barId)`（逐小節是 `keySigsOf(bars)`），沒有時是 `DEFAULT_KEY_SIG`（C 大調）。
    - `setSection(doc, cursor, section | null)`：只寫在游標小節，`null` 移除；不是 1–64 字元（含空字串）時回傳 false。面板先去掉前後空白，留空並套用就是清除。
    - `setRepeat(doc, cursor, selection, change)`：`change` 是 `{ times }` 或 `{ clear: "start" | "end" }`（`RepeatChange`）。範圍是 `structuralRange` 裡還在的小節，沒有選取時是游標小節。`{ times }`（2–32 的整數，否則回傳 false）在同一筆交易裡把 `repeatStart` 寫在範圍的第一個小節、`repeatEnd` 寫在最後一個小節；`clear: "start"` 從第一個小節移除 `repeatStart`，`clear: "end"` 從最後一個小節移除 `repeatEnd`。範圍內外其他小節的反覆記號都不動。
    - `setVoltas(doc, cursor, selection, passes)`：同一個範圍裡每個小節都寫成 `passes`（各自一份陣列），空陣列移除；不是 1–8、遞增、不重複時回傳 false。
    - `toggleAnacrusis(doc, cursor)`：游標小節是 `ordered` 的第一個小節時切換，否則回傳 false、不寫入；讀不懂的 `anacrusis` 當成沒有，切換後是 `true`。
    - `EditorSession` 的 `setKeySig`、`setSection`、`setRepeat`、`setVoltas`、`toggleAnacrusis`，和 `setTempo` 走同一條路。
    - 面板：調號是「大小調」與「調」兩個下拉選單（15 個調，以 `strings.score.bars.keyName` 顯示，例如「B♭ 大調（2 個降記號）」），沒有變化時顯示沿用的調；段落名稱一個欄位；反覆是「總共演奏幾次」與「設定反覆」「清除反覆開始」「清除反覆結束」，並顯示反覆會寫在哪些小節、範圍兩端現有的反覆記號；跳房子是 1–8 的勾選框，寫在選取的每個小節或游標小節；勾選的遍數超過對應反覆的總次數時（那一遍永遠不會演奏，例如反覆 2 次的第 3 遍），面板顯示提示（`strings.score.bars.voltasUnplayed`，`data-voltas-unplayed`），照樣可以套用，不改文件、不標 Flag。「對應的反覆」是 `schema.ts` 的 `voltaRepeatTimes(score, barIds)`：這些小節連同前後相連、帶 `voltas` 的小節裡第一個 `repeatEnd`，沒有時看緊接在它們之前的小節，都沒有時是 1；弱起只在游標是第一小節時出現，是一個勾選框。e2e 掛點：各組 `data-panel-key-sig`、`data-panel-section`、`data-panel-repeat`、`data-panel-voltas`、`data-panel-anacrusis`。
    - **共編**（#23）：這些欄位各自是小節 `Y.Map` 的一個值，兩位成員同時寫同一個小節的同一個欄位時，結果是其中一個值（Yjs 的 last-writer-wins），兩邊相同而且合法，不標 Flag。兩人同時在不同小節設反覆，可能留下不成對、重疊或巢狀的反覆開始與結束：每個欄位本身都合法，所以不拒絕也不標 Flag（[`flags.md`](flags.md) 沒有這一類），照常顯示，聲音照 alphaTab 的反覆規則播放、不丟例外；成員從面板自行清除。一人把第一小節設成弱起、另一人同時在它前面插入小節時，`anacrusis` 留在已經不是第一的小節上，讀取時忽略（[`schema.md`](schema.md) 第 3 節），新的第一小節可以再設。測試：`packages/score-model/tests/bars.test.ts` 的兩份 `Y.Doc` 測試、`packages/score-render/tests/sound.test.ts`。
  - 「看得出影響所有聲部」：小節範圍，以及焦點在屬性面板的小節欄位時的游標小節（有拍點範圍時是它碰到的小節），在疊層上畫虛線框，每一行譜一個，橫跨所有顯示中的聲部（`ScoreRenderer.boundsOfBars`、`geometry.ts` 的 `barRangeRects`；選哪些小節是 `apps/web/src/overlay.ts` 的 `structuralEnds`，框是 `structureBoxesOf`，避開保留區域，線畫在框內）。選取自己的框（第 4 節）照樣畫，因為 `Delete` 這類內容操作只作用在選取的譜表。疊層裡每個虛線框是 `<rect data-structure>`。
- **小節欄位**：屬性面板的一段，顯示並編輯游標所在小節的拍號、速度、調號、段落名稱、反覆開始、反覆次數、volta、弱起（只有第一小節顯示）。開啟的鍵見 [`keymap.md`](keymap.md)。
- 新增小節後總數不得超過 1000（補充）。
- 「＋小節」、「插入小節」、「刪除小節」在工具列也有按鈕（補充：很多筆電沒有 `Insert` 鍵）。**補充**（#22）：「插入小節」插在游標小節之前（同 `Insert`）；「＋小節」在譜面最後、整份譜的下方。

### 6.1 改拍號：重新分小節

和 MuseScore 一樣，改拍號時每個音留在音樂裡原本的時間，小節線重新畫。寫法在 `packages/score-model` 的 `timeSig.ts`（`setTimeSig`）與 `rebar.ts`（怎麼分，不寫入）；一筆交易、一個復原步驟。整段已經是這個拍號時什麼都不寫。

- **範圍**：「原值」是起點小節讀到的拍號（讀不懂當成 4/4）。只選一個小節和沒有選取相同。選取多個小節時，最後一個用休止補滿，後面的小節保留自己的拍號與內容。段落名稱不擋（MuseScore 停在 section break，這裡沒有那種東西）。
- **聲部**：所有聲部的每條聲線一起分，檢視中隱藏的、收在樂譜外的（[`schema.md`](schema.md) 1.2）也算，所以復原刪除聲部時它也對得上。看得到的聲部拆不開時整個拒絕；收在樂譜外的拆不開時照原樣留著。讀不懂種類的聲部不動。
- **小節數**是總長除以新小節的長度，進位；不夠就加，多了就拿掉。來回改可能在譜尾多一個空小節，MuseScore 也是。會超過 `MAX_BARS` 時拒絕（`tooManyBars`）。
- **小節的 id**：舊小節變成起點離它最近的新小節，一樣近時是後面那個；兩個搶同一個時，近的那個留下。第一個永遠是第一個。所以改短不拿掉任何小節，改回來就是原來那些小節。
- **跨過新小節線的音**照覆寫輸入（5.1）拆成幾段，用連結線接起來。裝飾音、和弦、歌詞、文字、力度、延長記號、演奏記號留在第一段；漸強漸弱與圓滑線每一段都有；連到下一個音的 `legato`、`slideOut` 在最後一段。悶音只在第一段響，其他段是休止，原本連到它的連結線拿掉。休止被拆開時不存，除非上面寫了東西。
- **舊的小節線不見時**，跨過它的一串連結音，如果正好是「在那裡寫一個音」會得到的樣子，就合成一個音。不記它是怎麼來的，所以自己打出同樣形狀的也會合；MuseScore 只合自動拆開的。
- **連音**：新的小節線正好在正中間時，拆成兩組同比例的連音，中間的音用連結線接，中間是休止或正好是兩個音的交界時沒有東西要接。那條小節線不見時再合回一組：兩邊同比例、一樣長、緊鄰，合起來每個音一樣長就算，不看是不是自動拆開的。有一半整個沒有拍點時合不回來，因為空的拍點不存。其他情況拆不開，整個指令拒絕（`notDivisible`），短於 64 分音符的零頭也是。
- **寫在小節上的東西**：速度、調號、段落名稱移到離它最近的小節線，兩個碰在一起時留後面的；所以改過去再改回來，它們回到原處。調號因此提早或延後生效時，音符與裝飾音改寫 `spell`，看起來不變。反覆與跳房子只在那裡仍是小節線時留下（這一段的結尾也算），否則拿掉。有任何一個移了位置或拿掉時，提示 `barMarksMoved`；MuseScore 默默拿掉。
- **弱起小節**：內容不動，從第二小節開始分；整個是空的時也是，上面的速度與段落名稱留著。內容比新的小節長時就不再是弱起，和後面一起分，也提示 `barMarksMoved`；復原時別人把它寫得比原來的小節長也一樣。
- **本來就重疊的拍點**（[`flags.md`](flags.md) 的 `overfull`）：前面的縮短到後面的開始為止，同時開始又不衝突的合成一個，超出小節的站到它在音樂裡的時間。連音裡有重疊、或合起來會少掉東西時拒絕（`beatsOverlap`）。
- 自己改的時候，**游標、選取的範圍與選取的記號**跟著音樂的時間走；選到一個被拆開的音時，選取到它的最後一段。選取整段小節時，之後選取整段新的小節。別人改的時候，游標照絕對位置重新解析（第 2 節），選取的記號結束（4.1）。
- 拍號不合 [`schema.md`](schema.md) 第 3 節的範圍、游標的小節不在、或有聲部還沒有那個小節的位置（伺服器補好之前）時，不做事。
- 樂句編輯器用同一個指令，只分樂句自己的小節。
- 測試：`packages/score-model/tests/timeSig.test.ts`（個案，與隨機證明：TAB、鼓、大譜表連續改拍號，響的音不變、每小節剛好滿、復原精確）、`packages/score-editor/tests/timeSig.test.ts`（session、兩位成員、隨機的復原與重做）、`packages/score-editor/tests/apart.test.ts`（隨機，延遲與離線）、`apps/web/tests/readMark.test.ts`（Read view 的記號）、`apps/web/e2e/timeSig.spec.ts`。

## 7. 設定類的 Command

### 7.1 聲部管理

Editor 與 Owner 可以新增、刪除、重新排序聲部。

- **新增**（`addPart`）：從預設表（第 10 節）選一項。必須在同一筆交易裡替所有小節建好內容容器（ADR 0002:21，`parts.ts` 的 `addPart`）。名稱自動編號，例如已有「吉他 1」時，新的是「吉他 2」。超過上限（總共 16 個、非鼓 15 個）時拒絕並提示。
- **刪除**（`deletePart`）：先跳確認對話框，列出有內容的小節數；可以復原。和刪除小節一樣只標成不在樂譜裡。最後一個聲部不能刪（補充）。
- **排序**（`movePart`）：新增；修改 fractional index 排序鍵。
- 刪除聲部要確認、刪除小節不要確認，這個不對稱是刻意的：刪小節是常見的小動作，刪聲部會清掉整件樂器。
- **補充**：兩個人同時新增聲部可能讓總數超過上限。讀取時照常顯示；超出的非鼓聲部共用最後一個聲道（[`playback.md`](playback.md)）；「新增聲部」在超過上限時停用。

### 7.2 聲部屬性

| Command | 語意 |
|---|---|
| `setPartName` | 1–64 字元 |
| `setTuning` | 只有 fretted；整個陣列替換，弦數不可改；格號不變，所以音高跟著變。選項見第 10 節 |
| `setCapo` | 只有 fretted；0–24 |
| `setProgram` | 非鼓聲部；0–127 |
| `setClef` | 只有 pitched；改某個譜表的 clef（`staves` 整個替換），只影響顯示 |

- **補充**（和弦與歌詞）：`setTuning` 與 `setCapo` 不改和弦記號的名稱，也不改指法圖：格號不變，和音符一樣。要合新調弦的指法時，成員自己重選。

### 7.3 樂譜

- `setTitle`：1–100 字元。`setArtist`：0–100 字元，空字串表示移除。都可以共編、可以復原。
- **補充**（#24）：寫法與介面。
  - 指令在 `packages/score-model` 的 `parts.ts`：`addPartWithin`（`addPart` 加上限檢查；上限判定是 `canAddPart(doc, kind)`，讀不懂種類的聲部算成非鼓，所以不會比文件裡的聲部少算）、`deletePart`、`movePart(doc, partId, after)`（`after` 是 null 時放到最前面；只改這個聲部自己的 `order`，鍵由 `keysAfter` 產生；已經在那裡時不寫入）、`setPartName`、`setTuning`、`setCapo`、`setProgram`、`setClef(doc, partId, staff, clef)`、`setTitle`、`setArtist`。從預設表新增是 `presets.ts` 的 `addPresetPart(doc, preset, tuning?)`（名稱用 `partNames` 接在樂譜既有名稱之後；`tuning` 的弦數要和預設相同，否則回傳 null）。拒絕的理由是 `PartRefusal`：`"tooManyParts"`、`"lastPart"`。值超出範圍、聲部不在、種類不合時回傳 false、不寫入；讀到的值和要寫的相同時不寫入。沒有改 `kind`、弦數、譜表數的指令；`setTuning` 拒絕不同的弦數，`setClef` 只接受 pitched 聲部（fretted 的 TAB 與鼓的譜表都不改）。`staves` 讀不懂時當成預設（一個高音譜表）再改。
  - 刪除確認對話框列出的「有內容的小節數」是 `barsWithContent(score, partId)`：那個聲部任一聲線有拍點（休止也算）的小節數。
  - `EditorSession` 的 `addPart(preset, tuning?)`、`deletePart`、`movePart`、`setPartName`、`setTuning`、`setCapo`、`setProgram`、`setClef`、`setTitle`、`setArtist` 不經按鍵、不需要游標（沒有游標時也能執行），各是一個復原步驟；唯讀時拒絕並提示一次；成功後選取結束。上限與最後一個聲部以 `onHint` 告訴成員（`strings.ts` 的 `score.hints.tooManyParts`、`lastPart`）。刪掉游標所在的聲部（自己或別人刪的）時，游標照第 2 節用 `startOfScore` 回到第一個聲部第一小節，`line` 用那個聲部上次的 `line`。
  - 介面：可編輯視圖的工具列有「聲部」按鈕，開關側邊的聲部面板（`apps/web/src/components/PartPanel.vue`，右側一次只開一個面板，[`views.md`](views.md) 3.2；`Esc` 以 `textEntryEffectOf` 的 `cancelEntry` 關閉）。面板列出聲部（拖動或「上移」「下移」排序）、新增聲部（預設表與 fretted 的調弦選項；到上限時停用並提示）、刪除（`AppConfirmDialog` 確認）、所選聲部的屬性（名稱、調弦含逐弦自訂、capo、program、pitched 各譜表的譜號）。標題列在可編輯視圖有「修改標題」按鈕，開一個表單同時改標題與演出者（`TitleEditor.vue`；`Enter` 套用、`Esc` 取消），有改動的欄位各自是一個 Command。讀到空的標題時顯示「未命名」（`strings.score.untitled`）。開關面板的鍵是 `F7`。e2e 掛點：`data-toggle-parts`、`data-part-panel`、`data-part-row`（`data-part-id`）、`data-part-edit`、`data-part-delete`、`data-add-part`、`data-part-properties`、`data-part-tuning`、`data-edit-title`、`data-title-form`。
  - **共編**（#24）：兩人同時刪除同一個聲部，合併後聲部不在，兩份文件一致，其中一人復原就整個帶回來。一人刪除聲部時另一人正在那個聲部打字或改屬性：那些修改跟著聲部收起來，復原時一起回來（第 9 節）；另一人的游標回到譜首。兩人同時改同一個屬性或標題：Yjs 的 last-writer-wins，結果是其中一個值，兩邊相同。兩人同時移動聲部：各自的 `order` 帶隨機後綴，順序兩邊一致。測試：`packages/score-model/tests/parts.test.ts`、`packages/score-editor/tests/parts.test.ts`。
  - **0 個聲部**（#24，比照第 9 節的 0 個小節）：「最後一個聲部不能刪」只擋得住同一份文件裡的刪除。兩人同時各刪掉最後兩個聲部中的一個，合併後樂譜一個聲部都沒有。伺服器不自動補聲部；能恢復的方式在客戶端：
    - 讀取與繪製照常：`readScore` 讀出 `parts: []`，沒有 Flag。alphaTab 排不了、也產生不了沒有 track 的譜的聲音（會丟例外），所以 `score-render` 的引擎在沒有小節**或**沒有聲部時都不交給它（`alphaTabEngine.ts` 的 `drawNothing`：清掉畫過的東西、停止播放、照常回報畫完）；在那之前 `load()` 不產生聲音、`play()` 不播放（alphaTab 手上還是舊的譜）。只有鼓聲部的譜照常交給 alphaTab。
    - 游標所在的聲部不在了、又沒有地方可放（`startOfScore` 是 null）時，游標變成 null；之後樂譜一有聲部（自己從面板加的、自己復原的、別人加的），游標就回到譜首。打開時就沒有地方放游標的 session（0 個小節或 0 個聲部）一開始就是這個狀態（`EditorSession` 的 `stranded`）。
    - 沒有游標時，復原、重做與聲部面板、標題列的設定類指令照常執行（它們不需要游標），其他按鍵不處理。
    - 測試：`packages/score-model/tests/parts.test.ts`、`packages/score-editor/tests/parts.test.ts`、`packages/score-render/tests/engine.test.ts`，以及 `apps/web/e2e/parts.spec.ts` 的兩個 e2e（打開一份沒有聲部的樂譜、從面板新增後繼續打譜；兩位成員同時刪除之後按 `Ctrl+Z`）。
  - **補充**（#24）：刪除確認對話框開著時，那個聲部被別人刪掉，對話框關閉、不再記著要刪的聲部，聲部之後被復原也不會自己再跳出來。
- `replaceScore(json)`：還原版本用。在一筆交易裡把 `meta` 的 `title`、`artist` 與所有小節、聲部就地改成版本的內容；保留版本裡的 id；是一個復原步驟。只寫和現況不同的地方：版本沒有的小節與聲部標成不在樂譜裡，版本有而收起來的放回來，都不刪、不換掉容器。流程見 [`collab.md`](collab.md)。**補充**（#68）：score-model 的 `replaceScore(doc, version, migrations?)`（`migrateJson` 再 `jsonToDoc`）；`EditorSession.replaceScore(version)` 和其他設定類指令一樣不需要游標、唯讀時拒絕，讀不懂的版本回 false、不改文件；游標所在的小節或聲部不在版本裡時回到譜首。測試：`packages/score-model/tests/restore.test.ts`、`packages/score-editor/tests/restore.test.ts`。

## 8. 復原

- 復原的步驟以分頁為單位，重新整理後清空。
- 只記來源是 `LOCAL` 的交易：只復原自己的動作（ADR 0001）。
- 追蹤範圍是 `bars`、`parts`，**加上 `meta`**、`restores` 與 `divisions`（`packages/score-editor/src/history.ts` 的 `createHistory`，#20）。不用 Yjs 的 `UndoManager`：它知道每個項目是誰寫的，不知道什麼是拍點，會蓋掉別人寫在拍點上的內容，也會在別人刪掉的容器裡丟例外。每個步驟記下它改過的每個鍵之前與之後的值，復原時在一筆新的交易裡寫回去。改標題的 Command 是 `parts.ts` 的 `setTitle`。
- 所有 Command 都可以復原，包含結構操作、設定類與 `replaceScore`。
- `Ctrl+Z` 復原；`Ctrl+Y` 或 `Ctrl+Shift+Z` 重做；工具列也有兩個按鈕，沒有步驟可走時停用（`EditorSession` 的 `canUndo`、`canRedo`、`onHistory`；唯讀時一直是停用）。
- **游標**：每個步驟記住它之前與之後輸入的地方。輸入模式裡，復原與重做把游標帶回那裡，可以接著輸入。一般模式裡，游標留在成員目前的地方，用 `settleCursor` 重新解析；只有它還在那個步驟改過的音上時，才跟著那個音回到原本的線。步驟重新分過小節時，游標跟著音樂的時間走。選取都結束。
- **補充**（#20）：這個成員的每一筆交易一個步驟，不靠時鐘分（唯一的例外是兩位數格號的第二個數字，它併進第一個，見 5.1）；所以不經按鍵執行的 Command 也各是一個步驟。測試在 `packages/score-editor/tests/undo.test.ts`：每一個 Command、兩個平台的每一個組合。
- 復原與重做只收回自己的寫入，不帶走別人的：
  - 別人之後改寫了同一個拍點或欄位：別人的值留著。時值（`value`、`dots`、`tuplet`）算一個值，跟著音走：步驟換掉的音回來時，用它原本的時值，別人給新的音的長度不套在它上面。步驟切短一個音之後，別人改了剩下那一段的時值，那一段就是別人的，留著。拍點或小節刪掉又帶回來之後也一樣：之前的步驟跟著帶回來的那一份（`history.ts` 的 `Beat`），不論是誰帶回來的。別人自己寫了一份一樣的、又把它改回去也算：它記得每一次的樣子，再出現時又跟上。
  - 現在的內容和步驟留下的相同，就算還在：別人改了又自己復原，或又寫成一樣的值，那個步驟照常收回。
  - 只少了連結線的音仍是步驟留下的那一個：別人在中間插入小節、或在前半寫了別的音，都會拿掉連結線，這不算改寫那個音。收回時整個音一起拿掉，原本在那裡的音回來時不帶連結線。
  - 別人把值刪掉或清掉之後，不寫回更舊的值。同一個拍點上「拿掉舊的音、放上新的音」是一組：放上的音已經全部不在（別人刪掉或改寫），或步驟把拍點變成休止之後別人在那裡寫了音，舊的音就不帶回來，那個拍點整個留著，連同舊音在它後面剩下的那一段。
  - 兩個人同時改寫同一個值（格號、拍號、調弦、還原版本等），寫入留下來的那個人復原：回到這個人改寫之前的值，不會變成沒有值。
  - 自己輸入的拍點，別人之後加了音、記號、文字或歌詞：只拿掉那個步驟寫的，拍點、別人寫的與那個步驟之前就在那裡的都留著。貼上、減半、連音等換掉既有拍點的步驟也一樣，舊的拍點不回來。
  - 帶回來的內容讓位給別人之後寫的拍點（`overwrite.ts` 的 `giveWay`）：時值只還原到那個拍點為止，那個拍點屬於較晚開始的一組連音時，到那一組的開頭為止，所以別人做的連音總是完整的；開頭被別人的音蓋住的，從別人的音結束的地方帶回剩下的部分，到下一個拍點為止（和 5.1 覆蓋的第 2 點相同），完全被蓋住的不帶回來。所以復原不會讓小節多出重疊的拍點。自己的一組連音只剩幾個空的休止可以帶回來時，不帶回來，那段時間照一般的休止補。
  - 讓位時切短、切成幾段或移到後面的拍點，仍然是原來那一個（`Cut`）：再復原更早的步驟時，連同切出來的幾段一起收回，不會留下自己的連結音。別人在它上面又寫了東西時，那個拍點留著，帶回來的其他拍點也讓位給它。別人在步驟切短的音那段時間裡另外寫了一個起點時，步驟留在它後面的那一段也留著，不變成休止。
  - 步驟有一部分在已經不在樂譜裡的小節或聲部時，那一部分照樣讓位、照樣拿掉接不上的連結線（`voices.ts` 的 `readDrawnWith`），所以小節或聲部回來之後不會超出拍數。不在樂譜裡的音，它接的那個音也可能不在：中間那些不在樂譜裡的小節，有任何一個接得上，就留著連結線（`ties.ts` 的 `mayGoOn`）。看得到的音只照看得到的譜判斷：前一個小節被刪掉時復原，連結線會拿掉，小節回來之後要自己再連。這個成員自己在那裡、比這個步驟晚的步驟還在等，它寫的也當作別人寫的來讓位；讓位時切出來的幾段，跟著那個步驟之後的復原一起改（`changePieces`），不在樂譜裡的連結線這時先留著。
  - 已知的例外：別人的復原讓位時切短的音，寫它的人看不到那次切短，當作別人改過，他之後復原時不收回，所以兩人都復原到底，也可能留著那個音。
  - 小節與聲部在不在樂譜裡，是每個步驟各自的一個標記（[`schema.md`](schema.md) 1.2），復原收回的是自己那一個，別人說的照算：兩人各刪了同一個小節，任一人復原它就回來。自己的標記已經被別人蓋過去時（刪掉的小節有人帶回來了），把它拿掉，看到的譜不變，接著復原更早的一個；留著的話，那個人之後復原，就沒有人能再收回它。重做時放回原處，仍在別人的標記底下，不會蓋過別人的刪除。
  - 步驟加進樂譜的聲部或小節（新增聲部、插入或附加小節、貼上與放置加的小節、還原版本帶進來的），別人之後在裡面寫了內容：整個留著，見第 9 節。
  - 要改的內容都已經不在了（別人刪掉或蓋掉），那個步驟就略過，接著復原更早的一個。略過不影響其他步驟：之後沒有別人寫入時，重做仍回到同一份譜。
  - **等待**：現在不能收回、之後可能可以的步驟留在堆疊裡，先復原更早的一個；全部都在等時，復原鍵停用（重做相同）。`history.ts` 的 `isWaiting`，每次修改之後重新判斷：
    - 它改的內容全都在不在樂譜裡的小節或聲部。別人刪掉的復原之後，就又可以復原。
    - 別人在它之後還原了版本，而它留下的內容已經不完整。那次還原被復原之後才輪到它。所以先後還原的兩個版本，前一個要等後一個復原；任何時候看到的都是最後還原、還沒被復原的那一版，都復原了就是還原之前的譜。`restores` 記著每一次還沒被復原的還原（[`schema.md`](schema.md) 1.2）。
    - 重做只在當初復原它的那一版上做。
    - 別人在它之後把那一段重新分了小節（6.1），或復原了它當時所在的那次分法：拍點的位置只在同一次分法裡有意義。那次分法被復原（或重做）之後才輪到它。`divisions` 記著每一次還沒被復原的分法（[`schema.md`](schema.md) 1.2）。只動整個小節、沒有寫進既有音樂的步驟（插入、刪除小節）在自己那次分法被復原之後就不用等。
    - 伺服器清掉太久的小節與聲部（[`collab.md`](collab.md) 第 4 節）之後，刪除它們的步驟不再有作用。
  - **改拍號的復原**：沒有別人寫過時，精確回到之前的譜。別人在那一段寫過時，把現在的音樂分回原來的小節（同樣的 id，不夠就在後面加；`timeSig.ts` 的 `divideBack`），別人的音留在音樂裡同一個時間；重做也一樣。連續改了幾次時，為了別人的音多加的小節也算在更早那幾次的裡面，所以一次一次復原，音樂都在。下列情況改照上面的規則寫回原來的值：別人在那一段加減了小節或改了拍號、寫在要帶回來的小節裡、寫在分走之後空下來的拍點上（他寫的時候還沒看到新的小節，那個位置就是原來小節的位置）、或寫了原來的小節線拆不開的連音。照上面的規則寫回時，分走之後留在原處的拍點回來也讓位給別人寫的，別人已經在上面寫過的則整個留著；別人寫在多出來的拍上的音留著，那個小節因此可能超出拍數，照樣標出來（`overfull`）。
  - 兩人**同時**還原不同的版本時，沒有先後：兩版的小節與聲部、每個拍點與欄位各自合併，可能標出 Flag，直到有人復原；兩人都復原就回到還原之前的譜。
  - 一人復原他的還原、另一人同時又還原時，兩人可能在同一個起點寫下拍點，後寫者勝（第 9 節）；全部復原之後，那個起點原本的拍點可能不在。它在還原前存下的版本裡。
  - 別人連在自己的音後面的連結線，復原之後可能接不上：不改別人的音，由 `danglingTie` 標出來。只有這次復原自己寫回來的連結線，接不上時一起拿掉（`ties.ts` 的 `dropLooseTies`），復原插入或刪除小節時也是。
  - 復原還原版本（`replaceScore`）：別人在還原之後寫的內容（拍點、小節與聲部的欄位）留著，仍是他們自己的步驟；和帶回來的拍點重疊時，照上面讓位。版本裡有、還原前沒有的小節與聲部，照第 9 節決定去留。
  - 測試：`packages/score-editor/tests/undoTogether.test.ts`、`takenOut.test.ts`、`random.test.ts`、`apart.test.ts`。
- 樂句編輯器的復原堆疊也在本機，重新整理後清空（[`phrases.md`](phrases.md)）。

## 9. 同時修改時的規定

- **輸入**（[ADR 0007](../adr/0007-overwrite-rhythm-with-beats-keyed-by-position.md)）：
  - 在同一小節的不同位置：兩邊都留下。
  - 在同一個空位置同時建立拍點：後寫者勝，另一個人的音消失。這是「無聲消失」原則唯一的例外，範圍只有同一個起點。
  - 在已經存在的拍點上：不同的弦、鼓件或音高都留下；同一個鍵後寫者勝。
  - 一人寫長音、另一人同時寫在它中間：兩個拍點都在，重疊，標成 `overfull`；時值（`value`、`dots`、`tuplet`）由 `setDuration` 一次寫入，合併後不會是兩人各一半。
- **改拍號**（6.1）：別人同時寫在那一段的內容不會消失。
  - 重新分走之後空下來的拍點與小節都不刪：拍點清空、記下是哪一次分走的（[`schema.md`](schema.md) 第 6 節），小節標成不在樂譜裡。別人同時在那樣的拍點上寫了東西，它就又讀得到，站在他寫的位置，超出小節時標成 `overfull`；改寫在拿掉的小節裡，伺服器就把那個小節放回來，裡面只有他寫的。
  - 所以同時寫的音在音樂裡可能比原意早或晚不到一小節，請成員自己移。改拍號的人復原時，寫在分走之後空下來的拍點上的，回到他寫的地方；寫在本來就空的位置的，看不出他有沒有看到新的小節，所以和其他音一樣留在現在的時間。
  - 復原改拍號時，它加的小節裡的音樂先清空（音樂已經回到原來的小節），所以別人太晚寫進去的內容把那個小節帶回來時，裡面只有他寫的。
  - 別人同時**改寫**了一個被移走的音（例如換了格號、拿掉連結線），那個音會在新的位置與原本的位置各有一個；多出來的刪掉即可。
  - 兩人同時設**同一個**拍號：結果和一個人設的一樣，因為新小節的 id 由內容算出（`order.ts` 的 `idOf`）。設**不同的**拍號：兩種分法的小節都在，音樂會重複，要有人復原。`at` 較晚的那一次算最後一次，由它先復原，另一次等它；兩人都復原就回到原來的譜。兩種分法重疊時有人改了別的地方、插入小節，或又改一次拍號，重複的音就分不出是哪一次的：全部復原後，某個音可能多出一份或比原本長。多出來的刪掉即可，版本頁裡也有之前的譜。
  - 分過去的音落在一個空的位置，別人同時也在那個起點建立拍點：和上面輸入的規則相同，後寫者勝。
- **刪除小節與聲部**：只是標成不在樂譜裡（[`schema.md`](schema.md) 1.2），內容都留在文件裡，所以同時或之後才送到的內容不會消失，跟著收起來。
  - 復原刪除時整個回來：刪除當下的內容，與別人那時寫在裡面的。兩人各刪小節與聲部、同時刪同一個、其中一人重新整理過，不論以什麼順序復原都一樣。
  - 收起來的時候，別人新增的小節與聲部照樣替它建好位置，帶回來就能用。它站在原本的地方；別人之後搬動過的順序留著。
  - 刪除之後七天，伺服器才在載入時真的清掉（[`collab.md`](collab.md) 第 4 節）。
  - 測試：`packages/score-editor/tests/takenOut.test.ts`；`packages/score-model/tests/takenOut.test.ts`、`bars.test.ts` 的「deleting bars while another member types in them」。
  - **補充**（#22）：「至少留下 1 個小節」只擋得住同一份文件裡的刪除。兩個人同時各刪掉最後兩個小節中的一個，合併後樂譜一個小節都沒有。伺服器不自動補小節（那會改寫成員的意圖）；能恢復的方式在客戶端：
    - 讀取與繪製照常：`readScore` 讀出 `bars: []`、每個聲部 `content: {}`，沒有 Flag；alphaTab 排不了沒有小節的譜（會丟例外），所以 `score-render` 的引擎不交給它，把畫過的東西清掉、照常回報畫完（`alphaTabEngine.ts` 的 `drawNothing`）。殼照樣顯示「＋小節」按鈕。
    - 游標所在的小節不在了、又沒有地方可放（`startOfScore` 是 null）時，游標變成 null；之後樂譜一有小節（別人加的、自己復原的），游標就回到譜首（`EditorSession` 的 `stranded`）。
    - 沒有游標時，只有復原、重做與「＋小節」（按鈕或 `Ctrl+B`）能執行（`packages/score-editor/src/commands.ts` 的 `withoutCursor`），其他按鍵不處理。復原把自己刪掉的那個小節帶回來，游標回到譜首。「＋小節」在沒有小節時插入第一個小節（4/4，因為沒有相鄰的拍號可沿用），游標放到譜首、用這個成員在那個聲部上次的 `line`（`bars.ts` 的 `appendBar(doc, null)`），可以接著打譜。
    - 測試：`packages/score-model/tests/bars.test.ts`、`packages/score-editor/tests/bars.test.ts`，以及 `apps/web/e2e/bars.spec.ts` 的兩個 e2e（打開一份沒有小節的樂譜、按「＋小節」繼續打譜；兩位成員同時刪除之後按 `Ctrl+Z`）。
- **復原自己加進樂譜的聲部與小節**（新增聲部、插入或附加小節、貼上與放置加的小節、還原版本帶進來而還原前沒有的）：別人之後在裡面寫了任何內容，那個聲部或小節就留著，裡面的內容一個都不少（`history.ts` 的 `takeBack`）。
  - 算寫了的：現在有、而步驟沒有留下的任何值：拍點、音、記號，聲部的名稱、調弦、譜號、順序等欄位，小節的速度、段落等欄位。小節看每一個聲部，包括別人之後新增的聲部。別人之後復原，把刪掉的小節連同這個聲部裡原有的內容帶回來，也算。空的容器（伺服器或任何人補的）不算；別人刪掉東西不算，包括因此拿掉的連結線；小節的順序不算，因為沒有人能搬動小節；別人寫了又自己復原的不算。
  - 留著是整個留著：同一個步驟寫在裡面的內容（貼上的音、版本的內容）也留下。步驟在裡面拿掉的（還原把收起來的小節或聲部放回來時，它原本有而版本沒有的）則放回來，照第 8 節讓位。步驟的其他部分照常收回；加了好幾個小節時，只留別人寫過的那幾個。
  - 留下的小節與聲部，順序不變。插入時解開的連結線、拿掉的弱起，小節留著時不寫回來。
  - 用提示告訴成員（`SessionHint` 的 `othersWrote`）。那個步驟算用掉了，不接著復原更早的步驟。
  - **重做**：留下的聲部或小節不再屬於任何步驟，重做不會再加一次，也不會拿掉它。步驟什麼都沒收回時，不進重做；在它之前復原的步驟仍可以重做，回到留下的聲部或小節裡。收回了一部分時，重做只做那一部分。
  - 重做「刪除聲部或小節」也一樣：復原把它帶回來之後別人在裡面寫了內容，重做就留著它並提示。別人復原時才跟著小節或聲部回來的內容不算之後寫的。
  - 裡面沒有別人的內容時，照常拿掉，重做時帶回來。
  - 復原之後才送到的也算：復原時記下這個分頁看過裡面的哪些內容（標記的 `seen`），伺服器收到不在其中的內容，就把那個小節或聲部放回來（`bars.ts` 的 `putBackWritten`，[`collab.md`](collab.md) 第 4 節），復原的人收到同一個提示。由伺服器做，所以兩人都已經離開也一樣。只比內容是誰寫的、寫到哪裡，所以別人同時只拿掉連結線、或寫了又復原時，也可能放回來；多出來的再刪一次就好，不會少東西。
  - 測試：`packages/score-editor/tests/undoTogether.test.ts`、`random.test.ts`（兩位成員輪流新增、刪除、還原聲部與小節：復原不拿掉別人最後寫的內容；接連復原幾步再全部重做，回到同一份譜）；`takenOut.test.ts` 與 `apart.test.ts`（兩三位成員在延遲、離線之中新增、刪除、還原與復原，最後全部復原，原本的音樂一個不少）。
- **放置與貼上小節段**：在既有的 `Y.Map` 上清空再寫入，同時在別的位置輸入的內容保留（5.7）。
- **內容容器**：客戶端不補缺少的容器，只有伺服器補（[`collab.md`](collab.md)）。
- **新樂譜的初始內容**由伺服器建立。

## 10. 聲部預設與建立樂譜

預設表（每一項都帶好 `kind`、`tuning`、`staves`、`program`）：

| 預設 | kind | tuning（第 1 弦在前） | staves | program |
|---|---|---|---|---|
| 吉他 6 弦 | fretted | `[64, 59, 55, 50, 45, 40]` | `[{ clef: "tab" }]` | 25 |
| 吉他 7 弦 | fretted | `[64, 59, 55, 50, 45, 40, 35]` | `[{ clef: "tab" }]` | 25 |
| 貝斯 4 弦 | fretted | `[43, 38, 33, 28]` | `[{ clef: "tab" }]` | 33 |
| 貝斯 5 弦 | fretted | `[43, 38, 33, 28, 23]` | `[{ clef: "tab" }]` | 33 |
| 鼓 | percussion | `[]` | `[{ clef: "neutral" }]` | 0（打擊樂聲道） |
| 鍵盤 | pitched | `[]` | `[{ clef: "treble" }, { clef: "bass" }]` | 0 |
| 人聲 | pitched | `[]` | `[{ clef: "treble" }]` | 53 |

- **補充**（#53）：這張表在 `score-model` 的 `PART_PRESETS`（`src/presets.ts`），名稱在 `apps/web/src/strings.ts` 的 `presets`；樂句庫的「新增樂句」先用它。
- program 的依據：吉他沿用 spike 的預設 25（`schema.ts` 的 `KIND_DEFAULTS`）；人聲沿用前身的 `VOICE_PROGRAM`（前身 `converter.py:506`）。
- 新聲部的 `capo` 是 0。
- 名稱用預設的名稱加編號：「吉他 1」「吉他 2」「貝斯 1」「鼓 1」……（補充：7 弦吉他與 6 弦吉他共用「吉他」這個名稱的編號，4 弦與 5 弦貝斯共用「貝斯」）。
  - **補充**（#11）：只有一個也編號（「鼓 1」）。聲部的名稱是樂譜的內容、由伺服器寫入，所以基本名稱放在 `score-model` 的 `PRESET_BASE_NAMES`，編號是 `partNames`：接在樂譜裡同一個基本名稱的最大編號之後（已有「吉他 1」「吉他 3」時，新的是「吉他 4」）。選單裡的預設名稱仍在 `strings.ts` 的 `presets`。

Fretted 的調弦選項，依弦數套用：

| 選項 | 規則 |
|---|---|
| 標準 | 預設表的調弦 |
| Drop | 最低弦降全音（−2） |
| 降半音 | 每條弦 −1 |
| 降全音 | 每條弦 −2 |
| 逐弦自訂 | 每條弦各自設定 MIDI 音高（介面顯示音名，例如 E2） |

- **補充**（#11）：標準、Drop、降半音、降全音是 `score-model` 的 `tuningFor(option, strings)`；「依弦數套用」是以那個弦數的預設為標準：4 弦是貝斯 4 弦、5 弦是貝斯 5 弦、6 弦是吉他 6 弦、7 弦是吉他 7 弦。音名是 `pitchName`，中央 C（60）是 C4，黑鍵寫成升。

建立樂譜的對話框：

- 欄位：標題、聲部（預設表加上數量，同一種預設可以加好幾次）、拍號、速度。
  - **補充**（#11）：聲部一行一種預設，各有數量與（fretted 的）調弦；同一行的聲部調弦相同，要不同的調弦就再加一行。介面在 `apps/web/src/components/NewScoreDialog.vue`；超過上限時顯示提示、停用「建立」。
- 預設值：4/4、120、8 小節。
- **補充**：至少要選 1 個聲部；聲部上限同第 7.1 節；拍號與速度的範圍同 [`schema.md`](schema.md) 第 3 節。
- 建立由伺服器做：伺服器以參與者身分建立文件與初始內容（[`collab.md`](collab.md)）。

owner 在 2026-11-13 確認了預設表與這些預設值（[`README.md`](README.md) 的「owner 的裁定」）。

## 11. 上限

- 聲部：總共 16 個，其中非鼓聲部最多 15 個。
- 小節：1000 個（補充：所有會增加小節的 Command 都檢查）。
- 文字：見 [`schema.md`](schema.md) 第 13 節。
- 值的巢狀深度：64 層（補充，#102；第 1 節、[`schema.md`](schema.md) 第 13 節）。
