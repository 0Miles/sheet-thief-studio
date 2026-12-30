# 視圖、顯示、Presence、手機版面

`/scores/:id` 與 `/s/:token` 給出哪一種視圖、每種視圖能做什麼、其他成員的游標怎麼畫。標「補充」的是 spec 撰寫者保守補上的細節。

## 1. 三種視圖與判定函式

視圖由 `packages/score-editor` 裡的**一個純函式**決定，用 vitest 窮舉所有組合。

```ts
type Role = "owner" | "editor" | "viewer";
type View = "editable" | "readOnlyEdit" | "read";

function decideView(input: { role: Role | null; isGuest: boolean; canType: boolean; viewing: boolean }): View;
```

- `isGuest` 為真時，`role` 是 `null`。
- `canType`（能打譜）：`matchMedia("(pointer: fine)").matches` 而且視窗寬度至少 1024 px。
- `viewing`（檢視模式）：成員自己選擇只看譜與播放，見下面。
- **補充**：只在載入頁面時判定一次；之後改變視窗大小不切換視圖（避免打到一半失去選取），只有重新整理才會重新判定。
- 判定不看瀏覽器：桌面 Safari 和 Chrome、Edge、Firefox 一樣可以打譜（[`testing.md`](testing.md) 第 3 節）。
- 同一個 `canType` 也決定樂句編輯器與審核頁能不能修改（[`phrases.md`](phrases.md) 第 5、7 節）。

| 視圖 | 給誰 | 排版 |
|---|---|---|
| **可編輯視圖** | 在能打譜的裝置上的 Owner、Editor | 不用 worker |
| **唯讀編輯視圖** | 在能打譜的裝置上的 Viewer | 不用 worker |
| **Read view（看譜檢視）** | 訪客；在不能打譜的裝置上的任何角色；選了檢視模式的成員 | 用 worker（`spike-report.md:334`） |

窮舉表（`decideView` 的測試照這張表寫）：

| `isGuest` | `role` | `canType` | `viewing` | 結果 |
|---|---|---|---|---|
| 是 | `null` | 是／否 | 是／否 | `read` |
| 否 | `owner`、`editor` | 是 | 否 | `editable` |
| 否 | `viewer` | 是 | 否 | `readOnlyEdit` |
| 否 | 任何 | 否 | 是／否 | `read` |
| 否 | 任何 | 是 | 是 | `read` |

### 1.1 檢視模式

「檢視模式」是 Read view 在介面上的名稱。能打譜的裝置上，成員（任何角色）用標題列的「檢視模式」按鈕（`data-view-mode`，`aria-pressed`）進出；沒有編輯工具，任何鍵都不改變樂譜，也不能還原版本（要先離開檢視模式）。這一點和不能打譜的裝置上的 Read view 不同：那裡沒有別的視圖可以換，所以 Owner、Editor 仍能還原版本並復原（第 5 節）。不能打譜的裝置與訪客本來就只有 Read view，所以沒有這個按鈕。

- 選擇以分頁為單位，各樂譜分開：存在 sessionStorage（鍵 `studio.view.<scoreId>`），重新整理後仍在，另開一個分頁則照角色與裝置判定。實作在 `ScorePage.vue` 與 `display.ts`。
- 切換是換一個新的 `ScoreView`（新的 `Y.Doc` 與 provider，和 [`collab.md`](collab.md) 第 7 節的「重新載入」相同），因為兩種視圖的引擎設定不同（worker 與點譜面的行為）。復原紀錄與捲動位置不保留；歌詞對話框裡還沒放進樂譜的字留著（3.2）。樂譜在這個頁面被鎖成唯讀的原因保留。
- 本機的修改還沒全部送到伺服器時，等送到了才切換；離線時任何角色都不切換（新的 `ScoreView` 載入不了樂譜），提示「離線中，現在不能切換檢視模式。恢復連線後再試一次。」。改標題的表單開著時，按鈕停用。
- 檢視模式是介面上的選擇，不是權限：Owner、Editor 隨時可以切回來。伺服器照舊依角色決定誰能寫。

## 2. 兩種編輯視圖共通

- 點譜面不移動播放位置，由 2.1 的規則處理：設定 `enableSeekToClick = false` 與 `enablePlaybackRangeSelection = false`（`alphaTab.d.ts:14309,14316`；`enableUserInteraction` 已經 deprecated，:14295）。
- 播放從 Cursor 所在小節開始；有 Selection 時，用選取範圍當循環區間（[`playback.md`](playback.md)）。
- 自動跟隨播放位置：成員按任何鍵或手動捲動時暫停，直到下一次按播放。
- alphaTab 的捲動已經關掉（`alphaTabEngine.ts` 的 `ScrollMode.Off`），跟隨由殼自己做，所以 `ScoreRenderer` 有「由播放位置（tick）查座標」的方法 `boundsAtTick`（#31，細節見 [`playback.md`](playback.md) 4.1）。
- **補充**（#31）：`EngineOptions.seekOnClick` 預設關閉；Read view 要點譜面跳過去時再打開。
  - **補充**（#32）：alphaTab 1.9 只有在它自己的播放游標打開時（`enableCursor`）才會點譜面跳過去，而我們把它關掉了；所以 `seekOnClick` 由引擎自己做：聽 `beatMouseUp`，用 tick lookup 算出那個拍點第一次播到的 tick，走和 `seek` 一樣的路（聲音產生期間點的，聲音換好之後跳到那裡）。
  - **補充**（#33）：有循環時，點擊位置夾在循環範圍內（`seek` 本身就夾，見 [`playback.md`](playback.md) 第 4 節）。目前沒有任何視圖同時有 `seekOnClick` 與循環（Read view 沒有選取，編輯視圖點譜面不跳），所以只在 `engine.test.ts` 測，沒有 e2e。
