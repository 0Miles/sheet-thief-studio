# 共編伺服器、持久化、版本

`/collab` 的 Hocuspocus 設定、驗證、在場、斷線，以及版本的建立、保存與還原。設計理由見 ADR 0001、ADR 0002 增補、ADR 0005。標「補充」的是 spec 撰寫者保守補上的細節。

## 1. 文件與持久化

- 一份樂譜對應一個 Hocuspocus document，`documentName` 就是樂譜 id。
- Yjs 狀態以 `bytea` 存在 Postgres，是唯一的真相。
- 每次儲存都整份覆寫 `Y.encodeStateAsUpdate`，不存增量（100 × 5 的譜約 501–558 KB，S4）。
- 這取代 spike 存在記憶體裡的 `Map`（`apps/server/src/collab.ts:17-25`）。
- 繼續用 crossws 把 Hocuspocus 掛在 Fastify 的 `/collab`（`collab.ts`）。Hocuspocus v4 沒有「掛到既有 HTTP server」的現成方法，升版時要對照它的 `Server.ts`。
- **補充**：儲存的 debounce 用 Hocuspocus 的 `debounce: 2000`、`maxDebounce: 10000`（毫秒）。最後一個連線離開時立即儲存（Hocuspocus 的預設行為）。

### 1.1 `scores` 表（補充：欄位草案）

| 欄位 | 說明 |
|---|---|
| `id` | 樂譜 id（`documentName`） |
| `title`、`artist` | 從文件的 `meta` 鏡射，供列表使用 |
| `doc_state` | `bytea`，`Y.encodeStateAsUpdate` 的結果 |
| `schema_version` | 文件目前的 `schemaVersion` |
| `link_token` | 唯讀連結的 token，可以是 null（[`accounts.md`](accounts.md)） |
| `created_at`、`updated_at`、`deleted_at` | `updated_at` 在每次儲存時更新，樂譜庫顯示它，也依它排序 |
| `deleted_with` | 跟著哪個資料夾進垃圾筒；單獨刪除的是 null（[`library.md`](library.md) 第 5 節） |
| `preview` | `jsonb`，開頭的一小段 `ScoreJSON`，畫縮圖用；還沒算過是 null（[`library.md`](library.md) 2.1） |

## 2. Hocuspocus 掛鉤

| 掛鉤 | 做什麼 |
|---|---|
| `onAuthenticate` | 用 collab ticket 查出帳號或唯讀連結，以及角色（第 3 節）。不存在、已刪除、或和 ticket 不符的樂譜 id 一律拒絕，避免建出空文件（`spike-report.md:348`）。Viewer 與訪客設 `readOnly` |
| `onLoadDocument` | 從 `scores.doc_state` 載入；跑 `Y.Doc` 那一面的遷移（[`schema.md`](schema.md) 第 10 節）。遷移只放在這裡。**補充**（#12）：遷移之後也執行一次 `putBackWritten`、`dropTakenOut` 與 `fillMissingContent`（第 4 節）。文件比伺服器新、或缺少遷移步驟時，凍結這份文件（2.1）。**補充**（#102）：任何讀取之前，先檢查儲存的狀態（`updateWithinDepth`）；含有巢狀超過 `MAX_VALUE_DEPTH` 的值（這個上限之前寫進去的）時，在副本上拿掉（`dropTooDeep`）再載入，所以沒有成員收到這種值。warn log 寫出拿掉了幾個值，以及前 5 個的位置（`dropTooDeep` 回傳的路徑，例如 `parts/gtr/content/b1/0:0/3/notes/s6`）。凍結的文件也拿掉，但只在記憶體裡（不儲存）；沒有凍結的照下面的規則立刻存一次。伺服器自己也解不開的狀態：寫 error log，`onLoadDocument` 丟例外，這份樂譜開不了，process 與其他樂譜不受影響 |
| `onChange` | 先把 `meta.schemaVersion` 守在目前的版本（`keepSchema`，2.2），並把別人寫過的小節與聲部放回來（`putBackWritten`，第 4 節）；debounce 過之後，以參與者身分執行 `fillMissingContent`（第 4 節） |
| `beforeHandleMessage` | **補充**（#12）：文件被凍結時，把這條連線設成 `readOnly`（2.1） |
| `beforeSync` | **補充**（#102）：非唯讀連線送來的 SyncStep2 與 Update，套用之前檢查（`updateWithinDepth`，第 9 節）：含有巢狀超過上限的值、或解碼本身失敗（lib0 `readAny` 的 `RangeError`）時，寫 warn log，先對這條連線送 `closed` 通知（2.1），再以 `Forbidden` 關閉這條連線與它的 socket（和第 6 節的 `close` 相同），這則訊息與它之後排隊的訊息都不套用。文件不變，其他成員收不到 |
| `connected` | 連線進對照表（第 6 節）。**補充**（#12）：文件被凍結時，送出 `readOnly` 通知（2.1） |
| `onStateless` | 對時與一起播放的訊息（2.3）；其他內容一律忽略 |
| `onClose` | 這條連線離開一起播放（2.3） |
| `onStoreDocument` | 整份覆寫 `doc_state`；把 `title`、`artist` 鏡射到 `scores` 表；更新 `schema_version`、`updated_at`、`preview`（縮圖用的一小段；算不出來時不影響儲存）。**不要**在這裡修改文件，否則會再觸發一次儲存。**補充**（#12）：`title`、`artist`、`schemaVersion` 用 `readScore` 讀，讀不懂的 `title` 鏡射成空字串、`artist` 鏡射成 null、`schemaVersion` 鏡射成目前的版本，不丟例外；被凍結的文件完全不寫（`updated_at` 也不動） |
| `beforeHandleAwareness` | 覆寫身分欄位、移除訪客的狀態（第 5 節） |
| `onDisconnect` | 剩 0 個連線時建立版本（第 8 節） |
| `afterLoadDocument`、`afterUnloadDocument` | 開始、停止這份文件的 10 分鐘版本計時器（補充） |
| `beforeUnloadDocument` | **補充**（#131）：只卸載記憶體裡以這個名稱登記的那一份文件，其餘一律拒絕。Hocuspocus 以名稱卸載，而且儲存完成後是用一個 0 ms 的計時器去卸載；這個計時器可能在原本的文件已經卸載（例如伺服器自己的 direct connection 結束時立刻卸載）、樂譜又為成員重新載入之後才執行，若照做會把新載入、成員正在用的文件從記憶體移走：下一位打開的成員會從 Postgres 再載入另一份，兩份文件的儲存互相覆蓋 |

