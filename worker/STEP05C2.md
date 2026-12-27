# PERSONAL AI TEAM 2.0 — STEP 05C-2 Passkey 獨立候選版本

日期：2026-12-28（Asia/Taipei）
基準：feature/worker-foundation @ ea026b252d444d4eace6661d33995b132d3a458b
main 基準：fbd0b7b4f1092d12abc3b7f39119fcdac2de183d

## 1. 決策及範圍

使用者選擇 B：暫不綁信用卡。截圖顯示 Zero Trust Free 雖標示每人每月 USD 0，啟用流程卻要求支付方式及超量扣款授權。因此暫停 Zero Trust；不建立帳號方案、不綁卡、不變更現有 Worker，不部署，不呼叫真實付費 API。新候選改採 Worker 應用層 WebAuthn Passkey，而非 Cloudflare Access。它不等於邊緣 Access：公開登入殼與限量驗證請求仍可能占用 Worker/DO 免費配額，遭大量請求時可能暫時不可用。

本候選新增檔案，不覆蓋 1.0、2.0、05B、05C 與既有安全/帳本程式或設定。僅本機測試至此，真實 iPhone、Safari、部署及帳戶配額未驗證。

## 2. 新增檔案（11 個）

- passkey/package.json、passkey/package-lock.json：隔離依賴，鎖定 @simplewebauthn/server 14.2.1；採標準驗證函式庫，非自創簽章驗證。Node v24.24.0；npm audit --omit=dev 回報 0 已知漏洞（非完整安全稽核）。
- passkey/gate.js：SQLite Durable Object 單一擁有者、一次性挑戰/密鑰、Passkey 驗證、cookie session、CSRF、復原與速率/容量限制。
- passkey/login-ui.js：獨立登入/註冊/復原殼；兩次點按讓實際驗證有新的使用者手勢。
- passkey/phase05c2.js：新 Worker 入口，未登入拒絕完整控制台、資源與 API；保留八部門、本機規則、派工單及 05B 模擬帳本功能。
- passkey/tests/fixtures.js、passkey/tests/gate.test.js：合成測試憑證及 11 項新增測試。
- runtime-tests/step05c2.mjs：13 項 workerd/SQLite/Chromium 本機測試；另兩次 Wrangler 離線打包。
- wrangler.step05c2-local.toml、wrangler.step05c2-staging.toml：獨立候選配置，相容日期 2026-12-17、nodejs_compat；無公開路由、workers_dev=false、preview_urls=false，預設 disabled；staging 使用 https://staging.invalid，未設定即拒絕服務。
- 本紀錄。

## 3. 身分驗證設計

1. 首次註冊僅接受擁有者持有的一次性 32-byte 隨機 base64url 密鑰（PASSKEY_ENROLLMENT_KEY）；與帳本 HMAC 密鑰不同。未持有密鑰者不能搶先註冊。密鑰證明以 HMAC 記錄、原子消耗，註冊不會直接登入。實際部署前才由使用者另行設定獨立 Worker secrets，不在 GitHub、HTML、localStorage 或本紀錄放入真實憑證。
2. ES256/P-256、resident credential；要求 user presence/user verification、精確 RP ID、origin、challenge、簽章、計數器及使用者身分；拒絕跨來源及其他 attestation 格式，none 不要求供應商 metadata 網路呼叫。WebAuthn UV 不是裝置型號證明，可能使用 Face ID、Touch ID 或其他系統允許的驗證（含 PIN）。參考 https://www.w3.org/TR/webauthn-3/ 及 https://developers.cloudflare.com/workers/runtime-apis/web-crypto/ 。
3. 挑戰 2 分鐘；16 個並行流程及每分鐘 30 次開始請求全域限制。獨立 HttpOnly/Secure/SameSite=Strict flow cookie，伺服器僅存雜湊；驗證前原子消耗，無效簽章無法重用挑戰。
4. 登入 session 15 分鐘絕對到期，不因查詢或輪替 CSRF 延長；最多 16 個 session；cookie HttpOnly/Secure/SameSite=Strict、使用 __Host- 前綴，憑證與 CSRF 伺服器雜湊、前端 CSRF 僅記憶體。登出撤銷 session；逾時清除畫面並返回登入。禁止跨站 API、無外部資源、CSP、no-store、no-referrer。僅公開 /login、/login.js、/login.css，不公開完整控制台。原有 GitHub Pages 獨立入口未更動，並未因此受到新 Worker 登入保護。
5. 可選復原：獨立一次性 PASSKEY_RECOVERY_KEY（未配置時關閉）；重新註冊後原子撤銷舊 credential、session、challenge；固定擁有者 HMAC 身分維持帳本，不以變動 credential id 作為帳本身分。最多 16 次復原，再需另行規劃。不得公開復原密鑰；妥善離線保管，遺失憑證與復原密鑰可能無法登入。變更 RP ID、origin、HMAC 鑰匙或 DO namespace 之前須規劃遷移，不能任意重設帳本。
6. 既有八部門及派工單保留；聊天室網址原 localStorage key 保留，但新網域不會自動讀到 1.0/2.0 舊網域資料，可能需重新貼上連結。