- 排版：Page 版面、lazy loading、`useWorkers: false`、以小節為單位就地更新（ADR 0003）。

### 2.1 滑鼠

點到哪裡由 `ScoreRenderer.hitTest(x, y, options?)` 決定，回傳 `Hit`：游標、點到的是不是音符頭（`onNote`）、是不是空小節（`empty`）。畫出來的音符頭優先於最近的譜表，所以加線上的音點得到；放音符時（帶著 `grid`）拍點照音符頭，線照滑鼠的位置，所以音符頭上下各一格放得進二度音。

| | 一般模式 | 輸入模式（只有可編輯視圖） |
|---|---|---|
| 點一下 | 依序看：音符頭選取那個音；畫出來的記號選取那個記號（`selectMark`，2.2）；其他地方選取最近的音或休止（`moveTo`）；點在空小節選取整個小節（`{ bar: true }`；弱起小節已有音之後的那一段除外，只移動游標） | 放一個音（`placeNote`），規則見 [`commands.md`](commands.md) 5.1 |
| `Shift`＋點 | 把選取延伸到那裡（`{ extend: true }`），可以跨小節與譜表 | 取代那裡的音或和弦（`{ replace: true }`），和 MuseScore 相同 |
| 點兩下 | 點在和弦記號、拍點文字或任何一段歌詞上，打開它的輸入框；歌詞從點的那一段開始（補充，和弦與歌詞） | 沒有作用 |
| 移動滑鼠 | 沒有作用 | 顯示預覽音符 |

- 輸入模式的 `hitTest` 帶著目前的聲線與所選時值（含附點）的長度當格線（`HitOptions`）：休止裡面每隔一個時值就是一個可以放的位置，連音裡只有它的拍點，弱起小節畫出來的結尾也算。
- **預覽音符**：跟著滑鼠顯示放下去會是什麼、在哪裡（空小節的第一拍在小節開頭，不在畫在正中間的休止上；輸入模式的游標也是，`boundsOf` 的 `placing`）：五線譜是音符頭，鼓是那條線的鼓件自己的符頭（鈸、hi-hat 與 side stick 是 ×；一條線有好幾個鼓件時是最近用鍵或按鈕輸入的那個），TAB 是最近輸入的格號。鼓件與格號問 `EditorSession.noteOn`，和放下去的是同一個。滑鼠離開譜面、離開輸入模式、捲動中，以及觸控或沒有 hover 的筆都不顯示；不進保留區域（第 9 節）、不接收滑鼠、對螢幕閱讀器隱藏（`data-note-preview`）。
- 寫法在 `apps/web/src/scorePointer.ts`（`useScorePointer`）與 `notePreview.ts`，樂譜與樂句編輯器共用。
- 一般模式裡，點譜紙上沒有小節的地方（標題、左右邊、聲部名稱）只結束記號的選取，游標不動。
- 只處理主要按鈕；點在「＋小節」按鈕、其他互動元素或捲軸上不算。
- 兩種編輯視圖與樂句編輯器裡，拖曳、`Shift`＋點與連點都不選取譜面的文字（`user-select: none`）：選取的是音，不是畫出來的字。和弦、拍點文字與歌詞的輸入框照常。
- 觸控與筆的點擊和滑鼠相同。
- 模式看得出來：主要區域帶 `data-input-mode="normal"` 或 `"input"`，輸入模式的游標樣子不同，不只是顏色不同。

### 2.2 記號畫在哪裡

