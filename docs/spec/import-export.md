# 匯入與匯出（M5）

標「補充」的是 spec 撰寫者保守補上的細節。

## 1. 通則

- 匯入、匯出都在瀏覽器端、在 `packages/score-render` 裡做（alphaTab 只在這裡出現，ADR 0003）。
- 匯出的品質綁在投影的完整度上：沒有投影的技巧就匯不出去。
- 第一張匯入匯出的票要做 round-trip 測試（第 4 節）。

## 2. 匯入（Import）

**Import** 是「alphaTab 模型 → `ScoreJSON`」的獨立函式，和 Projection 是兩個詞；Projection 仍然是單向的。

- 用 `ScoreLoader.loadScoreFromBytes` 讀檔（`alphaTab.d.ts:15848`）。
- 格式：GP3、GP4、GP5、GPX、GP7、MusicXML。
- 一律建立新樂譜：客戶端產生 `ScoreJSON`，`POST /api/scores/import`；伺服器用 zod 驗證後，以 `jsonToDoc` 建立文件。不做匯入到既有樂譜。
- 上限：聲部 16 個（非鼓聲部最多 15 個）、小節 1000 個、JSON 5 MB。**補充**：超過任何一項時不建立，顯示是哪一項超過；不自動截斷。
- 轉不過來的內容列在**匯入報告**；報告在建立前顯示，使用者確認後才建立（補充）。
- 匯入產生的 id 都是新的（`nanoid(10)`）。
- 「新增」選單的「匯入檔案」開檔案選擇（一份樂譜都沒有時，首頁中間也有「匯入」按鈕；[`library.md`](library.md) 第 1 節）；**補充**：檔案大小上限 20 MB（在讀檔前檢查）。

### 2.1 對照

| alphaTab 模型 | `ScoreJSON` |
|---|---|
| `score.title` | `title`（截到 100 字元，截斷時列入報告；空的時候用檔名，補充） |
| `score.artist` | `meta.artist`（截到 100 字元） |
| staff 的 `isPercussion` | `kind: "percussion"` |
| 有 `stringTuning` 而且顯示 TAB（`showTablature`）的 staff（#69 更正，見 2.2） | `kind: "fretted"`；弦數不在 4–7 時改成 pitched 並列入報告；`tuning` 是 `stringTuning.tunings`，第 1 弦在前；`capo` 是 `staff.capo` |
| 其他 | `kind: "pitched"` |
| `track.name` | `name`（截到 64 字元） |
| `track.playbackInfo.program` | `program` |
| pitched 的 staff 與第一小節的 clef（補充） | `staves`：G2 → `treble`，G2 加 8vb → `treble-8vb`，F4 → `bass`；其他譜號 → `treble` 並列入報告；超過 2 個譜表時只取前 2 個並列入報告 |
| `MasterBar` 的拍號 | `timeSig` |
| 小節開頭的速度 automation | `tempo`；小節中途的速度變化列入報告 |
| `Bar.keySignature`、`keySignatureType`（第一個不是鼓的 staff 的；#69 更正，見 2.2） | `keySig` |
| `isRepeatStart`、`repeatCount`、`alternateEndings` | `repeatStart`、`repeatEnd`、`voltas` |
| `section.text` | `section`（截到 64 字元） |
| `isAnacrusis`（只有第一小節） | `anacrusis` |
| fretted 音符 | `s<弦數 − note.string + 1>`、`fret`（超過 36 時丟掉並列入報告） |
| percussion 音符的 `percussionArticulation` | `p<id>` |
| pitched 音符 | `n<實際音高>`；`accidentalMode` 是強制升、降、重升、重降或本位時寫入 `spell`（#69 加上本位，見 2.2），其他情況不寫（投影時依調號決定，[`schema.md`](schema.md) 8.1） |
| 技巧欄位、fermata、漸強漸弱、圓滑線、裝飾音 | [`schema.md`](schema.md) 第 8 節投影對照的反向；支援範圍以外的列入報告（2.2） |
| 拍點的起點 | `at`：前面拍點的長度加起來。檔案裡什麼都沒有的時間不留拍點；和補上的休止完全相同的休止不寫（2.2） |
| `beat.lyrics` | 前四行是 `lyric`、`lyric2`、`lyric3`、`lyric4`（各截到 32 字元）；第五行以後列入報告（補充，和弦與歌詞；2.2） |
| `beat.chord` | `chord`（補充，和弦與歌詞；2.2） |
| `beat.text` | `text`（截到 64 字元） |
| `beat.dynamics` | `dynamic`：ppp → `pp`、fff → `ff`，其他照名稱（補充） |
| 聲線 | 每個譜表取前 2 條聲線；更多的列入報告 |

