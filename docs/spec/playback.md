# 播放、混音、MIDI 聲道

標「補充」的是 spec 撰寫者保守補上的細節。

## 1. Mixer（混音）

Mixer 只存在每個成員的本機（localStorage），不屬於樂譜（`CONTEXT.md`、`types.ts:72-75`）。

| 設定 | 範圍 | 存在哪裡（補充） |
|---|---|---|
| 各聲部的靜音、獨奏、音量 | 音量 0–1，1 是樂譜寫的音量（`ScorePlayer.setVolume`） | 每份樂譜一份：`studio.mixer.<scoreId>`，以聲部 id 為鍵 |
| 播放速度 | 補充：0.25–1.5，間隔 0.05；1 是樂譜的速度 | 同上 |
| 循環 | 由選取範圍決定，不存 | — |
| 節拍器開關 | 開／關 | 全站共用：`studio.playback` |
| 預備拍（一小節）開關 | 開／關 | 全站共用 |
| 播放中修改的行為 | (a) 或 (b)，見第 3 節 | 全站共用 |
| 聲音延遲的校正 | 0–700 ms，開／關，見第 10 節 | 全站共用：`studio.calibration` |

- owner 在 2026-11-13 確認保留節拍器與預備拍（[`README.md`](README.md) 的「owner 的裁定」）。
- 窄螢幕的 Read view，混音面板收在抽屜裡（[`views.md`](views.md)）。
- 訪客也可以用 Mixer（本機設定，不影響任何人）。
- **補充**（#33）：實作在 `apps/web/src/mixer.ts`。`studio.mixer.<scoreId>` 的值是 `{ parts: { [partId]: { mute, solo, volume } }, speed }`；和樂譜寫的一樣（不靜音、不獨奏、音量 1）的聲部不寫進去；被刪掉的聲部保留它的紀錄，復原刪除時混音跟著回來。`studio.playback` 的值是 `{ metronome, countIn, whilePlaying: "a" | "b" }`。讀不懂的值當成預設（聲部照樂譜、速度 1、節拍器與預備拍關、(a)）。
- **補充**（#33）：介面：編輯視圖與寬版 Read view 是工具列的「混音」按鈕打開的側邊面板（`F10` 也開關它；右側一次只開一個面板，[`views.md`](views.md) 3.2）；窄螢幕 Read view 在抽屜裡（縮放的下面）。面板列出各聲部的靜音、獨奏、音量（0–100%，間隔 5%）、播放速度、循環（編輯視圖顯示目前選取的小節；Read view 沒有這一列）、節拍器、預備拍、播放中修改的行為。
- **補充**（#33）：和其他聲部共用聲道的聲部（兩個以上的鼓聲部；超過 15 個非鼓聲部時第 15 個以後的）在名稱旁標 `*`，面板下方說明「靜音、獨奏與音量會一起作用在那些聲部上」。共用與否由 score-render 的 `sharesChannels`（用 `channelsOf`）決定，殼不自己算聲道。

## 2. `ScorePlayer` 的增補

- `setMetronome(on: boolean)`：對應 alphaTab 的 `metronomeVolume`（`AlphaTabApiBase`，`alphaTab.d.ts:1118-1150`；預設關閉）。**補充**：開是 1，關是 0。
- `setCountIn(on: boolean)`：對應 `countInVolume`（同上；預設關閉）。**補充**：開是 1，關是 0。
- **補充**（#129、#132）：`ScorePlayer.state` 是 `"loading" | "paused" | "playing" | "failed" | "unavailable"`。`"unavailable"` 只出現在瀏覽器沒有 Web Audio 時，建立時就是這個值、之後不變（不會經過 `onState`，殼建好引擎要先讀一次 `state`）；`"failed"` 是音色檔拿不到，`ScorePlayer.retry()` 重新下載；細節都見 4.1。能不能按播放、停止由 score-render 的 `playerUsable(state)` 判斷（paused 或 playing），殼不自己列狀態。
- `heard`、`onHeard(listener)`：聽到的位置，給畫面用（第 9 節）。`position`、`onPosition` 是交給音訊系統的位置，給播放的控制用。
- 預備拍是一小節；從游標小節開始播放時，預備拍用不用起點小節的拍號，由人工試聽判定（[`testing.md`](testing.md) 的人工項目）。

## 3. 播放中修改

兩種行為都做，用 Mixer 的本機設定切換。

| 模式 | 行為 |
|---|---|
| **(a)**（預設） | 停止輸入 400 ms 後重新產生聲音（`apps/web/src/sound.ts` 的 `SOUND_DELAY`）；播放會中斷約 75–117 ms（`spike-report.md:258`），然後從原位置接著播 |
| **(b)** | 播放中不呼叫 `player.load()`；在暫停、停止、或循環回頭（播放位置倒退）時才呼叫，並顯示「播放的是修改前的內容」 |

- **補充**（#33）：「何時呼叫 `load()`」是 `apps/web/src/sound.ts` 的 `soundUpdates`（`SOUND_DELAY` 也在那裡），用假的 `ScorePlayer` 與假時鐘在 `apps/web/tests/sound.test.ts` 測試。細節：
  - (b) 在暫停中的修改，和 (a) 一樣 400 ms 後產生聲音；400 ms 到時已經在播放，就改成等暫停、停止或倒退。
  - 「倒退」是播放中回報的位置比上一次小（循環回頭、往回跳）。停止在播放器看來也是 paused，一樣算一次。
  - 結構操作是新模型，alphaTab 自己重新產生整份聲音，(a)、(b) 都一樣；之前等著的內容修改也包含在裡面，提示跟著消失。
  - 播放中從 (b) 換成 (a)：等著的修改 400 ms 後產生；從 (a) 換成 (b)：播放中就改成等。