- 新樂譜的初始內容（聲部、小節、拍號、速度）由伺服器以參與者身分建立，客戶端不建：`POST /api/scores` 在伺服器端建好 `Y.Doc`、寫進 `scores.doc_state`，然後回傳 id。
- 讀取用的函式（建立版本、鏡射標題）和客戶端是同一個 `docToJson`，讀取時容錯（[`schema.md`](schema.md) 第 11 節）。
- **補充**（#12）：Hocuspocus 在 `onLoadDocument` 結束之後才開始監聽文件的變動，而且沒人修改過的文件在最後一條連線離開時直接卸載、不儲存。所以載入時的遷移或補齊**確實改了文件**時，`onLoadDocument` 自己立刻存一次（`doc_state`、`title`、`artist`、`schema_version`、`updated_at`，和 `onStoreDocument` 同一個函式）；沒有改動時不存。理由：不存的話，下次載入會用新的 Yjs client id 重做一次，還留著上一次那些操作的分頁（斷線重連、離線編輯）把它們推回來時，同一個小節的兩個內容容器只留一個，寫在另一個裡的音符會無聲消失。這次儲存失敗時只寫 error log，文件照常開啟，隨下一次修改儲存。載入時的補齊丟例外時也只寫 error log、照常開啟。

### 2.1 凍結的文件與 `readOnly` 通知（補充，#12）

伺服器載入時發現文件比自己新（[`schema.md`](schema.md) 第 9 節）、缺少遷移步驟（第 10 節）、或某個遷移步驟執行時丟出例外，這份文件在記憶體裡的期間就是**凍結**的：

- 不遷移、不執行 `fillMissingContent`、不儲存（關閉伺服器時的儲存也跳過）。遷移在一份複本上執行，所以步驟執行到一半失敗時，成員拿到的仍是資料庫裡原本的內容。
- 每一條連線都是 readOnly，Owner 與 Editor 也一樣。第一批連線在文件載入之前就通過了 `onAuthenticate`，那時還不知道要凍結，所以不在那裡設，而是在 `beforeHandleMessage` 設 `connection.readOnly`：每則訊息（包含載入期間排隊的）套用之前都會經過它。Hocuspocus 在驗證通過時回給 provider 的 `scope` 因此可能仍是 `read-write`，客戶端不能靠它判斷。
- 伺服器自己的修改（`app.collab.change`）也被拒絕（丟例外）。
- 文件卸載後解除；下次載入重新判定（部署補上遷移之後就恢復正常）。

**回報管道**：伺服器在 `connected` 掛鉤對這條連線送一則 Hocuspocus stateless 訊息（`connection.sendStateless`），內容是 JSON，形狀是 `packages/contracts` 的 `collabNotice`：

```ts
{ type: "readOnly", reason: "newerSchema" | "missingMigration" | "migrationFailed" }
```

- 每條連線建立時（包含重連）送一次；文件沒有被凍結時不送。訪客與 Viewer 也收得到（他們本來就唯讀，可以忽略）。
- 這則訊息在連線建立時就送出，通常早於同步完成：客戶端要在建立 provider 時就給 `onStateless`，不能等 `synced` 之後才掛。
- 客戶端收到後以唯讀開啟並提示原因（[`views.md`](views.md)）。`newerSchema` 客戶端自己也讀得出來（`meta.schemaVersion`）；`missingMigration`（缺步驟，`migrateDoc` 丟 `MissingMigration`）與 `migrationFailed`（步驟執行失敗；log 裡兩者的訊息不同）只有這則通知能告訴它。
- `type` 留給日後其他通知使用；客戶端忽略不認得的 `type`。
- **補充**（#109）：web 的客戶端處理在 `apps/web/src/notices.ts` 的 `lockWhenReadOnly`，ScoreView 建立 provider 後立刻掛上，把 `reason` 交給 `ScoreView.vue` 的 `lockReadOnly`（和 `newerSchema` 由文件判斷時同一個入口，[`views.md`](views.md) 第 10 節）。通知和同步誰先到沒有保證（Hocuspocus 先處理排隊的同步訊息、再呼叫 `connected`，兩者都是非同步的），所以兩種順序都要能處理：
  - 通知先到：還沒開始打譜，以唯讀編輯視圖開啟。
  - 同步先到、已經在可編輯視圖：丟掉本機文件、以唯讀重新開啟（`Closing` 的 `reopen` 帶 `readOnly`，ScorePage 傳給新的 ScoreView），新的 ScoreView **一開始就是唯讀**；不這樣的話，新的那個又可能同步先到、又重開。
  - **丟掉本機修改時要告知使用者**：丟掉本機文件之前，先判斷這個分頁有沒有伺服器可能沒有的修改（例如離線時打的、重連後才被鎖），判斷是 `apps/web/src/access.ts` 的 `ownChangesOf`：文件裡這個分頁自己的 client 的 clock，比最後一次 provider 回報全部同步（`unsyncedChanges` 為 0）時大，就是有。凍結文件的 readOnly 連線對沒套用的更新回 `SyncStatus(false)`，provider 的 `unsyncedChanges` 不會歸零，所以這些修改不會被當成已同步。有的話，重新開啟的樂譜說明「已改用伺服器上的版本，這個分頁沒同步到伺服器的修改已經丟掉」再接鎖住的理由（`strings.score.readOnlyDropped`，比照 `closed` 的 `reloaded`）；沒有就只說鎖住的理由。限制：伺服器在確認之後、儲存之前當掉而遺失的修改不在判斷範圍內（客戶端看到的是已確認）。
  - 只有 Owner 與 Editor 會被鎖；Viewer 與訪客忽略這則通知。
  - **回到可編輯**：分頁內不自動解除，一直鎖到頁面重新載入（重新整理或重新進入樂譜）為止，提示文字寫明這件事。理由：通知與同步的順序沒有保證，客戶端無法可靠判斷「這次連線沒有通知」；鎖錯方向（以為可編輯、其實會被丟掉）比多按一次重新整理糟。
