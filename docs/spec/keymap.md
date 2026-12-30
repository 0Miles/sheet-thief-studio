# 鍵位

打譜的鍵位。這份表就是規格；和程式裡的表（`packages/score-editor/src/bindings.ts`）是同一份內容，由測試逐鍵核對（表前的 `<!-- keys: … -->` 是給測試讀的標記，別拿掉；macOS 欄和左邊的鍵一個對一個，「同左」是一樣，「—」是 Mac 沒有）。每個鍵做什麼的語意見 [`commands.md`](commands.md)，為什麼照 MuseScore、哪裡不同見 [`musescore-editing.md`](musescore-editing.md)。

## 1. 總規則

- **鍵位照 MuseScore Studio 的預設快捷鍵**。瀏覽器或作業系統先拿走的鍵改用別的；沒有 MuseScore 對應的弦樂技巧用 `Shift`＋字母。
- **兩種模式**：同一個鍵在一般模式作用在選取的東西，在輸入模式決定下一個音（[`commands.md`](commands.md) 第 1 節）。`N` 進出輸入模式。
- **數字鍵**：五線譜與鼓是時值，弦樂 TAB 是格號（時值在 `Shift`＋數字與數字鍵盤）。
- 改記號、時值、小節與聲部的鍵，在工具列、記號面板、屬性面板或鼓墊都有按鈕。移動、選取、輸入音名與格號，以及少數幾個動作只有鍵；另有一些只有按鈕。兩份清單在第 7 節。

### 1.1 比對方式

- 所有的鍵一律用 `KeyboardEvent.code`（實體位置）比對，例如 `KeyK`、`Digit3`、`Numpad3`、`Equal`、`NumpadAdd`。理由：macOS 的 Option+1 送出的 `key` 是「¡」；成員常開著注音輸入法，`key` 可能不是字母本身；非美式鍵盤的符號位置不同。
- 修飾鍵要完全相符：組合裡沒有的修飾鍵，按著時不觸發。這也包括 Windows、Linux 的 `metaKey`（Windows 鍵）與 macOS 的 `ctrlKey`。`+` 就是 `Shift` 加 `=` 那個鍵，和 `=` 是兩個不同的鍵（升、還原）。
- `event.isComposing` 為真的事件一律忽略。**補充**：`keyCode` 是 229 的事件也忽略。理由：Safari 在結束組字的那一次 keydown（例如用 `Enter` 或 `Space` 選字）送出的 `isComposing` 是 false、`keyCode` 是 229；不忽略的話，用注音打歌詞時，選字的 `Space` 會同時存入音節並跳到下一拍。這條也適用於第 6 節的文字輸入模式。
- **AltGr**：歐系鍵盤用 `AltGr` 打出字元的鍵（`getModifierState("AltGraph")` 為真，而事件不帶 `ctrlKey` 與 `altKey`）不算快捷鍵。送出 `Ctrl+Alt` 的瀏覽器分不出來，照 `Ctrl+Alt` 比對；受影響的只有 `Ctrl+Alt+1`、`Ctrl+Alt+2`（第 2 節標待實測）。
- 按住不放的自動重複（`event.repeat`），只有逐級的動作再做一次：移動與延伸選取、`[` `]`、`↑` `↓`、`Alt+Shift+↑` `Alt+Shift+↓`、`Q` `W` 與加 `Shift` 的（`bindings.ts` 的 `repeat`）。其他的忽略，避免一次灌進一串音。
- 焦點在文字輸入框（和弦、歌詞、`text`、面板的欄位）時，按鍵屬於輸入框，不是快捷鍵（`Esc`、`Enter` 等模式鍵除外，見第 6 節）。
- **補充**（#197）：焦點在譜面捲動區裡的按鈕或其他互動元素（`button`、`a[href]`、`input`、`select`、`textarea`，或它們裡面的元素）上時，按鍵屬於那個元素，打譜的鍵、`Space` 與 `O` 都不處理：`Space`、`Enter` 觸發那個按鈕（「加小節」、譜面載入失敗時的「重試」），不播放、不開文字輸入框。功能鍵在整頁都有效（第 5 節）。按鈕做完事後焦點回到譜面，接著的鍵照常。編輯視圖與樂句編輯器共用同一個判斷（`apps/web/src/ownKeys.ts` 的 `hasOwnKeys`）。
- 處理了的按鍵呼叫 `preventDefault()`。**例外**：`Mod+C`、`Mod+X`、`Mod+V` 不攔，讓瀏覽器觸發 `copy`、`cut`、`paste` 事件，剪貼簿的工作在那些事件裡做（[`phrases.md`](phrases.md)）。Windows 的舊組合 `Shift+Insert`（貼上）、`Shift+Delete`（剪下）也會觸發同樣的事件，照同樣的規則處理（補充）；Mac 沒有這兩個。

### 1.2 禁用的組合

不得綁定作業系統先拿走、瀏覽器擋不住、或會搶走焦點的組合。這兩份清單就是 `bindings.ts` 的 `FORBIDDEN_KEYS`，也是平台層測試用的資料（第 1.3 節）。**例外**是表上標「待實測」的鍵：瀏覽器在那個鍵上有預設功能，照 MuseScore 仍然綁定，頁面能不能擋下要逐一試過（`bindings.ts` 的 `untried`）。它們被拿走時都有別的做法：按鈕，或表上「備援」寫的鍵；`Alt+2`–`Alt+9`（加幾度音）沒有做同一件事的按鈕或鍵，要自己用 `Shift`＋音名加那個音，它永遠加在最高音上面。

**待實測的鍵，到目前試到哪裡**（2026-12-27）：`apps/web/e2e/untriedKeys.spec.ts` 在 Playwright 的 Chromium、Firefox、WebKit（Windows 上，沒有視窗）各按過一次，Windows／Linux 的鍵位一輪，讓頁面以為自己在 Mac 的 `Cmd`、`Option` 鍵位一輪。