- **補充**（#33）：聲音換好之後，播放回到的是**音樂上的同一個位置**（小節 id、第幾次播到、小節內的 tick），不是同一個 tick：設反覆、改拍號、在前面插入小節都會讓之後的小節換到別的 tick。這段期間殼讀到的 `position` 也已經換成新聲音的 tick（新模型的 tick lookup 在拿到模型時就建好了）。那個小節不在了，才退回原來的 tick。產生期間成員跳到別處（`seek`、停止），就以那裡為準。聲音換好、跳回去的同時，`position` 就是新的位置，不等 alphaTab 回報；停止也一樣，`position` 立刻是循環的起點（沒有循環就是 0）。
- 預設 (a)。是否改成 (b)，由人工試聽判定，不擋其他票。試聽步驟見人工判定票 #41（`docs/spike-report.md` S5 一節的「請你聽一次」是 M0 當時在 `/local` 上的做法，#37 已移除那一頁）。
- **補充**：「修改」包含自己的與其他成員送來的修改，規則相同。
- 編輯視圖用「就地換小節」：alphaTab 看到的是同一份 `Score`，不會每次按鍵都自己重新產生聲音並停止播放（ADR 0003，`spike-report.md` S5）。
- alphaTab 1.9 的 `loadMidiForScore()` 會讓播放器停下來並回到開頭，所以 `load()` 記下當時的 tick 與是否在播放，重新產生後跳回那個 tick 再播放（`spike-report.md` S5）。
- 監聽器只在建構時訂閱一次，不在處理函式裡再訂閱或再呼叫 `loadMidiForScore()`（`alphaTabEngine.ts:105-107`）。

## 4. 播放的起點、循環與跟隨

| 視圖 | 點譜面 | 播放的起點 | 循環 | 自動跟隨 |
|---|---|---|---|---|
| 可編輯視圖、唯讀編輯視圖 | 只移動 Cursor（`enableSeekToClick = false`、`enablePlaybackRangeSelection = false`） | Cursor 所在小節的開頭 | 有選取時，以選取範圍當循環區間 | 成員按鍵或手動捲動時暫停，直到下一次按播放 |
| Read view | 移動播放位置（補充：不自動開始播放）；一起播放時是移動所有人的（第 8 節） | 目前的播放位置 | 沒有選取，所以沒有循環（補充） | 一直跟隨 |

- 循環區間（補充）：選取蓋住的那段時間（`selection.ts` 的 `selectionRange`），從它的開頭到結尾，和選了幾個譜表無關；弱起小節只到它實際播到的長度。
  - **補充**（#33）：`ScorePlayer.loopOf(selection)` 依目前的聲音算出這個區間（有反覆時取第一次播到的位置；第一次聲音產生前是 null）。殼在選取改變、每次排版完成、每次 `load()` 完成後重新算，交給 `setLoop`；沒有選取就是 `setLoop(null)`。一樣的區間再設一次什麼都不做。
  - **補充**（#33）：設了新的循環，原本在區間內的播放位置不動，在區間外的移到較近的一端（alphaTab 自己會跳到起點，引擎再跳回來）；`seek` 一律夾在區間內，停止回到區間的起點。播放的起點仍是游標所在小節的開頭，夾在區間內；游標通常是選取的 focus，也就是區間的一端。
  - **補充**（#33）：alphaTab 在循環結尾先回報到達（或超過）結尾的位置才跳回起點；引擎把這種位置當成區間的最後一個 tick，工具列不會閃過區間後面的小節。alphaTab 的 worker 每次換新聲音都會忘掉循環（`MidiFileSequencer.loadMidi` 換掉整個狀態），引擎在每次 midiLoaded 時重新給一次。
  - **補充**（#33 審查）：新聲音的 tick 可能移動（設反覆、改拍號），而殼重算循環（排版完成時）與 midiLoaded 誰先到不一定。引擎記住循環在音樂上的起點與最後一個 tick（和播放位置一樣，以小節 id、第幾次、小節內偏移表示），midiLoaded 時用新聲音的 tick 換算，再送給 alphaTab、再把播放位置夾進去；殼之後再設同一個區間就什麼都不做。殼若已經在新聲音的 tick 下設過，就不換算。兩種先後都在 `engine.test.ts` 測。
- 畫出來與跟隨的是**聽到的**位置（第 9 節）。
- 跟隨由殼自己做：`ScoreRenderer` 有「由播放位置（tick）查座標」的方法 `boundsAtTick`（alphaTab 的捲動已經關掉，`alphaTabEngine.ts` 的 `ScrollMode.Off`；見 4.1）。
- **補充**：`Space` 是播放／暫停（[`keymap.md`](keymap.md)）。
- iOS 第一次播放要在使用者的手勢裡啟動音訊；實機確認是人工項目。

### 4.1 編輯視圖的播放（#31）