- **補充**：bend 轉成最接近的支援形式：依 `bendType` 對應 `bend`、`bendRelease`、`preBend`、`preBendRelease`（`Custom`、`Hold`、`Release`、`PrebendBend` 取最接近的一種並列入報告），半音數取 bend points 的最大值換算後四捨五入，夾在 1–4。
- 列入報告的「不做」項目（[`schema.md`](schema.md) 第 3、8 節）：D.S.、D.C.、Coda、Fine 等跳躍，小節中途變速或變拍，swing feel，速度文字，搖桿、tremolo picking、trill、自由推弦曲線、指法、flam、roll、choke，cue 音符、踏板、ottava、跨譜表連桿、斜線節奏譜，移調樂器。
- 多小節休止在 alphaTab 的模型裡本來就是一個個小節，照常匯入。

### 2.2 實作（#69）

寫法在 `packages/score-render/src/importScore.ts` 的 `importScore(bytes, fileName)`，回傳 `{ ok: true, score, report }` 或 `{ ok: false, failure }`。

- **failure**：`fileTooLarge`（超過 20 MB，讀檔前檢查）、`unreadable`（alphaTab 讀不了）、`tooManyParts`、`tooManyNonDrumParts`、`tooManyBars`、`tooLarge`（JSON 超過 5 MB）、`invalid`（產生的 `ScoreJSON` 沒通過 `importedScoreSchema`；是這裡的錯，不是檔案的）。數量在轉換前檢查，5 MB 在轉換後檢查。
- **報告**：`ImportReportItem` 是 `{ loss, count, bars }`，`loss` 是 `IMPORT_LOSSES` 之一（代碼，介面文字由 `strings.ts` 對照），`bars` 是發生的小節（從 1 起算，排序、不重複；整份或整個聲部的事是空陣列）。
- **聲部種類**（更正 2.1）：alphaTab 讀 Guitar Pro 6–8 時，會替只有五線譜的譜表補上吉他的調弦（`_assignFingeringForGp6`，為了算指法），而 Guitar Pro 3–5 的每個 track 都有弦。所以「有 `stringTuning`」分不出 fretted：改成「有 `stringTuning` 而且 `showTablature`」。我們自己匯出的 pitched 聲部不顯示 TAB，讀回來仍是 pitched；GP5 的鋼琴 track 只顯示五線譜時也是 pitched，音高取 `realValueWithoutHarmonic`。
- **拼寫**（更正 2.1）：本位（`ForceNatural`）也寫入 `spell`（白鍵的字母）。理由：GP7 會寫出每個音的升降記號，介面輸入的音一律有 `spell`（[`schema.md`](schema.md) 8.1），不寫本位的話，這些音 round-trip 後就少了 `spell`。反過來，沒有 `spell` 的音匯出 GP7 再讀回來時，會帶上它畫出來的拼寫（預設拼寫）；畫法相同，只是之後改調號時不再跟著變。
- **力度**：只在一條聲線裡力度改變的拍點寫 `dynamic`（開頭是 alphaTab 的 `f`），因為 alphaTab 每個拍點都有當時生效的力度。ppp、fff 照 2.1；pppp 以下、ffff 以上取 pp、ff 並列入報告；sf、fz 等不改變生效的力度，列入報告。
- **調號從哪個譜表讀**（更正 2.1）：第一個不是鼓的譜表（全部是鼓時才用第一個）。理由：鼓譜表沒有調號，alphaTab 讀成 C 大調；MusicXML 每個 part 有自己的 `<key>`，第一個 part 是鼓時，照原文會把整份讀成 C 大調。測試：`importExport.test.ts` 的「the key of a bar is that of the first staff that is not a drum staff …」。
- **只顯示五線譜的吉他、貝斯**：照上面的規則讀成 pitched，調弦與格號不保留。GP6–8 裡每個只有五線譜的譜表讀出來都有調弦（我們自己匯出的 pitched 聲部也是），分不出原本是不是弦樂器，所以只在 program 是 General MIDI 的吉他或貝斯（從 0 起算 24–39）時列入報告，代碼 `tablatureHidden`；鋼琴、人聲等不列。
- **速度與調號**：第一小節一律寫 `tempo`（和新樂譜一樣），之後只在改變的小節寫；`keySig` 只在和 C 大調或前一個生效的調號不同時寫。小節開頭有多個速度 automation 時取最後一個；速度夾在 20–400，超出時列入報告。
- **聲線**：每個譜表的第一條聲線一律寫出，第二條只在有拍點時寫出（和 `docToJson` 相同）。alphaTab 的 `isEmpty` 拍點不寫，但它佔的時間照算。
- **位置與休止**：每個拍點從前一個結束的地方開始。小節裡的休止如果和補上的休止（[`schema.md`](schema.md) 第 6 節）一模一樣而且沒有記號，就不寫；整條聲線都是這樣時，讀成空的聲線。時值不在 `ScoreJSON` 支援的範圍裡的拍點列入報告（`duration`、`dots`、`tuplet`），但仍佔原本的時間，後面的拍點不移動。全是休止而超出小節結尾的拍點丟掉。
- **連音的組**：拍點記著自己是哪一組（[`schema.md`](schema.md) 第 6 節）。檔案說得出哪些音是一組時照它說的，沒說的才從長度算一次（`grouped`）。各種格式記了什麼：
  - **MusicXML** 在一組的第一個音寫 `<tuplet type="start">`、最後一個音寫 `<tuplet type="stop">`（`<notations>` 裡），每個音另有比例（`<time-modification>`）。alphaTab 不讀 `<tuplet>`，所以 `importScore.ts` 的 `preparedXml` 在交給它之前，把開始與結束改寫成那個音的符桿方向帶過去：樂譜沒有符桿方向，匯入不用它（`load`）。壓縮的 `.mxl` 與 timewise 的檔案也一樣。
  - **GP5** 的每個拍點有「連音括號從這裡開始」（`0x200`）與「到這裡結束」（`0x400`）兩個旗標，alphaTab 讀過不用；`load` 用同一個辦法帶過去。
  - **GP3、GP4** 只有連音的數字，**GPX 與 GP7**（GPIF 的 `<Rhythm><PrimaryTuplet num den>`）只有比例，沒有任何地方記哪些拍點是一組；Guitar Pro 自己也是從長度算出括號。從長度算的規則（[`schema.md`](schema.md) 第 6 節）在 alphaTab 仿 Guitar Pro 的規則分得出完整的組時結果相同：長度都相同的滿 `actual` 個，長短不一的到第一個普通音值的長度。只在那樣會剩下不成一組的拍點時不同，這時繼續到整組完整。
  - 檔案說的不成一組就不採用，照長度算：缺開始或結束、開始與結束在同一個音、中間換了比例、開頭或結尾不在普通音值到得了的位置（被截斷的，或巢狀的內層；樂譜沒有巢狀連音）。中間有空的時間（那個音在另一個譜表、是 cue 音符，或檔案用 `<forward>` 跳過）時，整組的長度正好是這個比例的一組該有的（`normal` 個普通音值）才採用，空的補連音的休止；否則照長度算。另一個譜表上落單的音沒有標記，往前往後補到一整組。
  - 我們匯出的 GP7 在每組最後一個拍點帶著「符桿到這裡斷開」（3.1），整串都對得上時照它分組，所以自己匯出的檔案讀回來組不變；別的軟體寫的檔案在組中間斷開符桿時，也可能照它分成兩組。
  - 測試：`packages/score-render/tests/fileTuplets.test.ts`（檔案說的組，與 alphaTab 規則的對照）、`tuplets.test.ts`（自己匯出的檔案）。