- **證明了的**（每個鍵、三個引擎、兩種鍵位都一樣）：頁面收得到 `keydown`，做了表上的動作，並且呼叫了 `preventDefault()`；沒有開新分頁、沒有換頁，焦點還在頁面。
- **沒有證明的**：真的瀏覽器視窗聽不聽 `preventDefault()`。Playwright 把鍵直接交給頁面，不經過作業系統、選單與分頁列；同樣的鍵按在什麼都不處理的頁面上，三個引擎也都沒有做自己的事（連一定會開新分頁的 `Ctrl+T` 都沒有）。所以「瀏覽器沒有另外做事」在這裡看不出是頁面擋下的，**每一個都仍標「待實測」**，要在視窗裡試的是：

| 鍵 | 還要在視窗裡看的 |
|---|---|
| `Ctrl+2`–`Ctrl+9`（`Cmd+2`–`Cmd+9`） | 開著好幾個分頁時，會不會切換分頁；頁面收不收得到 |
| `Alt+2`–`Alt+9`（`Option+2`–`Option+9`） | Linux 版 Chrome 會不會切換分頁 |
| `Ctrl+Alt+1` `Ctrl+Alt+2`（`Cmd+Option+1` `Cmd+Option+2`） | 歐系鍵盤的 `AltGr+1`、`AltGr+2` 會不會誤換聲線；Linux 桌面環境會不會先拿走 |
| `Ctrl+B`（`Cmd+B`） | Firefox 會不會打開書籤側欄 |
| `Ctrl+D`（`Cmd+D`） | 會不會跳出加入書籤 |
| `Ctrl+K` `Ctrl+L`（`Cmd+K` `Cmd+L`） | 焦點會不會跑到搜尋列、網址列 |
| `F7` | Firefox 會不會問要不要開游標瀏覽 |
| `F9` | Firefox 會不會進閱讀模式 |
| `F10` | 焦點會不會跑到選單列 |
| `Alt+H` `Alt+B`（`Option+H` `Option+B`） | Firefox 會不會打開「說明」「書籤」選單；放開 `Alt` 後焦點會不會跑到選單列 |

**Windows、Linux**

- 分頁與視窗：`Ctrl+T`、`Ctrl+W`、`Ctrl+N` 與加 `Shift` 的、`Ctrl+Tab`、`Ctrl+PageUp`、`Ctrl+PageDown`、`Alt+F4`。
- `F5`、`Ctrl+R`（重新整理）、`F6`（網址列）、`F11`（全螢幕）、`F12`、`Ctrl+Shift+I`（開發者工具）。
- `Ctrl+P`、`Ctrl+F`、`Ctrl+H`、`Ctrl+J`、`Ctrl+E`、`Ctrl+U`、`Ctrl+Shift+B`。
- 縮放：`Ctrl` 加 `=`、`+`、`-`、`0`（主鍵盤與數字鍵盤；加號有沒有 `Shift` 都算）。
- `Alt`＋字母，`B`、`H` 以外（Windows 版 Firefox 的選單；`Alt+D` 是網址列）。
- `Ctrl+Alt`＋字母、＋`1` `2` 以外的數字、＋方向鍵、＋`Delete`、`Backspace`。理由：Linux 的桌面環境用它切換工作區、開終端機；Windows 上歐系鍵盤的 `AltGr` 送出的就是 `Ctrl+Alt`。

**macOS**