- 介面：`ScoreRenderer.boundsAtTick(tick)` 回傳那個 tick 正在播的拍點，高度是它所在的整個 system（`MasterBarBounds.realBounds`）；在小節的起點，就是那個小節的第一個拍點，補上的休止也算。`ScorePlayer.tickOf(barId)`、`barAt(tick)` 在小節與 tick 之間換算，`onFinished` 在播到譜尾、停下來時呼叫（循環的結尾不算）。這些都讀 alphaTab 產生聲音時建的 tick lookup，所以有反覆記號時，小節是照它「聽起來」的位置找；三者在第一次的聲音產生前回傳 null。拍點則從目前的排版找，所以剛改過、聲音還沒重新產生的小節也畫得出來。
- **補充**：換新模型時，alphaTab 在拿到模型的同時就建好新的 tick lookup（聲音由 worker 之後才產生），所以第一次的聲音產生之後，`tickOf`、`barAt` 不會再回傳 null。
- **補充**：播放位置由殼畫在疊層裡（`data-playhead`），和其他疊層一樣避開保留區域；alphaTab 自己的播放游標關掉（`enableCursor = false`）。
- **補充**：工具列有「播放／暫停」（同一個按鈕）、「停止」，載入音色時顯示「音色載入中…」，播放或暫停中顯示「第 N 小節」（小節序號從 1 起算，`data-bar`）。按完工具列的按鈕，鍵盤焦點回到譜面。
- **補充**（#129）：瀏覽器沒有 alphaTab 1.9 建播放器需要的東西時（沒有 `Worker`、沒有 `AudioContext`／`webkitAudioContext`，或既沒有 `ScriptProcessorNode`、也不是「安全來源加 `AudioWorkletNode`」；輸出節點的條件照 alphaTab 的 `createWorkerPlayer`；`Worker` 與 audio context 是多檢查的兩項，少了它們 alphaTab 也會失敗，只是較晚、而且記錯誤，所以判斷結果一致；`alphaTabEngine.ts` 的 `canPlaySound`，升 alphaTab 版本時要重新核對），引擎不交給 alphaTab 建播放器（`PlayerMode.Disabled`，alphaTab 因此不記錯誤），`ScorePlayer.state` 從一開始就是 `"unavailable"`，之後不變；`load()` 立即完成，播放、暫停、停止、跳位都不做事。譜面照常畫、照常打譜。工具列（編輯視圖與 Read view）的「播放」「停止」停用，顯示「這個瀏覽器無法播放聲音」（`data-player="unavailable"`）。真實的 Safari、Chrome、Firefox 都有 Web Audio；目前碰得到的是 Windows 上的 Playwright WebKit。樂句預覽本來就不建播放器（`soundFont: null`，第 7 節），不受影響。
- **補充**（#132）：音色檔拿不到時（下載中途斷網、伺服器回錯誤狀態、或內容讀不懂；alphaTab 1.9 三種都只由播放器的 `soundFontLoadFailed` 回報，API 當成 error，而且自己不會再試），`ScorePlayer.state` 變成 `"failed"`，工具列顯示「音色載入失敗」（`data-player="failed"`），「播放」按鈕換成「重試」，「停止」停用。「重試」用播放按鈕本身、不另加按鈕，狀態文字也不比「音色載入中…」寬，所以和其他狀態一樣不改變工具列的寬度（#67：播放、暫停、停止、失敗都不能讓 1280 px 的工具列換行、譜面位移；`PlayerControls.vue` 狀態欄的 `min-width: 6.5em` 放得下「音色載入中…」「音色載入失敗」「第 1000 小節」）。重新下載有兩個時機：成員按「重試」（`ScorePlayer.retry()`），或瀏覽器回到線上（引擎自己聽 `window` 的 `online`）；期間狀態回到 `"loading"`，拿到後進入 paused，再失敗就回到 `"failed"`，次數不限。沒有任何失敗時 `retry()` 不做事；有字型或 worker 失敗時見 #151。下載中（`"loading"`）就回到線上、失敗的回報才到時（斷網的失敗可能比 `online` 晚到），進入 `"failed"` 的同時立刻重試一次，不必等下一次回到線上；只補這一次，不會因為一直失敗而一直重試。引擎 `destroy()` 之後，worker 再回報什麼都不通知殼。音色還沒好（載入中或失敗）期間就地修改的小節，播放器就緒時引擎再產生一次聲音，不會播出修改前的內容。e2e 在 `playback.spec.ts`，用 `page.route` 讓下載中斷。
- **補充**（#151）：譜面那一側的資源（音樂字型 `/font/Bravura.*`、alphaTab 的 worker 腳本）下載失敗後，alphaTab 1.9 同樣不會再試，而且不回報。引擎自己偵測：
  - 字型：聽 `document.fonts` 的 `loadingerror`，family 是 alphaTab 這一頁給字型的名字（`settings.display.resources.smuflFontFamilyName`，不在 alphaTab 的型別裡）；建 API 時那個 family 已經是 `error`（同一組來源被頁面上另一個還在的 API 登記過，見下面），也算失敗。
  - worker：alphaTab 在 API 的建構式裡用 `new Worker` 建 worker（排版的，`useWorkers` 時；播放器的），自己不聽 `error`。引擎只在那次建構期間把全域的 `Worker` 換掉：改建我們自己的 worker（`alphaTab.worker.ts`，ADR 0003）並記下實例，之後立刻換回。worker 還沒送出任何訊息就回報 `error`（腳本拿不到或沒啟動），才算失敗；已經開始之後的錯誤歸 alphaTab 自己。兩個 worker 用同一個腳本，所以 Read view 下載失敗時兩個都失敗。
  - 字型或排版 worker 失敗：`ScoreRenderer.failed` 變成 true（`onFailed` 通知），頁面在譜面的位置顯示「譜面載入失敗」與「重試」（`DrawFailed.vue`，`data-draw-failed`；編輯視圖、Read view、樂句編輯器、樂句預覽、版本記錄都有）。播放器的 worker 失敗：`ScorePlayer.state` 變成 `"failed"`，工具列和音色失敗一樣顯示「音色載入失敗」與「重試」。`failed` 期間 alphaTab 回報的「畫完了」不算（視窗改變大小時，alphaTab 什麼都沒排也會回報一次），`onRendered` 不通知，頁面的 `data-ready` 不會變成 true。每個畫譜的地方各有自己的引擎、自己的「重試」：版本記錄頁底下開著的樂譜、樂句預覽旁的樂譜，各按各的（回到線上時每個引擎都會自己重試）。
  - 復原：alphaTab 沒有公開的重試方法，所以引擎丟掉舊的 API、建一個新的（`rebuild`）：重新下載字型、worker 與音色，從頭畫最後要求的那份譜。成員的混音、循環、速度、節拍器、預備拍保留；播放器回到 `"loading"`，就緒後停在開頭（paused）。等著舊 API 的 `load()` 直接 settle。舊 API 之後再回報什麼都不理。時機和音色一樣：`retry()`（`ScoreRenderer` 與 `ScorePlayer` 是同一個方法，有字型或 worker 失敗時就重建，否則只重新下載音色），或瀏覽器回到線上；還沒失敗就先回到線上、失敗的回報才到時，立刻重試一次，只補這一次。
  - 字型登記在頁面層級的靜態表（`BrowserUiFacade._registeredWebFonts`，以字型來源的 hash 為鍵）：同一組來源再建 API，會沿用那個已經失敗、不再檢查的 checker。所以字型失敗後，引擎在模組層級記下嘗試次數，之後這一頁建的每個 API（重試的，以及其他視圖新建的）都用加了 `?attempt=<n>` 的 `settings.core.smuflFontSources`：新的 hash、新的表項、新的 checker。family 的名字不一定是新的：alphaTab 以表裡現有的項數命名（`alphaTab`、`alphaTab1`…），最後一個 API `destroy()` 時刪掉表項，所以名字會重用，而頁面上可能還有另一個引擎同名、已經失敗的 face（Chromium 與 Firefox 都會留著，#198 實跑確認；處理見下面 #198 的「同名的失敗字型」）。因此引擎不只看 family：同一個嘗試次數的 API 用同一組來源、同一個字型（共用頁面上還在的那個 face，或重新登記），引擎在模組層級記下「這個嘗試次數的第一個 API 建之前就在 `document.fonts` 裡的 face」，那些都不算它們的；之後出現的同 family 的 face 才是。建的時候自己的 face 已經是 `error`（共用到已失敗的字型）就立刻算失敗。已經離開頁面的 face 再回報也不算。
  - 測試：`engine.test.ts`（替身會像 alphaTab 一樣建 worker、設 family），殼的狀態在 `apps/web/tests/drawFailure.test.ts`，e2e 在 `drawFailure.spec.ts`，用 `page.route` 讓下載中斷（編輯視圖、Read view 的 worker，以及樂句編輯器、樂句預覽、版本記錄三處的字型）。