- **補充**（#102）：第二種通知是 `closed`，伺服器在關閉這條連線之前送出，表示這個分頁不要再連線：

  ```ts
  { type: "closed", reason: "tooDeep" }
  ```

  `tooDeep`：這條連線送來的更新含有巢狀太深的值（第 9 節）。這個值在分頁的文件裡，重連後同步時會再送一次、再被拒絕。Hocuspocus 的 provider 不論 close code 都會在約 1 秒後重連（每次一張新的 ticket），所以停止重連要靠客戶端：web 的 `apps/web/src/notices.ts` 的 `stopWhenClosed` 收到這則通知就讓 provider 的 socket 不再連線（`disconnect()`，在伺服器關閉 socket 之前），樂譜頁接著丟掉 provider、顯示原因（`strings.score.closed`），並提供「重新載入」：以伺服器上的內容重新開啟樂譜（`reopen`），這個分頁沒送到伺服器的修改全部丟掉，說明裡寫明這件事。close code 用 `Forbidden`（4403），沒有處理這則通知的舊分頁仍會重連。`readOnly` 通知的客戶端處理見上面的 #109 補充。

### 2.2 版本標記不倒退（`keepSchema`）

- 沒有凍結的文件在載入時已經遷移到目前的版本。之後任何修改把 `meta.schemaVersion` 改小時，伺服器在 `onChange` 裡**立刻**寫回 `SCHEMA_VERSION`，不等 debounce。
- 會改小的情況：部署更新期間還開著的舊版分頁，還原一個版本（或復原那次還原）時寫入它自己的版本；或它在伺服器更新時寫的值，合併後勝過遷移寫的。
- 不寫回的話，舊分頁會以為這份樂譜是它懂的版本而繼續打（[`schema.md`](schema.md) 第 9 節），下次載入還會把已經遷移過的內容再遷移一次。寫回之後，舊分頁照「較新的 schema」鎖成唯讀。
- 測試：`apps/server/tests/collabUpkeep.test.ts`。

### 2.3 一起播放

規則見 [`playback.md`](playback.md) 第 8 節。形狀在 `packages/contracts/src/sharedPlayback.ts`，伺服器的部分在 `apps/server/src/sharedPlayback.ts`。都用 Hocuspocus 的 stateless 訊息，不經過 `Y.Doc`，所以不進樂譜、不進版本、不影響復原。

| 分頁送出 | 誰可以 | 伺服器做什麼 |
|---|---|---|
| `clock` | 任何連線 | 只回覆這條連線：原樣的 `sent` 與伺服器的時刻 |
| `playbackJoin` | 任何連線；沒有人在一起播放時，只有成員能用它開始 | 加入，通知所有連線；訪客想加入但已經沒有了：只回覆這條連線 `playback: null` |
| `playbackControl` | 加入了的成員 | 換成新的位置、速度、播放與否，蓋上時刻，通知所有連線 |
| `playbackMoved` | 加入了的成員 | 播放照舊，只是樂譜改了（或播到結尾），換一種說法：用訊息裡的位置與時刻 `at`，通知所有連線。`of` 是原本的時刻；和伺服器現在的不同（別人已經換過，或按了暫停、跳轉），或 `at` 和伺服器的時刻相差超過 10 秒時，不聽 |
| `playbackLeave` | 加入了的連線 | 離開；最後一條離開時結束 |

- 伺服器的通知是 `sharedPlayback`：位置、速度、是否播放、時刻與人數，不含是誰。連線建立時若有人正在一起播放，立刻送一次。
- 狀態只在記憶體裡，以樂譜為單位。伺服器重新啟動後，重連的成員用自己的位置再開始，訪客等成員（[`playback.md`](playback.md) 8.1）。
- Viewer 的連線是 `readOnly`，但可以控制一起播放：這不修改樂譜。成員與訪客由連線的 context 分辨，不看訊息內容。
- 訊息最長 1000 字元，每條連線每秒最多 20 則；超過的、形狀不對的都忽略，不關閉連線。
- 人數改變時，加入的連線立刻得到回覆，其他連線最多晚 250 ms 才得知，期間的改變合併成一則。所以訪客反覆加入、離開，不會讓伺服器不停地通知所有人。
- 時刻用不會倒退的時鐘（`performance.timeOrigin + performance.now()`）。
- 限制：狀態在單一 process 裡，和 Hocuspocus 的文件一樣。

## 3. Collab ticket

成員和訪客都用同一種短期 ticket（ADR 0005）。

| 誰 | 怎麼取 | 回應 |
|---|---|---|
| 成員 | 帶 session cookie 呼叫 `POST /api/scores/:id/collab-ticket` | `{ ticket, role }` |
| 訪客 | 呼叫 `POST /api/s/:token` | `{ scoreId, title, ticket }`（補充：附上標題供頁面顯示） |