- **裝飾音**：拍點前的裝飾和弦讀成 `grace`（每個拍點一個）；前面有好幾個時留最後一個，其餘、以及沒有可用音符的列入報告（`grace`）。
- **圓滑線**：從一個拍點的音連到同一條聲線後面拍點的音時，路上的每個拍點（最後一個除外）寫 `slur`。連到另一條聲線、從裝飾音連到自己的拍點、或和另一條首尾相接而會併成一條的，列入報告（`slur`）。
- **漸強漸弱**：寫在它蓋到的每個拍點上；只有落在沒有拍點的時間時列入報告（`crescendo`）。
- **fermata**：依小節內的時間讀，每個譜表在那個時間開始的一個音寫 `fermata`；沒有音時寫在一個休止上，優先選沒有連結線、圓滑線、hammer-on／pull-off 或滑音越過的，其次選最長的，因為寫下的休止會切斷越過它的線（弱起小節裡補上的休止不會），也決定弱起小節的長度；那個時間沒有拍點開始時列入報告（`fermata`）。長、短等其他種類讀成一般的 fermata，並列入報告（`technique`）。
- **MusicXML 的時間**：alphaTab 1.9 不理會小節裡第一個音之前的 `<backup>`，也不替 cue 音符留時間。`importScore` 讓 alphaTab 讀改寫過的文字（`preparedXml`），讓後面的音站在對的位置（`.mxl` 也是）；cue 音符本身不讀，列入報告（`cue`）。
- **音符**：dead note 的格號是 0 時不寫 `fret`（和介面在空弦上做出的 dead note 相同，投影也一樣用 0）；`beat.tap` 寫在拍點每個音符上；重音的 `Normal`、`Heavy`、`Tenuto` 讀成 `accent`、`marcato`、`tenuto`；鼓沒有的（例如 tenuto）列入報告（`technique`）。
- **鼓**：音符的 `percussionArticulation` 是 track 的 `percussionArticulations` 的索引（索引超出時才是 articulation id）；鍵是那個 articulation 的 `id`。連結線照讀。
- **段落**：`section.text` 是空的時取 `section.marker`（MusicXML 的 rehearsal 在那裡）。
- **標題與 artist**：alphaTab 讀 MusicXML 時把空白換成不換行空白（`_sanitizeDisplay`），匯入換回一般空白。
- **補充**（和弦與歌詞）：**歌詞**，pitched 與 fretted、每條聲線都讀，四段；鼓的歌詞（`lyricOnUnpitched`）與第五段起（`lyricLines`）列入報告。裝飾音的歌詞併到它的拍點。Guitar Pro 3 到 5 的歌詞是整個聲部一段文字，一個拍點一個音節；那裡的裝飾音是音符的效果、不是拍點，不佔音節（alphaTab 1.9 會給它一個，後面的全部提早一拍，所以讀檔時跳過它）。
  - 檔案裡空的一行可能只是那一段在這裡沒有字，所以只有整個拍點每一行都空、而且檔案寫了歌詞時，才讀成延長（`""`），寫在整個聲部裡有字的那幾段；其他空的行不寫。
  - MusicXML（`musicXmlWords.ts`，在 alphaTab 讀之前改寫文字）：`syllabic` 是 `begin` 或 `middle` 的音節結尾加 `-`；`number` 是數字時就是第幾段，不管哪一段先出現（alphaTab 照出現的順序），是名稱時照出現的順序排進空的段；一個音上以 `<elision>` 相連的兩個音節是一個（沒寫連接的字時用 `‿`）；只有 `<extend>` 的是空的音節。