- **補充**（#198，#151 審查留下的後續）：
  - 重建開始的通知：`ScoreRenderer.onStartOver`。引擎每次開始換新的 API（`rebuild`）時同步通知一次，在其他通知之前；這時舊 API 還沒銷毀、舊的畫面還在頁面上，但引擎已經不回答任何位置：`boundsOf`、`boundsAtTick` 回傳 null，`reservedRects()` 等是空的，直到下一次 `onRendered`。只有播放器 worker 失敗時的重試也會通知（編輯視圖用 `useWorkers: false`，譜面本來畫得好好的，`failed` 沒有變，`onFailed` 不會通知，所以是另一條訂閱）。沒有任何失敗的 `retry()`、只重新下載音色的 `retry()` 不重建，不通知。
  - `data-ready` 回到 false：`ScoreView.vue`（編輯視圖與 Read view）與 `PhraseEditor.vue` 收到 `onStartOver` 時把 `data-ready` 設回 false 並重算疊層（上一次的游標、選取框、保留區域跟著消失），下一次 `onRendered` 才再變 true；有小節的譜，新的 API 又畫不出來（`failed`）時 `onRendered` 不來，一直是 false，所以「譜面載入失敗」不會和 `data-ready="true"`、「加小節」同時出現。沒有小節的譜不在這個保證裡：「加小節」不看 `data-ready`（`ScoreView.vue` 的 `score?.bars.length === 0`），失敗期間照樣顯示；它的 `data-ready` 只保證「字型在第一次 `setScore` 之前失敗」這個順序不會變成 true（下面 `drawNothing` 那一點），`setScore` 之後才失敗時停在 true（#198 之前就是這樣）。鍵盤焦點在「加小節」上時引擎自己重建（回到線上，不經工具列）、按鈕因此離開頁面的話，焦點交給捲動區（`[data-scroller]`），不掉到 `body`；按鈕還在（沒有小節的譜）就不動。這段狀態在 `apps/web/src/drawnScore.ts`（兩個元件共用），不依賴元件。
  - 重畫後還原捲動位置：舊的畫面清掉時頁面高度塌掉，捲動位置回到開頭（e2e 實跑確認）。`drawnScore` 在 `onStartOver` 時記下 `scrollTop`（那時舊畫面還在），重畫完成（`onRendered`）後等頁面更新一次（「加小節」回到頁面，高度完整）再捲回去；用 `useScorePlayback` 的 `scrollTo`，算頁面自己的捲動。畫出來之前又重建（新的 API 也失敗、再重試）時，回到第一次記下的位置。失敗期間不撐住高度，畫面停在開頭，看得到「譜面載入失敗」。
  - 樂句預覽重試後的焦點：「重試」按下後 `onFailed(false)` 讓那顆按鈕立刻離開頁面。`ScoreView`、`PhraseEditor` 本來就把焦點交回捲動區；樂句側欄（`PhraseSidebar.vue`）改成交給預覽區（`[data-phrase-preview]`），所以 Esc 仍然關預覽、Enter 仍然放下樂句。版本記錄頁沒有按鍵處理，不處理。
  - `onFailed` 只在 `failed` 的值改變時通知，通知當下 `failed` 就是收到的值。重建時新的 API 一建好就失敗（和頁面上另一個字型已經失敗的引擎共用同一組來源）：原本失敗、現在仍然失敗，`onFailed` 不通知（`onStartOver` 照樣通知）；原本沒失敗（只有播放器 worker 失敗）才通知 true。引擎在重建期間不直接通知，建好之後比較前後的值。
  - 沒有小節或沒有聲部的譜（`drawNothing`）在 `failed` 期間也不通知 `onRendered`：字型在第一次 `setScore` 之前失敗、譜又是空的時，`data-ready` 不會變成 true。畫面照樣清空、播放照樣停止；重試成功後才通知。
  - 同名的失敗字型：alphaTab 1.9 檢查字型只看 family（`FontLoadingChecker`：`document.fonts.load("1em <family>")` 再 `check`）。頁面上有另一個引擎同名、已經失敗的 face 時（例如主譜與樂句預覽的字型都失敗，先重試主譜：表裡只剩預覽那一項，主譜的新字型拿到預覽的名字），`load` 被那個失敗的 face 拒絕、`check` 是 false，alphaTab 記一次「Loading Failed, rendering cannot start」就不再檢查，而新的 face 其實已經載入：引擎不算失敗，譜卻永遠畫不出來。Chromium 與 Firefox 都一樣。所以引擎在字型失敗時記下 alphaTab 為它放的 `<style>`（以 family 與那一次的來源網址比對 `_createStyleElements` 寫的 CSS），之後任何引擎建 API 之前先把這些 `<style>` 移出頁面，失敗的 face 跟著離開 `document.fonts`。那個 API 反正畫不出東西；它 `destroy()` 時再移除一次，沒有作用。兩個引擎共用同一次嘗試的字型（同一個 `<style>`、同一個 face）時，瀏覽器依序告訴兩者；第一個若當場重試（之前已回到線上），會在第二個聽到之前把 face 移出頁面，所以移除前每個引擎先記下頁面上哪些 face 是自己的，之後回報的失敗照樣算數。
  - 測試：`engine.test.ts`（替身多了 alphaTab 放的 `<style>`，以及「建的時候頁面上有幾個同名、已失敗的 face」）；殼的狀態在 `apps/web/tests/drawnScore.test.ts`（假的 renderer）；e2e 在 `drawFailure.spec.ts`：只有播放器 worker 失敗時重試後捲動位置不變（Chromium），以及主譜與樂句預覽都失敗、先重試主譜、再重試預覽並確認焦點與 Esc（Chromium 與 Firefox 都跑，[`testing.md`](testing.md) 第 3 節）。