- ticket 有效 60 秒，只能用一次，內容帶「帳號（與 session id）或連結 token」、樂譜 id 與角色。
- **補充**：ticket 是 32 bytes 的亂數（base64url），存在 Redis：鍵 `collab-ticket:<ticket>`、TTL 60 秒，用 `GETDEL` 取出保證只用一次。
- **補充**（#106）：取出的值照 ticket 的形狀讀（`collabTickets.ts` 的 schema 經 score-model 的 `parsePlain`，只讀自有欄位，多的欄位丟掉）：不是 JSON、欄位不齊或型別不對（`kind` 不認得、`role` 不是三種之一等）時當成沒有這張 ticket，`onAuthenticate` 拒絕；這張 ticket 照樣被 `GETDEL` 用掉。理由：Redis 裡的值可能是舊版本寫的或被手動改過。伺服器從 Redis 讀回 JSON 一律經 `apps/server/src/storedJson.ts` 的 `readJson(stored, schema)`（session 也是），不直接 `JSON.parse` 轉型。
- **補充**：`onAuthenticate` 除了檢查 ticket 的樂譜 id 等於 `documentName`，也重新讀一次資料庫裡目前的角色（或連結 token 是否仍有效），以免 ticket 發出後 60 秒內的權限變動被略過。
- provider 的 `token` **一律傳函式**，每次連線（包含重連）都重新取一張新的 ticket（`@hocuspocus/provider` 的 `.d.ts:327`，型別是 `string | (() => string) | (() => Promise<string>) | null`）。傳固定字串的話，重連時會失敗。
- WebSocket upgrade 時不使用 cookie，所以不必處理跨站 WebSocket 劫持（CSWSH）。
- ticket 發放的速率限制見 [`security.md`](security.md)。

## 4. 補齊內容容器，放回與清理

- 只有伺服器補齊缺少的內容容器：在 debounce 過的 `onChange` 裡，以參與者身分執行 `fillMissingContent`（`packages/score-model` 的 `bars.ts`）。客戶端不補（ADR 0002:21）。容器是空的 `Y.Map`。
- `fillMissingContent` 也補齊缺少的聲線（[`schema.md`](schema.md) 1.1）。
- **補充**：debounce 1000 ms。沒有缺漏時不開交易，避免觸發多餘的儲存。
- **補充**（#12）：補齊直接在伺服器記憶體裡的文件上執行，像任何修改一樣廣播給成員並排進 debounce 的儲存。所有連線在 debounce 到期之前就離開、文件已卸載時，這次補齊不做；下次載入時在 `onLoadDocument` 補上並立刻儲存（第 2 節）。凍結的文件不補（2.1）。
- **放回**：成員復原自己新增（或放回）的小節、聲部，或改拍號拿掉小節時，另一人同時在裡面寫了東西，伺服器就把它放回樂譜（`bars.ts` 的 `putBackWritten`；規則見 [`commands.md`](commands.md) 第 9 節）。在 `onChange` 裡立刻做，不等 debounce：成員一直輸入時 debounce 會一直往後延。載入時也做一次。沒有要放回的時不開交易。做不成時寫 error log，修改照常留下；找內容時不遞迴，所以有人把 `Y.Map` 一層套一層放了幾千層也做得完。
- **清理**：不在樂譜裡超過 7 天（`TAKEN_OUT_FOR_MS`）的小節與聲部，載入時真的刪掉，連同所有內容（`dropTakenOut`），並立刻儲存。`divisions` 不清：還沒被復原的分法仍然有效，清掉會讓開著的分頁剛做的步驟一直等。
  - 只在載入時做，不在 `onChange` 做：時間由刪除的人的時鐘決定，時鐘慢很多的人剛刪的，會在他還能復原時就不見。文件一直有人開著時，收起來的內容就一直留著。
  - 清掉之後才復原刪除的分頁（一直開著、離線超過 7 天的）：那個步驟不再有作用，復原更早的一個。
- 凍結的文件兩件都不做。測試：`packages/score-model/tests/takenOut.test.ts`、`apps/server/tests/collabUpkeep.test.ts`。

## 5. 在場（awareness）

- Viewer 與訪客的連線是 `readOnly`：Hocuspocus 會丟棄它們送來的 Update 與 SyncStep2（`hocuspocus-server.esm.js:268-290`）。但 Awareness 不受 readOnly 影響，所以要靠下面的掛鉤擋。
- `beforeHandleAwareness`：用連線的 context 覆寫每個狀態的 `accountId`、`displayName`、`color`，並移除訪客連線的狀態。依據：修改後的狀態會被重新編碼再套用（`hocuspocus-server.esm.js:196-215`）。
- **訪客看不到在場**：Hocuspocus 把 awareness 廣播給同一份文件的每一條連線，沒有過濾的掛鉤（`Document.broadcastAwarenessUpdate`，:675-677），連線建立時還會送一次目前的狀態（`sendCurrentAwareness`，:434-438）。**補充**：所以在 `collab.ts` 的 crossws 介接層，包住訪客連線的 socket：送出的訊息若是 Awareness 類型（訊息開頭的文件名稱之後，`varUint` 類型是 1），直接丟掉。訪客的客戶端也不設定本機的 awareness 狀態（provider 的 `awareness: null`）。
- **補充**（#14）：訪客因此收不到任何 awareness；文件沒有人修改時，訪客的 socket 會完全沒有訊息進來，而 provider 30 秒沒收到訊息就重連（`messageReconnectTimeout`），每次都要取一張新 ticket。所以訪客的 provider 設 `forceSyncInterval: 15000`，每 15 秒送一次 SyncStep1，伺服器的回覆讓連線保持活著。
- 顏色的雜湊與調色盤見 [`views.md`](views.md) 第 8 節。
- `displayName` 改了之後，下一次該成員送出 awareness 時就會帶上新名稱（補充：伺服器在每條連線的 context 裡保存顯示名稱，改名時一併更新）。
- **補充**（#34）：寫法在 `apps/server/src/presence.ts` 與 `collab.ts` 的 `beforeHandleAwareness`。
  - 成員的狀態一律重建（`presenceOf`）：`accountId`、`displayName`（`onAuthenticate` 從資料庫讀，`PATCH /api/me` 經 `app.collab.renamed` 更新）、`color`（`colorOf`）來自連線；`mode`、`cursor`、`selection` 照 `packages/contracts` 的 `presenceCursor`、`presenceSelection` 檢查，形狀不對就是 null（id 最長 64 字元；`at` 是位置，最長 20 字元；`line` 是 −64..64 的整數；選取的兩端各自帶聲部、聲線與小節），`mode` 讀不懂就是 `read`；其他欄位一律丟掉，所以一個狀態的大小有上限，不會把大量資料廣播給每個成員。readOnly 的連線（Viewer、凍結的文件）一律是 `read`。
  - 一條連線只能代表一個 awareness client：它第一個提到的、而且不屬於同一份文件其他連線的那個（`clientsAllowed`）。其他 client 的狀態與移除都丟掉，所以 Editor 不能改寫或移除別人的游標。
  - 判斷集中在 `screenAwareness`：只有確定是成員的連線才套用；訪客、以及伺服器說不出是誰的連線（context 不明），整份更新都不套用（fail-closed）。伺服器自己的直接連線不送 awareness，不經過這裡。

