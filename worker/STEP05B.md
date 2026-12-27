# PERSONAL AI TEAM 2.0 — STEP 05B 安全候選版

日期：2026-12-28（Asia/Taipei）
基準：feature/worker-foundation @ 89f696edbd41e900c8cf468fb531254993ae90f4
範圍：僅新增獨立本機測試候選檔案；未修改或合併 main、未覆蓋原檔、未部署、未呼叫真實 AI API、未配置真實金鑰或付款。

## 1. 新增檔案與相容性
- src/phase05b.js：直接由 Worker 提供受保護診斷頁及 API，獨立入口。
- src/security05b.js：Access 驗證、同來源檢查、CSRF、SQLite session Durable Object。
- src/budget05b.js：SQLite 原子請求防重與跨月帳本 Durable Object。
- src/phase05b-ui.js：同來源安全診斷頁及外部 JS/CSS 路由（不取代既有完整控制台）。
- wrangler.step05b.toml：隔離候選配置，name=personal-ai-team-step05b-local，日期 2026-12-17，127.0.0.1:8790，AI_MODE=disabled，workers_dev/preview_urls=false，獨立兩個 SQLite namespace，假身分、無真實金鑰。
- tests/step05b.test.js：22 項新增單元測試。
- runtime-tests/step05b.mjs：17 項新增實際本機 runtime（含瀏覽器）、持久化與負向測試。
- 本報告。

原有 27 個 blob 必須原封不動；原 1.0、2.0、04C、舊 Worker 配置（包括尚未通過 runtime 的 2026-12-28 日期）均不改。不是將舊 04C 帳本直接移植；使用新的 mock namespace，沒有清除、合併或移轉舊帳本。

## 2. 安全機制

- 每個路由先檢查確切 APP_ORIGIN、Cloudflare runtime 提供的 ctx.access、預期 audience、owner email；拒絕偽造 email/JWT headers、缺失 Access、非 owner、錯誤 audience、錯誤網域、缺失 HMAC secret。ctx.access 為 runtime 受信任驗證結果；不能用本地模擬身分取代真實 Access。頁面、JS、CSS 都不走 Static Assets。
- 短期 session 15 分鐘、最多 16 個有效 session、旋轉與登出撤銷；使用 256-bit 隨機 cookie/CSRF token，存雜湊，owner 每次重新驗證，HttpOnly/Secure/SameSite=Strict/Path=/。CSRF 僅記憶體保留；寫入嚴格要求同來源 Origin + session-bound token，不允許跨站 CORS，不接受自稱使用者。
- 完整防護 headers：no-store、CSP 禁止 inline JS、禁止 frame、限制 connect 為 self、nosniff、no-referrer。診斷 UI 不使用 innerHTML 渲染 AI 輸出、不存 bearer 或 CSRF 至 browser storage。不記錄原始 task、email、provider 原文、token 或 API key 到帳本。HMAC 使用後端秘密，候選配置不含該值。
- 請求 JSON 限 16 KiB/2,000 字元；模擬 provider 回覆限 64 KiB、15 秒（含讀取 body）、固定模型及 API 規格、嚴格 schema、無任意 proxy URL、無自動重試。未同意／敏感／不適合 Gemini 目的，轉本機規則。關鍵字僅輔助辨識，不是完整資料外洩防護。
- 真正的 provider transport 不存在；只有 loopback + mock 模式才使用既有模擬 transport。任何 live 值即使出現假 provider key，仍走 rules。候選配置預設 disabled。此階段的產品安全設計不等於雲端已上線或正式 Access 政策已建立。

## 3. 防重及費用

採同一 UUIDv4 請求 ID，綁 owner HMAC 與規格化 payload HMAC（任務、provider、consent、dataClass、purpose）；由 SQLite transaction 原子 claim。進行中或未知扣費不重送；已結算相同 ID 回傳原部門代碼及成本，重播不扣帳；ID 相同但 owner/內容/provider 不同則 409。相同內容若新建不同 ID 仍是新請求，不能宣稱語意自動防重或跨裝置自動同步；正式 UI 須保留同一邏輯操作 ID 以供安全重送。

共享兩家 mock 額度：原每月上限 250 元（整體目標 300 元、保留 50 元緩衝），再限 5 次/日及 100 次/月；以 Asia/Taipei 劃分日/月，整數新臺幣分，繼承 STEP04 的保守模型用量估算，尚未接入真實帳單。預留於 claim 先計入，settle 按實測模擬用量；單筆保守最大預留 OpenAI 14.34 元、Gemini 19.14 元。