- **補充**：暫停之後再按播放，游標沒有移動過就從暫停的地方接著播；游標移動過（包含被別人的修改移動）就從游標所在小節的開頭播。停止之後一律從游標所在小節開始，工具列不再顯示小節。
- **補充**：跟隨：正在播的拍點所在的 system 沒有整個在畫面上時，捲到它上方留 40 px 的位置。「手動捲動」是頁面自己沒有做的任何捲動（滾輪、觸控、捲軸、鍵盤都算）：殼記下自己捲到的位置，`scroll` 事件停在別的位置就是成員捲的；但譜面變短或檢視變高、瀏覽器把位置拉回能捲到的範圍內（停在最底端）時，不算手動捲動，殼改記這個位置。macOS 的捲軸疊在內容上、不佔版面，從點擊的位置分不出來，所以不看點擊。譜面關掉 scroll anchoring（`overflow-anchor: none`），排版改變時瀏覽器不會自己捲。點譜面不算（播放中點譜面只移動游標，畫面不跟著游標捲動）。
- **補充**：(a) 的計時只算內容操作（`patchBars`）；結構操作會換一份新的 alphaTab 模型，alphaTab 自己重新產生聲音。內容操作沒辦法就地換小節、改成整份重新投影時也一樣；這時 `load()` 不再產生第二次，只等 alphaTab 那一次完成。
- **補充**：alphaTab 每次重新產生聲音都會停下來、回到開頭，worker 依序回報：位置 0、paused、ready、midiLoaded、再一次 ready、位置 0（alphaTab 1.9 的 `AlphaSynth.loadMidiFile`，以及頁面這一側收到 midiLoaded 時先檢查 ready）。引擎的做法：
  - 從開始產生到 midiLoaded 之間的回報都不算播放；`playerReady` 只有第一次算數。midiLoaded 之後跳回原來的位置，成員要播就接著播；最後那個位置 0 早於跳回的位置，也不算。所以播放中改譜，殼看到的狀態一直是 playing，位置也不會回到開頭。
  - alphaTab 自己的狀態與位置（`playerState`、`tickPosition`）都是 worker 回報的快取，會晚到；引擎自己記成員最後要的是播還是不播，以及送去的位置（跳位、停止、聲音換好後跳回），在 alphaTab 從那裡回報之前以它為準。所以剛按的暫停還沒回報就開始重新產生聲音，也不會又播起來；聲音換好、還沒回報 playing 時又要重新產生，也會從同一個位置接著播。
  - 不論在播放還是暫停，聲音換好之後都跳回原來的位置；所以暫停中改了小節，工具列的小節和下一次播放的起點都不變。聲音產生期間按暫停或停止，就不再接著播（停止也回到開頭）；按播放或跳到別的位置，就在聲音換好之後從那裡播。
  - 同時有幾個聲音在產生（例如一次換新模型、一次 `load()`），等最後一個 midiLoaded 才算完成。
  - worker 拿不到新的聲音時（alphaTab 1.9 依序回報位置 0、paused、ready，再由播放器回報 `midiLoadFailed`；API 只把它當成 error），這次產生也算結束，和 midiLoaded 一樣跳回原來的位置，不會一直等下去。
  - `load()` 遇到還在等排版的內容操作（前一次排版還沒完成，這次的改動還沒進模型）時，等它進了模型才產生聲音；promise 在那次聲音換好時才 settle。

