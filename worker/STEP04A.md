# STEP 04A｜OpenAI + Gemini 與預算控制（2026-12-28）

## 本階段狀態
- 新增的入口 `src/phase04.js` 使用既有 STEP 03C 安全驗證；原 `wrangler.toml`、前端與所有 STEP 03C 檔案不變。
- `wrangler.step04.toml` 是未部署的獨立設定，預設 AI_MODE=disabled。
- 真實 API 呼叫尚未開放：目前只有顯式注入的模擬 transport，設定 live 也不會呼叫外網。模擬回覆是規則式結果，不是 AI 推論。未讀取真實 AI API Key、未產生 API 費用。
- 先經後續審查、使用者授權與 Cloudflare 真實環境測試，才允許新增真實 transport；不可直接將此階段部署到原 Worker。

## API（候選入口）
- 原 `GET /health` 和 `POST /api/classify` 保留。
- `POST /api/ai/classify`：經獨立 API_ACCESS_TOKEN 驗證。JSON 例如 `{"task":"比較公開商品規格","provider":"openai","consent":true,"dataClass":"public","purpose":"professional"}`。只支援 openai/gemini，沒有自動跨服務重試；AI_MODE=mock 時才會模擬。
- `GET /api/budget`：經驗證後查詢模擬帳本。預設 disabled 回傳 budget=null，不假裝是正式帳單。
- Gemini 僅處理已確認符合服務條款的 professional 任務，且需明確同意與確認資料可公開；兩家均不應送個資、機密、健康或個人財務資料。關鍵字防護不是完整資料外洩辨識；使用者仍須確認。
- API Key 未設定；實際接續時只能用各自的 Cloudflare Secrets。不要將金鑰送到聊天室或公開 GitHub。

## 預算方法
- API 月目標 NT$300，統一估算帳本在 NT$250 止付，保留 NT$50 用於匯率、稅費及外部計費誤差。
- 以台北日曆月計算，兩個供應商共享同一 SQLite Durable Object 交易帳本。mock 與未來 live 使用不同物件名稱。匿名請求編號、月份、金額、狀態；不保存任務或金鑰。
- 費用（新臺幣分）＝向上取整［（輸入 token × 每百萬 token 美分價格 + 輸出 token × 每百萬 token 美分價格）× 40 ÷ 1,000,000］。40 TWD/USD 為保守試算假設，不是即時匯率。
- 先使用模型完整最大輸出與輸入上限保留一筆金額（非請求估算 token）；成功取得完整 usage 後才結算退回差額；未知、逾時、失敗不退回保留額。超出保留或模型上限即鎖定總帳本，等待人工審查。每日最多 30 次、每月最多 600 次；額度不足、帳本異常、模型錯誤回到本機規則。
- GPT-6 Luna: 官方 Standard $0.10/$0.50 USD/百萬輸入/輸出 token、長上下文及 cache write 另有倍率；程式全程採 $0.25/$0.75 作保守費率上限，最大輸入/輸出 1,050,000/128,000。實際請求 max_output_tokens 1024、不使用付費工具、store=false。
- Gemini 3.5 Flash-Lite: Standard $0.30/$2.50 USD/百萬輸入/輸出 token（包括 thinking）；最大輸入/輸出 1,048,576/65,536，請求 maxOutputTokens 1024、不啟用工具。即使有免費額度也先按標準付費估算。 
- 以上為估算防線，並非供應商帳務硬上限。未來須確認可用模型、最新價格、匯率和稅負，提供商端設定獨立專案/Key 限額、停用自動加值；外部用量不在此帳本中，帳務週期與台北日曆月也可能不同。不可宣稱絕對不超過 300 元。不能因過了月界就忽略供應商未入帳費用。
- 僅本機 Node.js 測試，尚未驗證 Cloudflare Durable Object 真實交易或驗證 iPhone 使用；真實付費呼叫前須用 Worker 模擬執行環境驗證且由使用者確認部署。

## 官方參考（2026-12-28 查閱）
- OpenAI model: https://developers.openai.com/api/docs/models/gpt-6-luna
- OpenAI structured output: https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses
- Gemini model/pricing: https://aistudio.google.com/docs/models/gemini-3.5-flash-lite ; https://aistudio.google.com/docs/pricing
- Gemini REST reference: https://aistudio.google.com/api-reference/generate-content
- Google terms: https://ai.google.dev/gemini-api/terms
- Durable Objects SQLite migrations: https://developers.cloudflare.com/changelog/post/2026-07-09-restrict-new-kv-backed-namespaces/

## 本機驗證
```sh
cd worker
npm run check
node --check src/phase04.js
node --check src/providers.js
node --check src/budget.js
npm test
```
未新增依賴、不需 API Key、不呼叫網路。