## 6. 伺服器主動斷線

- 伺服器記住每條連線對應的帳號、session id、或連結 token，以及樂譜 id（補充：一份在記憶體裡的對照表，連線建立時加入、關閉時移除）。
- 以下情況，伺服器主動關閉相關的連線：成員被移除或降級、擁有權轉移、成員離開、登出、改密碼、重設密碼、帳號停用、唯讀連結被撤銷或重新產生、樂譜被刪除。各自關哪些連線見 [`accounts.md`](accounts.md) 第 9 節。
- 只關相關的連線時，不能用 `closeConnections(documentName)`，因為它會關掉整份文件的所有連線（`index.d.ts:207`）。用個別連線的 `close()`（`index.d.ts:1005`）。
- **補充**：關閉時用 `@hocuspocus/common` 的 `Forbidden`（權限變動、連結撤銷、樂譜刪除）或 `Unauthorized`（session 結束）。
- **補充**（#6）：關閉一條連線時，先用 `Connection.close()` 讓它離開文件（之後它送來的東西不再套用），再關閉它的 WebSocket。只送 Hocuspocus 的 CLOSE 訊息的話，provider 不會重連，那份文件就停在那裡；關掉 socket，provider 才會重連，並取一張新的 ticket。函式是 `app.collab.closeConnections({ scoreId?, accountId?, sessionId?, linkToken? }, event)`，只關所有欄位都相符的連線。
- **補充**（#6）：`onAuthenticate` 也確認 ticket 的 session 還沒結束，以免 ticket 發出後到連上之間結束的 session 留下連線。
- **補充**（#6、#14）：連線要到 `connected` 掛鉤才進對照表，而文件在那之前就從 Postgres 載入。這段時間發生的事件用「載入中」的標記處理，不需要 I/O：`onAuthenticate` 一取出 ticket、在查資料庫之前，就把這條連線（帳號、session、連結 token、樂譜 id）放進載入中的集合，查核失敗時移除；`closeConnections` 除了關閉對照表裡符合的連線，也在載入中符合的連線上記下關閉的事件，並立刻關閉它的 socket，讓它收不到文件；萬一 Hocuspocus 還是走到 `connected`，看到記號就以那個事件關閉。所以 session 結束、成員被移除或降級、連結撤銷、樂譜刪除，不論發生在查核之後或載入期間，都關得到這條連線（#6 原本在 `connected` 再查一次 session 的做法因此拿掉）。載入失敗、沒有走到 `connected` 的連線，在它的 socket 關閉時移出集合。

## 7. 客戶端：斷線、離線、重連

- 已開啟的分頁可以繼續編輯，重連時由 Yjs 合併；畫面顯示「離線」橫幅。
- 不做 IndexedDB 離線保存。
- `provider.unsyncedChanges > 0` 時，用 `beforeunload` 警告（`provider.unsyncedChanges` 在 `ScoreView.vue` 的 `updateSync` 裡讀得到）。**補充**（#35）：只在可編輯視圖警告；只有那裡會有本機的修改。
- **補充**（#35）：瀏覽器的 `offline` 事件一來就算離線（同步指示器是 `offline`、顯示橫幅；只有可編輯視圖的橫幅說可以繼續編輯，其他視圖與訪客的只說恢復連線後會繼續更新），並斷開 provider（`websocketProvider.disconnect()`）：關掉 socket，而且在 `online` 之前不再嘗試連線（每一次嘗試都只會失敗，瀏覽器還會把它記成 console error）；之後輸入的修改等下一次連線再送；不等 provider 30 秒收不到訊息才發現。`online` 事件時立刻重連，不等 provider 下一次嘗試；上一條 socket 還沒關完時 provider 的 `connect()` 什麼都不做，所以也把 `shouldConnect` 設回 true，讓它在那條 socket 關掉時自己重連。瀏覽器說離線的期間，指示器一直是 `offline`。
- 重連時：
  - 取 ticket 失敗（401 或 404），或拿到的 `role` 比原本低：客戶端丟掉本機的 `Y.Doc`，重新以唯讀載入並提示；本機未同步的修改放棄。只切換介面不夠，因為本機文件已經和伺服器分歧了。
  - **補充**：401 時提示「登入已失效」並導向 `/login`；404 時提示「你已經不是這份樂譜的成員，或樂譜已被刪除」；角色降低時提示「你的角色已改為檢視者」，以唯讀編輯視圖或 Read view 重新載入。
  - 角色變高（例如 Viewer 被改成 Editor）：**補充**：重新載入頁面，以新的角色開啟。
  - **補充**（#35）：判斷都在 provider 取 ticket 的函式裡（`POST /api/scores/:id/collab-ticket` 回的 `role`），在把 ticket 交給伺服器之前，所以伺服器不會再套用本機文件的內容。等 ticket 的期間打的字仍可能寫進這條還沒驗證的 socket（provider 取完 ticket 之後，不論成敗都會開始同步），但 Hocuspocus 對還沒驗證的連線只把訊息排隊，等不到 Auth 就不套用：這條 socket 隨 provider 一起關掉，或在 `timeout` 後被伺服器關掉，排隊的訊息一起丟棄。角色的比較只看「能不能修改」（`apps/web/src/access.ts` 的 `afterRoleChange`）：能改變成不能改、或反過來，丟掉本機文件、重新開啟；Owner 與 Editor 之間的改變（擁有權轉移的雙方）不丟本機文件，照常重連，只提示「你的角色已改為…」。
  - **補充**（#35）：「重新載入」是在同一頁換一個新的 `ScoreView`（新的 `Y.Doc` 與 provider，`ScorePage.vue`），不是重新整理瀏覽器；提示顯示在新開的譜上。404 時就地顯示 404 頁並帶上那句提示，網址不變（ticket #35 的驗收條件要的是 404 頁，所以不導向 `/`）。401 時登出這個分頁（session store 的 `expire`），導向 `/login`、帶 `redirect` 回到這份樂譜，登入頁顯示「登入已失效，請重新登入。」。
  - **補充**（#35）：取 ticket 的其他失敗（429、5xx、網路）視為暫時的：provider 停在沒有驗證的 socket 上，伺服器在 `timeout`（60 秒）後關掉它，provider 再重連、再取一次 ticket。
