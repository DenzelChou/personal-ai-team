# PERSONAL AI TEAM 2.0 — STEP 05A 正式環境部署前審查

日期：2026-12-28（Asia/Taipei）
基準：feature/worker-foundation @ a3ead35c92666435b08da181bd13800a73f91ed1
範圍：檢查及離線規劃，**尚不允許發布或啟用 real AI**。

## 1. 結論與決策

目前適合繼續本機開發，尚不適合正式啟用。所有原有檔案保留（包括 1.0、2.0、原兩份 Wrangler 配置及現有 Worker）。新增本紀錄、離線成本／審查計算器、新測試和根目錄 .gitignore（不再讓本機依賴與常見秘密檔案容易被誤加入版本控制）。

建議先採免費 Cloudflare Workers + SQLite Durable Objects + 單一擁有者 Cloudflare Access。原 GitHub Pages 保留離線控制台；未來另設同一 HTTPS Worker 來源的保護頁及 API（直接由 Worker 提供獨立 HTML/JS，而非現有 GitHub Pages 跨站取用）。先部署 disabled、無 provider 金鑰的版本，再確認 Access 和 iPhone Safari，之後獨立授權才啟用 OpenAI 小量試用。Gemini 保留模擬，只有確認實際用途符合 Google 條款、帳戶及額度後才考慮啟用。此為設計，未建立 Access、Secret、計價帳戶、路由或遠端部署；不更動 main。

## 2. 正式安全架構（待實作／審核）

```
既有 GitHub Pages（保留離線分流，無金鑰）
         │ 使用者手動開啟，無自動送出任務
         ▼
Cloudflare Access：指定成人擁有者帳號、短 session、拒絕其他使用者
         ▼
同來源 HTTPS Worker：受保護 HTML / JS / API 路由
         │ 逐請求驗證 Access 身分、audience、擁有者允許清單
         │ 不接受客戶端自稱 email、未驗證的 header 或任意來源
         │ 寫入 API 僅同來源 POST + CSRF 防護 + request ID
         ▼
資料最小化與明確同意 → 模式開關 → 共用 SQLite 帳本原子交易
         │                             │
         │ 拒絕 / 異常 → 本機規則        ├─ 同一 live 額度、mock/live 資料隔離
         ▼                             ▼
固定模型／固定 HTTPS URL、有限回覆大小、逾時、無自動重試
         ├─ OpenAI 專用 project 限權 key（未建立）
         └─ Gemini 專用 project Authorization key（未建立／預設禁用）
```

- Access 保護既有 personal-ai-team-api 的全部入口、任何新增自訂網域與 preview/version URL；不要設定 Bypass 公開路徑。採單 Worker 範圍，避免干擾其他專案；未登入或非指定 owner 皆拒絕。優先使用直接由 Access 驗證的 `ctx.access`，核對預期 audience 與身分，缺少 context 安全拒絕。若改用 Static Assets 或中介 router，官方文件說 context 可能不傳遞；必須改用經驗證的 JWT（固定 team issuer/JWKS、簽章、aud、時效及 owner；僅解碼不是驗證）並獨立重測。不要將持久 Bearer token 存在瀏覽器。
- 同 origin 不需跨站 CORS；拒絕變更狀態的錯誤或缺失 Origin、無效 session-bound CSRF token、非指定 HTTP method 或 Content-Type。驗證 session 過期、登出、錯誤帳戶、偽造 header、其他域與預覽繞過。保護 headers：no-store、nosniff、CSP（限制 script/connect、frame ancestors）、referrer policy；不建立任意代理或用戶可控 outbound URL。
- 僅接受使用者本次明確同意且可公開、非敏感且符合服務條款的短文字；預設本機規則。個人財務／家庭健康／孩子資料、軍職公務／機密、人事、身分證、登入資料、Gmail 內容等不得送出。關鍵字過濾只是防護一層，不能視作完整 DLP。無自動讀取其他聊天室／信箱／聯絡人；不將資料存於公開 repo。
- 兩家 provider key 後端 Cloudflare Secret，專案專用／最小權限，限制模型及 API，定期輪替；Gemini 新 key 採 Authorization key（官方已拒絕 unrestricted standard key）。不在前端、GitHub、plain vars、截圖、對話、錯誤訊息或 log 放秘密。僅保留有限、去識別化的交易 ID、供應商、用量、成本及狀態，不記 prompt/response/header，不啟用未審核的遙測。
- OpenAI 的 store:false 不等於零資料留存；官方說 API 內容預設不作訓練（除非 opt-in），但濫用監控可能保留最多 30 日。Gemini 免費服務可能用內容改進產品或人工審閱，Google 另外將 API 使用限制於專業或商業用途而非消費者用途；付費不會解除用途限制。個人生活場景不得走 Gemini；專業用途也要確認條款、不處理公務機密。不能假定個人自用符合條款。
- 重要：新增 secrets 的某些操作會立即部署（官方 wrangler secret put），因此本階段一律不執行，下一階段先批准安全的 disabled 部署，不設定真實金鑰。管理者需另批准 key 建立／付款／啟用。保留上個安全版本；異常先停用 live、撤銷／輪替專用 key、暫停入口，回退至本機，不清除帳本；重開需對帳與重新批准。