- 作業系統先拿走、瀏覽器收不到：`Ctrl`＋方向鍵（Mission Control、App Exposé、切換桌面）、`Ctrl+Space` 與 `Ctrl+Option+Space`（切換輸入法；成員切換注音時常用）、`Cmd+Space`（Spotlight）、`Cmd+Tab`、`` Cmd+` ``、`Cmd+H`、`Cmd+Option+H`、`Cmd+M`、`Cmd+Q`、`Cmd+Option+Esc`、`Cmd+Shift+3`、`Cmd+Shift+4`、`Cmd+Shift+5`（截圖）、`Ctrl+Cmd+Q`（鎖定螢幕）、`Ctrl+Cmd+Space`（表情符號）、`Cmd+Option+D`（Dock）。
- 瀏覽器保留或會搶走焦點：`Cmd+T`、`Cmd+W`、`Cmd+N` 與加 `Shift` 的；`Cmd+1`、`Cmd+Option+←`、`Cmd+Option+→`、`Cmd+Shift+[`、`Cmd+Shift+]`、`Ctrl+Tab`（切換分頁）；`Cmd+R`、`Cmd+Shift+R`（重新整理）；`Cmd+[`、`Cmd+]`、`Cmd+←`、`Cmd+→`（上一頁、下一頁）；`Cmd+F`、`Cmd+G`、`Cmd+E`（尋找）；`Cmd+P`、`Cmd+S`；`Cmd+Y`（歷史記錄）；`Cmd+I`（Safari 用郵件寄送網頁）；`Cmd+Shift+B`、`Cmd+Option+B`（書籤）；`Cmd+,`（設定）；`Cmd` 加 `=`、`+`、`-`、`0`（縮放）；`Cmd+Option+I`、`Cmd+Option+J`、`Cmd+Option+C`、`Cmd+Option+U`（開發者工具、原始碼）；`Ctrl+Cmd+F`（全螢幕）。
- `Option`＋字母，`B`、`H` 以外。`Option`＋字母會打出字元，或是組合重音符號用的 dead key（`Option+E`、`Option+I`、`Option+N`、`Option+U`）。焦點在譜面時用 `code` 比對，不會打出字；焦點在文字輸入框時，按鍵屬於輸入框（第 1.1 節）。
- 不帶 `Fn` 的 `F1`–`F12`：macOS 預設是亮度、Mission Control、Spotlight、聽寫、媒體與音量鍵。用到功能鍵的地方，介面上要有同功能的按鈕（第 5、7 節）。
  - **補充**：頁面分不出「不帶 `Fn` 的 `F1`–`F12`」和「`Fn`＋功能鍵」：兩者送出同一個 `code`（例如 `F8`）。所以這一項不寫進 `FORBIDDEN_KEYS.mac`，測試也擋不了；用到功能鍵的功能，靠介面上同功能的按鈕保住。

### 1.3 平台層

`bindings.ts` 的組合寫成**抽象組合**，由平台層（`keys.ts`）換成各平台實際的按鍵。

| 抽象 | Windows、Linux | macOS | 用在 |
|---|---|---|---|
| `Mod` | `Ctrl`（`ctrlKey`） | `Cmd`（`metaKey`） | 連音、八度與換弦、剪貼簿、復原、小節 |
| `Nav` | `Ctrl`（`ctrlKey`） | `Option`（`altKey`） | 只和 `←` `→` 一起用：換小節、延伸選取一個小節。理由：macOS 把 `Ctrl`＋方向鍵給 Mission Control 與切換桌面，`Cmd+←`、`Cmd+→` 又是上一頁、下一頁 |
| `Alt` | `Alt`（`altKey`） | `Option`（`altKey`） | 和弦裡的音、音程、聲線（加 `Mod`） |
| `Shift` | `Shift` | `Shift` | 和弦、技巧、延伸選取 |

- 兩個平台不只差修飾鍵的，在 `bindings.ts` 的 `mac` 欄另外寫：Mac 沒有 `Insert` 鍵，插入小節是 `Shift+I`；重做只有 `Cmd+Shift+Z`；標著 `delete` 的鍵送出的 `code` 是 `Backspace`（`Fn+delete` 才是 `Delete`），兩個都接受，顯示時用前者。
- 判定平台只在一個地方：`packages/score-editor` 的 `detectKeyPlatform(nav)`，回傳 `"mac"` 或 `"other"`。
  - 參數是 navigator 形狀的物件（`{ platform?: string; userAgentData?: { platform?: string } }`），所以套件仍然不碰 DOM，vitest 可以直接測。
  - `userAgentData.platform` 是 `"macOS"`，或 `platform` 以 `Mac`、`iPhone`、`iPad`、`iPod` 開頭時，結果是 `"mac"`；其他情況（Windows、Linux、ChromeOS、兩者都讀不到）是 `"other"`。iPadOS 的 Safari 回報 `MacIntel`；iPad 接實體鍵盤時也是用 `Cmd`，所以照 Mac 的鍵位。
  - Vue 殼在載入頁面時用 `navigator` 呼叫一次，把結果交給 `EditorSession`。其他地方不判斷平台，也不解析 `userAgent` 字串。
- 介面上顯示的鍵名（工具列的提示、說明文字）由同一張表與 `formatChord(chord, platform)` 產生，例如復原在 Windows 顯示 `Ctrl+Z`，在 Mac 顯示 `⌘Z`。`strings.ts` 裡不寫死任何鍵名。
  - 要某個動作的鍵名時用 `keyNameOf(action, kind, platform)`：`action` 是 `EditorAction`、page 動作或 `copy`、`cut`、`paste`，`kind` 是聲部種類（`null` 只找共通鍵）；取那個綁定的第一個組合。沒有鍵的動作回傳 `null`，提示只寫名稱。
  - `Shift+Equal` 顯示成 `+`，不是 `Shift++` 或 `⇧+`。
  - 提示句子裡怎麼把鍵名接在文字上，由 `strings.ts` 負責：動作的名稱在 `apps/web/src/actionLabels.ts`，鍵名接在全形括號裡，例如「復原（Ctrl+Z）」。
- 測試（`packages/score-editor/tests/`）：
  - `tables.ts` 讀這份文件的鍵位表，macOS 欄也是。`keymap.test.ts` 把表上每個鍵和綁定雙向核對，兩個平台都做：表上寫的都綁到那個動作，綁定的都寫在表上；「待實測」與 `untried` 一致，寫了備援鍵的，備援鍵做同一件事而且不是待實測。[`musescore-editing.md`](musescore-editing.md) 第 3 節「做不到的鍵」都沒有綁定。
  - `rows.test.ts` 逐列檢查對樂譜做了什麼。
  - `platform.test.ts` 檢查平台層：不在禁用清單裡；同一個平台、同一個情境裡沒有兩個綁定是同一個組合；多按一個修飾鍵就不觸發；鍵名沒有重複的 `+`。
- 待實測的鍵，頁面這一半由 `untriedKeys.spec.ts` 在三個引擎裡按（第 1.2 節；`untried` 多一個鍵而沒有按，測試就失敗）；瀏覽器視窗那一半由人工在各瀏覽器試（[`testing.md`](testing.md) 第 6 節第 8 項）。擋不下時，從表上拿掉那個鍵（或換一個），功能留給按鈕或備援鍵；只有 Linux 擋不下時，`detectKeyPlatform` 才需要加上 `"linux"`。

## 2. 共通鍵

三種聲部都有的鍵。`macOS` 欄寫「同左」的，表示 Mac 按和 `鍵` 欄相同的鍵。數字鍵盤的 `Enter`、`.` 和主鍵盤的相同；五線譜的 `+`、`-`，以及時值與休止的數字也是。備註「待實測」的意思見第 1.2 節。

<!-- keys: common -->

| 鍵 | 動作 | 備註 | macOS |
|---|---|---|---|
| `N` | 進出輸入模式 | | 同左 |
| `Esc` | 離開輸入模式；取消選取 | | 同左 |
| `.` | 附點開關 | 雙附點從工具列選 | 同左 |
| `Q` `W` | 時值減半、加倍 | | 同左 |
| `Shift+Q` `Shift+W` | 時值依附點逐級縮短、加長；輸入模式裡改剛輸入的音 | | 同左 |
| `T` | 連結線；輸入模式裡同時加入下一個音 | | 同左 |
| `R` | 重複選取的內容；輸入模式裡用選的時值 | | 同左 |
| `Ctrl+2` `Ctrl+3` `Ctrl+4` `Ctrl+5` `Ctrl+6` `Ctrl+7` `Ctrl+8` `Ctrl+9` | 連音 | 待實測：瀏覽器切換分頁。備援：工具列 | `Cmd+2` `Cmd+3` `Cmd+4` `Cmd+5` `Cmd+6` `Cmd+7` `Cmd+8` `Cmd+9` |
| `Ctrl+Alt+1` `Ctrl+Alt+2` | 第 1、第 2 聲線；一般模式裡選取的音一起移過去 | 待實測：歐系鍵盤的 AltGr。弦樂聲部只有一條 | `Cmd+Option+1` `Cmd+Option+2` |
| `←` `→` | 前一個、後一個位置 | | 同左 |
| `Ctrl+←` `Ctrl+→` | 前一個、後一個小節 | macOS 是 `Option+←`、`Option+→`：`Cmd` 是上一頁、下一頁 | `Option+←` `Option+→` |
| `Ctrl+Home` `Ctrl+End` | 譜的開頭、結尾 | | `Cmd+Home` `Cmd+End` |
| `Home` `End` | 小節的頭、尾 | MuseScore 是頁首、頁尾 | 同左 |
| `Alt+↑` `Alt+↓` | 和弦裡上一個、下一個音，再到相鄰的譜表 | | `Option+↑` `Option+↓` |
| `[` `]` | 選取前一個、後一個記號：這一拍的音之後是它的記號，再到下一拍 | MuseScore 是 `Alt+←`、`Alt+→`：那是瀏覽器的上一頁、下一頁，macOS 上又是換小節 | 同左 |
| `Shift+←` `Shift+→` | 延伸選取一個位置 | | 同左 |
| `Ctrl+Shift+←` `Ctrl+Shift+→` | 延伸選取一個小節 | macOS 是 `Option+Shift` | `Option+Shift+←` `Option+Shift+→` |
| `Shift+↑` `Shift+↓` | 延伸選取到上、下一個譜表 | | 同左 |
| `Shift+Home` `Shift+End` | 延伸選取到小節的頭、尾 | MuseScore 是一行的頭、尾 | 同左 |
| `Ctrl+Shift+Home` `Ctrl+Shift+End` | 延伸選取到譜的開頭、結尾 | | `Cmd+Shift+Home` `Cmd+Shift+End` |
| `Ctrl+A` | 選取整份譜 | | `Cmd+A` |
| `Delete` `Backspace` | 變成休止；選著記號時只拿掉那個記號 | | 同左 |
| `Ctrl+Delete` `Ctrl+Backspace` | 刪除選取的小節 | 只刪整小節；MuseScore 還能刪掉小節的一部分 | `Cmd+Delete` `Cmd+Backspace` |
| `Insert` | 在前面插入小節 | macOS：`Shift+I` | `Shift+I` |
| `Ctrl+B` | 在譜尾加小節 | 待實測：Firefox 的書籤。備援：「＋小節」按鈕 | `Cmd+B` |
| `Shift+S` | staccato | | 同左 |
| `Shift+V` | accent | | 同左 |
| `Shift+O` | marcato | | 同左 |
| `S` | 圓滑線 | | 同左 |
| `Shift+,` `Shift+.` | 漸強、漸弱 | | 同左 |
| `/` | 裝飾音：短倚音（acciaccatura） | | 同左 |
| `Ctrl+D` | 力度：沒有 → pp → p → mp → mf → f → ff → 沒有 | 待實測：加入書籤。備援：記號面板 | `Cmd+D` |
| `Enter` | 拍點文字 | MuseScore 是換行，這裡的換行由譜面引擎決定 | 同左 |
| `Ctrl+Z` `Ctrl+Y` `Ctrl+Shift+Z` | 復原、重做 | macOS 不用 `Cmd+Y` | `Cmd+Z` — `Cmd+Shift+Z` |
| `Ctrl+C` `Ctrl+X` `Ctrl+V` | 複製、剪下、貼上 | | `Cmd+C` `Cmd+X` `Cmd+V` |
| `Space` | 播放、暫停 | | 同左 |
| `F7` | 聲部面板 | 待實測：Firefox 的游標瀏覽 | 同左 |
| `F8` | 屬性面板 | | 同左 |
| `F9` | 記號面板 | 待實測：Firefox 的閱讀模式 | 同左 |
| `F10` | 混音 | 待實測：選單列 | 同左 |
| `Shift+F8` | 下一個標記 | Studio 專有 | 同左 |
| `F4` | 樂句側欄 | Studio 專有 | 同左 |

- `Space`、功能鍵與鼓的 `O` 是 page 綁定（`pageEffectOf`）：`EditorSession` 不處理，由殼處理。`Space` 在編輯視圖從游標所在小節開始播，有選取時循環選取範圍（[`playback.md`](playback.md)）。
- `Esc` 在輸入模式回到一般模式，選著剛輸入的音；在一般模式取消選取。輸入框裡的 `Esc` 見第 6 節，面板裡的見第 5 節。
- Mac 的筆電鍵盤上，`Home`、`End` 是 `Fn+←`、`Fn+→`。

## 3. 記號與技巧

有選取時，這些鍵作用在整個選取範圍（[`commands.md`](commands.md) 5.4）。三種聲部都有的 `Shift+S`（staccato）、`Shift+V`（accent）、`Shift+O`（marcato）、`S`（圓滑線）、`Shift+,` `Shift+.`（漸強、漸弱）、`/`（短倚音）、`Ctrl+D`（力度）、`T`（連結線）在第 2 節；鼓沒有 staccato，按了不動。鼓的 ghost 在 4.2。

下面是弦樂聲部的技巧。MuseScore 沒有給大部分技巧預設鍵，用 `Shift`＋好記的字母：

<!-- keys: fretted -->

| 鍵 | 動作 | 備註 | macOS |
|---|---|---|---|
| `Alt+H` `Shift+H` | 搥弦、勾弦 | `Alt+H` 待實測：Firefox 選單 | `Option+H` `Shift+H` |
| `Alt+B` `Shift+B` | 推弦：bend → bendRelease → preBend → preBendRelease → 沒有 | `Alt+B` 待實測。半音數在屬性面板調 | `Option+B` `Shift+B` |
| `Shift+X` | 悶音 | | 同左 |
| `Shift+D` | 滑出：legato → shift → outUp → outDown → 沒有 | | 同左 |
| `Shift+Y` | vibrato | | 同左 |
| `Shift+L` | let ring | 不用 `Shift+I`：macOS 用它插入小節 | 同左 |
| `Shift+E` | 滑入：inBelow → inAbove → 沒有 | | 同左 |
| `Shift+P` | palm mute | | 同左 |
| `Shift+G` | ghost | | 同左 |
| `Shift+N` | 泛音：natural → pinch → artificial → 沒有 | | 同左 |
| `Shift+K` | tap | | 同左 |
| `Shift+U` | 刷弦（拍點）：down → up → 沒有 | | 同左 |
| `Shift+J` | slap、pop（拍點）：slap → pop → 沒有 | | 同左 |

## 4. 各聲部種類的輸入鍵

### 4.1 Fretted

<!-- keys: fretted -->

| 鍵 | 動作 | 備註 | macOS |
|---|---|---|---|
| `0` `1` `2` `3` `4` `5` `6` `7` `8` `9` | 格號；600 ms 內的兩個數字合成一個 | MuseScore 沒有時間限制，先打 1 再打 2 永遠變成 12 | 同左 |
| `Shift+1` `Shift+2` `Shift+3` `Shift+4` `Shift+5` `Shift+6` `Shift+7`，或數字鍵盤的數字 | 64 分、32 分、16 分、8 分、4 分、2 分、全音符 | | 同左 |
| `;` | 休止 | | 同左 |
| `↑` `↓` | 輸入模式：換弦。一般模式：格號加減 1 | | 同左 |
| `Ctrl+↑` `Ctrl+↓` | 音高不變，移到相鄰的弦 | | `Cmd+↑` `Cmd+↓` |
| `K` `Ctrl+K` | 和弦記號 | `Ctrl+K` 待實測：搜尋列。備援：`K` | `K` `Cmd+K` |
| `Ctrl+L` | 歌詞 | 待實測：網址列。備援：`Shift+Enter` | `Cmd+L` |
| `Shift+Enter` | 歌詞 | | 同左 |

### 4.2 Percussion

18 個鼓件的 id 對照 `packages/score-model/src/drums.ts` 的 `DRUM_PIECES`，譜表位置見 [`schema.md`](schema.md) 7.1。字母鍵是 MuseScore 大鼓組的預設，只有 8 個鼓件有鍵；其餘 10 個從鼓墊面板或用滑鼠輸入。

<!-- keys: percussion -->

| 鍵 | 動作 | 備註 | macOS |
|---|---|---|---|
| `1` `2` `3` `4` `5` `6` `7` | 時值，同五線譜 | | 同左 |
| `0` | 休止 | | 同左 |
| `A` `B` `C` `D` `E` `F` `G` `H` | kick、snare、hi-hat closed、hi-hat open、crash、ride、tom high、tom floor | MuseScore 大鼓組的預設 | 同左 |
| `Shift+A` `Shift+B` `Shift+C` `Shift+D` `Shift+E` `Shift+F` `Shift+G` `Shift+H` | 同一拍再加一個鼓件 | | 同左 |
| `O` | 開關鼓墊面板 | 其餘 10 個鼓件從面板或滑鼠輸入 | 同左 |
| `Shift+X` | ghost | | 同左 |
| `↑` `↓` | 移動輸入游標的線 | | 同左 |

### 4.3 Pitched

拼寫的規則見 [`schema.md`](schema.md) 8.1。

<!-- keys: pitched -->

| 鍵 | 動作 | 備註 | macOS |
|---|---|---|---|
| `1` `2` `3` `4` `5` `6` `7` | 64 分、32 分、16 分、8 分、4 分、2 分、全音符；數字鍵盤相同 | MuseScore 的 `8`、`9` 是更長的音符，這裡沒有 | 同左 |
| `0` | 休止 | | 同左 |
| `A` `B` `C` `D` `E` `F` `G` | 輸入音符，取離前一個音最近的八度 | | 同左 |
| `Shift+A` `Shift+B` `Shift+C` `Shift+D` `Shift+E` `Shift+F` `Shift+G` | 加進和弦，在最高音上面 | | 同左 |
| `Alt+2` `Alt+3` `Alt+4` `Alt+5` `Alt+6` `Alt+7` `Alt+8` `Alt+9` | 往上加幾度音 | 待實測：Linux 版 Chrome 切換分頁 | `Option+2` `Option+3` `Option+4` `Option+5` `Option+6` `Option+7` `Option+8` `Option+9` |
| `+` `-` `=` | 升、降、還原：輸入模式是下一個音，一般模式是選取的音 | | 同左 |
| `↑` `↓` | 半音 | | 同左 |
| `Alt+Shift+↑` `Alt+Shift+↓` | 依調號移一級 | | `Option+Shift+↑` `Option+Shift+↓` |
| `Ctrl+↑` `Ctrl+↓` | 八度 | | `Cmd+↑` `Cmd+↓` |
| `J` | 換同音異名的寫法 | | 同左 |
| `Shift+N` | tenuto | 弦樂 TAB 的 `Shift+N` 是泛音；鼓沒有 tenuto | 同左 |
| `K` `Ctrl+K` | 和弦記號 | `Ctrl+K` 待實測：搜尋列。備援：`K` | `K` `Cmd+K` |
| `Ctrl+L` | 歌詞 | 待實測：網址列。備援：`Shift+Enter` | `Cmd+L` |
| `Shift+Enter` | 歌詞 | | 同左 |

**補充**（和弦與歌詞）：`Ctrl+K` 照 MuseScore 是和弦記號，不再是拍點文字（那是 `Enter`，三種聲部都有）；加上 `K` 是因為 `Ctrl+K` 還待實測。和弦與歌詞的鍵在 pitched 與 fretted 相同，鼓沒有這些鍵。

## 5. 面板與模式的鍵

| 鍵（Windows、Linux） | macOS | 動作 |
|---|---|---|
| `F4` | `Fn+F4` | 開關樂句側欄（只有可編輯視圖有）。開啟時焦點進側欄的搜尋框 |
| `F7` | `Fn+F7` | 開關聲部面板 |
| `F8` | `Fn+F8` | 開關屬性面板（選取的音、拍點與小節，[`views.md`](views.md) 3.2） |
| `F9` | `Fn+F9` | 開關記號面板 |
| `F10` | `Fn+F10` | 開關混音面板 |
| `O` | `O` | 開關鼓墊（游標在鼓的聲部時） |
| `Enter`（在樂句側欄裡，補充） | `Return` | 焦點在某個樂句、或它的預覽 popover 開著時：放到游標所在的小節 |
| `Esc`（在面板裡） | `Esc` | 關閉面板，焦點回到譜面。記號面板裡先清掉搜尋文字；屬性面板的欄位裡，還沒套用的字丟掉，不存（同第 6 節） |

- 功能鍵在整頁都有效，焦點在面板或按鈕上也一樣，所以在面板裡再按一次就關閉它；面板裡其他的鍵屬於欄位。屬性面板的欄位在按 `Enter` 或焦點離開時套用，按這些鍵離開也算：`Shift+F8` 先套用到原本的拍點，再移動游標，焦點到譜面；`F7`、`F10`、`F4` 在別的面板取代屬性面板之前先套用。用滑鼠按面板的按鈕也是先套用、再做按鈕的事。`Space` 與 `O` 只在譜面上有效。
- 用鍵或按鈕打開面板時焦點進面板，混音也是；例外是鼓墊（焦點留在譜面）。載入頁面時自動打開的不搶焦點。
- 沒有某個面板的視圖按了它的鍵不動，但仍然攔下瀏覽器自己的功能（[`views.md`](views.md) 第 3–5 節）。按住不放只有 `Shift+F8` 重複。
- 功能鍵在工具列都有同功能的按鈕（第 7 節）：macOS 的功能鍵預設是系統功能（第 1.2 節），要按著 `Fn`，或在系統設定把 F1–F12 設成標準功能鍵。`F4`、`F8`、`Shift+F8` 在 Windows、Linux 的瀏覽器裡沒有預設功能；`F7`、`F9`、`F10` 待實測。

**補充**（#57）：樂句側欄裡的 `Enter` 與 `Esc` 用 `textEntryEffectOf` 比對（`saveEntry`、`cancelEntry`），所以組字中的 `Enter` 不會放置；焦點在樂句上按 `Enter` 是放置，不是按鈕的點擊（點擊是開預覽，焦點移進預覽）；焦點在預覽裡按 `Enter` 放置預覽中的樂句。側欄自己的按鈕、連結與輸入框（含預覽的「關閉預覽」、搜尋框）的 `Enter` 照它們自己的作用，不放置。`Esc` 先關預覽（焦點回到打開它的樂句），沒有預覽時關側欄。

## 6. 文字輸入模式

Mac 上的 `Enter` 是 `Return`，`Delete` 是 `Fn+delete`（標著 `delete` 的鍵是 `Backspace`，在輸入框裡照常刪字）。組字中的按鍵一律忽略（第 1.1 節），所以用注音選字時按的 `Space`、`Enter` 不會存入。

### 6.1 `text`（三種聲部都有）

- 在游標拍點（輸入模式是剛輸入的拍點；補上的休止也可以）開一個內嵌輸入框，內容預先填入現有的 `text`。沒寫過東西的第二聲線沒有拍點，不開。
- `Enter`：存入（一個 Command）並關閉；空字串表示移除。
- `Esc`：不存，關閉。
- 64 字元以內。
- **補充**（和弦與歌詞）：文字沒改過時 `Enter` 不寫入。那個拍點已經被別人拿掉時，框關閉並提示 `strings.score.textGone`。
- 屬性面板也可以改選到的那一個拍點的文字。段落名稱（`section`）從屬性面板的小節欄位編輯，不在這裡。
- **補充**（#30）：輸入框的鍵也在綁定表上，情境是 `textEntry`（`bindings.ts` 的 `saveEntry`：`Enter`、`NumpadEnter`；`cancelEntry`：`Escape`），由 `textEntryEffectOf(key, platform)` 判斷；這個情境裡譜面的鍵都不作用，其餘的鍵是輸入框自己的（打字、`Backspace`、方向鍵），不傳到譜面。比對照第 1.1 節：`isComposing` 為真、或 `keyCode` 是 229 的鍵都不算，所以用注音選字的 `Enter` 不會存入。
- **補充**（#30）：輸入框開在游標下方（`apps/web/src/overlay.ts` 的 `entryRect`），照 [`views.md`](views.md) 第 9 節避開保留區域：會伸進保留區域時整個移到它下方，高度不變（不像 `clearOf` 那樣切掉）；開啟時選取現有的文字，所以直接打字就是取代、按 `Backspace` 就是清空。右邊放不下時往左移，整個留在看得到的範圍裡。焦點離開輸入框（例如點譜面）時當成 `Esc`：不存。**補充**（和弦與歌詞）：只是切到別的視窗或分頁時不算離開（`popups.ts` 的 `windowLeft`：頁面自己的焦點還在框上），框和裡面的字留著，回來接著打；6.2、6.3 的框相同。打開時框和它的拍點捲到看得見的地方，因為按鈕在捲到哪裡時都能按；打開後不再跟隨播放位置。關閉後焦點回到譜面；是因為成員點了別的欄位或按鈕而關閉的，焦點留在那裡。輸入框是 `apps/web/src/components/InlineTextEntry.vue`。

### 6.2 歌詞模式（pitched 與 fretted）

- 在游標拍點旁邊開一個內嵌輸入框，內容預先填入現有的音節。游標拍點是休止時，從同一聲線的下一個非休止拍點開始（補充）。
- **補充**（和弦與歌詞）：歌詞有四段。選著某一段的歌詞記號時從那一段開始，否則是第 1 段；`Space`、`-`、`Delete` 留在同一段。
  - `↓`、`↑`：存入框裡的字，跳到同一個拍點的下一段、上一段。和 `Enter` 一樣，框是空的、那一段也沒有歌詞時不寫入。最後一段的 `↓`、第一段的 `↑` 什麼都不做，框裡的字留著。MuseScore 用 `Enter` 跳到下一段，這裡 `Enter` 是離開。
  - 在框裡**貼上**不只一個音節的文字：從這個拍點起一個音一個音節放上去（[`commands.md`](commands.md) 5.5），一個 Command，框跳到後面的那個音；沒有時留在最後一個音上。貼上前框裡已經打的字，和貼上的文字接成一段一起放（選取著的字被取代，和一般輸入框相同）。貼上的文字只有一個音節時照一般輸入框貼上。
  - 框裡打了**好幾個一個字一個音的字**（中文字、假名、韓文字；輸入法常常一次送出一整個詞）時，`Space`、`-`、`Enter`、`↓`、`↑` 和貼上一樣一個音放一個（[`commands.md`](commands.md) 5.5 的 `sungApart`），一個 Command，框跳到後面的那個音。後面的音不夠時，剩下的字都放在最後一個音上，不丟掉；那裡放不下 32 字元時整個拒絕。框打開時裡面已經有好幾個這樣的字時，改完仍然全部留在這個拍點，不動後面的音。
  - 框裡的字和開框時相同、而別人這時改了那個拍點的歌詞時，`Space`、`Enter`、`↓`、`↑` 不寫入，別人寫的留著。
- `Space`：存入音節，跳到同一聲線的下一個非休止拍點（可以跨小節）。
- `-`：存入「音節加上 `-`」，表示字還沒結束，再跳到下一個。
- 輸入框是空的時按 `Space`：存入空字串，也就是延長（melisma）。
- **補充**：輸入框是空的時按 `Delete`：移除這個拍點的歌詞（不是延長），跳到下一個。
- **補充**：`Enter`：存入並離開歌詞模式。輸入框是空的、拍點也沒有歌詞時，不寫入任何東西（不是延長）。
- `Esc`：不存目前的輸入，離開歌詞模式。
- **補充**：已經是最後一個非休止拍點時，存入後框留在那裡（和 MuseScore 相同）：自動關閉的話，接著打的字母會變成譜面的按鍵，改掉音符。要離開按 `Enter` 或 `Esc`。
- 每存一個音節是一個 Command。32 字元以內。
- **補充**（#50）：`Shift+Enter` 與 `Ctrl+L` 是 `bindings.ts` 的 `lyrics` 綁定（情境 `pitched` 與 `fretted` 各一份），在鼓的聲部不是按鍵。`EditorSession` 用 `sungBeatFrom(doc, cursor, "here")` 找開框的拍點（游標拍點是休止時，往後找同一聲線的下一個非休止拍點；讀不懂的拍點略過），先把游標移過去（選取結束，也離開輸入模式），再以 `onEditLyric` 送出 `{ cursor, field, lyric }`（`field` 是哪一段；`lyric` 是 `lyricAt`：現有的音節，沒有或延長時是空字串）；從那裡往後都沒有非休止拍點時不送。唯讀時和 `Enter` 一樣被拒絕。
- **補充**（#50）：框裡的鍵在綁定表上，情境是 `lyricEntry`：`nextSyllable`（`Space`）、`joinSyllable`（`Minus`、`NumpadSubtract`）、`removeSyllable`（`Delete`）、`nextVerse`（`ArrowDown`）、`previousVerse`（`ArrowUp`）；另外沿用 `textEntry` 的 `saveEntry`（`Enter`）與 `cancelEntry`（`Esc`）。由 `lyricEntryEffectOf(key, platform)` 判斷；比對照第 1.1 節，`isComposing` 為真、或 `keyCode` 是 229 的鍵都不算，所以注音選字的 `Space` 不會存入、也不會跳拍點。`Shift+-` 等其他鍵是輸入框自己的；輸入框裡有字時的 `Delete` 也是輸入框自己的（刪字）。
- **補充**（#50）：殼把框裡的每個鍵連同輸入框的內容交給 `EditorSession.pressLyric(request, typed, key)`，回傳下一個 `LyricRequest`（框移到那個拍點，游標跟著過去；後面沒有非休止拍點時是同一個拍點，`lyric` 是剛存入的音節）、`"leave"`（離開歌詞模式，焦點回到譜面）、`"stay"`（音節超過 32 字元被拒，例如 32 個字再按 `-`；框不動，提示 `strings.score.lyricTooLong`）、`"nothing"`（沒有再上、再下一段：攔下這個鍵，框與框裡的字不動，也不提示）、`"gone"`（和弦與歌詞；那個拍點已經被別人拿掉，打的字沒有存進去：關閉，提示 `strings.score.lyricGone`；字沒改過時是 `"leave"`）或 `null`（輸入框自己的鍵）。貼上時殼在 `paste` 事件裡以接好的整段文字呼叫 `EditorSession.pasteLyrics(request, text)`：回傳 `{ next, written, left }` 時攔下事件、框移到 `next`；`"gone"` 同上；`null` 時交給輸入框自己貼。框是 `apps/web/src/components/LyricEntry.vue`，由 `apps/web/src/lyricEntry.ts` 的 `useLyricEntry` 管理（編輯視圖與樂句編輯器共用）；開在拍點下方（`overlay.ts` 的 `entryRect`，避開保留區域，同 6.1），每次重畫後依拍點的新位置重新放。焦點離開輸入框時當成 `Esc`，焦點去了哪裡同 6.1。

### 6.3 和弦輸入框（pitched 與 fretted）

**補充**（和弦與歌詞）：

- `K` 或 `Ctrl+K` 在游標拍點（輸入模式是剛輸入的拍點；休止、補上的休止也可以）旁邊開一個內嵌輸入框，內容預先填入現有的和弦名稱。沒寫過東西的第二聲線不開。
- `Enter`：存入並關閉。空的時移除和弦；本來就沒有時不寫入。
- `Esc`：不存，關閉。
- `Space`：存入，跳到同一聲線的下一個拍點；`Shift+Space`：存入，跳到上一個。休止也停，可以跨小節。框是空的時同樣存入（移除那裡的和弦），再跳過去。已經是最後一個（第一個）拍點時，存入後框留在那裡，理由同 6.2。
- 每存一個是一個 Command；和開框時相同時不寫入，所以別人這時寫在那個拍點的和弦留著，空的框也是。32 字元以內。打的名稱怎麼變成和弦記號、指法圖怎麼跟著走，見 [`commands.md`](commands.md) 5.5。
- 開框、`Enter` 與 `Esc` 不改變游標、選取與模式，所以輸入模式裡存好就能接著打下一個音。`Space`、`Shift+Space` 帶著游標走，選取與輸入模式因此結束。
- 鍵在 `bindings.ts`，情境是 `chordEntry`：`nextChord`（`Space`）、`previousChord`（`Shift+Space`），另外沿用 `textEntry` 的 `Enter` 與 `Esc`，由 `chordEntryEffectOf(key, platform)` 判斷；比對照第 1.1 節，輸入法組字中的鍵都不算。
- `EditorSession` 以 `onEditChord` 送出 `{ cursor, name }`；唯讀時和 `Enter` 一樣被拒絕。殼把框裡的每個鍵交給 `pressChord(request, typed, key)`，回傳下一個 `ChordRequest`（框移過去）、`"leave"`（關閉）、`"gone"`（那個拍點已經被別人拿掉，打的名稱沒有存進去：關閉，提示 `strings.score.chordGone`；名稱沒改過時是 `"leave"`）、`"stay"`（超過 32 字元被拒，框不動，要提示）或 `null`（輸入框自己的鍵）。
- 屬性面板的名稱欄用 `nameChord(cursor, typed)`，指法圖的對話框用 `chordAt(cursor)` 與 `setChord(cursor, chord | null)`。

## 7. 介面上的對應按鈕

- 頁面工具列（兩種編輯視圖）：Flag 總數與「下一個 Flag」（`Shift+F8`）、播放、混音、存成樂句。只在可編輯視圖的：插入與刪除小節（補充：很多筆電沒有 `Insert` 鍵，Mac 完全沒有）、聲部、樂句側欄、記號面板、屬性面板，以及游標在鼓的聲部時的鼓墊。
- 音符工具列（`NoteToolbar.vue`，只在可編輯視圖）：輸入模式、時值、附點與雙附點、休止、連結線、升降還原、連音、聲線、和弦、歌詞、拍點文字、復原、重做。
- 記號面板、屬性面板與鼓墊（[`views.md`](views.md) 3.2）有所有的記號與技巧。
- **補充**（和弦與歌詞）：和弦、歌詞與拍點文字在音符工具列與記號面板有按鈕，按下去和 `K`、`Shift+Enter`、`Enter` 一樣開輸入框；屬性面板也可以直接改。
- **沒有鍵、只有按鈕的**：雙附點、取消連音、fermata、短倚音以外的裝飾音、和弦的指法圖與升降半音、貼上整段歌詞、推弦的半音數、弦樂 TAB 的 tenuto、在游標小節之後插入小節、其餘 10 個鼓件，以及小節欄位（[`commands.md`](commands.md) 第 6 節）。
- **沒有按鈕、只有鍵的**：移動游標與延伸選取的鍵（可以用滑鼠）、`[` 與 `]`（可以點記號）、`Esc`、`Shift+Q` 與 `Shift+W`（可以用時值與附點的按鈕）、`R`（可以複製再貼上）、`Alt+2`–`Alt+9`（可以用 `Shift`＋音名）、`Alt+Shift+↑` 與 `Alt+Shift+↓`、音名與格號（可以用滑鼠放）、鼓的 `↑` `↓`，以及剪貼簿的鍵（瀏覽器選單）。
- 按鈕的提示顯示這個平台的鍵，由第 1.3 節的 `keyNameOf` 產生，例如刪除小節在 Windows、Linux 是 `Ctrl+Delete`，在 Mac 是 `⌘⌫`。
- 按鈕執行的是和鍵同一個動作（`EditorSession.run`），所以按下去的效果完全相同。
- 譜尾：「＋小節」按鈕（同 `Ctrl+B`）。
- 唯讀編輯視圖：會改動文件的鍵第一次按到時提示「檢視者無法修改」，之後不再提示（[`views.md`](views.md)）。