當回覆未知或跨月未結算，保留所有未結算額度；前月 pending 或 unknown 非零即凍結兩家新 claim，重啟不解除。跨月晚到回覆不自行結算。內部 mock 對帳方法須有明確模擬證據與 billing month；只可在隔離 harness 直接呼叫，正式 entrypoint 無對帳公開入口。異常計價設永久 global block（候選未提供解鎖介面）。真實供應商出帳核對、管理員對帳與金鑰輪替程序，以及既有帳本遷移需另外核准、設計、測試，不能用模擬證據釋放真實扣款。

## 4. 驗證紀錄

2026-12-28 本機 Node、workerd/Miniflare、Chromium、Wrangler：

| 測試 | 通過 |
|---|---:|
| Node（原 57 + 新 22） | 79/79 |
| STEP04B runtime | 18/18 |
| STEP04C runtime + Chromium | 21/21 |
| STEP05B runtime + Chromium | 17/17 |
| 合計（新增 39，原 96 回歸） | 135/135 |

- 真實 runtime 相容日期 2026-12-17；Access 身分由本機 runtime 模擬而非線上 Access。實際 runtime 拒絕偽造 header、缺失 Access、非 owner、錯誤 audience 等；真實 SQLite DO 驗證 session、CSRF、登出、重複請求、重啟持久性。
- 兩個獨立 session 同時送出 16 筆同一 ID，僅 1 筆模擬扣費；改 payload/provider 拒絕；再次重播不增加次數。
- 台灣時間跨月情境，兩筆尚未結算共 33.48 元，兩家新 claim 被凍結；重啟仍保留；只對一筆帳仍不得解鎖；全部受控 mock 對帳後才解除前月 pending 阻擋（異常 global block 不解除）。
- Chromium 390×844 模擬行動視窗實測同來源診斷頁 session cookie、CSRF、mock、logout。並非真實 iPhone Safari 或 Cloudflare Access 登入/登出。
- 真實 provider/對外 fetch 0、瀏覽器非 loopback 請求 0、真實 API 支出 NT$0。現有 04B/04C 回歸也無對外 provider 呼叫。
- Wrangler 4.177.0：在獨立臨時目錄用乾淨環境、無憑證、停 telemetry 執行 wrangler build --config wrangler.step05b.toml，EXIT 0、--dry-run: exiting now，bundle 61.31 KiB / gzip 17.45 KiB；僅本機打包，無部署。最初 runtime 發現數字常數不可作 Worker entrypoint export，移除該 export 後所有測試重跑通過。

重現（在已安裝對應本機測試依賴的隔離環境）：
```sh
npm --prefix worker test
node worker/runtime-tests/step04b.mjs
node worker/runtime-tests/step04c.mjs
node worker/runtime-tests/step05b.mjs
```
runtime harness 使用 Miniflare 5.20261217.1（預設 .runtime-04b）、Playwright 1.62.1、@sparticuz/chromium 158.0.1（預設 .runtime-04c），可用 PAT_RUNTIME_DIR/PAT_BROWSER_DIR 指向既有本機依賴目錄。勿提交依賴、測試狀態或真實 .dev.vars。測試獨占 loopback port 8790，生成隨機測試秘密；不需要付費 API 或 Cloudflare credentials。CLI build 必須在隔離拷貝執行，避免改動既有輸出。

## 5. 正式門檻與下一階段

本階段僅安全程式與測試候選版，**不是正式上線許可**。診斷頁僅驗證安全流程，未整合完整 2.0 控制台；後續先建立同來源完整 UI 的獨立候選，確認實際 Cloudflare 帳號、owner-only Access/policy/audience、網域及所有入口（preview、workers.dev、自訂網域）不繞過；準備無金鑰 disabled staging，未獲獨立部署確認前不得部署。任何新增 secrets、付款、開啟 live 均需另批准。待正式 Safari 實測、實際對帳程序、帳本遷移/切換、留存/清理政策、費率與帳單核對、限額及停用演練後，才能評估小量 OpenAI 試用；Gemini 保持 mock。

官方參考（2026-12-28 查核）：
- https://developers.cloudflare.com/workers/runtime-apis/context/ （ctx.access、直接 Worker 與 Static Assets 差異）
- https://developers.cloudflare.com/workers/wrangler/configuration/ （access.dev 本機測試）
- https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/ （若改架構需核實 JWT、非僅解碼）
- https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/ （SQLite DO storage）