- 訪客的連結被撤銷或重新產生：伺服器關閉連線，重連時取 ticket 回 404。**補充**（#14）：頁面停止重連，狀態顯示「已斷線」，並提示「這個唯讀連結已經失效。」；已經畫出的譜留在畫面上（內容本來就在訪客的瀏覽器裡）。重新整理之後，取 ticket 回 404，顯示 404 頁。

## 8. 版本

### 8.1 用詞與內容

- 只用一個詞 **Version（版本）**：某一刻的 `docToJson` 結果，存成一列。snapshot、history、revision 都列為 Avoid；前身專案的 Revision（版次）是別的意思。
- 儲存格式：gzip 過的 `bytea`，另有 `schema_version` 欄位。不用 jsonb，因為不需要在資料庫裡查詢內容。100 × 5 的譜約 300 KB，200 個版本約 60 MB／份（未壓縮的估計）。

### 8.2 `versions` 表（補充：欄位草案）

| 欄位 | 說明 |
|---|---|
| `id`、`score_id`、`created_at` | |
| `schema_version` | 建立時的 `schemaVersion` |
| `content` | gzip 過的 `ScoreJSON`（`bytea`） |
| `content_hash` | 補充：鍵依字母排序後的 `ScoreJSON` 的 SHA-256，用來判斷「和最新版本相同」 |
| `byte_size` | 壓縮前的大小 |
| `reason` | 補充：`'last_disconnect'`、`'interval'`、`'before_restore'`；**補充**（#67）：`'manual'` 是成員「把目前內容存成命名版本」（migration `0006-manual-versions`） |
| `name` | 手動命名（M5）；null 表示自動版本 |
| `created_by` | 補充：`before_restore` 是發起還原的帳號；自動版本是 null；**補充**（#67）：`manual` 是存下它的帳號 |

**補充**（#17）：`created_at` 是寫入那一刻資料庫的時鐘（`clock_timestamp()`），不是交易開始的時間；同一份樂譜的版本在鎖住該樂譜列的交易裡一次建一個，所以 `created_at` 的順序就是建立的順序。`content` 存的是鍵排序後的 JSON，`content_hash` 就是這段文字的 SHA-256（hex）。`reason` 有 check constraint；`created_by` 的外鍵是 `ON DELETE SET NULL`。

### 8.3 什麼時候建立

前三種都只在內容和該樂譜最新的版本不同時才建（比較 `content_hash`）；第 4 種（成員存成命名版本，#67）一律建立：

1. **最後一個連線離開時**：Hocuspocus 的 `onDisconnect`，剩 0 個連線時，用記憶體裡的文件建立。**補充**：只用 `onDisconnect`，不在 `afterUnloadDocument` 再建一次（內容比較也會擋掉重複，但文件卸載後就不在記憶體裡了）。
2. **連續編輯中，每 10 分鐘一次**：文件載入期間的計時器。
3. **還原前**（`reason = 'before_restore'`）：見 8.5。**補充**：內容和最新版本相同時不另建，直接回傳最新版本的 id。
4. **補充**（#67）：**成員存成命名版本**（`reason = 'manual'`，建立時就帶 `name`）：Owner 或 Editor 在版本頁要求，一律建立新的一筆，不比較內容（這是成員明確的要求）。內容是伺服器當下的（[`routes.md`](routes.md) 3.6）；還原前的版本（3）用同一個來源（`collab.saveVersion`，#68）。

**補充**（#17）：

- 樂譜還沒有任何版本時，「和最新的版本不同」一定成立：第一次有成員離開（或第一個 10 分鐘）就會建立第一個版本，即使沒有人改過內容。
- 伺服器自己的連線（`collab.change`，例如 `POST /api/scores` 建立初始內容）結束時不建立版本；版本在成員離開時才建。
- 凍結的文件（2.1）不建立版本：這台伺服器不保證讀得懂它。
- `onDisconnect` 會等版本建完才讓文件卸載。建立失敗只寫 error log，不影響儲存與卸載；下一次建立時用當時的內容。
- 伺服器關閉時（`preClose`），替每一份還在記憶體裡的文件建立一次版本（`reason = 'last_disconnect'`），並等進行中的版本建完，再關資料庫。
- 已軟刪除的樂譜照樣建立版本（刪除時成員的連線被關閉，就是「最後一個連線離開」），還原後版本都在；樂譜列已經永久刪除時不建。
- 版本的大小上限是 8 MB（未壓縮的 JSON 位元組數，`MAX_VERSION_BYTES`），和 WebSocket 單則訊息的上限相同（[`security.md`](security.md) 第 5 節）：還原是把整份內容當一筆交易送出，更大的版本本來就還原不了。超過時不建立版本、寫 error log，儲存與關閉照常。M5 讀取版本時，解壓要以同一個上限設 `maxOutputLength`。
- 10 分鐘的計時器從 `afterLoadDocument` 跑到 `afterUnloadDocument`，不看有沒有人在編輯；內容沒變的那一次不會建立版本。
- **補充**（#114）：內容在鎖住樂譜列之後才讀（`createVersion` 收的是讀內容的函式），所以同一份樂譜的版本依「讀內容」的順序提交，最新一筆一定是最後讀到的內容。計時器那一次若等到鎖時內容已經變了，建立的是當時的內容（`reason` 仍是 `interval`）；和最新版本相同就不建。
  - 讀內容時，若樂譜已卸載、又以另一份文件重新載入，原本那份文件不建立版本（否則舊內容會排在新一輪的版本之後）。記憶體裡已沒有這份樂譜時：計時器那一次不建（那一輪已由成員離開時的版本收尾）；成員離開或伺服器關閉那一次照樣讀原本的文件（卸載後沒有人能再改它）。