## 5. MIDI 聲道

分配規則（#25 實作在 `packages/score-render/src/channels.ts` 的 `channelsOf`，投影的 `projectScore` 用它）：

1. 依聲部順序，先給每個非鼓聲部一個獨立的**主聲道**（第 9 聲道除外），最多 15 個。
2. 剩下的聲道當**副聲道**，依聲部順序分配給非鼓聲部。
3. 分不到副聲道的聲部，副聲道就用主聲道。代價：同一聲部裡推弦的那個音，會影響同時發聲的其他音。
4. 所有鼓聲部共用第 9 聲道（第 10 個 MIDI 聲道），主副聲道都是 9，program 是 0。

- 理由：現在超過 7 個聲部時會共用聲道，program 互相覆蓋（音色錯掉），混音的靜音、獨奏也會互相影響。
- 聲道從 0 起算，共 16 個（0–15）。
- 例子：3 個非鼓聲部加 1 個鼓 → 主聲道 0、1、2；副聲道 3、4、5；鼓 9。15 個非鼓聲部 → 主聲道 0–8、10–15，副聲道都等於主聲道。
- **補充**：同時新增聲部讓非鼓聲部超過 15 個時（指令擋不住同時的修改），超出的聲部共用第 15 個非鼓聲部的聲道，不丟例外。
- **補充**（#25）：「超出的聲部共用第 15 個非鼓聲部的聲道」是主、副聲道都用 15（此時第 15 個非鼓聲部的副聲道已經等於主聲道）。共用聲道的聲部，program 以 alphaTab 送出的最後一個為準，靜音、獨奏也互相影響；這是超過上限的代價，「新增聲部」在超過上限時停用，成員刪掉多的聲部就恢復。
- **補充**（#25）：分配只看聲部依 `order`（同鍵再依 id）排好的種類序列，不看本機狀態，所以共編的每一方從同一份文件算出同樣的聲道。鼓聲部不論排在哪裡都不佔非鼓聲部的聲道。0 個聲部時沒有聲道（引擎本來就不產生 MIDI，`drawNothing`）。
- **補充**（#25）：alphaTab 只在副聲道上播需要推弦、搖桿或抖音的音（`MidiFileGenerator` 的 `_needsSecondaryChannel`），program 在主、副聲道各送一次；聲道在投影時寫進 `Track.playbackInfo`，alphaTab 的 `ModelUtils.consolidate` 只在匯入時跑，不會改寫它們。新增、刪除、移動聲部都是結構操作，整份重投影，聲道跟著重算。
- **補充**（#33）：混音（靜音、獨奏、音量）在引擎裡以聲部 id 為鍵保存，殼也以聲部 id 存在本機；alphaTab 的是以聲道為鍵，而且 worker 在 `loadMidiFile` 時不清掉。所以每次 midiLoaded（新模型或 `load()`）、每次播放器就緒（`playerReady`），與每次修改混音時，引擎先 `resetChannelStates`，再依**現在**各聲部的聲道一個一個聲道設定（`channels.ts` 的 `channelMixOf`）：共用一個聲道的聲部，任何一個靜音就靜音、任何一個獨奏就獨奏、音量取最小的。結果和設定的先後無關。`resetChannelStates` 也會清掉各聲道的移調，投影沒有寫移調，所以沒有影響。混音在聲部還沒畫出來、或 0 個小節／0 個聲部時照樣記著，有了再套用；`resetChannelStates` 不清音量，所以每個用到的聲道都重設音量（沒設定的是 1）。測試在 `engine.test.ts`：新增一個聲部讓其他聲部的聲道移位後，靜音、獨奏、音量仍在原來的聲部上。
- **補充**（#152）：alphaTab 1.9 每次播放器就緒（`readyForPlayback`，每次產生聲音都在 midiLoaded 之後再來一次，音色到的時候也有）都會用每個 track 的預設音量（`playbackInfo.volume / 16`）呼叫 `setChannelVolume`，蓋掉成員的音量。alphaTab 自己的這個監聽器比引擎的早註冊（`_setupPlayerWrapper`），而 `api.playerReady` 就是同一個事件，所以引擎在自己的 `playerReady` 裡每一次都重新套用混音，最後送到 worker 的一定是成員的值。`engine.test.ts` 的替身照 alphaTab 的做法在就緒時設預設音量。監聽器的先後只有真的 alphaTab 能證明，所以 `apps/web/e2e/mixer.spec.ts` 另外記錄頁面實際送給合成 worker 的訊息（包住 `Worker.prototype.postMessage`）：設過音量的樂譜重新開啟後，每個聲道最後一則 `setChannelVolume` 是成員的值（沒設定的是 1），不是 15/16。
- 這條規則用 `packages/score-render/tests/sound.test.ts` 同一種寫法測試：16 個聲部（其中 15 個非鼓）都拿到獨立的主聲道，鼓都在第 9 聲道；副聲道、各聲道的 program、兩份 `Y.Doc` 同時新增到超過上限也在那裡。分配函式本身在 `packages/score-render/tests/channels.test.ts`。

## 6. 上限

- 聲部總共最多 16 個，其中非鼓聲部最多 15 個：16 個 MIDI 聲道扣掉鼓的第 9 聲道，剛好讓每個非鼓聲部有獨立的主聲道。

## 7. 樂句的播放