- **補充**（和弦與歌詞）：**和弦名稱**（`fileChords.ts` 的 `usualChordName`）寫成這裡的寫法（[`schema.md`](schema.md) 6.1）：升降記號改成 `#`、`b`；`△` → `maj7`、`ø` → `m7b5`、`°` 與 `○` → `dim`、`7M` → `maj7`、小三和弦加大七是 `m(maj7)`；`major`、`minor` 等整個字、全形字、中間的空白也整理。只在改寫後是同一個和弦、或原本讀不懂而改寫後讀得懂時才改；讀不懂的（`N.C.`、`Riff A`）照原樣，換行與連續空白併成一個空白。超過 32 字元時截斷並列入報告（`chordTruncated`）。
- **補充**（和弦與歌詞）：**指法圖**是 Guitar Pro 的和弦圖或 MusicXML 的 `<frame>`，經 `chordDiagram` 檢查。弦數和聲部的和弦弦數（`chordTuning`）不同、或五格裡放不下時，只留名稱並列入報告（`chordDiagram`）。檔案沒有圖、設成不顯示、或沒有一條弦彈時，只有名稱，不列入報告。
- **補充**（和弦與歌詞）：**和弦的位置**。列入報告的都是 `chord`。
  - Guitar Pro 的和弦在拍點上，每條聲線都讀；裝飾音上的移到它的拍點，那裡已有另一個和弦時略過並列入報告。鼓的、沒有名稱的、和聲部的和弦表對不上的，略過並列入報告。
  - MusicXML 的 `<harmony>` 由 `musicXmlWords.ts` 自己讀，並從交給 alphaTab 的文字裡拿掉：alphaTab 1.9 把它掛到下一個讀到的拍點（可能是別的聲線、小節或聲部），兩個相連時只留後一個，也漏掉 `<degree>`、`<bass>` 的一部分。名稱由 `root`、`kind`、`degree`、`bass` 組成（`C/G`、`Cm7b5`、`C7(b9,#11)`）；沒有 `degree` 而 `kind` 的 `text` 說的是另一個和弦時用 `text`；`use-symbols="yes"` 時 `text` 只是符號後面的部分，前面補上那一種和弦的符號（`minor-seventh` 加 `text="7"` 是 `Cm7`，不是 `C7`）；`sus2`、`sus4` 加上 7、9、11、13 音寫成 `C7sus4`、`C9sus4` 等；`none` 是 `text` 或 `N.C.`。只有 `<function>`、`<numeral>` 而沒有根音與 `text` 的沒有名稱。
  - MusicXML 的移調樂器（`<transpose>`）：音符讀成實際音高，所以和弦的根音與低音也照同一個音程移動（降 B 調樂器寫的 `D` 是 `C`）。它的指法圖是照寫的和弦按的，略過並列入報告（`chordDiagram`）；TAB 上的照留。
  - `<harmony>` 站在小節的某個時間（加上 `<offset>`）與譜表：那裡有拍點開始時放在上面；在休止或沒寫東西的時間中間時，休止在那裡切開。弱起小節只到檔案裡最後一個音或休止結束的地方，之後的和弦不會把它拉長；整小節休止也在那裡結束，上面有和弦時也一樣。都不行時（一個音的中間、弱起小節結束之後）移到同一小節最近的拍點，那裡已有和弦就略過，兩種都列入報告。不會跑到別的小節或聲部。
  - 同一個拍點的第二個和弦略過並列入報告；名稱相同時不算。
  - 測試：`packages/score-render/tests/importWords.test.ts`。

