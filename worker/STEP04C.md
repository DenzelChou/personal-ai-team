# PERSONAL AI TEAM 2.0 — STEP 04C 前後端串接驗證

日期：2026-12-28（Asia/Taipei）
基準：feature/worker-foundation @ 25eaec6f7ee02211e097a29f9e4d19f83d598149

## 本次新增（不覆蓋原檔）

- `personal-ai-team-2.0-step04c.html`：2.0 串接候選頁，保留本機規則、00–07 部門、手動開啟聊天室、派工單及既有 `personal-ai-team-links-v1` 儲存鍵。
- `personal-ai-team-step04c.js`：獨立前端程式、預設離線、模擬 Worker 授權與請求、可信回覆檢查、模擬帳本與安全回退。
- `worker/runtime-tests/step04c.mjs`：Chromium / Playwright 對真實本機 workerd 及 SQLite 的整合測試，亦提供本機靜態檔案服務。
- 本驗證紀錄。

原始 index.html、personal-ai-team-2.0.html、Worker 程式及設定均不修改。候選頁僅允許指定 HTTP loopback 開發環境（前端 127.0.0.1:8788、Worker 127.0.0.1:8787）。非指定來源連線控制鎖定，只保留離線規則。因此不能用 GitHub Pages 或手機的 127.0.0.1 連到此執行環境；尚未建立公開預覽或正式部署。

## 連線及安全設計

1. 預設不發出 API 請求，離線本機分類可直接使用。
2. 輸入本機測試存取權杖，明確按連線，先呼叫 GET /api/budget。只接受有效、已驗證的 mock 帳本，拒絕 disabled/live、無效或未標記 paidApiEnabled=false 的回覆。Token 只保留在記憶體；輸入欄立即清空，重載或離開頁面清除連線。不寫進前端檔案、網址、localStorage、sessionStorage 或派工單；供應商 API Key 不出現在前端。
3. 選擇供應商與用途，每次勾選公開／虛構測試資料同意，再呼叫 POST /api/ai/classify。未同意、可能敏感文字、不符合 Gemini 專業用途等先回退本機，不送請求。關鍵字僅附加防護，不是完整資料外洩防護機制。請勿使用真實敏感資料。
4. 固定 loopback URL 與兩條 API 路徑；CSP 禁止外部請求和內嵌 script，fetch 禁止 redirect、不帶 Cookie、不快取、不自動重試。Worker 驗證 Bearer token 及 CORS；回傳只允許已知部門、合法順序與模擬狀態，派工單與結果依文字渲染。
5. 請求中禁止重複提交；新任務、清除或取消不顯示舊結果。已送出的請求可能已記帳，取消後須更新帳本，並非退款。無法取得可信結果時中斷連線，回退到本機規則。
6. 每月目標 300 元、內部上限 250 元、50 元緩衝；顯示已估扣、預留、剩餘及模擬次數。帳本由 Worker/SQLite 管理，瀏覽器不直接扣帳。測試金額非實際帳單。正式使用前仍需核對最新價格、匯率、稅費及供應商限額；不保證真實費用絕不超過 300 元。

## 實際驗證

Node.js 24.24.0；Miniflare 5.20261217.1 / workerd 2026-12-17；Chromium 158.0.8127.0，Playwright 1.62.1，390×844 手機版 viewport。
最終測試保留瀏覽器 CORS 與 CSP 安全檢查；初測發現 Chromium npm 套件預設 flags 包含 disable-web-security，已改用明確 flags 移除。容器中 headless Chromium 不啟用 OS sandbox，非真實 iPhone Safari 或正式環境測試。

| 測試 | 結果 |
|---|---:|
| 既有單元測試 | 44/44 |
| STEP04B workerd / SQLite 整合測試 | 18/18 |
| STEP04C 瀏覽器 / workerd 整合測試 | 21/21 |
| 合計 | 83/83 |

STEP04C 21 項：手機尺寸無水平溢出、8 部門、離線分流及複製、既有連結鍵與惡意網址阻擋、無效及錯誤權杖、有效連線及權杖不持久化、拒絕未同意或敏感與不合用途的任務、同意重設、OpenAI mock、Gemini mock、重複點擊限制、帳本更新、文字注入安全、CSP 阻擋不可信連線與 inline script、非模擬及不可信路由回覆拒絕、跨來源 CORS 和非指定測試頁鎖定、真實本機帳本超額回退、網路失敗回退、請求取消、重載清除權杖、實際 live 設定拒絕、無非 loopback 請求及 JS 錯誤。

兩家模擬分析累計扣帳 NT$0.03（OpenAI NT$0.01、Gemini NT$0.02），剩餘 NT$249.97；重複按鈕只提交一次。測試含額度用盡、故障注入、取消請求等人工測試情境。檢查記錄的 17 筆瀏覽器對 API 請求（含驗證、查帳、故障測試）均指向本機；Worker 外部 fetch 嘗試 0 次、瀏覽器非 loopback 請求攔截計數 0、真實付費 API 呼叫 0 次，實際 AI API 費用 NT$0。

## 重現（從儲存庫根目錄）

```sh
npm --prefix worker test
npm install --prefix .runtime-04b --save-exact miniflare@5.20261217.1
npm install --prefix .runtime-04c --save-exact @sparticuz/chromium@158.0.1 playwright@1.62.1
node worker/runtime-tests/step04b.mjs
node worker/runtime-tests/step04c.mjs
```

測試會建立獨立 SQLite 暫存區、產生隨機測試權杖、啟動 loopback ports 8787/8788/8789 並在結束時停止服務。執行環境需支援相應 Chromium binary（可透過 PAT_CHROMIUM 指定已安裝的相容瀏覽器）。不需要任何供應商帳號、金鑰或 Cloudflare 帳戶憑證。不提交依賴、測試資料庫或測試權杖。無遠端綁定、無部署。

## 發布前仍待處理

- STEP04B 的相容日期限制尚未解除：重新查核可取得的 Miniflare 仍為 5.20261217.1；實際嘗試 2026-12-28 再次得到 ERR_FUTURE_COMPATIBILITY_DATE。上述 83 項通過是 2026-12-17 相容日期，未改候選 TOML。須在支援 2026-12-28 的 runtime 重測或經使用者核准調整日期。
- 目前只是限定 loopback 的安全測試模式；正式 HTTPS 身分驗證、短期憑證或安全 session、真正 iPhone Safari 實測、正式 CORS/安全標頭、供應商價格及帳單警示與實際 API 適配均待確認，勿把測試用 token 用於正式環境。
- 建議 STEP 05A：正式環境部署前的安全架構、成本與相容性檢查；另行取得批准後才設定／部署 Cloudflare、啟用付費請求或合併 main。仍不重建現有 Worker。