- 樂句編輯器與審核頁：用同一套投影來畫和播，速度在本機固定 120（[`phrases.md`](phrases.md)）。
- 樂句側欄的預覽不載入音色庫：`soundFont: null`，也就是關掉播放器（`alphaTabEngine.ts:95-96`）。

## 8. 一起播放

同時開著一份樂譜的 Read view 可以用同樣的進度播放。聲音由每台裝置自己產生，伺服器不送聲音，只記住「什麼時刻、播到哪裡、多快」。訊息與伺服器的部分見 [`collab.md`](collab.md) 2.3；誤差的分析、藍牙延遲與之後的做法見 [`playback-sync-report.md`](../playback-sync-report.md)。

### 8.1 誰可以做什麼

| | 開始 | 加入、離開 | 播放、暫停、停止、跳到某處、改速度 |
|---|---|---|---|
| 成員（任何角色） | 可以 | 可以 | 可以，任何一位加入的成員都可以 |
| 訪客 | 不行 | 有人正在一起播放時可以 | 不行，只跟著播 |

- 按「一起播放」（`TogetherControls.vue`，`data-together`）開始或加入。有人正在一起播放時，還沒加入的分頁看到一條橫幅與「加入」；**不會自動加入**，因為加入會發出聲音，而且瀏覽器要使用者按過才准出聲。
- 只顯示人數，不顯示是誰：訪客不能看到在場的成員（[`collab.md`](collab.md) 第 5 節）。人數其實是分頁數，同一個人開兩個分頁算兩個。
- 開始時沿用這個分頁目前的位置、速度，以及是否正在播放。最後一個離開時結束，什麼都不儲存。
- 速度是大家共用的，混音面板顯示共用的速度。靜音、獨奏、音量與節拍器仍是各人自己的。一起播放時沒有預備拍。離開時暫停，並恢復自己的速度與預備拍。
- 只有 Read view 有。離開到版本頁、關閉分頁、切換視圖都算離開。斷線時照原本的進度繼續播，但不能控制；重連後自動再加入。伺服器重新啟動之後，訪客若比成員早連回，會先自己繼續播，最多等 15 秒讓成員重新開始（`WAITS_FOR_MEMBER`），沒有等到就離開。

### 8.2 怎麼對齊

- 位置以「小節 id、第幾次、小節內偏移」表示，和引擎自己記住位置的方式相同，所以各分頁的聲音版本短暫不同時仍指同一個地方。
- **對時**（`serverClock.ts`）：分頁連續送 6 次 `clock`，之後每隔 10 秒再連續送 6 次；取最近 12 次裡來回時間最短的一次，以它的一半當單程時間。收到 3 次回覆就開始用。來回超過 5 秒的回覆不算；斷線時不送。
- **預留時間**：播放指令從伺服器收到後 700 ms 才生效（`SHARED_PLAYBACK_LEAD_MS`），讓每個分頁都收到並準備好。
- **啟動延遲**：播放器從收到指令到真的開始走有一段時間，每台裝置不同；分頁用第一次的誤差學到它，下次提早送出。
- **校正**（`sharedPlayback.ts`）：每秒比較播放器的位置與應在的位置，差超過 25 ms（`TOLERANCE`）就跳到正確的位置。跳會聽到很短的中斷，所以沒有改善時，下一次校正的間隔從 2 秒起加倍，最長 60 秒。
- 暫停時所有分頁停在同一個 tick。alphaTab 自己暫停後會退回目前拍點的開頭（`_onPlayerStateChanged`），各分頁可能不同，所以等播放器回報已暫停之後再放回共同的位置。
- **播放中樂譜被修改**：在正在播的地方之前插入小節、改速度等，會讓同一段音樂移到別的時刻。每個分頁記得大家剛才在哪一段音樂，發現時刻移動超過 25 ms 就改從那段音樂接著算，不跳走；加入的成員也把新的對應關係告訴伺服器（`playbackMoved`），讓之後加入的人從對的地方開始；伺服器只聽第一個，而且這期間有人按了暫停、跳轉等時不聽。和自己已知的進度相符的通知不會讓播放器重新定位，所以聽不到中斷。算位置用的小節被刪掉時，從分頁自己的位置接著算；較慢的分頁還沒有那個小節時等它出現，10 秒仍沒有就由成員的分頁重新定位（`LOST_AFTER`）。一起播放期間，播放中的修改一律照第 3 節的 (a) 立刻更新聲音，離開後恢復成員自己的選擇。播到結尾時，共用的狀態變成停在開頭。
- 沒有處理的：各裝置聽到聲音的時刻不同（輸出延遲，包括藍牙）。校正用的是播放器回報的位置（`position`），不是聽到的位置；譜面上畫的才扣掉延遲（第 9 節）。

### 8.3 測試

`apps/web/tests/sharedPlayback.test.ts`、`serverClock.test.ts` 用假的播放器與時鐘；`apps/server/tests/sharedPlayback.test.ts` 包含一個真的 socket；`apps/web/e2e/viewMode.spec.ts` 用三個真的播放器（兩位成員與一位訪客）。實際裝置之間聽到的誤差沒有量測。

## 9. 譜面進度與輸出延遲

alphaTab 回報的位置是「已經交給音訊系統的樣本」，聲音要再過一段輸出延遲才聽得到：一般喇叭數十 ms，藍牙可到數百 ms。譜面若照回報的位置畫，就會比聲音早。