### 2.3 建立新樂譜（#70）

- **介面**：「新增」選單的「匯入檔案」開檔案選擇，匯入的樂譜放進目前的資料夾（`.gp`、`.gp3`、`.gp4`、`.gp5`、`.gpx`、`.musicxml`、`.xml`、`.mxl`）。選好檔案後開「匯入檔案」對話框（`apps/web/src/components/ImportScoreDialog.vue`）：先檢查 20 MB（`MAX_IMPORT_FILE_BYTES`，在讀檔前），再以動態 import 載入 score-render 讀檔（樂譜庫的頁面一開始不帶 alphaTab，畫第一張縮圖或匯入時才載入；為此 zod 的 jitless 設定改成 vite alias，見 [`security.md`](security.md) 第 7 節）。讀完顯示標題、artist、聲部數與小節數，以及匯入報告（每一項是代碼的文字、幾處、在哪些小節；超過 8 個小節時列前 8 個加總數）；報告是空的時說「所有內容都能轉換」。按「建立樂譜」才送出，成功後打開新樂譜。讀不了或超過上限時只顯示原因（`strings.importScore.failures`），沒有建立按鈕。
- **`MAX_IMPORT_FILE_BYTES`** 定義在 score-model（score-render 照舊匯出），介面文字讀它時不必載入 alphaTab。
- **伺服器**：`POST /api/scores/import` 的 body 上限是 `IMPORT_BODY_LIMIT`（5 MB 加 `BODY_MARGIN` 64 KB，`apps/server/src/limits.ts`；fragment 的上限也改用 `BODY_MARGIN`），超過時 Fastify 在讀完 body 之前回 413 `payload_too_large`。body 以 `parsePlain` 讀（只留自有欄位、`__proto__` 鍵與超過深度上限的值都不通過），驗證是 contracts 的 `importScoreRequest`：`importedScoreSchema`（聲部、小節、5 MB）加上 `schemaVersion` 必須是目前的版本（`jsonToDoc` 只寫這個版本）。不通過時回 400 `invalid_request`，不建立任何東西。通過後以 `writableCopy` 的複本，和新增樂譜同一條路（`makeScore`）：建立 `scores` 列（標題與 artist 寫入）與 Owner 成員，再以參與者身分（`collab.change`）用 `jsonToDoc` 寫入文件；寫入失敗時刪掉這一列。
- **標題**（更正 2.1 的「空的時候用檔名」）：`importScore` 先去掉標題前後的空白，剩下空的時用檔名：去掉副檔名後再去掉前後空白；這樣是空的（例如 `.gp`）時用整個檔名去掉前後空白。最後截到 100 字元（截斷時列入報告）。檔名整個是空白時沒有標題可用（`invalid`），所以介面在檔名整個是空白時改傳 `strings.score.untitled`（「未命名」，和讀到空標題時顯示的相同）。伺服器與 `importScore` 用同一個 `importedScoreSchema`：標題 1–100 字元、不能只有空白（和建立樂譜相同，[`schema.md`](schema.md) 第 2 節），不通過時回 400。
- **上限的數字**：報告文字裡的速度範圍、反覆次數、弦數、譜表數、格數取自 score-model 的 `TEMPO_RANGE`、`MAX_REPEAT`、`STRING_COUNTS`、`MAX_STAVES`、`MAX_FRET`（schema 與 `importScore` 也用它們），不另外寫死。
- **alphaTab 的 log**：讀不了的檔案是一個答案（`unreadable`），不是頁面的錯誤；`importScore` 讀檔時把 alphaTab 的全域 log level 設成 `None`，讀完放回。