M1a 只做自動建立，沒有介面；M5 做列表、預覽、命名、還原。

### 8.4 保留

- 每份樂譜最多 200 個自動版本（`name` 是 null 的，包含 `before_restore`）；超過時刪最舊的自動版本。
- 手動命名的版本（M5）不會被自動刪除。**補充**：命名是替一個既有的版本加上名稱，或在存下目前內容時一併命名（`manual`，8.3 第 4 種），1–100 字元。替既有的自動版本或還原前的版本取的名稱可以清掉，它就回到自動版本的保留規則（下一次建立版本時才算進 200 個）。**補充**（#67）：`manual` 版本一定有名稱，可以改名、不能清掉（409 `version_name_required`）：它是成員為了保留而存的，沒有名稱就會變成「手動存下、卻可能被自動刪除」的版本。
- 樂譜永久刪除時，版本一起刪除（[`accounts.md`](accounts.md) 第 8 節）。

### 8.5 還原

還原是「就地還原」，Owner 與 Editor 可以做；在檢視模式要先離開（[`views.md`](views.md) 1.1）：

1. **補充**：在 `/scores/:id/versions` 選一個版本按「還原」，先跳確認對話框：「這會以這個版本取代目前的內容；目前的內容會先存成一個版本」。
2. 客戶端 `POST /api/scores/:id/versions`，由伺服器存下**伺服器當下**的內容（`reason = 'before_restore'`）。前一步失敗就不還原，顯示錯誤。
3. 客戶端 `GET /api/scores/:id/versions/:versionId` 取得版本的 JSON；版本的 `schemaVersion` 比較舊時，伺服器先跑 JSON 遷移，回傳目前版本的 JSON。
4. 成功之後，客戶端送出 Command `replaceScore(versionJson)`：在一筆交易裡把現有內容（`meta` 的 `title`、`artist`，所有小節與聲部）就地改成版本的內容，保留版本裡的 id，是一個復原步驟。只寫和現況不同的地方，小節與聲部的容器都不換掉；版本沒有的標成不在樂譜裡（[`schema.md`](schema.md) 1.2）。
5. 這筆交易經由 WebSocket 送出；100 × 5 約 501 KB，所以單則訊息的上限是 8 MB（[`security.md`](security.md)）。

- 還原取代的是**還原當下這個分頁看得到的**內容。**補充**（#68）：別人同時所做、還沒同步到這個分頁的修改不會消失：
  - 寫在版本也有的小節與聲部裡的，和版本的內容合併，照一般的共編規則（[`commands.md`](commands.md) 第 9 節）；同一個值、同一個起點是後寫者勝，另一個可以從「還原前」的版本找回。
  - 寫在版本沒有的小節與聲部裡的，跟著收起來，復原這次還原時一起回來。
  - 新增的小節與聲部留在樂譜裡，不會插進版本放進來的那一串中間。
- 先後還原的兩個版本，後一個復原之後，前一個才能復原；兩人同時還原則是兩版合併（[`commands.md`](commands.md) 第 8 節）。
- `jsonToDoc` 放在 `score-model`，和還原共用 `writeScore`。
- **補充**：`/scores/:id/versions` 是樂譜頁裡的一個路由，和 `/scores/:id` 共用同一個 `Y.Doc` 與 provider；`replaceScore` 在這份文件上執行，完成後回到 `/scores/:id`。同一個分頁可以用復原鍵（`Ctrl+Z`，Mac 是 `Cmd+Z`）復原這次還原；別人在還原之後寫的內容留著，連同版本才有的小節與聲部（[`commands.md`](commands.md) 第 9 節）。**補充**（#68）：可編輯視圖與 Read view（Owner、Editor 在不能打譜的裝置上）都可以；Read view 接上鍵盤時按復原鍵、重做鍵生效。
- 不做「還原成新樂譜」，不做逐小節的差異比對或合併。
- **補充**（#68）：實作方式。
  - 路由：`/scores/:id` 是 `ScorePage.vue`，`versions` 是它的子路由。版本頁顯示時，譜頁的 `ScoreView` 仍然掛著、不顯示（`visibility: hidden`、`inert`，仍照視窗寬度排版，所以譜面寬度不變），`Y.Doc`、provider、`EditorSession` 與它的復原堆疊都留著；進版本頁時停止播放、關掉刪除聲部的確認對話框（`AppConfirmDialog` 經 `AppModal` teleport 到 `body`，不在隱藏的譜裡，留著會蓋在版本頁上；版本頁自己的還原對話框也 teleport 到 `body`，不受 `inert` 影響），回到譜頁時把鍵盤交回譜面。直接打開 `/scores/:id/versions`，或在版本頁上譜被重新開啟（第 7 節），譜一開始就在版本頁底下。
  - **補充**（#68，合併 #102 後）：版本頁顯示時伺服器送來 `closed` 通知（2.1）：譜頁照常停止重連、丟掉 provider（之後 `restoreVersion` 一律 `notOpen`，什麼都不送），並發出 `stopped`；`ScorePage` 收到就從版本頁回到 `/scores/:id`（`replace`），讓成員看到譜頁上的原因與「重新載入」。正在進行中的還原在寫入前就被拒絕（`replace` 先檢查 provider 還在）。
  - 在場（第 5 節）：版本頁顯示時，這個分頁仍連著 `/collab`，仍是在場的成員；它送出的狀態改成 `mode: "read"`、沒有游標與選取（和 Read view 一樣），所以其他成員在成員名單看到他「閱讀中」、譜上沒有他的游標。回到譜頁後恢復原本的模式與游標。
  - 流程在 `apps/web/src/restore.ts` 的 `restoreVersion`：譜還沒同步完成（`ScoreView` 還沒 `start`）或這個分頁不能修改時，什麼都不送（`notOpen`），因為寫進還沒同步的空文件，伺服器的內容之後會併到版本旁邊。否則 `POST`（不帶 `name`）→ `GET` 版本 → 寫入。前兩步任何一步失敗就不寫入、顯示錯誤。寫入成功後回到 `/scores/:id`。
  - 寫入一律走 `EditorSession.replaceScore`（一個復原步驟；唯讀時拒絕）。可編輯視圖用原本的 session；Owner、Editor 的 Read view 開一個沒有游標的 session（`createEditorSession` 的 `cursorless`）：只有復原、重做兩個鍵有作用，點擊與復原都不產生游標，所以不會變成能打譜。`replaceScore(doc, version, migrations?)` 在 `parts.ts`：先 `migrateJson` 再寫入（`build.ts` 的 `writeScore`，和 `jsonToDoc` 共用），origin 是 `LOCAL`；讀不懂的版本丟例外、不改文件（session 的版本回 false）。
  - 排序鍵：`jsonToDoc` 從零產生鍵、不加後綴；還原保留已經照順序的鍵，其餘的用一串自己的鍵（`order.ts` 的 `keysOfARun`，[`schema.md`](schema.md) 第 1 節），所以和別人同時新增的、或同時還原的另一個版本放進來的不會交錯。測試：`packages/score-model/tests/restore.test.ts`（兩份文件同時還原、交換更新，跑 50 次）。
  - 確認對話框另外寫明：取代的是這個分頁目前看到的內容、其他人同時所做還沒同步到這裡的修改會保留、和版本改到同一個地方時只留下其中一個、回到譜頁可以用復原鍵復原。
  - e2e 掛鉤：見 [`testing.md`](testing.md) 第 2 節。

