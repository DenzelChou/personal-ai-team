# PERSONAL AI TEAM 2.0｜Worker 基礎後端 STEP 03C

本分支僅準備後端基礎。既有 1.0、2.0 前端完全保留。**本階段不得部署，不需要任何 AI API Key，不產生 AI API 呼叫或費用。**

## 本機驗證
需要 Node.js 22 以上。無第三方套件或安裝步驟：
```sh
cd worker
npm run check
npm test
```
測試直接呼叫 Worker fetch handler，使用 Node 的 Web APIs 與 Web Crypto；不連線至 Cloudflare 或 AI 供應商。此測試不是正式 Workers runtime 測試。

## API 契約
- `GET /health`：服務名稱、版本、規則模式與付費 API 停用狀態。
- `POST /api/classify`：JSON `{"task":"規劃家庭旅遊與天氣及預算"}`，需獨立 Bearer 存取權杖。回覆 `result` 含 lead、support、ordered、reason、workItems、reviewBy；部門 ID 沿用原前端的 ceo/admin/study/finance/life/health/research/weather。派工單日期與編號仍由前端產生。
- `OPTIONS`：受限來源的 CORS 預檢。拒絕未列入允許範圍的網頁來源。CORS 不是身分驗證。
- 安全限制：文字上限 2,000 字元、請求上限 16 KiB、關閉回覆快取、不記錄原始任務或金鑰、未設定權杖時拒絕分析。
- 規則式分流並非 AI 語意理解；只提供建議，仍由 CEO 審核，不會聯絡其他聊天室。

## 部署前另行確認（尚未執行）
1. 確認 Cloudflare Worker 名稱、實際 GitHub Pages origin、Git 自動部署與預覽設定。
2. 設定高熵且獨立的 `API_ACCESS_TOKEN` 為 Cloudflare Secret（至少 32 字元的 URL-safe 隨機字串）；不得保存真實金鑰至本儲存庫或前端原始碼。可在使用時暫時輸入，不應寫入 localStorage。
3. 加入持久化原子式用量與額度控制、請求頻率限制，驗證身份與跨來源請求（包含 iPhone Safari）。
4. STEP 04 再實作 OpenAI/Gemini，依各供應商條件、任務隱私、費用預算決定是否呼叫；額度不足或服務不適用時回退本機規則。未啟用前不接付費服務。
5. 在新前端測試版串接，保留 `personal-ai-team-links-v1`，完成 Cloudflare runtime 驗證及明確部署授權後再發布。

## 維護紀錄
- 2026-12-28：STEP 03C，新增規則式後端、驗證、CORS、安全限制與自動測試；原始檔案不變。
- 下一階段：先完成 Worker 安全控管及實際 runtime 測試，再安排 AI 供應商與預算。