## 3. 匯出

- `projectScore` 加上 `Gp7Exporter`，或 `MidiFileGenerator`；前身 `frontend/src/score/exporters.ts:7-16` 有寫法。
- 格式：GP7、MIDI。任何成員都可以用（包含 Viewer），訪客不行（介面沒有按鈕，不是安全邊界）。
- GP7 匯出會寫入拍點上的歌詞（`alphaTab.core.mjs:77553-77558`）。
- 不做 PDF、列印、圖片匯出。
- **補充**：檔名是樂譜標題加 `.gp` 或 `.mid`，把檔名不允許的字元換成 `_`；標題是空的時用「未命名」。
- **補充**：Mixer 的設定（靜音、獨奏、音量、速度）不套用到匯出；匯出的是樂譜本身。MIDI 匯出不含節拍器與預備拍。

### 3.1 實作（#69）

寫法在 `packages/score-render/src/exportScore.ts`：`exportGp7(json)`、`exportMidi(json)`，都回傳 `Uint8Array`。檔名由 #71 決定。

- **MIDI**：和播放器同一個投影（`projectScore`）、同一個 `MidiFileGenerator`，handler 用標準 MIDI 檔的模式（`AlphaSynthMidiFileHandler(file, true)`）：不寫 alphaTab 自己的休止與節拍器事件，per-note bend 改成聲道的 pitch bend。0 個小節或 0 個聲部時是沒有音符的 MIDI 檔（alphaTab 對這種模型會丟例外，所以不呼叫 generator）。測試比對匯出檔的 note on/off 與播放器模式的產生結果（`importExport.test.ts`）。
- **GP7**：投影之外再補兩件只有檔案需要的事：`score.artist`（畫譜時不設，免得畫出作者）；旋律的空音節（melisma）寫成 `beat.lyrics = [""]`，讀回來才是 `""`（畫譜時照 [`schema.md`](schema.md) 第 6 節不寫）。
  - **補充**（和弦與歌詞）：四段歌詞與和弦（名稱、指法圖）都寫進檔案。GP7 分不出「延長」與「沒有字」，所以整個拍點沒有字時，延長寫到它最後一段為止，讀回來是聲部裡有字的每一段都延長；同一個拍點有另一段唱著字時，延長讀回來是沒有寫。
  - **補充**（和弦與歌詞）：指法圖有三條以上的封閉時，alphaTab 1.9 的 GP7 writer 與 reader 用的名稱對不上，第三條遺失；圖上的格號都在。