- `ScoreRenderer.markAt(x, y)` 回傳點到的記號（[`commands.md`](commands.md) 5.10 的 `Mark`），`boundsOfMark(mark)` 回傳它畫在哪裡：每個 system 的每行譜表一個框。兩者都只用樂譜的 id，不給出 alphaTab 的物件。三種視圖都用這兩個，同步回答。Read view 在 worker 裡排版：worker 每畫一個 system 之前，先把它的墨水告訴引擎，引擎記下來並通知 `onMarksTold`，殼就把疊層重新放一次。還沒畫到的 system 沒有記號，畫到了才有。
- 比的是到**墨水**的距離，不是到外框的，所以長圓滑線底下的音與空白照樣點得到。4 px 以內最近的一個才算（`markAt` 的 `reach`；Read view 用手指點時是 8 px）；線條（圓滑線、連結線、漸強漸弱、滑音）很細，多給 1.5 px。最近的兩個距離差不到 1 px 時分不出點的是哪一個，兩個都不選，照沒有記號處理；縮到 100% 以下時，這兩個數字跟著縮小，所以 100% 分得出的，縮小後照樣分得出。同一種的兩個記號畫在完全相同的地方時（TAB 兩條聲線的連音），看起來只有一個，選第一聲線的。
- 找的方式（`packages/score-render/src/ink.ts` 記下墨水，`marks.ts` 認出是樂譜的哪個記號）見 [ADR 0003](../adr/0003-renderer-behind-an-interface.md)。不用 worker 時，每個 system 第一次被問到才算，重新排版後重來。
- 一條弧線蓋住好幾個音時（TAB 上連續的 hammer-on／pull-off），依音切成一段一段，點到哪一段就是哪一個；連續的泛音那條線切在兩個拍點的中間。裝飾音的墨水包含它的符桿、符尾與斜線。
- **選取的樣子**：每個框用選取的顏色填滿並加實線邊框（`data-mark`），比墨水多出 2 px，整個墨水都在框裡；強制色彩模式用 `Highlight`。同時游標自己的框變淡，看得出選的是記號，不是音。
  - 框碰到保留區域（第 9 節）時不切掉墨水，也不移開：上緣或右緣往內縮；記號的墨水佔到那兩側時，右上角缺一塊，邊框繞著保留區域走（`overlay.ts` 的 `markBoxesOf`、`outlineOf`）。
  - 顏色是 `app.css` 的 `--selected`，淺色與深色主題各一個，和譜紙的對比都至少 3:1（WCAG 1.4.11）。
- 選取記號時捲到看得見它；它有任何一段在畫面上就不捲。
- 屬性面板開著時，展開記號所在的那一節（音符、拍點或小節）並捲到看得見；譜號沒有節，在聲部面板與記號面板。面板關著時不會因此打開。
- 測試：`packages/score-render/tests/marks.test.ts`（真的 alphaTab，每種記號）、`apps/web/tests/` 的 `scorePointer`、`editorOverlay`、`scoreCursor`、`panels`、`readMark`，以及 e2e 的 `marks.spec.ts`、`read.spec.ts`。

## 3. 可編輯視圖

- 所有 Command（[`commands.md`](commands.md)）、剪貼簿的複製、剪下、貼上。
- 樂句側欄（只有這個視圖有，見 [`phrases.md`](phrases.md)）。
- 屬性面板、記號面板、音符工具列、鼓墊（3.2）。
- 聲部管理（新增、刪除、排序、屬性）與改標題、演出者。

### 3.1 焦點

- 打譜的焦點在譜面（`[data-scroller]`）。用**滑鼠**按音符工具列、鼓墊，或記號面板與屬性面板的按鈕之後焦點回到譜面，可以接著打，不論焦點原本在哪裡（例如記號面板的搜尋框）；用**鍵盤**按則留在原處，方向鍵才能繼續走。用滑鼠打開的連音選單按 `Esc` 關閉，焦點也回到譜面；按 `Tab` 則從選單的按鈕往下走。用滑鼠摺疊或展開面板的一節不改變焦點。點面板的欄位時焦點進那個欄位；小節欄位的「套用」與旁邊的清除按鈕留在面板，好接著填下一欄。用鍵盤按的按鈕隨著它拿掉的東西一起消失時（移除連音、清除歌詞），焦點到那一節的標題。**補充**（和弦與歌詞）：按下去打開譜面上的輸入框（和弦、歌詞、拍點文字）的按鈕，焦點進輸入框，不回譜面；框關掉後才回到譜面（`editorState.ts` 的 `useToolFocus`）。打開對話框的按鈕（和弦指法圖、貼上整段歌詞），對話框關掉後：用滑鼠按的回到譜面，用鍵盤按的回到那個按鈕。
- 面板用鍵或按鈕打開時焦點進面板，混音也是；例外是鼓墊（焦點留在譜面，在旁邊按）。載入頁面時自動打開的不搶焦點。關閉後焦點回到譜面。

### 3.2 版面與面板

由上而下：

1. 標題列：標題、同步狀態、成員、連結。
2. 頁面工具列：播放、顯示選項、混音、匯出、加減小節、聲部、樂句、存成樂句、記號面板與屬性面板的開關、標記；游標在鼓的聲部時另有鼓墊的開關。
3. 音符工具列（`NoteToolbar.vue`）自成一行：輸入模式、時值、附點、休止、連結線、升降還原、連音、聲線、和弦、歌詞、拍點文字（**補充**：和弦與歌詞；鼓聲部沒有前兩個，停用並說出原因）、復原、重做。輸入模式裡按下的是下一個音的設定；一般模式裡是選取的音共有的，不一致時標成混合。現在用不到的按鈕停用但不消失，所以按鈕不會移動。
4. 主體：左邊是記號面板（`PalettePanel.vue`），中間是譜面，右邊**一次只開一個**：平常是屬性面板；聲部、混音、樂句打開時佔它的位置，關閉後屬性面板回來（成員關掉過的話不回來）。記號面板有自己的開關，和右邊互不影響。
5. 主體下方：鼓墊（`DrumPads.vue`），只在游標位於鼓的聲部而且沒有關掉時顯示，有全部 18 個鼓件。