- 引擎讀瀏覽器回報的延遲（`AudioContext.outputLatency`），播放中每秒重讀一次（`outputLatency.ts` 的 `LATENCY_ASKED_EVERY`），因為換了輸出裝置沒有可靠的事件。
- **播放中，每個位置晚「延遲」那麼久才算聽到**（`heard`）。不是用位置減掉延遲：這樣循環折返、反覆、跳轉、變速都在聽到的那一刻才畫出來，也不必換算速度。
- 用聽到的位置的：播放位置的標示、工具列的小節、跟隨捲動，包括樂句編輯器；版本頁的小節。用回報的位置的：暫停、跳轉、循環、播放中修改、一起播放的校正。
- 暫停、停止、播到結尾時，立刻畫在接下來會繼續播的位置，不等最後那一點聲音播完。這個位置在 `onState` 之前通知，殼當時仍在跟隨，所以會捲到那裡。換新聲音時，還沒聽到的舊位置作廢，因為它們是舊聲音的 tick。
- 瀏覽器沒有這個值、回報 0 或不合理（負數、超過 1 秒）時，沿用上一次的值；從來沒有過就是 0，也就是照回報的位置畫。Chromium 剛開始播的一小段時間回報 0。
- 不是安全來源的頁面（例如用 `http` 加區域網路位址）沒有 audio worklet，alphaTab 改用 script processor，聲音還要在它的兩個緩衝裡等（48 kHz 時約 171 ms）；這段也算進延遲。
- alphaTab 沒有公開它的 `AudioContext`；只有 `outputLatency.ts` 碰它（`player.output.context`、`_audioNode`），`engine.test.ts` 有一項測試確認它還在那裡。拿不到時等於沒有延遲，播放不受影響。
- **藍牙不保證準**：Windows 的 Chrome 回報的值不含藍牙，Android 不一定；要準需要手動校正（第 10 節）。沒有在實際裝置上量測過。

## 10. 校正聲音延遲

瀏覽器回報的延遲不一定含藍牙（[`playback-sync-report.md`](../playback-sync-report.md) 第 3 節），所以使用者可以自己量一次。入口在混音面板的「校正聲音延遲…」（`CalibrationDialog.vue`），成員與訪客都有。不用麥克風。

### 10.1 量法

1. 跟著**無聲的閃光**打 16 下，再跟著**喀聲**打 16 下。一拍 1 秒（`BEAT`），比量得到的最長延遲（700 ms，`DELAY_MOST`）長 300 ms：聲音幾乎沒有延遲時，等閃光、搶喀聲的人兩段會差到負 200 ms 左右，仍分得出打的是哪一拍。
2. 每段的前 4 下不算：還在抓拍子，耳機也可能剛醒來。其餘 12 下算出落在一拍裡的什麼地方（`tapOffset`）：至少三分之二要離其中某一下 120 ms 之內（早或晚），取它們的平均；做不到就說拍子不穩，那一段重來。每一下都和當時的拍點比，所以途中聲音斷一下也不會算錯。一段最多 30 拍。
3. 兩段的差就是延遲（`delayBetween`）。使用者習慣早按或晚按，以及按鍵送達的時間，兩段都有，大多會抵消。差是負的就當 0。
4. 微調：喀聲與晚「延遲」那麼久的閃光一起播，用拉桿調到同時（每格 5 ms）。也可以不打拍子，直接到這一步；不方便打拍子的人用這個。

- 喀聲由校正自己的 `AudioContext` 播放（`beat.ts`），建立的方式和 alphaTab 的一樣。喀聲的時刻是 context 的時鐘走到它的時刻，也就是 alphaTab 會回報那個位置的時刻，所以量到的就是第 9 節要的延遲。閃光的時刻是畫出那一格的時刻，和譜面上的播放位置一樣還要經過螢幕，所以螢幕的延遲也算在內。
- 最後一下之後 1 秒內的按壓不算，免得多打的一下按到下一步。
- 打開時暫停播放。一起播放時不替大家暫停：對話框說明要先暫停或離開，播放中不能校正，也不能套用。切到版本頁時對話框關閉。
- 觸控時，Safari 要到手指放開才准網頁出聲，所以放開時再叫醒一次 `AudioContext`。不能播放聲音的瀏覽器沒有這個入口。

### 10.2 儲存與套用

- 存在這個瀏覽器（`studio.calibration`），所有樂譜共用一組：延遲、當時瀏覽器回報的值、是否套用。別的分頁改了，這裡跟著改。沒有依裝置分開，因為網頁要有麥克風權限才看得到輸出裝置的名稱。
- 當時回報的值取自校正自己的 `AudioContext`，還沒有就用播放器最後拿到的；合理的範圍和第 9 節相同（`latencyTold`）。
- 套用時，延遲是「校正的延遲＋瀏覽器現在回報的值－當時回報的值」，最少是 0（`delayBy`）。當時或現在沒有回報時，就是校正的延遲。引擎以 `setLatencyCorrection` 拿到它，樂譜頁、樂句編輯器與版本頁都有。
- 現在回報的值和當時差超過 80 ms（`REPORTED_CHANGED`）時，多半是換了輸出裝置：不套用，只用瀏覽器回報的值，混音面板提醒重新校正。值回來之後又會套用。
- **瀏覽器回報的值沒有變就察覺不到換了裝置**，例如 Windows 的 Chrome 從藍牙耳機換成喇叭。混音面板的「套用校正」可以先關掉，不會刪掉校正。
- 只影響譜面上畫的位置；一起播放各裝置之間仍不扣延遲（第 8.2 節）。

### 10.3 測試

`apps/web/tests/tapping.test.ts`、`calibration.test.ts`、`calibrationDialog.test.ts`、`versionsView.test.ts`（版本頁也套用）；`apps/web/e2e/calibration.spec.ts` 由頁面扮演使用者，晚 300 ms 才「聽到」喀聲，確認量得到、而且譜面真的晚那麼多。真人打拍子的準確度與實際的藍牙裝置沒有量測。