- **連音的組**：GP7 沒有記組的地方。投影在每組最後一個拍點設 `beamingMode = ForceSplitToNext`（符桿不連到下一個拍點），alphaTab 的 writer 會寫進檔案；連音之間本來就不連符桿，畫出來一樣。
- **休止**：檔案裡沒有「沒寫東西的時間」，所以補上的休止照寫；讀回來時再略掉（2.2）。重疊的拍點在檔案裡只能一個接一個，後面的（和它的 fermata）讀回來會往後移。
- **fermata**：GP7 把它記在小節的某個時間上。落在七連音裡或 64 分音符的位置時，alphaTab 的 writer 寫不出來，會遺失。
- **畫面上沒有、但檔案裡有的**：alphaTab 不在 TAB 上畫圓滑線、accent、tenuto；匯出的檔案照樣帶著。
- **GP7 的調號**：GP7 一個小節只有一個調號，alphaTab 從整份的第一個譜表寫出。投影的鼓譜表不帶調號（C 大調，免得畫出升降記號），所以第一個聲部是鼓時，檔案裡就沒有調號了。匯出時把鼓譜表的調號也設成當時生效的調號（只在匯出用的投影上）。
- **GP7 的鼓**（alphaTab 1.9 的問題）：投影讓鼓的音符直接帶 articulation id、track 沒有自己的 articulation 清單。這時 alphaTab 的 GP7 writer 寫出整套鼓組，卻把 id 當成清單的索引寫進音符，讀回來變成別的鼓（hi-hat 42 變成清單第 43 個的 agogo）。所以匯出前把每個鼓的音符用到的 articulation 登記到 track（`getOrRegisterPercussionArticulation`），音符改帶索引。alphaTab 的鼓組表不公開，每次匯出有鼓的樂譜時，用同一份 settings 把「一個沒有清單、只有一個空小節的鼓聲部」匯出再讀回來取得（`drumKit`），不跨呼叫快取。

### 3.2 介面（#71）

- 匯出選單是 `apps/web/src/components/ExportMenu.vue`，檔案的產生、命名與下載在 `apps/web/src/exportFile.ts`（`exportName`、`exportedFile`、`saveFile`）。
- 位置：寬版（兩種編輯視圖與寬版的 Read view）在工具列，Mixer 按鈕旁，一個「匯出」的下拉選單；窄螢幕的 Read view 在「選項」抽屜裡，直接列出兩種格式（抽屜會捲動，不放下拉）。訪客的頁面不畫這個元件。
- 匯出的是最近一次畫出的樂譜（`readScore` 的結果，和投影用的同一份），在瀏覽器裡產生，用 Blob URL 加 `<a download>` 交給瀏覽器存檔，不送到伺服器。
- **補充**：檔名不允許的字元是 Windows 保留的 `< > : " / \ | ? *` 與控制字元（U+0000–U+001F、U+007F）。MIME：GP7 是 `application/octet-stream`（沒有註冊的類型），MIDI 是 `audio/midi`。
- **補充**：alphaTab 寫檔時丟例外時不下載，在樂譜上方的通知顯示「匯出失敗，請再試一次」。
- 選了格式之後鍵盤回到譜面，和工具列其他按鈕一樣。
- e2e 在 `apps/web/e2e/export.spec.ts`：攔截 Playwright 的 `download` 事件；GP7 用 `importScore` 讀回比對聲部、小節數與音符，MIDI 檢查檔頭 `MThd`。

## 4. Round-trip 測試

M5 第一張匯入匯出的票必須做：

- 對 GP5、GP7、MusicXML 的樣本做「匯入 → `ScoreJSON` → 投影 → 匯出 → 再匯入」。
- 斷言支援範圍內的內容不變；不支援的內容列進匯入報告。
- 設計時沒有實際跑過 alphaTab 的匯入匯出，所以這是確認檢查（[`testing.md`](testing.md)）。
- **補充**：樣本檔不從網路下載，由這張票自己產生並放進 repo：GP7 用 alphaTab 從一份 `ScoreJSON` 匯出；MusicXML 手寫一份小的 XML；GP5 用一支小的 Python 腳本以 PyGuitarPro 寫出一次（前身 `gp5_writer` 的做法），把產生的檔案提交成 fixture，腳本與執行方式寫在樣本旁的 README。