## 3. 既有程式審查：正式前必須修補的缺口

| 項目 | 現況 | 正式上線門檻 |
|---|---|---|
| Access / HTTPS / CSRF | 04C loopback + 手輸 Bearer；不是 production auth | 如上實作 owner-only Access + 同來源寫入保護，正式網路負向測試 |
| server idempotency | 帳本可拒絕相同 reservation ID；Worker 每 POST 產生新 UUID，跨裝置重送會成不同 ID | 客戶端 request ID，後端綁 owner/規格化 payload fingerprint；SQLite 原子 claim，一樣請求不重扣與重送，碰撞不同 payload 拒絕，不保留任務內容 |
| 超時、未知扣款及月底 | 未知用量留全額預留；跨月新額度開始，前月未結算仍存在但不跨月封鎖 | pending/unknown 可核對 ledger，跨月未核清暫停 live；異常熔斷、核對供應商實付才結算，不逕自退款 |
| 供應商回覆 | 有逾時及 JSON schema；callProvider 使用 response.json() 未限回覆大小；模擬回覆安全測試通過 | live 前限制流量/大小、內容型態與 schema；固定型號，若回傳版本不同，核對官方 snapshot 後人工核准，不能放寬任意型號 |
| 計價 | 單一共享帳本 250 元、40 匯率、30 日次／600 月次；保守最大 context 預留 | pilot 5/日、100/月，實付/使用量核對，價格/匯率有效期，供應商獨立 hard cap，人工現金預算，未知價格或帳單異常即停 |
| 憑證與日誌 | 無真實 provider secrets；無實際 provider 呼叫路徑 | 專用 project key、針對路由、無漏印秘密／內容，輪替與緊急停用演練；檢查 public preview |
| iPhone | Chromium 390×844 測試 | 正式 Access 登入／登出、session 失效、手動切到舊版及 Safari 端實測 |

建議未來真實計價程式仍保留現有 250 元共用原子預留上限與 50 元緩衝；正式試用額度先在 250 元上限內進一步收緊。上述安全缺口是審查發現，**尚未實作**。離線 review/step05a.mjs 是審查清單及試算，不被 Worker 引用，不構成 live 防線或上線批准。

## 4. 官方計價查證及方案

查詢日 2026-12-28，以下美元/每 100 萬 tokens，標準不含額外 tools、快取儲存、加速或區域加價，不扣除免費流量。以目前固定模型：

| 模型 | input | output | 既有保守用率 (input/output) | 完整 context 最大預留 |
|---|---:|---:|---:|---:|
| gpt-6-luna | $0.10 | $0.50 | $0.25 / $0.75 | NT$14.34 |
| gemini-3.5-flash-lite | $0.30 | $2.50（含 thinking） | $0.30 / $2.50 | NT$19.14 |

OpenAI 272K input tokens 以上有長上下文價率（input 2×、output 1.5×），快取寫入等另計，故原較高保守費率保持，不以短 prompt 價格替代最大 context 預留。Gemini 官方模型 context 1,048,576/輸出 65,536，OpenAI 1,050,000/輸出 128,000 與現有 conservative maxima 一致；實際 project entitlement、quota、API response 尚未驗證。既有輸出請求上限 1,024；計算樣本使用 512，不是保證實際用量。永久禁止 search/工具、額外儲存、付費加速與未核准模型。