## 4. 預算及對外呼叫

沿用 05B bounded mock 與 BudgetLedger05B：每月 NT$300 目標 = NT$250 共用預算上限 + NT$50 緩衝；5 次/日、100 次/月、原子 claim/settle、相同 UUID 重送防重扣、跨月未結算阻擋；分析須明確同意、敏感資料外觀/用途規則（非完整 DLP）、CSRF 與精確同來源。只接受 http://localhost:8791 的本機 mock；其他 HTTPS staging 一律停用 AI，誤設 mock/live 或放入假 provider key 仍拒絕，無真實外部 AI transport。帳本 namespace 與舊候選隔離，並未搬遷舊 05B/05C 模擬資料，更無真實帳單。復原、重啟及重送保留本候選帳本。真實費用控制、匯率與帳單對帳尚未驗證；不得保證真實帳單必然低於 NT$300。

## 5. 本機驗證結果

| 檢查 | 通過 |
| --- | ---: |
| Node 既有 89 + 新 Passkey 11 | 100/100 |
| STEP04B runtime | 18/18 |
| STEP04C runtime | 21/21 |
| STEP05B runtime | 17/17 |
| STEP05C runtime | 17/17 |
| STEP05C-2 runtime | 13/13 |
| 合計（既有 162 + 新 24） | 186/186 |

- 實際 workerd 2026-12-17/SQLite DO；Chromium 390×844 虛擬 CTAP2 驗證器，完成 resident ES256 credential 註冊、登入、簽章竄改/重播拒絕、登出、復原；非 iPhone/實際 Face ID 測試。
- 註冊未建立登入 cookie；登入後完整八部門及協作派工，偽造來源/CSRF 拒絕；OpenAI/Gemini 模擬共用帳本扣 NT$0.03、相同 ID 無重扣、重啟及復原保留帳本。舊 cookie/credential 失效。
- 實測 placeholder、缺密鑰拒絕服務、非 loopback HTTPS 停用 AI；Worker 外部 fetch 0、瀏覽器非 loopback 請求 0；真實 AI API 0 次、真實付費 API 成本 NT$0。依賴下載及 GitHub 存檔非 AI API。
- local 與 staging exact config 各離線 wrangler build（乾淨臨時 HOME、無憑證、關閉 metrics）；均成功，bundle 835.51 KiB / gzip 166.32 KiB；不部署。初次 runtime harness 的 Miniflare 選項轉換與 Wrangler outdir 參數問題已修正並通過；入口非 handler 匯出亦已修正。
- 重現（需既有 05C runtime harness 依賴）：

```sh
npm --prefix worker/passkey ci --ignore-scripts
npm --prefix worker test
node worker/runtime-tests/step04b.mjs
node worker/runtime-tests/step04c.mjs
node worker/runtime-tests/step05b.mjs
node worker/runtime-tests/step05c.mjs
node worker/runtime-tests/step05c2.mjs
```

## 6. 部署前門檻

接續建議 STEP 05D-1（唯讀規劃、不部署）：確認 Workers Free 帳戶/DO 配額、獨立 staging 網域及所有入口、無自動部署、失敗回復方案、擁有者在 Cloudflare Secrets 私下設定密鑰的方法。設定秘密或 Worker 版本更新可能觸發部署，須另取得明確核准。首輪 staging 禁止真實供應商密鑰及 AI 呼叫，驗證 iPhone Safari 真實登入、未登入拒絕、復原及登出；未通過前不啟用正式 AI。不能把本機安全測試等同正式環境安全稽核或保證免費。原 Worker 不變更，main 不合併；使用者另有明確部署許可才可進行。