| 面板 | 內容 |
|---|---|
| 記號 | 力度、演奏記號、線條、裝飾音、和弦與文字（**補充**，見下）、弦樂技巧（只有 fretted）、反覆與跳房子、拍號、調號、譜號；可以搜尋。這裡只放上去，其他的值與清除在屬性面板。點一下套用到選取的地方，效果同鍵（[`commands.md`](commands.md) 5.4、第 6 節） |
| 屬性 | 沒有選取時是動作會改的那個拍點：輸入模式裡剛輸入的音，不是游標前進到的位置（[`commands.md`](commands.md) 第 1 節，`EditorSession.target`）；記號面板與音符工具列的按下狀態也照它。例外是時值、附點與升降：輸入模式裡它們改的是下一個音，所以按下的是下一個音的設定，和音符工具列相同。選取的音（音高或弦與格號、技巧、推弦的半音數）、拍點（時值、連音、記號、和弦、文字、歌詞；**補充**，見下）、小節（[`commands.md`](commands.md) 第 6 節的欄位，`BarPanel.vue`）。選到的值不一致時標「不一」。改格號只改那個音，不覆蓋拍點，輸入模式也是。欄位按 `Enter` 或離開時套用，`Esc` 不套用 |

- **補充**（和弦與歌詞）：
  - 記號面板的「和弦與文字」：和弦（開輸入框）、和弦指法圖…（開對話框）、顯示或移除指法圖、和弦升／降半音、拍點文字、歌詞、貼上整段歌詞…（開對話框）。鼓聲部只有拍點文字。選取的地方沒有和弦時，指法圖與升降的按鈕停用。
  - 屬性面板的拍點：和弦的名稱，旁邊的按鈕開指法圖的對話框、上面有目前的圖；歌詞一段一欄，有字的每一段加上下一個空的（休止上只有已經有字的，好拿掉）；以及貼上整段歌詞…。
  - 對話框（`ChordDialog.vue`、`LyricsDialog.vue`；接線在 `wordDialogs.ts`）記住打開時的拍點，之後游標移到哪裡都存在那裡。樂譜變成不能修改、或版本記錄蓋上來時關閉，不儲存。
    - 和弦：選取幾拍時是其中第一個有和弦的拍點，都沒有時是第一個可以放的，不是選取結束的那一拍（`selected.ts` 的 `chordPlace`）。打開時選取整個名稱，直接打字就是取代，和 `K` 的框相同。指法圖自己畫過以後，按到對話框外面不關閉，免得畫的不見；`Esc`、取消與關閉照樣關，不留草稿。
    - 歌詞：從選取或游標的拍點開始（全選時是游標的那條聲線），段數先選目前選著的那一段；說明裡寫出從哪個聲部的第幾小節開始放，有幾個譜表或是第 2 聲線時也寫。打的字和選的那一段在全部放進樂譜之前一直留著（`lyricsDraft`、`lyricsVerse`）：按到對話框外面、`Esc`、取消，再打開時都還在，而且還是那一段；進出檢視模式、角色改變後重新開啟樂譜（1.1、[`collab.md`](collab.md) 第 7 節）也留著，到離開這份樂譜或重新整理頁面為止（`ScorePage.vue` 的 `lyricsKept`）。按「放進樂譜」時那些音已經被別人拿掉，對話框留著、在裡面說，字也留著；只放得下一部分時對話框關閉，提示剩幾個音節，整段字仍然留著。
  - 按鈕找不到可以作用的和弦、音或拍點，歌詞放不完，存和弦、歌詞或拍點文字的時候拍點已經不在，都在譜面上方說一句（和鍵的提示同一個地方）。
- **第一次打開**：視窗寬度至少 1280 px 時屬性面板開著，至少 1440 px 時記號面板也開著。之後照成員上次的選擇，存在 localStorage（`studio.panels`），所有樂譜與樂句共用；聲部、混音、樂句側欄不記。寫法在 `apps/web/src/editorPanels.ts`（`useEditorPanels`）。
- **旁邊另有一欄時**：審核頁（[`phrases.md`](phrases.md) 第 7 節）的原圖佔 448 px，先從視窗寬度扣掉，所以第一次打開時屬性面板要視窗至少 1728 px、記號面板至少 1888 px 才自己開著（`useEditorPanels` 的 `beside`）。
- 開關面板的按鈕，面板開著時是按下的樣子，和音符工具列的按鈕相同（`app.css` 的 `[aria-pressed="true"]`）。
- **文字放大或視窗很小時**：譜面至少保留 20rem × 15rem，放不下的部分用捲動看到，不擠掉譜面。
- 鼓墊在鼓的聲部開始輸入模式時自動打開，除非成員關掉過（同樣記住）；`O` 切換。
- 開關的鍵見 [`keymap.md`](keymap.md) 第 5 節。每個開關都有按鈕：`data-toggle-panel`（屬性）、`data-toggle-palette`、`data-toggle-drum-pads`。
- 結構操作的虛線框（[`commands.md`](commands.md) 第 6 節）只在選取小節、或焦點在屬性面板的小節欄位時畫；面板開著不算，否則它會一直在。
- 樂句編輯器有同樣的音符工具列、面板與鼓墊，共用同一份記住的選擇；小節欄位只有拍號（[`phrases.md`](phrases.md) 第 5 節）。不能修改的視圖這些都沒有。