短文本示例：每次 2,000 計費 input tokens（含系統指令的假設）及 512 output tokens（包含計費思考 tokens），TWD/USD=40 為**規劃假設非即期匯率**。單筆向上取整至新臺幣分。
公式：每筆估計 NT$ = (input × input USD / 1e6 + output × output USD / 1e6) × 40；向上取兩位小數後乘呼叫次數。
| 月呼叫量 | OpenAI 標準估計 / 保守估計 | Gemini 標準估計 / 保守估計 |
|---|---:|---:|
| 100 | NT$2 / 4 | NT$8 / 8 |
| 300 | NT$6 / 12 | NT$24 / 24 |
| 600 | NT$12 / 24 | NT$48 / 48 |

600 筆中 OpenAI 480 + Gemini 120，保守合計 NT$28.80；僅為用量案例，Gemini 未核准不會使用。不要用 token 假設承諾月成本，真實價格、模型版本、匯率、稅費、供應商延遲及專案其他消耗可能不同。

### 消耗額度與現金付款必須分開

目標 TWD 300 / 月；原 app 內部 cap TWD 250 及緩衝 TWD 50 不變。建議首次只啟用 OpenAI（之後另批准），OpenAI 專案 hard cap 建議 USD 4、Gemini 先停用（未來確認用途合規且額度可設再考慮 USD 1）；兩者未來合計 USD 5，40 匯率及 10% 稅/刷卡等規劃緩衝 = 220 元，剩餘 80 元。10% 不是實際稅率或手續費。供應商 cap 需 UI 確認是否支援此小額、限制開啟；OpenAI project 的 Enforce a hard limit 和（若可用）單 key hard limit、模型 allowlist、email 50/80/100% 警示。官方明確 enforcement 可能延遲，不能保證完全無超額。Gemini project cap 為 experimental 且約 10 分鐘延遲；不靠供應商限額取代本機帳本。

預付現金估計 = USD 預付款 × 40 × 1.10（規劃緩衝）：
- OpenAI 最低 $5，約 NT$220；先開一次即可，不自動充值。
- Gemini 通常至少 $5（某些帳戶更高），兩者同月 $10，約 NT$440，超過每月預算。因此 Gemini 禁用、分月再審；若用途不合規，維持禁用。
- Workers Free（SQLite DO 支援）優先；如升級 Workers Paid，每帳戶最低 $5/月，與一次 OpenAI $5 預付合計亦約 NT$440。同月不可在本預算下同時開通。Cloudflare 免費額度滿時應安全拒絕或本機分流，不自動升級。Workers Free 100,000 requests/day、10ms CPU/次，SQLite DO 另有免費額度，正式需實際負載及帳戶其他使用量查核。
- 若額度頁面最低金額、手續費、換算、現金餘額不合，停止付款、請使用者選擇。不自動加值、手動每月核對支付及用量，不將預付款誤計為當月用量；預付餘額有到期或退款限制。
- 每月以 Asia/Taipei 內部帳本及供應商出帳月份分別核對；不假定兩者結算時區一致。用量對帳／未結算或明細差異、費率變動（最遲每月定期查證）、匯率超出假設→停止 live，重新核定。已扣帳不自動退款。

## 5. 實際相容性與測試結果

