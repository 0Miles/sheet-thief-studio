# 一起播放的誤差與藍牙延遲：可行性評估

2026-12-29。原本只是評估；第 4 節的第 1 步之後已經實作（[`spec/playback.md`](spec/playback.md) 第 9 節），其餘都還沒。已經實作的「一起播放」規則在 [`spec/playback.md`](spec/playback.md) 第 8 節。

## 結論

| 問題 | 可行嗎 | 全自動嗎 | 預期的誤差 |
|---|---|---|---|
| 所有人的進度同步 | 可以 | 可以 | 目前設計上每台 25 ms 以內；改用逐樣本校正後，目標是個位數 ms。前提是網路來回對稱 |
| 藍牙播放時，聲音與譜面進度一致 | 可以，但不能只靠瀏覽器回報的延遲 | macOS 大致可以；iOS、Android 不一定；**Windows 的 Chrome 不行** | 自動的部分看平台：macOS 的 Safari 用內建喇叭約 10 ms，最差的 Android 約 330 ms；加一次校正後估計 20–50 ms |
| 同一個房間裡，各人用不同的藍牙喇叭或耳機，聽起來同時 | 部分可以 | 不行 | 取決於上一列每台裝置的誤差 |

建議：**預設自動，另外提供一次校正**。校正結果以輸出裝置分開記住，換裝置或覺得不準時可以重做。

這份報告裡的數字都來自別人的量測或原始碼，出處附在各節。**我們沒有在實際裝置上量過任何一項**；「估計」與「目標」是推論。

## 1. 誤差從哪裡來

聲音聽到的時刻，與伺服器認為的時刻，相差的是下面幾項的總和：

| 來源 | 大小 | 目前處理了嗎 |
|---|---|---|
| 播放指令到達各分頁的時間不同 | 幾 ms 到幾百 ms | 處理了：指令 700 ms 後才生效 |
| 各裝置的時鐘不同 | 任意 | 處理了：和伺服器對時 |
| 對時本身的誤差 | 最差是來回時間的一半 | 降低了：取來回最短的一次 |
| 播放器啟動的延遲 | 每台不同 | 處理了：第一次的誤差會被學到 |
| 各裝置的音訊時鐘快慢不同 | 每分鐘幾 ms | 處理了，但方法粗：超過 25 ms 才跳一次 |
| **輸出延遲**（音訊系統、藍牙） | 喇叭數十 ms，藍牙約 100–500 ms | 只處理了譜面：扣掉瀏覽器回報的延遲。各裝置之間沒有 |

最後一項最大，而且同時造成兩個問題（譜面的部分已照瀏覽器回報的值扣掉）：譜面的進度比聽到的聲音早，以及各裝置之間聽起來不同時。

## 2. 所有人的進度同步

### 2.1 對時能多準