## 4. 唯讀編輯視圖

- 可以：移動游標、選取（音、範圍與記號）、複製、存成樂句、從游標處播放、用選取範圍循環。
- 任何會改動文件的 Command 都由 `EditorSession` 拒絕；第一次按到時提示「檢視者無法修改」，之後不再提示。
- 沒有輸入模式、音符工具列、記號面板、屬性面板、鼓墊與樂句側欄，不能剪下或貼上。
- 伺服器本來就會丟棄 Viewer 的更新（readOnly 連線），所以這只是介面層的保護。
- Presence 的 `mode` 是 `"read"`，游標用淡色畫。

## 5. Read view（看譜檢視）

- 點譜面就跳到那裡播放。**補充**：點擊只移動播放位置；正在播放就從那裡接著播，暫停中則停在新位置，等按播放才開始（避免一點譜面就突然出聲；iOS 也要在使用者的手勢裡啟動音訊）。在這個視圖裡 `enableSeekToClick` 是 `true`（補充：真正跳過去的是引擎，見第 2 節 #32 的補充）。
- 沒有 Selection、沒有 Cursor。**補充**（#68）：Owner、Editor 在不能打譜的裝置上的 Read view 有一個沒有游標的 `EditorSession`（`cursorless`），只為了還原版本（[`collab.md`](collab.md) 8.5）：只有復原與重做鍵有作用，不產生游標。
- 播放時一直自動跟隨。**補充**（#32）：手動捲動不會停止跟隨；正在播的 system 沒有整個在畫面上時，照 [`playback.md`](playback.md) 4.1 的規則捲回去。
- **補充**（#32）：播放的起點是目前的播放位置；工具列一直顯示播放位置所在的小節（一開始是第 1 小節），疊層畫出播放位置。停止回到開頭，仍然顯示第 1 小節。`Space` 一樣是播放／暫停。
- **補充**（#32）：其他成員的修改照 [`playback.md`](playback.md) 第 3 節的 (a) 重新產生聲音，和編輯視圖相同。
- **點一個記號**（`apps/web/src/readMark.ts`）：點到畫出來的記號時，它的周圍出現和編輯視圖一樣的框，譜面下方一行小字寫出它的名稱與值，例如「力度 f」、「拍號 3/4」、「和弦 Am7」、「歌詞（第 2 段）」（`data-mark-name`；`actionLabels.ts` 的 `markName`，用的是記號面板與屬性面板的名稱）。播放位置照樣跳到點的地方。
  - 只能看：不能改、不能複製，也不送出 presence。沒有 Cursor，所以沒有 `[`、`]`。
  - 名稱在譜面捲動區外面，從不疊在譜面上；窄螢幕時在播放列上方。它在一個一直都在的 `role="status"` 裡，螢幕閱讀器會唸，同一個記號再點一次也會再唸。
  - 點別的地方、`Esc`、記號被別的成員拿掉、別人把它那一段重新分了小節（[`commands.md`](commands.md) 6.1），或它的聲部不再顯示時結束。重新排版、縮放、轉向之後，框跟到記號的新位置；那個 system 還沒畫出來時暫時沒有框，名稱留著。
- 工具列有「一起播放」：和其他人用同樣的進度播放（[`playback.md`](playback.md) 第 8 節）。加入之後，點譜面是移動所有人的播放位置；訪客點譜面只得到一句說明。
- 用 worker 排版。
- 成員在 Read view 裡：Presence 的 `mode` 是 `"read"`、`cursor` 是 `null`，出現在成員列表上。
- 訪客在 Read view 裡：不出現在 Presence，也看不到 Presence；沒有匯出按鈕。這只是介面上的限制，**不是安全邊界**：訪客的瀏覽器裡已經有完整的內容。
- 訪客的網址列保持 `/s/<token>`，不換成樂譜 id。

## 6. 顯示選項

- 弦樂聲部固定只顯示 TAB 加節奏符桿，不提供「五線譜＋TAB」並列（`projection.ts:216-219`、`alphaTabEngine.ts:94`；並列時一個小節有兩個 `BarBounds`，`spike-report.md:213`）。
- 每個成員自己的顯示選項只有：
  - 顯示哪些聲部（`ScoreRenderer.showParts`）。
  - 縮放。
