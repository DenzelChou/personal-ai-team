# PERSONAL AI TEAM 2.0 — STEP 04B 本機驗證紀錄

日期：2026-12-28（Asia/Taipei）
驗證基準：feature/worker-foundation @ 016cfae4072184e79f2b8e5461c81a366360afd4

## 環境及結論

- Node.js 24.24.0、Miniflare 5.20261217.1、workerd 2026-12-17。
- 原 STEP 03C/04A 單元測試 44/44 通過；另以真實本機 workerd、SQLite-backed Durable Objects 及本機磁碟持久化執行 18/18 項整合檢查。
- 候選 wrangler.step04.toml 的相容日期 2026-12-28 在此 runtime 被拒絕（ERR_FUTURE_COMPATIBILITY_DATE）；測試以 2026-12-17 相容日期映射候選配置的入口、綁定、SQLite storage，未修改 TOML。這不是完整 Wrangler CLI 或遠端部署測試。正式發布前須以支援候選日期的 runtime（或經使用者確認調整日期）再驗證。
- 全程使用合成任務、假金鑰與假 owner token；Worker outbound service 攔截所有外部 fetch，兩家付費 API 請求嘗試 0 次，實際 AI API 費用 NT$0。沒有任何 Cloudflare 帳戶操作或部署。
- 保留 main 與全部既有檔案；本步驟只新增測試程式及此紀錄。依賴、測試 SQLite 和本機狀態不入庫。

## 檢查結果

| 測試 | 結果 |
|---|---|
| 健康、原本規則 API | 通過 |
| 缺少/錯誤 owner token、錯誤來源、CORS preflight、安全回應標頭 | 通過 |
| 無效輸入、超長內容、錯誤 HTTP method/media type | 通過 |
| 未同意、敏感測試資料、Gemini 個人用途回退本機 | 通過 |
| 內部帳本 API 無法由外部 Worker 路由直接存取 | 通過 |
| 兩家模擬回覆、同一 SQLite 預算帳本 | 通過 |
| 30 筆併發預留、跨供應商共用上限、未知用量保留、重複結算不再扣帳 | 通過 |
| mock/live 帳本分離 | 通過 |
| 單日 30 次上限 | 通過 |
| 異常用量熔斷 | 通過 |
| 預算額度不足時回本機規則 | 通過 |
| 關閉並重啟本機 runtime，帳本與熔斷狀態持久保存 | 通過 |
| disabled/live 設定均不啟用 AI，無 token 或帳本均安全失敗 | 通過 |
| 外部 fetch 嘗試 0 | 通過 |

本次併發觀測：兩筆 mock 已估計扣 NT$0.03；30 筆競爭額度，15 筆成功、15 筆拒絕，預留 NT$248.70，合計 NT$248.73，剩餘 NT$1.27。交易順序可能因執行而異；測試斷言共同 cap，不要求固定成功數。釋放一筆預留並再預留後，重啟保存的用量 NT$0.04、預留 NT$248.70、剩餘 NT$1.26。以上均為合成測試數字，不是帳單。

原預算設計：每月目標 NT$300，內部預留/估計扣帳上限 NT$250（保留 NT$50 緩衝）。單日 30 次／單月 600 次。金額計算以整數新臺幣分，向上取整；匯率 40 TWD/USD 為保守設計假設。價格、匯率、稅費、用量解析、供應商帳單與專案外支出仍需上線前驗證，內部帳本不是供應商帳單，也不保證實際帳單絕不超過 NT$300。敏感文字關鍵字只是附加防護，不能保證完整識別。

## 重現測試（從 repo 根目錄）

```sh
npm --prefix worker test
npm install --prefix .runtime-04b --save-exact miniflare@5.20261217.1
node worker/runtime-tests/step04b.mjs
```

每次產生獨立本機暫存目錄；不連線 Cloudflare，不啟用遠端 bindings。禁止提交 .runtime-04b、測試資料庫、金鑰與環境檔。若取得新 workerd 可用 PAT_COMPAT_DATE=2026-12-28 重跑；本次未驗證該日期。測試只使用 Miniflare 模擬部署配置及本機真實 workerd，不會啟動真實供應商 API。

參考：
- https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- https://developers.cloudflare.com/workers/development-testing/local-data/

## 下一階段（需確認）

STEP 04C：前端與本機/模擬 Worker 的串接設計與安全驗證、驗證候選相容日期；處理身分驗證、專案級限額/帳單警示、價格及匯率重驗。仍不啟用 live，不將 API Key 或 owner token 寫入前端檔案；部署與真實付費呼叫須另行批准。