### 8.6 預覽（M5）

- 版本列表顯示建立時間、原因、名稱、大小。
- 預覽用 Read view 的 renderer 畫遷移後的 JSON，不連線、不改文件（補充）。
- **補充**（#67）：版本頁是 `apps/web/src/views/VersionsView.vue`；預覽本身不開 `Y.Doc` 與 provider（#68 起譜頁的文件開在它底下，見 8.5，但預覽不碰它）；預覽以 `createAlphaTabEngine`（worker、點擊移動播放位置）畫 `GET .../versions/:versionId` 的結果，可以播放。所有成員都看得到列表與預覽；Owner 與 Editor 另外有「命名」與「把目前的內容存成版本」。e2e 掛鉤的 `scoreJson()` 在這頁回傳預覽中的版本內容。
- **補充**（#67 交接、#68 完成）：(1) 共用 `Y.Doc` 與 provider：見 8.5 的實作方式；(2) `POST /api/scores/:id/versions` 不帶 `name` 建立 `before_restore`（[`routes.md`](routes.md) 3.6）；(3) `apps/web/e2e/versions.spec.ts` 的 `typeAndLeave` 改成離開到 `/`（不再經版本頁的連結）讓最後一條連線斷開。

## 9. 信任模型

- Editor 視為可信任。伺服器只靠 readOnly 與訊息大小上限把關，不檢查更新的內容；容錯在讀取時做（[`schema.md`](schema.md) 第 11 節）。
- **補充**（#102，使用者裁定：寫入端限制深度；是 ADR 0002 增補「伺服器不檢查更新的內容」的例外，見該 ADR 2026-11-18 的增補）：伺服器另外檢查更新裡每一個 JSON 值的巢狀深度，超過 `MAX_VALUE_DEPTH`（64 層，[`schema.md`](schema.md) 第 13 節）就拒絕（第 2 節的 `beforeSync`）。只看深度，不看語意。理由：lib0 的 `readAny` 解碼時每一層遞迴一次；幾千層的值（幾十 KB，擋不住訊息大小上限）寫入者自己讀得到，其他成員套用時 `Y.applyUpdate` 丟 `RangeError`，那位成員的文件從此停在那裡。伺服器自己解得開的深度和每個瀏覽器不同，所以要在遠低於任何 stack 的地方設上限。檢查放在 score-model 的 `updateWithinDepth`（`Y.decodeUpdate` 之後逐一看 `ContentAny`、`ContentJSON`、`ContentEmbed`、`ContentFormat`、`ContentDoc` 的值），伺服器載入時的修整是同一個模組的 `dropTooDeep`。
  - 伺服器轉送給其他成員的是自己重新編碼的更新（Yjs 的 `update` 事件），不是原始的位元組；寫入者手上名為 `__proto__` 的欄位，伺服器解碼後是 prototype，重新編碼時不會帶出去，所以 `__proto__` 底下的深度不必另外算。
  - 被拒絕的分頁：這個值留在它的文件裡，重連後會再送一次。所以伺服器先送 `closed` 通知（2.1），分頁收到就停止重連，說明它之後的修改不會儲存，並提供以伺服器的內容重新載入（會丟掉這個分頁沒送出的修改，包括離線時做的其他修改）。沒有停止重連的話（例如沒有處理這則通知的舊分頁），它約每秒重連一次、每次拿一張新的 ticket，接近每帳號每分鐘 60 張的上限，同帳號其他分頁拿 ticket 也會受影響；同步狀態在同步中與離線之間來回。只有修改過的客戶端，或指令以外的寫入，寫得出這種值：指令不寫（[`commands.md`](commands.md) 第 1 節）。
  - 測試：`apps/server/tests/collabDepth.test.ts`、`packages/score-model/tests/depth.test.ts`。