- 兩者存在 localStorage，以樂譜 id 區分（補充：鍵是 `studio.display.<scoreId>`）。
  - **補充**（#32）：值是 `{ hidden: string[]; scale: number }`。存的是**隱藏**的聲部，所以之後新增的聲部預設顯示；全部被隱藏時（例如隱藏的聲部之外的都被刪掉）顯示全部。縮放只有 50%、75%、100%、125%、150%、200%，讀不懂的值當成 100%。最後一個顯示中的聲部不能隱藏。實作在 `apps/web/src/display.ts`，介面是工具列的「顯示聲部」選單與「縮放」。
  - 「顯示聲部」選單（`PartChooser.vue`）每個聲部有一個勾選框，以及「只看」：按一下就只顯示那個聲部，並關上選單。選擇只影響自己的畫面，不影響聲音（要改聲音用混音），也不影響其他人。
  - **補充**（#32）：在編輯視圖隱藏了游標所在的聲部時，游標移到第一個顯示中的聲部的同一個小節。
  - **看不到的不會被改到**：隱藏的聲部夾在選取的兩端之間時，不算在選取裡，作用在選取上的動作（刪除、記號、時值、剪下、複製、`R`…）都不碰它；貼上跳過它，寫到下一個顯示中的聲部；`Ctrl+A` 選取的是顯示中的聲部；`Alt+↑/↓`、`Shift+↑/↓` 與 `Ctrl+Home` 不會停在它上面。選取的一端所在的聲部被隱藏時，選取結束。結構操作（小節）照舊影響所有聲部，隱藏的也是：小節是共用的，介面以虛線框標示。殼用 `EditorSession.hide(partIds)` 告訴 session 哪些聲部沒有顯示。
  - **補充**（#32）：排版進行中改了顯示的聲部或縮放，等這次排版完成後整份重新排版（`ScoreRenderer.showParts`、`setScale`）。
- 寬版的 Read view 預設顯示全部聲部。

## 7. 寬度的界線與手機版面

| 條件 | 視圖 |
|---|---|
| 寬度小於 768 px | 窄螢幕的 Read view |
| 寬度 768–1023 px | 寬版的 Read view，不能打譜 |
| 寬度至少 1024 px，但不是 `(pointer: fine)` | 寬版的 Read view |
| 寬度至少 1024 px，而且 `(pointer: fine)` | 依角色給可編輯視圖或唯讀編輯視圖；訪客一律 Read view |

窄螢幕的 Read view（寬度小於 768 px）：

- 預設只顯示第一個聲部。上方的「顯示聲部」選單和寬版相同，可以勾選幾個聲部，按鈕上寫出顯示中的是哪些。各樂譜上次選的聲部存在 localStorage（鍵是 `studio.narrowPart.<scoreId>`），和寬版的選擇分開；值是聲部 id 的陣列，以前存的單一 id 仍然讀得懂。選的聲部都被刪掉時用第一個聲部。
- 用 Page 版面，每行小節數交給 alphaTab 依寬度決定。
- 播放列固定在底部，混音面板收在抽屜裡。
  - **補充**（#32）：播放列是頁面版面的最後一列，譜面捲動區在它上面結束，所以播放列從不疊在譜面上；抽屜打開時在播放列上方，把譜面往上推，也不疊在譜面上。抽屜裡是縮放與混音（#33）；抽屜最高 45vh，放不下就在抽屜裡捲動。「顯示聲部」與「一起播放」在上方的工具列。
  - **補充**（#32）：窄螢幕與否和視圖一樣，只在載入頁面時判定一次。
- 捲動到頂端時，底部的播放列不能蓋住 alphaTab 的標記（見第 9 節）。

手機與平板（`canType` 為假的裝置）不能打譜（ROADMAP 的「不做的事」）。在這些裝置上可以：

- 看譜與播放（這一節與第 5 節）；
- 在 `/phrases` 上傳圖片辨識，可以直接拍照（[`phrases.md`](phrases.md) 第 4 節）；
- 打開樂句編輯器與審核頁，但只能看、不能改；審核與編輯在桌面做（[`phrases.md`](phrases.md) 第 5、7 節）。

## 8. Presence

awareness 的狀態：

```ts
interface PresenceState {
  accountId: string;     // 伺服器覆寫
  displayName: string;   // 伺服器覆寫
  color: string;         // 伺服器覆寫
  mode: "edit" | "read";
  cursor: Cursor | null;
  selection: Selection | null;
}
```

- `Cursor` 與 `Selection` 的形狀見 [`commands.md`](commands.md) 第 2、4 節：拍點以位置（`at`）指，選取的兩端各自帶聲部、聲線、小節，所以可以跨聲部。模式與所選的時值不放進 Presence。
- 形狀由 `packages/contracts` 的 `presenceCursor`、`presenceSelection` 檢查。形狀不符的當成 null，不猜。
- `EditorSession` 只輸出本機的 `{ cursor, selection }`；寫入 `provider.awareness` 由 Vue 殼負責。成員隱藏了哪些聲部（`Selection.hidden`，第 6 節）是自己的事，不送出（`localStateOf`）；所以選取跨過他隱藏的聲部時，別人看到的選取框也蓋住那個聲部。
- 伺服器在 `beforeHandleAwareness` 用連線的 context 覆寫 `accountId`、`displayName`、`color`，並移除訪客的狀態（ADR 0005、[`collab.md`](collab.md)）。
- **顏色**：把 `accountId` 雜湊到一組 8 色的調色盤，同一個人在每份樂譜都是同一個顏色。撞色時靠名牌區分。
  - **補充**：雜湊用 32 位元 FNV-1a，取 `hash mod 8`。
  - **補充**：調色盤依序是 `#d73a49`、`#22863a`、`#005cc5`、`#e36209`、`#6f42c1`、`#0598bc`、`#b31d8f`、`#8a6d3b`。顏色只在伺服器算，寫在 server 的程式裡。