- 只量來回時間時，網路去程與回程不對稱造成的誤差看不出來，上限是來回時間的一半（[PTB 的論文](https://uhr.ptb.de/wst/paper)）。
- 不篩選的單次查詢在 Wi-Fi 平均差 31 ms、4G 平均差 192 ms（[IMC 2016](https://cs.colgate.edu/~jsommers/pubs/imc16.pdf)，UDP 的 SNTP，而且 Wi-Fi 刻意加了干擾），所以一定要篩選。我們已經取來回最短的一次。
- 瀏覽器裡做同樣的事，有研究回報每台裝置 1–10 ms、標準差 5 ms（[Lambert 等人，2016](https://hal.science/hal-01304889)，只讀得到摘要）；也有一篇學士論文做不到 10 ms 以內。所以個位數 ms 做得到，但不保證。沒有找到用 WebSocket 分 Wi-Fi 與行動網路的量測。

### 2.2 要多準才夠

- 不同地點、各自聽自己的：幾十 ms 沒有人會發現。
- 同一個房間：兩份同樣的琴聲相差約 7–8 ms 就會聽成兩下；持續的音樂可以到約 40 ms（[回顧](https://pmc.ncbi.nlm.nih.gov/articles/PMC4310855)）。
- 真人合奏本來就差 24–49 ms（[量測](https://pmc.ncbi.nlm.nih.gov/articles/PMC4196478)）。

所以目前的 25 ms 對「各自在家一起看譜」足夠；「同一個房間一起放出聲音」不夠。

### 2.3 怎麼做到更準

目前的瓶頸是校正的方法。alphaTab 改速度或跳位置時會丟掉緩衝的樣本，聽得到中斷，所以不能常常微調。

可行的做法是**逐樣本校正**：alphaTab 的合成器把樣本交給主執行緒的 `player.output.addSamples`，在那裡偶爾多放或少放一個樣本，就能無聲地追上進度。

- [Snapcast](https://github.com/badaix/snapcast) 用這個方法，README 說通常在 0.2 ms 以內（沒有寫量測方法；不是瀏覽器）。
- 瀏覽器裡最接近的是 [sendspin-js](https://github.com/Sendspin/sendspin-js)：依誤差大小分級，小的調速度，大的才跳。沒有公開的量測。
- 各裝置的音訊時鐘與標稱值相差約 1–80 ppm（[論文](https://arxiv.org/pdf/2307.11263)引用的數字），兩台最差每分鐘差約 10 ms，逐樣本校正綽綽有餘。
- 代價：依賴 alphaTab 沒有公開的介面。照 [ADR 0003](adr/0003-renderer-behind-an-interface.md)，只寫在 `packages/score-render`，並用測試守住；升級 alphaTab 時要重新確認。

## 3. 藍牙：聲音與譜面的進度

### 3.1 原因

alphaTab 回報的位置是「已經交給音訊系統的樣本」，不是「已經聽到的」。譜面因此早了一個輸出延遲。延遲知道的話，修正很簡單：畫播放位置時減掉它。難的是知道它是多少。

古典藍牙（A2DP）的延遲沒有固定值：四支 Android 手機各編碼平均 308–369 ms，各手機平均 244–484 ms（[SoundGuys](https://soundguys.com/android-bluetooth-latency-22732)，2018–2019 年的手機）。AirPods Pro 2 在 iPad 上約 126 ms，那是從點擊到出聲，而 iPad 自己的喇叭是 83 ms（[Coyle](https://stephencoyle.net/airpods-pro-2)）。所以不能內建一張表。

### 3.2 瀏覽器回報的延遲可以信嗎

`AudioContext.outputLatency` 的定義包含到發出聲音為止的所有延遲（[規格](https://webaudio.github.io/web-audio-api/#dom-audiocontext-outputlatency)）。Chrome 與 Edge 102、Firefox 70、Safari 18.4 起都有。實際的品質看平台：

| 平台 | 回報的值 | 依據 |
|---|---|---|
| Windows，Chrome | **不含藍牙**。回報 46–52 ms，實際約 245–295 ms；內建喇叭也差約 116 ms | [一台筆電的麥克風量測](https://github.com/musetric/musetric/issues/1059) |
| Windows，Firefox | 很可能同樣不含 | 只從原始碼推論 |
| macOS | 含藍牙：AirPods Pro 上三種引擎回報 160–168 ms；是否準確沒有人量過 | [WebKit 332976](https://bugs.webkit.org/show_bug.cgi?id=332976)、[332977](https://bugs.webkit.org/show_bug.cgi?id=332977) |
| macOS，Safari | 另有約 10 ms 的低報；換裝置後可能停在舊的值 | [332976](https://bugs.webkit.org/show_bug.cgi?id=332976)、[332978](https://bugs.webkit.org/show_bug.cgi?id=332978)，都還沒修 |
| iOS | 含藍牙；剛接上 AirPods 時可能差約 55–60 ms，20–30 分鐘後才吻合 | [一位開發者的原生測試](https://developer.apple.com/forums/thread/679274)，2021 |
| Android，Chrome | 不一定：同一支手機、同一副耳機，有時回報約 50 ms，有時約 316 ms；實際約 380 ms | [同上的 musetric 量測](https://github.com/musetric/musetric/issues/1059) |

從回報的值看不出它含不含藍牙，瀏覽器也沒有告訴網頁輸出是不是藍牙。所以**做不到到處都準的全自動**。同類的產品 Beatsync 也是：回報超過 100 ms 就不採用，改讓使用者手動微調（[原始碼](https://raw.githubusercontent.com/freeman-jiang/beatsync/main/apps/client/src/store/global.tsx)）。

### 3.3 校正的方法

| 方法 | 準確度 | 問題 |
|---|---|---|
| 麥克風錄自己發出的聲音 | 最準，幾 ms | 耳機的聲音麥克風聽不到，要拿著耳機貼近；開麥克風可能讓藍牙耳機切到通話模式（[Windows](https://learn.microsoft.com/windows-hardware/drivers/bluetooth/bluetooth-classic-audio)、[macOS](https://support.apple.com/en-gb/102217)），量到的就不是播放時的延遲；還要麥克風權限 |
| **跟著聲音打拍子** | 估計 20–50 ms | 每個人有自己的偏差：非音樂人平均早 22.5 ms、人與人的標準差 52 ms，鋼琴家晚 7.5 ms、標準差 21 ms（[研究](https://pmc.ncbi.nlm.nih.gov/articles/PMC3911931/)） |
| 拉桿調到閃光與喀聲同時 | 沒有找到量測 | 每個人感覺的「同時」也不同 |

建議打拍子，分兩段各約 10 秒：先跟著**無聲的閃光**打，再跟著**喀聲**打，用兩段的差當延遲。按鍵的延遲與個人習慣大多會抵消。這個抵消是推論，要在實際裝置上驗證。結果可以再用拉桿微調。

校正不是一勞永逸：同一支手機配同一副耳機，隔一次再用曾差 26 ms，藍牙關掉重開之後曾差到數百 ms（[musetric](https://github.com/musetric/musetric/issues/1059)）；當場重新校正則回到幾 ms。所以要讓使用者隨時能重做。

### 3.4 要多準才夠

看影片時，聲音早 45 ms 以內、晚 125 ms 以內不會被發現（[ITU-R BT.1359](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.1359-1-199811-I!!PDF-E.pdf)，1998 年的電視素材）。沒有找到針對樂譜播放位置的研究。校正後剩下 20–50 ms 大致在這個範圍內；沒有校正的 200 ms 不在。

## 4. 建議的做法

依價值排序，每一步都能單獨上線。

1. **譜面減掉回報的延遲（全自動）。已實作。** `packages/score-render` 讀 `outputLatency`，播放中每秒重讀一次（換裝置沒有可靠的事件）；畫播放位置與跟隨捲動時用扣掉延遲的位置。播放的控制仍用原本的位置。對所有視圖都有用，不只一起播放。
2. **一次校正（選用）。** 混音面板加「校正聲音延遲」：3.3 的打拍子，加上微調的拉桿。以輸出裝置記在這個瀏覽器；拿不到裝置名稱時（要麥克風權限）只記一組，回報的延遲大幅改變時提醒重做。記的是「比回報的多多少」，這樣回報的值變動時仍然有用。
3. **一起播放也扣掉延遲。** 每台裝置依自己的延遲提早送出，讓大家**聽到**的時刻相同。預留的 700 ms 足夠涵蓋一般的藍牙延遲。
4. **逐樣本校正。** 只有要在同一個房間一起出聲時才需要。工作量最大，風險在 alphaTab 的內部介面。

動手之前先做一個小量測：Windows 加 Chrome 加一副藍牙耳機，把耳機貼近另一支手機錄影，同時拍到螢幕，數譜面與聲音差多少。這能確認 3.2 在你們用的裝置上是否成立，也是之後驗收的方法。

## 5. 沒有查到或沒有做的

- 沒有在實際裝置上量測：一起播放各裝置間的誤差、任何平台的藍牙延遲、打拍子校正的準確度。
- 沒有找到 LE Audio 或 aptX 低延遲系列在瀏覽器裡的量測。
- Windows 的藍牙結論主要來自一台筆電與兩個藍牙裝置。
- 沒有確認手機鎖定螢幕或切到背景後的情形；iOS 上 Web Audio 在背景預設會停，回到前景後一起播放能不能自己追上，沒有試過。
