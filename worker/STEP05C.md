# PERSONAL AI TEAM 2.0 — STEP 05C 受保護完整控制台候選版

日期：2026-12-28（Asia/Taipei）
GitHub 基準：feature/worker-foundation @ 108876cfa3df1597cba95ddde18a66e734e51625
範圍：新增獨立安全控制台及兩份未部署候選配置；只做本機測試、離線打包、GitHub 開發分支新增檔案。**尚未查核真實 Cloudflare Access policy，尚未取得部署授權。**

## 1. 實際帳戶查核

Cloudflare 官方文件確認單一 Worker 可套用 Access，以指定使用者限制 production、preview、custom domain 等所有已關聯入口；官方 Workers & Pages 區的 Access 頁籤可檢視政策。直接由 Worker 供頁、JS、CSS、API 才能讀取經平台驗證的 ctx.access，Static Assets router 和跨 Worker service binding 不會傳遞該 context。05C 因此保留 05B 的 direct Worker 設計。

實際開啟 Cloudflare dashboard 後被轉往登入頁，初次又顯示人機驗證錯誤；重整一次仍需登入。未登入、未新增權限、未設定 secrets、未修改 Access 或 Worker。先前使用者的截圖是 Settings（變數和 Builds 區），不能證明 Access 是否啟用。真實帳號的 Access policy、audience、owner、route、preview 和登入狀態目前均**未驗證**。不把官方能力或本機 identity fixture 說成真實帳戶已啟用 Access。

下一個 iPhone 唯讀操作：登入 Cloudflare dashboard → Workers & Pages → Access 頁籤，提供政策列表截圖（遮蔽 email 等不必要個資；不可顯示 secret/token）。若找不到 Access，先提供 Workers & Pages 首頁截圖。不切換開關、不建立政策、不按部署。確認原 personal-ai-team-api 及其他 Workers 是否存在政策；新 staging Worker 尚未建立，故尚無正式政策。其後另行確認 staging 的 owner-only、audience、HTTPS 網域、所有公開/preview 入口及費用，再提出個別部署申請。不得直接對整帳號套用 Access，不變更正式 Worker/既有入口。

## 2. 新增檔案

- src/phase05c.js：獨立入口，封裝既有 05B 安全模組；直接供應頁面、JS、CSS，逐路由身分驗證。拒絕來源別名、缺 Access、無 HMAC secret；未配置模板直接 503。
- src/phase05c-ui.js、src/phase05c-client.js：保留原 2.0 / 04C 的完整八部門、關鍵字本機分流、協作順序、任務編號/交付格式派工單、複製、新任務、聊天室連結設定及手動開啟；不用將 owner token 輸入瀏覽器。CSS/JS 外部同來源路由，無 inline script/style。維持既有 personal-ai-team-links-v1 storage key，但不同 web origin 無法讀取舊 GitHub Pages 的 storage；需使用者重貼網址。新頁面只接受精確 https://chatgpt.com 網址且拒絕帶帳密，不允許任意主機。只存有效部門連結，不存任務、CSRF、session token、provider key。
- wrangler.step05c-local.toml：本機隔離候選，127.0.0.1:8790，假 Access 身分，預設 disabled；只有 harness 顯式改 mock 才有模擬。
- wrangler.step05c-staging.toml：尚未部署的唯讀模板，獨立名稱 personal-ai-team-step05c-staging；無 route、workers.dev 與 preview_urls 均 false、placeholder HTTPS 網域和 audience/owner、無 access.dev、無任何真實 provider key 或 HMAC secret。部署前需用實際確認資料生成另一份經核准配置；非 loopback 永遠 disabled，即使 AI_MODE=mock/live 或出現假 provider keys，直接拒絕 classify HTTP 409（不讀任務、不預留費用）。
- tests/step05c.test.js：10 項新增測試。
- runtime-tests/step05c.mjs：17 項本機 workerd、SQLite、Chromium、負向測試。
- 本紀錄（合計 8 個新檔）。

不修改原 1.0 index.html、2.0 HTML、04C、05B、舊 Wrangler 配置與舊 namespaces。新候選沒有搬遷真實帳本（迄今無真實 AI 帳單）。

## 3. 安全流程