- 同一個帳號開多個分頁：每個分頁的游標都畫出來，成員列表只列一次。
- `mode`：可編輯視圖是 `"edit"`；唯讀編輯視圖與 Read view 是 `"read"`。
- 唯讀編輯視圖的游標用淡色畫。
- Read view 裡的成員：`cursor: null`，只出現在成員列表上。
- 訪客不出現在 Presence，也看不到 Presence。
- 其他人的游標在遠端修改後，用 `settleCursor` 重新解析位置（`navigation.ts` 的 `settleCursor`）。
- 名牌貼在游標旁，遵守 `reservedRects`。
- 停用的帳號在成員列表上，名稱旁顯示「已停用」（[`accounts.md`](accounts.md)）。
- **補充**（#34）：客戶端的寫法在 `apps/web/src/presence.ts`。
  - 寫入：`joinPresence` 包住 provider 的 awareness，殼在每次 `onPresence`、視圖改變時以 `localStateOf(view, presence)` 整份寫入本機狀態（Read view 一律 `cursor: null`、`selection: null`）。`ScoreView` 被關掉（#35 換新的 `ScoreView`）或卸載時先 `leave()`（本機狀態設為 null），新的 `ScoreView` 是新的 `Y.Doc`、新的 client，不留幽靈游標；伺服器在連線關閉時也會移除那條連線的狀態。
  - 斷線重連：y-protocols 不套用 clock 沒有變新的狀態，而伺服器移除狀態、provider 丟掉別人的狀態時都不改 clock，重連後雙方要等各自每 15 秒的更新才看得到彼此。所以 provider 關閉時（`onClose`）刪掉別人的 clock（`disconnected`），重新同步時（`onSynced`）再寫一次本機狀態讓 clock 加一（`reconnected`），重連後雙方立刻看得到彼此。
  - 只有自己的狀態變動時（每次移動游標）不重讀別人的狀態；別人的狀態只重新解析變動的那幾個。
  - 讀取：其他分頁的狀態用 `packages/contracts` 的 `presenceState` 解析，形狀不對的略過；成員列表（`membersOf`）每個帳號一列，不列自己的帳號（自己的其他分頁仍畫出游標），任一分頁是 `edit` 就算 `edit`，`read` 的成員標「（檢視中）」。成員也看得到其他人的游標，三種視圖都畫；訪客的 provider 沒有 awareness，什麼都不畫。
  - 其他人的游標每次排版後與 awareness 改變時重新放置（`peerMarksOf`）：`settleCursor` 不帶位置，聲部、小節或聲線不在時不畫（含 0 小節、0 聲部），`line` 夾在聲部的範圍內。選取照畫，每個 system 一個框，蓋住它選的譜表；指到的聲部或小節不在時不畫。編輯中的游標用成員的顏色，`read` 的淡色；選取框更淡。
  - 名牌是 HTML 文字（只當文字渲染），大小由 `tagWidth` 估算並以這個大小畫出（名字太長就截斷），放在游標上方、左緣對齊；上方會碰到保留區域或超出頁面頂端時改放游標下方，仍碰到就移到保留區域下方（`tagRect`）。
  - 選取框（自己的與其他人的）只在保留區域底下的那一段切掉（`overlay.ts` 的 `clearPieces`），同一行的其他部分保持原高度（#21 審查）。

## 9. 疊層與 alphaTab 的標記

- `ScoreRenderer.reservedRects(): Rect[]`：疊層不得覆蓋的區域，也就是 alphaTab 標記的墨水，每邊多 1 px；名稱不提 alphaTab（`types.ts` 開頭）。位置由 `ink.ts` 在標記畫出來時記下，不是估計的；用 worker 排版時和記號一起由 worker 告訴引擎（2.2）。重新排版而新的位置還不知道時，回答上一次的；一次都還沒畫過時沒有區域。
- 所有疊層都不得畫進這些區域：游標、預覽音符、名牌、選取框、記號的框、Flag 框、樂句預覽、固定的播放列、提示訊息（補充）、拍點文字的內嵌輸入框（補充，#30：開在游標下方，以 `overlay.ts` 的 `entryRect` 移到保留區域下方）、歌詞模式與和弦的輸入框（補充，#50 與和弦與歌詞：同樣以 `entryRect` 開在拍點下方，每次重畫後重新放；兩者共用 `stepEntry.ts`）。
- 遇到衝突時，疊層移開（例如名牌改貼在游標下方），不是遮住標記。
  - **補充**（#19）：伸進這個區域的疊層，伸進去的部分切掉；整個在裡面的移到它下方（`apps/web/src/overlay.ts` 的 `clearOf`）。記號的框不切掉墨水，繞著它走（2.2）。
  - alphaTab 把標記放在那一行譜所有的墨水上面，所以記號的墨水從不和它重疊，只有斜線與弧線的外框會；不需要為它調整排版。
  - **補充**（#19）：疊層層裡每個保留區域放一個看不見、不接收滑鼠的 `<rect data-reserved>`，e2e 從 DOM 讀它，不必擴充 `__studioTest`。