- Wrangler 4.177.0，執行 `wrangler build --config worker/wrangler.step04.toml`（無 Cloudflare 憑證、隔離 HOME、停用 metrics；CLI 明確輸出 --dry-run: exiting now）。本機 bundle 34.10 KiB / gzip 10.43 KiB，確認 BUDGET_LEDGER、ALLOWED_ORIGIN、AI_MODE=disabled，沒有上傳或部署。build 成功不等於 runtime 相容。
- Registry 核對：wrangler 4.177.0 依賴 miniflare 5.20261217.1；獨立 workerd 最新 1.20261223.1（僅查版本，未以該版本驗證）。目前本機整合 runtime 2026-12-17；原設定 2026-12-28 再次執行得到 ERR_FUTURE_COMPATIBILITY_DATE。原配置不改。官方說較舊日期受支援；建議下一步取得批准後新增相容日期 2026-12-17 的獨立 staging 候選配置、實測安全功能，而不是假稱 12/28 已通過；或待更新版支援 12/28 再驗證。
- 原 44 項 + 新 STEP05A 13 項 = 57/57 Node 測試；04B 18/18 workerd/SQLite、04C 21/21 Chromium、共 96/96 在支援日期通過；12/28 啟動檢查另列阻塞，不算測試通過。Browser 非 loopback 請求數 0；Worker outbound 嘗試 0；實際付費 API 0、費用 NT$0。沒有真實 Cloudflare 設定操作。
- 逐一比對原分支 23 個 blob 的 Git SHA（19 個本機、4 個以 GitHub 連線讀取）；全部吻合。當前 23 檔以 OpenAI/Gemini 常見 key 前綴和 PEM private key 標記初掃未命中。並非完整秘密掃描，也未掃描既往 Git 歷史、帳戶秘密與任意格式 token。
- 無實體 iPhone/遠端 Access/真實供應商測試，無供應商帳戶或實際價格保證。這些不是已驗收項目。

重現（repo 根目錄；僅本機）：
```sh
node worker/review/step05a.mjs
npm --prefix worker test
node worker/runtime-tests/step04b.mjs
node worker/runtime-tests/step04c.mjs
# Wrangler 為本機 build；隔離憑證、禁止 metrics，不使用 deploy 或 secret put。
npm install --prefix .runtime-05a --save-exact wrangler@4.177.0
tmp=$(mktemp -d)
mkdir -p "$tmp/home" "$tmp/config"
env -i PATH="$PATH" HOME="$tmp/home" XDG_CONFIG_HOME="$tmp/config" CI=true WRANGLER_SEND_METRICS=false .runtime-05a/node_modules/.bin/wrangler build --config worker/wrangler.step04.toml
```

## 6. 發布順序（未執行；需分階段確認）

1. STEP05B 本機補強：選定相容測試日期後新增候選身分驗證／同來源／CSRF、server replay、跨月未知款及 bounded response 等安全措施，以 fake identity／憑證、mock 帳本驗證；不得部署。另驗證回滾與緊急停止流程。
2. STEP05C 經單獨批准：檢查 Cloudflare 免費方案、指定 owner policy、preview 保護與 Git 自動部署狀態，以 disabled/無金鑰的新版 staging 先部署；使用者 iPhone 登入、測試拒絕及回滾；未經確認不得動現有正式 Worker 或 main。
3. STEP05D 經另行批准：專用 OpenAI project、key 限權、先 hard cap、關閉 auto-reload，逐項核對實際首筆付款後才確認購買、放置 Secret。先允許少量合成公開測試。Gemini 仍關閉。供應商任何實際 API 呼叫需另明確批准。
4. STEP06 正式版驗收才進行使用者確認的發布／合併。不在本階段執行。

### 主要官方參考（2026-12-28 查閱）

- Cloudflare Access / workers.dev / JWT： https://developers.cloudflare.com/workers/configuration/cloudflare-access/ ; https://developers.cloudflare.com/workers/configuration/routing/workers-dev/ ; https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
- Secrets（secret put 的部署效果）：https://developers.cloudflare.com/workers/configuration/secrets/
- Workers / DO 計價與相容日期：https://developers.cloudflare.com/workers/platform/pricing/ ; https://developers.cloudflare.com/durable-objects/platform/pricing/ ; https://developers.cloudflare.com/workers/configuration/compatibility-dates/
- OpenAI model / pricing / project limits / prepaid / data：https://developers.openai.com/api/docs/models/gpt-6-luna ; https://developers.openai.com/api/docs/pricing ; https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform ; https://help.openai.com/en/articles/8264644-setting-up-and-managing-prepaid-api-billing ; https://developers.openai.com/api/docs/guides/your-data
- Google model、price、billing、key、terms：https://aistudio.google.com/docs/models/gemini-3.5-flash-lite ; https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite ; https://aistudio.google.com/docs/billing ; https://aistudio.google.com/docs/api-key ; https://aistudio.google.com/docs/terms
