// Pure, deterministic routing. No network, provider calls, storage or personal profiles.
const RULES = [
  { key: 'admin', label: '01｜行政助理', words: ['公文','簽呈','函稿','核銷','採購','差旅','公務','發票','行政','郵件','信件','excel','gmail','報表'], output: '正式文稿、表格或行政流程及檢核' },
  { key: 'study', label: '02｜學習助理', words: ['預算法','審計法','決算法','考試','讀書','法條','申論','學習','複習','多益','單字','測驗'], output: '重點整理、讀書計畫或練習題' },
  { key: 'finance', label: '03｜財務助理', words: ['貸款','信貸','利率','月付','本金','利息','債務','保費','預算','現金流','理財','分期','財務','費用','收支','成本','投資','etf'], output: '財務試算、假設及風險' },
  { key: 'life', label: '04｜生活助理', words: ['旅遊','旅行','親子','景點','餐廳','住宿','行程','家庭','孩子','幼兒','自駕','育兒','購物'], output: '生活或旅遊安排及注意事項' },
  { key: 'health', label: '05｜健康助理', words: ['運動','訓練','跑步','單車','三鐵','肌力','有氧','飲食','睡眠','健身','重訓','健康'], output: '運動或健康規劃、恢復及安全提醒' },
  { key: 'research', label: '06｜研究助理', words: ['搜尋','查證','比較','最新','政策','法規','新聞','研究','產品','商品','價格','評價','查詢','票價'], output: '查證結果、資料來源及比較' },
  { key: 'weather', label: '07｜氣象助理', words: ['天氣','氣溫','降雨','下雨','氣象','空氣品質','aqi','pm2.5','紫外線','颱風'], output: '天氣、警特報、空氣品質及更新時間' },
];
const CEO = {key:'ceo', label:'00｜CEO 總管中心', output:'釐清需求或直接完成簡單任務'};
const BY_KEY = Object.fromEntries([...RULES, CEO].map(rule => [rule.key, rule]));
const ORDER = ['research','weather','admin','study','finance','health','life'];
const INTENTS = [
  ['finance', /貸款|信貸|債務|現金流|轉貸|還款|投資|etf/],
  ['study', /考試|讀書計畫|多益|預算法|審計法|決算法/],
  ['life', /旅遊|旅行|親子行程|景點|自駕/],
  ['admin', /公文|簽呈|核銷|函稿|郵件|gmail|excel/],
  ['health', /三鐵|運動訓練|跑步|肌力|重訓|健身/],
];
export function classify(task) {
  const text = task.normalize('NFKC').toLowerCase();
  // "預算法" is a study topic, not a household-budget signal by itself.
  const financeText = text.replaceAll('預算法', '');
  const scored = RULES.map((rule, index) => ({
    key:rule.key, index,
    hits:rule.words.filter(word => (rule.key === 'finance' ? financeText : text).includes(word))
  })).filter(rule => rule.hits.length).sort((a,b) => b.hits.length-a.hits.length || a.index-b.index);
  let lead = scored[0]?.key || 'ceo';
  // Prefer clear domain intent over incidental supporting terms. If several domains
  // match, prefer the higher keyword score; ties use the declared order.
  const intents = INTENTS.filter(([key, pattern]) => pattern.test(text) && scored.some(r=>r.key===key));
  if (intents.length) {
    intents.sort((a,b)=>scored.find(r=>r.key===b[0]).hits.length-scored.find(r=>r.key===a[0]).hits.length);
    lead = intents[0][0];
  }
  const support = scored.filter(r => r.key !== lead && (
    r.hits.length >= 2 || r.key === 'research' || r.key === 'weather' ||
    (r.key === 'finance' && /預算|費用|成本|票價|收支/.test(financeText))
  )).map(r=>r.key).sort((a,b)=>ORDER.indexOf(a)-ORDER.indexOf(b));
  const ordered = [...support, lead];
  const recognized = scored.filter(r=>ordered.includes(r.key));
  return {
    lead,
    support,
    ordered,
    reason: recognized.length
      ? '規則式分流：' + recognized.map(r=>BY_KEY[r.key].label+'（'+r.hits.join('、')+'）').join('；')+'。請依實際需求確認。'
      : '沒有明確專業關鍵字，先交 CEO 直接處理或釐清需求。',
    workItems: ordered.map(key => ({department:key, label:BY_KEY[key].label, role:key===lead?'lead':'support', deliverable:BY_KEY[key].output})),
    reviewBy: 'ceo',
  };
}