1. Access 已驗證身分才可載入完整受保護頁面及同來源資源；不使用 Static Assets、沒有跨站 CORS 或外部資源，CSP 禁止 inline script/style，no-store、no-referrer、frame-ancestors none。
2. 本機規則分析與派工不需上傳任務；只有點擊建立安全工作階段才請求 health/session/budget。15 分鐘 HttpOnly/Secure/SameSite Strict cookie，CSRF 僅記憶體，重新建立 session 旋轉 cookie；登出撤銷本頁 session、清除任務/結果。不是登出 Cloudflare Access 帳號。若網路中斷不能確認撤銷，提示伺服器 session 最遲 15 分鐘到期。離頁取消本機狀態，無自動重新送出。
3. 本機 mock 需本次明確同意及公開測試用途，敏感詞/個資外觀、Gemini 個人用途拒絕；關鍵字並非完整 DLP。禁止真實 provider transport。
4. 單一邏輯操作保留 UUIDv4 編號，未改任務、用途、provider 時人工重查使用同一 ID。SQLite 原子 claim/settle 及 replay 沿用 05B。實測已結算回覆遺失、重新建立 session 後人工重查沒有新增扣帳；不自動重試。變更任務/供應商/用途、清除或重載頁面將清空 ID，無跨裝置自動同步；下一階段如需跨重載重送必須另設安全機制。
5. UI 校驗回覆 schema，拒絕 paidApiEnabled=true、危險/未知 schema；帳本顯示每月目標 NT$300、共用 cap NT$250、NT$50 緩衝、5 次/日、100 次/月、當月及前月未結算金額。前月未結算或異常 freeze 顯示可用 0，拒絕新請求。未確認帳本或回覆失敗則回退本機。實際對帳與供應商帳單仍未接入；不得保證真實費用必然低於 NT$300。
6. 只有本機模擬才會把經同意的公開測試任務交給既有 mock provider adapter；HTTPS staging 即使誤設 live/mock，分類端點直接拒絕。模板本身無法公開服務，不建立或修改既有 Cloudflare Access/Routes、Workers Builds 或 GitHub Actions；部署依舊須事前取得使用者個別確認。

## 4. 測試紀錄（均離線）

| 檢查 | 通過 |
| --- | ---: |
| Node 原 79 + STEP05C 新 10 | 89/89 |
| STEP04B runtime | 18/18 |
| STEP04C workerd + browser | 21/21 |
| STEP05B workerd + browser | 17/17 |
| STEP05C workerd + browser | 17/17 |
| 共計（原 135 + 新 27） | 162/162 |

- 2026-12-17 runtime 實際執行，真實 SQLite DO、**本機模擬 Access**、Chromium 390×844（非實際 iPhone Safari），八部門、協辦/主責排序、派工單與剪貼簿功能、網址驗證／儲存／手動開啟（外部導航由測試替身攔截）。
- 本機測試模式 OpenAI/Gemini 共用帳本：兩次不同操作共 NT$0.03 模擬扣帳。重送原 ID 不增費；模擬已結算回覆遺失後 reconnect + 同 ID 查詢仍只計一次。編輯進行中的任務避免舊結果覆蓋，需重新查詢帳本。
- 05B 真實 SQLite 跨月保留測試重新通過；05C UI 注入隔離模擬帳本（不是真帳單）顯示前月 NT$33.48、剩餘 NT$0，禁止新請求。伺服器端異常及無身分的拒絕、偽造付費回覆拒絕、cookie/CSRF、session 登出、reload 只保留聊天室連結均通過。
- workerd 以模擬非 loopback HTTPS origin 驗證 staging：AI_MODE=mock/live 均 disabled，session 可驗證、budget=null、classify 409；placeholder 程式 fail closed。
- 所有 runtime 實測不呼叫外部 API；STEP05C Worker 對外 fetch 0，browser 非 loopback 請求 0，真實付費 NT$0。
- Wrangler 4.177.0 在隔離臨時目錄、乾淨 HOME、無憑證、停 metrics，兩份 exact config 各執行 wrangler build，皆 exit 0、明確 --dry-run: exiting now。Bundle 93.40 KiB / gzip 28.99 KiB；沒有部署。Node 初次靜態檢查誤將 meta content 屬性當成 inline 事件，收緊測試 regex 後重跑通過，非實作缺陷。

重現（既有本機測試依賴）：
```sh
npm --prefix worker test
node worker/runtime-tests/step04b.mjs
node worker/runtime-tests/step04c.mjs
node worker/runtime-tests/step05b.mjs
node worker/runtime-tests/step05c.mjs
```
以 Miniflare 5.20261217.1、Playwright 1.62.1、@sparticuz/chromium 158.0.1（沿用 05B 的 PAT_RUNTIME_DIR/PAT_BROWSER_DIR 設定）；本機測試須獨占 loopback 8790、隨機 fixture secret、無 Cloudflare 或 provider 憑證。勿使用遠端 dev 或部署指令。任何 build 先拷貝到隔離目錄。

## 5. 驗收門檻／下一步

**程式與本機測試完成，但 STEP05C 的實際 Access 帳戶唯讀確認尚待完成，不可視為正式上線。** 先確認 Worker Access policy 清單，核實 owner-only、預期 audience、完整入口範圍，以及 Cloudflare 方案/額度和 Git 自動部署未啟用。保留舊網站與原 Worker，將來只在額外核准後逐步建立獨立 disabled staging Worker（不付款、不加 provider key），設定隨機後端 HMAC secret、核查正式 Access 登入與登出，iPhone Safari 測試不含機密的本機規則功能。若使用 custom domain 必須先確認是否已有可用網域及成本；可優先評估現有 workers.dev 方式，必要時明確處理預覽 URL。不得先部署未保護的完整控制台。後續 OpenAI 真實 API、Gemini、帳本對帳與費率／付款屬另外核准事項。

官方查證：
- https://developers.cloudflare.com/workers/configuration/cloudflare-access/
- https://developers.cloudflare.com/changelog/post/2026-08-14-workers-access/
- https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- https://developers.cloudflare.com/workers/static-assets/routing/worker-script/