- e2e 在捲動位置 0 時，斷言所有疊層與 `reservedRects()` 不相交；包含編輯視圖、Read view、窄螢幕、樂句預覽（[`testing.md`](testing.md)）。
- 標記沒有自己的 DOM 元素，它和譜線畫在同一條 path 裡（`spike-report.md:54`），所以只能這樣斷言；目視確認仍是人工項目。
- 規則：整份譜超過 10 小節，或這次畫出的 track 超過 2 個時就顯示；位置是第一行譜最後一個小節的上方；沒有設定可以關掉（`spike-report.md:54,66`）。

## 10. 狀態橫幅

- **離線**：連線中斷時顯示「離線」橫幅；已開啟的分頁可以繼續編輯，重連時由 Yjs 合併（[`collab.md`](collab.md)）。
- **權限改變**：被降級或移除、或 session 失效時，丟掉本機文件並以唯讀重新載入，提示原因。
- **較新的 schema**：以唯讀開啟，提示重新整理（[`schema.md`](schema.md) 第 9 節）。
  - **補充**（#35）：判斷是 `apps/web/src/access.ts` 的 `readOnlyReasonOf`（文件的 `meta.schemaVersion` 比 `SCHEMA_VERSION` 新）與 `openedView`（可編輯視圖變成唯讀編輯視圖，另外兩種不變）。每次畫譜時都檢查：同步後第一次畫就發現的，以唯讀編輯視圖開始；已經在可編輯視圖打譜時才變新的（新版伺服器遷移過），丟掉本機文件、以唯讀重新開啟。伺服器的 `readOnly` 通知（#109）走同一個入口（`ScoreView.vue` 的 `lockReadOnly`，理由是通知的 `reason`）。
  - **補充**（#35）：被鎖成唯讀的 Owner 或 Editor 按了會修改的鍵時，提示的是鎖住的理由，不是「檢視者無法修改」。
- **補充**：**缺少遷移步驟**：伺服器回報這份樂譜缺少遷移步驟（連線被設成 readOnly，[`schema.md`](schema.md) 第 10 節；回報是 `reason: "missingMigration"` 或 `"migrationFailed"` 的 `readOnly` 通知，[`collab.md`](collab.md) 2.1）時，客戶端也以唯讀開啟並提示原因，免得 Editor 打的字被伺服器丟掉。
  - **補充**（#109）：只鎖 Owner 與 Editor（Viewer、訪客本來就唯讀，不提示）。已在可編輯視圖才收到通知時，以唯讀重新開啟，而且重新開啟的樂譜一開始就是唯讀。鎖住之後分頁內不自動解除，到頁面重新載入為止；`strings.score.readOnly` 的三則文字都說明要重新整理頁面。Read 視圖（無法打字的裝置）被鎖時不建立還原用的無游標 session；已經建立的，鎖住時收掉（`destroy`），復原、重做不再寫進本機文件。丟掉本機修改時重新開啟的說明寫明這件事。已鎖的 Editor 被降成 Viewer 時，按會修改的鍵提示「檢視者無法修改」，不沿用鎖的理由（`access.ts` 的 `whyRefused`）。版本頁在已鎖時按「還原」，顯示鎖住的理由（`restore.ts` 的 `{ locked }`），不顯示「樂譜還在載入」。細節在 [`collab.md`](collab.md) 2.1。e2e 在 `apps/web/e2e/readOnly.spec.ts`（`seedScore` 的 `schemaVersion: 0`：沒有任何遷移步驟從 schema 0 出發）。
- **補充**（#102）：**伺服器不再接受這個分頁**：伺服器送來 `closed` 通知（`reason: "tooDeep"`，[`collab.md`](collab.md) 2.1、第 9 節）時，分頁停止重連，同步指示器停在「離線」，在譜面上方顯示 `strings.score.closed` 的說明（`data-closed`，取代離線橫幅：恢復連線也不會合併），說明之後的修改不會儲存，並給「重新載入」按鈕：以伺服器上的內容重新開啟樂譜，這個分頁沒儲存的修改全部丟掉。
- **播放中修改的 (b) 模式**：顯示「播放的是修改前的內容」（[`playback.md`](playback.md)）。
  - **補充**（#33）：和離線橫幅一樣在譜面上方（`data-behind`），聲音換好就消失。
- **補充**：同步狀態以畫面上的指示器呈現（例如「已同步」「同步中」「離線」），並帶 `data-sync` 屬性給 e2e 讀。
  - **補充**（#19）：`synced` 表示已和伺服器同步，而且本機的修改都已經由伺服器確認收到（`provider.isSynced && provider.unsyncedChanges === 0`；`unsyncedChanges` 在伺服器回覆 SyncStatus 時才減少）；還有修改沒被確認時是 `syncing`；連線中斷時是 `offline`，離線時繼續輸入不會讓它變回 `syncing`。
