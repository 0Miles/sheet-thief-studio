# MuseScore 式的編輯

狀態：**已實作**（2026-12-27）。owner 決定外觀、滑鼠、節奏、鍵位都照 MuseScore，並同意 [ADR 0007](../adr/0007-overwrite-rhythm-with-beats-keyed-by-position.md) 的資料結構（[`README.md`](README.md) 的「owner 的裁定」第 4 項）。

規則本身在 [`commands.md`](commands.md)、[`keymap.md`](keymap.md)、[`views.md`](views.md)、[`schema.md`](schema.md)、[`flags.md`](flags.md) 與 [`phrases.md`](phrases.md)。這份只留別處不寫的：依據什麼、和 MuseScore 哪裡不同、哪些不做、哪些還沒試過。

依據：MuseScore Studio 4.7.8 的預設快捷鍵（`src/app/configs/data/shortcuts.xml`）、輸入的原始碼（`cmd.cpp`、`noteentry.cpp`、`tuplet.cpp`）與官方手冊。只參考行為，不複製它的程式碼與圖示（GPLv3）。

## 1. 兩種模式

一般模式與輸入模式照 MuseScore 的一般模式與 note input；規則見 [`commands.md`](commands.md) 第 1 節，滑鼠見 [`views.md`](views.md) 2.1。

不同的地方：

- MuseScore 的一般模式可以什麼都不選；這裡游標一直在某個音或休止上，其他成員也看得到它。
- 輸入模式裡，`Shift+S`、`Shift+V` 等演奏記號加在**剛輸入的音**上，MuseScore 是加在下一個音。工具列只顯示下一個音的時值與升降，沒有地方看得出下一個音會帶哪些記號；同一個動作也在記號面板與屬性面板，那裡改的是看得到的音。升降記號與附點仍是下一個音的。

## 2. 節奏

照 MuseScore 的規則，細節在 [`commands.md`](commands.md)：

1. 小節永遠是滿的，沒寫東西的時間是休止：第 1 節，[`schema.md`](schema.md) 第 6 節。
2. 寫入一段長度就取代那段時間的內容：5.1。只被蓋到前半的拍點，剩下的時間保留原本的音（MuseScore 的 `makeGap` 用 `addClone`）。
3. 超出小節就切開、用連結線接到下一小節：5.1。
4. 改短空出休止，改長覆蓋後面：5.3。
5. `Delete` 留下同樣長度的休止：5.2。
6. 連音先選整組的時值，再指定分成幾個：5.3。
7. 第二聲線寫過東西的小節才顯示休止：[`schema.md`](schema.md) 第 6 節。

不同的地方：

- **寫到譜尾就停，不自動加小節。** 加小節影響所有聲部，一律要明確操作。
- **鼓沒有連結線**：跨小節或寫不下的部分是休止，MuseScore 會連起來。
- **改拍號不重排後面的音樂**：超出的拍點只標記。重排會改寫所有聲部之後的每個小節，和別人的輸入衝突。
- **弦樂 TAB 只有一條聲線**；其他聲部兩條，MuseScore 有四條。
- 時值從 64 分到全音符，附點最多兩個。連音不能巢狀，也不能跨小節。
- **選取裡的數字鍵與附點**在原地改每個拍點，前面的拍點變長時會蓋掉後面的。整段一起縮放用 `Q`、`W`。
- **`W` 只加長寫下的音**：選取結尾沒寫東西的時間不加長，不蓋掉後面的音樂；MuseScore 連尾端的休止一起放大。
- **鼓墊**按下去寫在鼓件自己的聲線，和字母鍵相同；MuseScore 的打擊樂面板寫在目前的聲線。要把別的鼓件放進第二聲線，在那裡的拍點上用 `Shift`＋字母，或寫好再按 `Ctrl+Alt+2`。
- 連音的刪除、縮短照一組一組來。從 schema 1 來的不完整連音照樣能編輯；它裡面短於 64 分音符的空隙沒有音值寫得進去，維持休止。

## 3. 鍵位

鍵位表（含 macOS）與規則都在 [`keymap.md`](keymap.md)。

2026-12 以前的鍵換掉的，成員最容易撞到的是：鼓的字母（原本 `K` 是 kick、`S` 是 snare，現在是 MuseScore 大鼓組的 `A`–`H`）、`Shift+S`／`Shift+V`（原本是滑出、vibrato）、五線譜的 `↑` `↓`（原本移動游標，現在改音高）、`F8`（原本是下一個標記，現在是屬性面板）與數字鍵盤（TAB 原本是格號，現在是時值）。

### 做不到的鍵

綁定的測試（`packages/score-editor/tests/tables.ts`）從這張表讀第一欄，確認它們沒有綁定。

| MuseScore 的鍵 | 功能 | 原因 | 這裡的替代 |
|---|---|---|---|
| `Ctrl+T` | 譜表文字 | 瀏覽器開新分頁 | `Enter` |
| `Ctrl+Shift+T` | 系統文字 | 瀏覽器重開分頁 | 屬性面板的段落名稱 |
| `Ctrl+Shift+W` | 以雙倍時值貼上 | 瀏覽器關視窗 | 先貼上再按 `W` |

不照做的功能：第 3、4 聲線、MIDI 鍵盤與螢幕鋼琴輸入、即時輸入、重設音高模式、插入模式、自由拖曳與間距微調、改拍號時自動重排、自己改快捷鍵。

其他不同的地方：

- **TAB 的兩位數格號有 600 ms 的時限**。MuseScore 沒有時限，先打 1 再打 2 永遠變成 12。
- **`Home`、`End` 是小節的頭尾**，MuseScore 是頁首、頁尾；`Ctrl+Delete` 只刪整小節，MuseScore 還能刪小節的一部分。
- **弦樂技巧用 `Shift`＋字母**：MuseScore 沒有給預設鍵。
- **TAB 沒有綁 `Alt+Shift+↑`、`Alt+Shift+↓`**（MuseScore 是依音階移動）：`↑` `↓` 已經是逐格，`Ctrl+↑` `Ctrl+↓` 換弦。
- 時值鍵在選取裡有寫下的音時只改那些音，不改沒寫的休止；連音鍵兩者都分。

## 4. 畫面

音符工具列在上、記號面板在左、屬性面板在右、鼓墊在下，照 MuseScore 的配置；規則見 [`views.md`](views.md) 3.2。

不同的地方：MuseScore 的面板可以拖動、浮動與自訂；這裡的位置固定，成員只決定開或關。看譜檢視與手機版面不變。

## 5. 還沒試過、已知的限制

- **待實測的鍵**：[`keymap.md`](keymap.md) 標「待實測」的鍵在瀏覽器或作業系統有預設功能，頁面能不能擋下還沒有人試。被拿走時改用哪個按鈕或鍵，見 [`keymap.md`](keymap.md) 1.2；步驟見 [`testing.md`](testing.md) 第 6 節第 8 項。
- **手感**（預覽音符、輸入游標、面板的寬度）要由人打一段譜判斷（[`testing.md`](testing.md) 第 6 節第 9 項）。
- 一般模式裡復原不會把游標帶回被復原的地方（輸入模式會）：成員可能已經去做別的事。
- 辨識讀到的裝飾音仍然略過並列在審核頁（[`recognizer.md`](recognizer.md) 7.2），由成員用裝飾音補上。
- alphaTab 不在 TAB 上畫圓滑線、accent、tenuto；這些記號照樣存著、照樣匯出。
