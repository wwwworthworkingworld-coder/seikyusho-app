/* 画面に関係しない処理（請求書ラクラク）。Node からも require できる */
(function (root) {
  const KINDS = ["見積書", "納品書", "請求書", "領収書", "発注書", "注文書"];
  const PREFIX = { "見積書": "Q", "納品書": "D", "請求書": "I", "領収書": "R", "発注書": "PO", "注文書": "OR" };
  const TRASH_DAYS = 30;                     // 最近削除：30 日たったら消す
  const isSubtotal = l => !!l && l.type === "subtotal";
  const FREE_DOCS = 3;                       // 無料で作れる書類の累計
  const WH_LIMIT = 1000000;                  // 源泉徴収：100万円以下 10.21%、超える部分 20.42%（国税庁 No.2798）
  const REG_RE = /^T\d{13}$/;                // インボイス登録番号：T＋13桁
  const COLORS = [["navy", "紺", "#1f4e8c"], ["green", "緑", "#1e7f6b"], ["wine", "ワイン", "#8b2942"], ["gray", "グレー", "#4a5568"], ["mono", "モノクロ", "#222222"]];
  const SALES_KINDS = ["請求書", "領収書"];  // 「売上」として数える種類（見積・納品・発注・注文は数えない：見積→請求で二重になるため）
  const DEFAULT_REDUCED = [8];               // 軽減税率（※を付ける）の既定。2027-04 の飲食料品の税率引き下げ（国税庁 No.6625 注記）に備えて率ごとに設定できる

  const pad = n => String(n).padStart(2, "0");
  const toDate = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const parse = s => { const [y, m, d] = String(s || "").split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const fmtDate = s => s ? `${+s.slice(0, 4)}年${+s.slice(5, 7)}月${+s.slice(8, 10)}日` : "";
  const yen = v => (v < 0 ? "-" : "") + Math.abs(Math.round(v)).toLocaleString("ja-JP");
  const todayStr = (now = new Date()) => toDate(now.getFullYear(), now.getMonth() + 1, now.getDate());

  // 端数処理（消費税は税率ごとに合計してから 1 回だけ。国税庁 インボイス制度 Q&A）
  function roundBy(v, mode) {
    if (mode === "round") return Math.round(v);
    if (mode === "ceil") return Math.ceil(v - 1e-9);
    return Math.floor(v + 1e-9);
  }

  const blank = v => v === "" || v === undefined || v === null;
  // 単価も数量も空の行＝見出し行（金額を印字しない）。単価が空なら金額も空欄
  const hasPrice = l => !!l && !blank(l.price);
  // 1 行の金額（数量×単価）。値引き行（discount: true）は正の数で入れて内部で負にする。古いデータの負の単価はそのまま負
  const lineAmount = l => {
    if (!l) return 0;
    const raw = Math.round((Number(l.qty) || 0) * (Number(l.price) || 0));
    return l.discount ? -Math.abs(raw) : raw;
  };

  /**
   * 金額の計算。
   * lines: [{item, qty, unit, price, rate, discount}]  rate は % の数（10, 8, 0）。null/"none" は対象外
   * opt: { taxable: 課税事業者か, rounding: floor|round|ceil, withholding: 源泉徴収するか, inclusive: 単価が税込か }
   * 返り値: byRate [{rate, base, tax, gross}], base(税抜合計), tax, total(税込), wh(源泉徴収税額), net(差引), inclusive
   * 内税：税率ごとの税込合計 × r ÷ (100 + r) を端数処理 1 回で税額、税抜 ＝ 税込 − 税額。免税なら税額なし（税込＝税抜）
   */
  function calc(lines, opt = {}) {
    const taxable = opt.taxable !== false;
    const inclusive = !!opt.inclusive;
    const rounding = opt.rounding || "floor";
    const ls = (lines || []).filter(l => l && !isSubtotal(l) && String(l.item || "").trim());
    const groups = new Map();
    let exempt = 0;
    ls.forEach(l => {
      const amt = lineAmount(l);
      const r = l.rate === null || l.rate === undefined || l.rate === "" || l.rate === "none" ? null : Number(l.rate);
      if (r === null) { exempt += amt; return; }
      groups.set(r, (groups.get(r) || 0) + amt);
    });
    const byRate = [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([rate, sum]) => {
      if (!taxable) return { rate, base: sum, tax: 0, gross: sum };
      if (inclusive) { const tax = roundBy(sum * rate / (100 + rate), rounding); return { rate, base: sum - tax, tax, gross: sum }; }
      const tax = roundBy(sum * rate / 100, rounding); return { rate, base: sum, tax, gross: sum + tax };
    });
    const base = byRate.reduce((s, g) => s + g.base, 0) + exempt;
    const tax = byRate.reduce((s, g) => s + g.tax, 0);
    const total = base + tax;
    // 源泉徴収は税抜の報酬額を基に計算（請求書に消費税を区分して記載している場合）。1 円未満切り捨て
    const whBase = Math.max(0, base);
    const wh = opt.withholding ? (whBase <= WH_LIMIT ? Math.floor(whBase * 0.1021) : Math.floor((whBase - WH_LIMIT) * 0.2042) + 102100) : 0;
    return { byRate, exempt, base, tax, total, wh, net: total - wh, inclusive, lines: ls.map(l => Object.assign({}, l, { amount: lineAmount(l) })) };
  }

  // 書類に大きく出す金額（請求書で源泉徴収するときは差引額）
  const shownAmount = (doc, c) => doc.kind === "請求書" && doc.wh ? c.net : c.total;

  // 小計行：直前の小計行（または先頭）からその行までの金額を足す。{ index, amount } の一覧（品目名が空の行は飛ばす）
  function subtotals(lines) {
    const out = []; let run = 0;
    (lines || []).forEach((l, i) => {
      if (isSubtotal(l)) { out.push({ index: i, amount: run }); run = 0; }
      else if (l && String(l.item || "").trim()) run += lineAmount(l);
    });
    return out;
  }

  // 品目行の並べ替え・複製（新しい配列を返す）
  function moveLine(lines, i, dir) {
    const j = i + dir; const a = (lines || []).slice();
    if (i < 0 || i >= a.length || j < 0 || j >= a.length) return a;
    [a[i], a[j]] = [a[j], a[i]]; return a;
  }
  function duplicateLine(lines, i) {
    const a = (lines || []).slice();
    if (i < 0 || i >= a.length) return a;
    a.splice(i + 1, 0, Object.assign({}, a[i])); return a;
  }

  // 書類番号：接頭 + 年 + 連番（その接頭・年の中で最大＋1）。例 I-2026-001
  function nextNo(docs, kind, settings = {}, now = new Date()) {
    const prefix = (settings.prefix && settings.prefix[kind]) || PREFIX[kind] || "N";
    const year = settings.yearInNo === false ? "" : String(now.getFullYear());
    const head = year ? `${prefix}-${year}-` : `${prefix}-`;
    // 同じ接頭・年で、残りが数字だけの番号を数える（年なしの「I-」が「I-2026-001」を拾わないように）
    const mx = (docs || []).reduce((m, d) => {
      const s = String(d.no || "");
      return s.startsWith(head) && /^\d+$/.test(s.slice(head.length)) ? Math.max(m, parseInt(s.slice(head.length), 10)) : m;
    }, 0);
    return head + String(mx + 1).padStart(3, "0");
  }

  // 期限の既定：請求書は翌月末、見積書・発注書・注文書は 30 日後
  function defaultDue(kind, dateStr) {
    const d = parse(dateStr);
    if (kind === "請求書") { const e = new Date(d.getFullYear(), d.getMonth() + 2, 0); return toDate(e.getFullYear(), e.getMonth() + 1, e.getDate()); }
    if (kind === "見積書" || kind === "発注書" || kind === "注文書") { const e = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 30); return toDate(e.getFullYear(), e.getMonth() + 1, e.getDate()); }
    return "";
  }
  // 期限欄を持つ種類と、そのラベル
  const DUE_LABEL = { "請求書": "お支払期限", "見積書": "有効期限", "発注書": "納期", "注文書": "納期" };
  const hasDue = kind => !!DUE_LABEL[kind];

  // 未入金の管理：支払期限を過ぎた未入金の請求書
  const isOverdue = (doc, today = todayStr()) => !!doc && doc.kind === "請求書" && !doc.paid && !!doc.due && doc.due < today;
  // 入金済みの切り替え：入金日 paidAt を持つ（CSV の「入金日」）
  function setPaid(doc, paid, today = todayStr()) {
    doc.paid = !!paid;
    if (paid) doc.paidAt = doc.paidAt || today; else delete doc.paidAt;
    return doc;
  }

  const isRegNo = s => REG_RE.test(String(s || "").replace(/[Ｔｔ]/g, "T").replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[\s-]/g, ""));
  const normalizeRegNo = s => String(s || "").replace(/[Ｔｔ]/g, "T").replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[\s-]/g, "").toUpperCase();

  // 見積書 → 納品書 → 請求書 → 領収書 の引き継ぎ。品目・取引先・件名を持って、番号と日付と期限を新しくする
  function convert(doc, kind, docs, settings, now = new Date(), newId) {
    const date = toDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
    const n = Object.assign({}, doc, {
      id: newId || (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
      kind, no: nextNo(docs, kind, settings, now), date, due: defaultDue(kind, date),
      from: doc.no, paid: false, updated: now.toISOString(), lines: (doc.lines || []).map(l => Object.assign({}, l)),
    });
    delete n.paidAt;
    return n;
  }

  // 無料の枚数：保存した書類の累計（settings.created）が FREE_DOCS 未満なら新しく作れる
  const canCreate = (settings, purchased) => !!purchased || (Number(settings && settings.created) || 0) < FREE_DOCS;
  const freeLeft = settings => Math.max(0, FREE_DOCS - (Number(settings && settings.created) || 0));
  // 審査用の解除（Android 版だけ）。購入とは別のフラグ settings.reviewUnlocked。iOS・パソコンでは常に無効
  const reviewUnlocked = (settings, platform) => platform === "android" && !!(settings && settings.reviewUnlocked);
  // ネイティブ側の照合結果 matched を受けて、Android のときだけフラグを立てる。それ以外は何も変えない
  function applyReviewCode(settings, platform, matched) {
    if (platform !== "android" || !matched) return false;
    settings.reviewUnlocked = true; return true;
  }
  // 有料機能が使えるか：購入済み、または審査用に解除中
  const isPro = (settings, purchased, platform) => !!purchased || reviewUnlocked(settings, platform);

  // バックアップ：取引先・品目・自分の情報・設定も含めて 1 つの JSON に（印影・ロゴの画像も入る）
  function backup(data, now = new Date()) {
    return JSON.stringify({ app: "seikyusho-app", version: 1, exported: now.toISOString(),
      docs: data.docs || [], trash: data.trash || [], clients: data.clients || [], items: data.items || [], me: data.me || {}, settings: data.settings || {} });
  }
  function restore(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { throw new Error("バックアップのファイルではありません"); }
    if (!d || d.app !== "seikyusho-app" || !Array.isArray(d.docs)) throw new Error("このアプリのバックアップではありません");
    const docs = d.docs.filter(x => x && x.id && KINDS.includes(x.kind)).map(x => Object.assign({ lines: [], paid: false, honor: "御中" }, x));
    return { docs, trash: Array.isArray(d.trash) ? d.trash : [], clients: Array.isArray(d.clients) ? d.clients : [], items: Array.isArray(d.items) ? d.items : [], me: d.me || {}, settings: d.settings || {} };
  }
  // 最近削除：削除した書類は 30 日残し、設定から戻せる
  const purgeTrash = (trash, now = new Date()) => (trash || []).filter(t => t && t.deletedAt && (now - new Date(t.deletedAt)) / 864e5 <= TRASH_DAYS);
  const trashDaysLeft = (t, now = new Date()) => Math.max(0, TRASH_DAYS - Math.floor((now - new Date(t.deletedAt)) / 864e5));

  // 一覧の検索：取引先・件名・番号・備考・品目名・担当者
  function matchDoc(doc, q) {
    const s = String(q || "").trim(); if (!s) return true;
    const hay = [doc.to, doc.toPerson, doc.toDept, doc.subject, doc.no, doc.memo, ...(doc.lines || []).map(l => l.item)].map(x => String(x || "")).join("\n");
    return hay.includes(s);
  }

  // 書類ごとの計算条件（内税は書類が持つ）
  const docCalcOpt = (doc, opt) => Object.assign({}, opt, { withholding: !!(doc && doc.wh), inclusive: !!(doc && doc.inclusive) });

  // 売上一覧の CSV（確定申告の売上帳向け。年で絞る。Excel 用に BOM 付き）。kinds：数える種類（既定は請求書・領収書）
  function salesCsv(docs, year, opt = {}, kinds = SALES_KINDS) {
    const q = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const head = ["日付", "種類", "番号", "取引先", "件名", "税抜", "消費税", "源泉徴収", "税込", "差引", "入金", "入金日"];
    const rows = (docs || []).filter(d => String(d.date || "").startsWith(String(year)) && (!kinds || kinds.includes(d.kind))).sort((a, b) => (a.date + a.no).localeCompare(b.date + b.no)).map(d => {
      const c = calc(d.lines, docCalcOpt(d, opt));
      return [d.date, d.kind, d.no, d.to, d.subject, c.base, c.tax, c.wh, c.total, c.net, d.kind === "請求書" ? (d.paid ? "済" : "未") : "", d.kind === "請求書" && d.paid ? (d.paidAt || "") : ""].map(q).join(",");
    });
    return "﻿" + [head.map(q).join(","), ...rows].join("\r\n") + "\r\n";
  }

  // 復元の「追加」：同じ番号・同じ種類の書類は重ねない
  function mergeDocs(current, incoming) {
    const have = new Set(current.map(d => d.kind + "|" + d.no));
    return current.concat(incoming.filter(d => !have.has(d.kind + "|" + d.no)));
  }

  // 印影の文字：法人格（株式会社など）・社名・「之印」を分けて扱う。印章店の見本では「株式会社」は 1 列（1 行）にまとめ、途中で切らない
  const CORP = /^(株式会社|有限会社|合同会社|合資会社|合名会社|一般社団法人|一般財団法人|公益社団法人|公益財団法人|特定非営利活動法人|NPO法人|医療法人|社会福祉法人|学校法人|宗教法人)/;
  const CORP_END = /(株式会社|有限会社|合同会社|合資会社|合名会社)$/;
  // 印影の文字の正規化：空白は消すが、英字の語と語の間（Sakura Works）は 1 つ残して語の境にする
  // 空白（全角も）・／・/ は「ここで列（行）を分ける」印として 1 つの空白に。利用者が列割りを自分で決められる
  const sealNormalize = name => String(name || "").replace(/[\s／/]+/g, " ").trim().slice(0, 24);
  // 利用者が区切った列（空白あり）。無ければ null（自動で割る）
  const sealManual = name => { const s = sealNormalize(name); return s.includes(" ") ? s.split(" ").filter(Boolean).map(x => x.slice(0, 8)) : null; };
  // 「之印」を付ける：最後の列が 2 文字以下（法人格でない）ならそこに続け、そうでなければ自分の列
  const addNoin = cols => { const last = cols[cols.length - 1]; if (cols.length >= 2 && unitsWeight(last) <= 2 && !CORP.test(last) && !CORP_END.test(last)) cols[cols.length - 1] = last + "之印"; else cols.push("之印"); return cols; };
  function sealParts(name) {
    const s = sealNormalize(name).replace(/ /g, "");
    if (!s) return null;
    let pre = "", body = s, post = "";
    const m = s.match(CORP); if (m && s.length > m[1].length) { pre = m[1]; body = s.slice(pre.length); }
    const e = body.match(CORP_END); if (e && body.length > e[1].length) { post = e[1]; body = body.slice(0, -post.length); }
    return { pre, body, post };
  }
  // 文字列を n 個に、前の方を多めに均等に割る
  const splitEven = (str, n) => { const out = []; let i = 0; for (let k = 0; k < n; k++) { const len = Math.ceil((str.length - i) / (n - k)); out.push(str.slice(i, i + len)); i += len; } return out.filter(Boolean); };
  // 英字のつながり（ABC、Works など）は 1 語として扱い、途中で切らない。縦書きでは 1 字ずつ正立で積む（印章店の英字角印と同じ）：枡目は文字数の 0.7 倍ぶん（最低 1）
  const LATIN_RUN = /[A-Za-z0-9&.'\-]+/g;
  const sealUnits = str => { const out = []; let i = 0; for (const m of str.matchAll(LATIN_RUN)) { for (; i < m.index; i++) out.push({ t: str[i], w: str[i] === " " ? 0.3 : 1 }); out.push({ t: m[0], w: Math.max(1, Math.round(m[0].length * 0.7)) }); i = m.index + m[0].length; } for (; i < str.length; i++) out.push({ t: str[i], w: str[i] === " " ? 0.3 : 1 }); return out; };   // 空白＝語の間の小さな隙間
  const unitsWeight = str => sealUnits(str).reduce((a, u) => a + u.w, 0);
  // 本体を 1 行（列）max 枡までに均等に割る（英字の語は切らない）
  const chunkBody = (body, max = 4) => {
    if (!body) return [];
    const units = sealUnits(body), W = units.reduce((a, u) => a + u.w, 0);
    if (W <= max) return [body];
    const n = Math.ceil(W / max), out = []; let cur = "", acc = 0, rem = W;
    units.forEach(u => {
      const cap = Math.ceil(rem / (n - out.length));             // 前の列ほど多めに（splitEven と同じ）
      if (cur && acc + u.w > cap && out.length < n - 1) { out.push(cur.trim()); rem -= acc; cur = ""; acc = 0; }
      if (u.t === " " && !cur) return;                             // 列の頭の空白は捨てる
      cur += u.t; acc += u.w;
    });
    if (cur.trim()) out.push(cur.trim());
    return out;
  };
  // 丸印（横書き）の行割り：法人格は 1 行、社名は 4 文字までの行に均等、後ろの法人格も 1 行。4 行まで
  function sealLines(name) {
    const man = sealManual(name); if (man) return man.slice(0, 4);
    const pt = sealParts(name); if (!pt) return [];
    const { pre, body, post } = pt;
    const room = Math.max(1, 4 - (pre ? 1 : 0) - (post ? 1 : 0));
    const max = Math.max(4, Math.ceil(body.length / room));
    return [pre, ...chunkBody(body, max), post].filter(Boolean);
  }
  // 角印の列割り（右の列から読む）：株式会社 ／ 社名（4 文字まで、長ければ列を増やす）／ 之印。
  // 「之印」は最後の列が 2 文字以下ならそこに続け、そうでなければ自分の列にする（印章店の「株式会社○○之印」の定番配置）。列は 4 つまで、長い社名は 5 つまで（自分で区切るときは 6 つ）
  function sealColumns(name, noin = true) {
    const man = sealManual(name); if (man) return (noin ? addNoin(man) : man).slice(0, 6);
    const pt = sealParts(name); if (!pt) return [];
    const { pre, body, post } = pt;
    const fixed = (pre ? 1 : 0) + (post ? 1 : 0);
    const build = max => {
      const cols = [pre, ...chunkBody(body, max), post].filter(Boolean);
      return noin ? addNoin(cols) : cols;
    };
    let cols = build(4);
    // 長い社名：1 列 6 文字までなら 5 列に広げ、それでも入らなければ 5 列に均等（文字は小さくなるので「大（30mm）」を勧める）
    const W = unitsWeight(body), room4 = Math.max(1, 4 - fixed - (noin ? 1 : 0)), room5 = Math.max(1, 5 - fixed - (noin ? 1 : 0));
    if (cols.length > 4 && Math.ceil(W / room4) <= 6) cols = build(Math.ceil(W / room4));            // 1 列 6 文字までなら 4 列のまま
    if (cols.length > 4) cols = build(Math.max(5, Math.ceil(W / room5)));                             // それ以上は 5 列
    if (cols.length > 5) cols = splitEven(pre + body + post + (noin ? "之印" : ""), 5);
    return cols;
  }
  // 社名に合った型のおすすめ（最初の提案。そこから自由に変えられる）
  // 英字が主 → 丸印・横書き（英字は横書きが自然）／カタカナが主 → 角印・古印体（かなの字形がある）／漢字 2〜3 文字の屋号 → 角印・白文／法人格つき・漢字 → 角印・篆書体
  function sealSuggest(name) {
    const pt = sealParts(name); if (!pt) return "kaku-tensho";
    const body = pt.body || "", latin = (body.match(/[A-Za-z0-9]/g) || []).length, kana = (body.match(/[\u3040-\u30ff]/g) || []).length, len = [...body].length;
    if (len && latin >= len / 2) return "maru-lines";
    if (len && kana >= len / 2) return "kaku-koin";
    if (!pt.pre && !pt.post && len <= 3) return "kaku-hakubun";
    return "kaku-tensho";
  }
  // 角印の文字（1 本につなげたもの）
  const sealSquareText = (name, noin) => { const s = sealNormalize(name); return s ? s + (noin ? "之印" : "") : ""; };
  // 印影の書体。file があるものはアプリに同梱したフォント（SIL OFL）を輪郭パスにして描く（PDF でも同じ見た目）。
  // 読み込めない間と Node の試験では、端末の書体（fallback）で描く
  const SEAL_FONTS = [
    ["tensho", "篆書", '"Chong Xi Small Seal","Zen Antique","Hiragino Mincho ProN",serif', "fonts/chongxi_seal.otf"],
    ["koin", "古印体", '"Zen Antique","Hiragino Mincho ProN","Yu Mincho",serif', "fonts/ZenAntique-Regular.woff"],
    ["sho", "楷書体", '"Yuji Syuku","Hiragino Mincho ProN","Yu Mincho",serif', "fonts/YujiSyuku-Regular.woff"],
    ["mai", "行書体", '"Yuji Mai","Hiragino Mincho ProN","Yu Mincho",serif', "fonts/YujiMai-Regular.woff"],
    ["mincho", "明朝", '"Hiragino Mincho ProN","Hiragino Mincho Pro","Yu Mincho","YuMincho","MS Mincho",serif', ""],
    ["gothic", "ゴシック", '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo",sans-serif', ""],
  ];

  // 印影のプリセット（印章店の見本を調査 2026-11-27／28：角印は一重枠・縦書き右から・列の文字数を揃えて枡目を埋める、丸印は二重円＋回し文字＋中央に役職。
  // 書体は印章店の主流どおり篆書を筆頭に、吉相体（印相体＝篆書を太らせて枠に接するまで広げる）、古印体、くずし字。白文＝朱地に白抜き（落款の定番）。
  // 篆書は崇羲篆體（CC BY-ND、改変せず同梱）、他は Google Fonts の OFL）
  const SEAL_PRESETS = [
    ["kaku-tensho", "角印・篆書体", { shape: "square", font: "tensho", stroke: 3.2, fill: 0.9, inkFit: true, heavy: 1.0 }],
    ["kaku-kissou", "角印・印相体", { shape: "square", font: "tensho", stroke: 3.6, fill: 1.06, inkFit: true, heavy: 2.0 }],
    ["kaku-koin", "角印・古印体", { shape: "square", font: "koin", stroke: 3.0, fill: 0.94, worn: true }],
    ["kaku-kuzushi", "角印・行書体", { shape: "square", font: "mai", stroke: 2.6, fill: 1.0, worn: true }],
    ["kaku-hakubun", "角印・白文", { shape: "square", font: "tensho", stroke: 0, fill: 0.86, hakubun: true, inkFit: true, heavy: 1.0 }],
    ["maru-mawashi", "丸印・篆書体", { shape: "round", font: "tensho", stroke: 2.6, mawashi: true, inkFit: true, heavy: 0.9 }],
    ["maru-lines", "丸印・楷書体", { shape: "round", font: "sho", stroke: 2.2 }],
    ["maru-hakubun", "丸印・白文", { shape: "round", font: "koin", stroke: 0, hakubun: true }],
    ["rakkan", "落款・縦長", { shape: "tall", font: "mai", stroke: 0, hakubun: true, worn: true }],
  ];
  // 古い id（ビルド 10 まで）→ 新しい id
  const SEAL_PRESET_ALIAS = { "kaku-classic": "kaku-koin", "kaku-bold": "kaku-kissou", "kaku-insou": "kaku-kissou", "kaku-worn": "kaku-koin", "maru-modern": "maru-lines" };
  // 丸印の中央の文字の既定：法人格で決める（印章店の慣行）
  const sealCenterDefault = name => /株式会社/.test(name || "") ? "代表取締役印" : /合同会社/.test(name || "") ? "代表社員之印" : /一般社団法人|一般財団法人|NPO法人|特定非営利活動法人/.test(name || "") ? "理事長印" : "代表者印";
  const sealPreset = id => SEAL_PRESETS.find(p => p[0] === (SEAL_PRESET_ALIAS[id] || id)) || SEAL_PRESETS[0];
  // 利用者が型の上に重ねて選べるもの（組み合わせ自由：型 9 × 書体 6 × 太さ 4 × 朱文/白文 × 枠 2 × かすれ 2）
  const SEAL_WEIGHTS = [["thin", "細め"], ["normal", "標準"], ["bold", "太め"], ["heavy", "極太"]];
  const SEAL_INKS = [["shu", "朱文（赤い字）"], ["haku", "白文（白抜き）"]];
  const SEAL_FRAMES = [["single", "一重"], ["double", "二重"], ["none", "枠なし"]];
  const SEAL_COLORS = [["shu", "朱", "#c8372b"], ["beni", "深紅", "#a1211a"], ["ai", "藍", "#1f3f8f"], ["sumi", "墨", "#2a2a2a"]];
  const SEAL_DIRS = [["v", "縦書き"], ["h", "横書き"]];
  const SEAL_WORNS = [[false, "なし"], [true, "かすれ"], ["hand", "手彫り風"]];
  // 角印の横書きの行割り：法人格 1 行、社名は 5 文字までの行に均等。4 行まで
  function sealRows(name, noin = true) {
    const man = sealManual(name); if (man) return (noin ? addNoin(man) : man).slice(0, 5);
    const pt = sealParts(name); if (!pt) return [];
    const { pre, body, post } = pt;
    const room = Math.max(1, 4 - (pre ? 1 : 0) - (post ? 1 : 0) - (noin ? 1 : 0));
    const max = Math.max(5, Math.ceil(unitsWeight(body) / room));
    const rows = [pre, ...chunkBody(body, max), post].filter(Boolean);
    return (noin ? addNoin(rows) : rows).slice(0, 5);
  }
  // 型（プリセット）に利用者の選択を重ねた、描画用の設定
  function sealEffective(seal) {
    const base = sealPreset((seal && seal.preset) || (seal && seal.shape === "square" ? "kaku-koin" : "maru-lines"))[2];
    const e = Object.assign({}, base);
    if (!seal) return e;
    if (seal.ink === "haku") e.hakubun = true; else if (seal.ink === "shu") e.hakubun = false;
    if (seal.worn === true || seal.worn === false || seal.worn === "hand") e.worn = seal.worn;
    if (seal.frame === "double") e.double = true; else if (seal.frame === "single") e.double = false; else if (seal.frame === "none") { e.double = false; e.noFrame = true; }
    e.color = (SEAL_COLORS.find(x => x[0] === seal.color) || SEAL_COLORS[0])[2];
    // 文字の向き：角印・落款は縦書きが既定（英字でも 1 字ずつ正立で縦に積む）。横書きは選んだときだけ
    e.dir = seal.dir === "h" ? "h" : "v";
    const w = seal.weight || "normal";
    const baseHeavy = base.heavy === true ? 1.1 : (base.heavy || 0);
    const mul = { thin: 0.5, normal: 1, bold: 1.15, heavy: 1.3 }[w] || 1, add = { thin: 0, normal: 0, bold: 0.5, heavy: 0.9 }[w] || 0;
    e.heavy = w === "normal" ? base.heavy : Math.min(2.6, baseHeavy * mul + add);     // 太らせすぎると潰れるので上限 2.6
    if (w === "thin" && baseHeavy === 0) e.heavy = 0;
    e.stroke = +(((base.stroke || 0) * (w === "thin" ? 0.7 : w === "bold" ? 1.25 : w === "heavy" ? 1.5 : 1)).toFixed(2));
    if (e.hakubun || e.noFrame) e.stroke = 0;
    return e;
  }

  // 軽減税率の印（※）を付ける税率か。settings.reduced（既定 [8]）
  const isReduced = (rate, reduced) => (Array.isArray(reduced) ? reduced : DEFAULT_REDUCED).map(Number).includes(Number(rate));

  // 一覧：月ごとにまとめる（新しい月が先）。合計は kinds（既定：請求書は差引額＋領収書）だけを数える。種類で絞っているときはその種類
  function groupByMonth(docs, opt, kinds = SALES_KINDS) {
    const m = new Map();
    (docs || []).slice().sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no)).forEach(d => {
      const k = String(d.date || "").slice(0, 7) || "日付なし";
      if (!m.has(k)) m.set(k, { month: k, docs: [], total: 0 });
      const g = m.get(k); g.docs.push(d);
      if (!kinds || kinds.includes(d.kind)) g.total += shownAmount(d, calc(d.lines, docCalcOpt(d, opt)));
    });
    return [...m.values()];
  }
  const monthTotalLabel = kindFilter => kindFilter ? `${kindFilter} 合計` : "請求・領収 合計";

  // 取引先：data.clients（名前・敬称・郵便番号・住所・部署・担当者）。入力中の文字で絞り込む（空なら直近 6、文字があれば一致 8）
  function clientSuggest(clients, q, recentLimit = 6, matchLimit = 8) {
    const list = (clients || []).filter(c => c && c.name).slice().sort((a, b) => String(b.last || "").localeCompare(String(a.last || "")));
    const s = String(q || "").trim();
    if (!s) return list.slice(0, recentLimit);
    return list.filter(c => c.name !== s && [c.name, c.person, c.dept].some(x => String(x || "").includes(s))).slice(0, matchLimit);
  }
  // 書類の取引先欄から取引先の記録を作る（既存の記録に上書き）
  function clientFromDoc(doc, now = new Date()) {
    return { name: String(doc.to || "").trim(), honor: doc.honor || "御中", zip: doc.toZip || "", addr: doc.toAddr || "", dept: doc.toDept || "", person: doc.toPerson || "", last: typeof now === "string" ? now : now.toISOString() };
  }
  // 取引先の記録を書類に写す
  function applyClient(doc, c) {
    return Object.assign(doc, { to: c.name, honor: c.honor || "御中", toZip: c.zip || "", toAddr: c.addr || "", toDept: c.dept || "", toPerson: c.person || "" });
  }
  // 取引先・品目の履歴（新しい順、重複なし）
  function recentClients(docs, limit = 6) {
    const seen = new Map();
    (docs || []).slice().sort((a, b) => (b.updated || "").localeCompare(a.updated || "")).forEach(d => { if (d.to && !seen.has(d.to)) seen.set(d.to, { name: d.to, honor: d.honor || "御中" }); });
    return [...seen.values()].slice(0, limit);
  }
  function recentItems(docs, limit = 8) {
    const seen = new Map();
    (docs || []).slice().sort((a, b) => (b.updated || "").localeCompare(a.updated || "")).forEach(d => (d.lines || []).forEach(l => {
      const k = String(l.item || "").trim(); if (k && !seen.has(k) && !l.discount && lineAmount(l) >= 0) seen.set(k, { item: k, unit: l.unit || "", price: Number(l.price) || 0, rate: l.rate });
    }));
    return [...seen.values()].slice(0, limit);
  }

  // レビューのお願いの条件：PDF を作った直後、または 3 回目以降の起動で書類 3 枚以上。1 回だけ
  const shouldAskReview = ({ asked, launches, docs, exported }) => !asked && docs >= 3 && (exported || launches >= 3);

  // バックアップの注意：書類が 5 枚を超え、バックアップが無い／30 日より前
  function backupWarning(docsCount, lastBackup, now = new Date()) {
    if (docsCount < 5) return "";
    if (!lastBackup) return "書類が増えてきました。設定の「バックアップを書き出す」でファイルに保存しておくと、機種変更や削除でも消えません。";
    const days = Math.floor((now - new Date(lastBackup)) / 864e5);
    return days > 30 ? `最後のバックアップから ${days} 日たっています。設定から書き出しておくと安心です。` : "";
  }

  // ---- 祝日・営業日（内閣府「国民の祝日」CSV https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv、確認日 2026-11-23。2027 年まで）
  // 表に無い年は計算で補う：固定日の祝日、ハッピーマンデー、春分・秋分の近似式、振替休日（日曜の祝日の翌平日）、国民の休日（祝日に挟まれた平日）
  const HOLIDAYS = new Set([
    "2026-01-01", "2026-01-12", "2026-02-11", "2026-02-23", "2026-03-20", "2026-04-29", "2026-05-03", "2026-05-04", "2026-05-05", "2026-05-06", "2026-07-20", "2026-08-11", "2026-09-21", "2026-09-22", "2026-09-23", "2026-10-12", "2026-11-03", "2026-11-23",
    "2027-01-01", "2027-01-11", "2027-02-11", "2027-02-23", "2027-03-21", "2027-03-22", "2027-04-29", "2027-05-03", "2027-05-04", "2027-05-05", "2027-07-19", "2027-08-11", "2027-09-20", "2027-09-23", "2027-10-11", "2027-11-03", "2027-11-23",
  ]);
  const HOLIDAY_TABLE_UNTIL = 2027;
  const nthMonday = (y, m, n) => { const first = new Date(y, m - 1, 1).getDay(); const d = 1 + ((8 - first) % 7) + (n - 1) * 7; return toDate(y, m, d); };
  const equinox = (y, spring) => Math.floor((spring ? 20.8431 : 23.2488) + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
  function computedHolidays(y) {
    const base = [toDate(y, 1, 1), nthMonday(y, 1, 2), toDate(y, 2, 11), toDate(y, 2, 23), toDate(y, 3, equinox(y, true)), toDate(y, 4, 29), toDate(y, 5, 3), toDate(y, 5, 4), toDate(y, 5, 5),
      nthMonday(y, 7, 3), toDate(y, 8, 11), nthMonday(y, 9, 3), toDate(y, 9, equinox(y, false)), nthMonday(y, 10, 2), toDate(y, 11, 3), toDate(y, 11, 23)];
    const set = new Set(base);
    // 振替休日：日曜の祝日のあと、最初の祝日でない日
    base.forEach(s => { let d = parse(s); if (d.getDay() !== 0) return; do { d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1); } while (set.has(toDate(d.getFullYear(), d.getMonth() + 1, d.getDate()))); set.add(toDate(d.getFullYear(), d.getMonth() + 1, d.getDate())); });
    // 国民の休日：前日と翌日が祝日の平日（敬老の日と秋分の日の間）
    base.forEach(s => { const d = parse(s); const n2 = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 2); const n1 = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      if (set.has(toDate(n2.getFullYear(), n2.getMonth() + 1, n2.getDate())) && n1.getDay() !== 0 && !set.has(toDate(n1.getFullYear(), n1.getMonth() + 1, n1.getDate()))) set.add(toDate(n1.getFullYear(), n1.getMonth() + 1, n1.getDate())); });
    return set;
  }
  const computedCache = new Map();
  function isHoliday(s) {
    if (!s) return false;
    const y = +s.slice(0, 4);
    if (y <= HOLIDAY_TABLE_UNTIL && y >= 2026) return HOLIDAYS.has(s);
    if (!computedCache.has(y)) computedCache.set(y, computedHolidays(y));
    return computedCache.get(y).has(s);
  }
  const isWeekend = s => { const w = parse(s).getDay(); return w === 0 || w === 6; };
  const isBusinessDay = s => !!s && !isWeekend(s) && !isHoliday(s);
  const shiftDays = (s, n) => { const d = parse(s); const e = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return toDate(e.getFullYear(), e.getMonth() + 1, e.getDate()); };
  function prevBusinessDay(s, inclusive = false) { let d = inclusive ? s : shiftDays(s, -1); let guard = 0; while (!isBusinessDay(d) && guard++ < 14) d = shiftDays(d, -1); return d; }
  // 期日が土日祝なら、その前の営業日（設定「期限が土日祝なら前の平日に」）
  const businessDue = (due, settings) => (!due || (settings && settings.dueBusinessDay === false)) ? due : prevBusinessDay(due, true);
  // 通知する日。opt.offset：0＝当日（既定）／1＝前日／3＝3 日前。opt.business（既定 true）：期日が土日祝なら前の営業日を期日とみなし、通知日が土日祝ならさらに前の営業日
  // 例（前日・前倒しあり）：期日 月曜 → 金曜。期日 土曜 → 実質の期日は金曜、通知は木曜。（当日・前倒しあり）：期日 土曜 → 金曜
  const REMIND_OFFSETS = [[0, "当日"], [1, "前日"], [3, "3 日前"]];
  const REMIND_HOURS = [8, 9, 12, 18];
  function reminderDate(due, opt = {}) {
    if (!due) return "";
    const business = opt.business !== false, offset = Number(opt.offset) || 0;
    const effective = business ? prevBusinessDay(due, true) : due;
    const day = shiftDays(effective, -offset);
    return business ? prevBusinessDay(day, true) : day;
  }
  // 通知の一覧：未入金の請求書で、通知日が today 以降のもの。id は書類 id から作る数（ネイティブの通知 id は整数）
  const numericId = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return (h % 2000000000) + 1; };
  function reminders(docs, today = todayStr(), opt = {}) {
    const hour = REMIND_HOURS.includes(Number(opt.hour)) ? Number(opt.hour) : 9;
    const business = opt.business !== false;
    return (docs || []).filter(d => d.kind === "請求書" && !d.paid && d.due).map(d => ({ docId: d.id, id: numericId(d.id), at: reminderDate(d.due, opt), due: d.due,
      title: `${d.to || "取引先"} の請求 ${d.no || ""}`.trim(), body: `お支払期限 ${fmtDate(d.due)}${business && !isBusinessDay(d.due) ? "（土日祝のため前の営業日までに）" : ""}。未入金です。`, hour }))
      .filter(r => r.at >= today).sort((a, b) => a.at.localeCompare(b.at));
  }
  // カレンダー用 ICS（終日の予定。端末のカレンダーが読み込む。期日の前日 9 時に予備の通知）
  function icsEvent(doc, me = {}, now = new Date()) {
    if (!doc || !doc.due) return "";
    const d = doc.due.replace(/-/g, ""), next = shiftDays(doc.due, 1).replace(/-/g, "");
    const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const esc = s => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
    const label = DUE_LABEL[doc.kind] || "期限";
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//256//Seikyusho//JA", "BEGIN:VEVENT", `UID:${doc.id || d}@seikyusho.256company.com`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`, `SUMMARY:${esc(`${doc.kind} ${doc.no || ""} ${doc.to || ""} ${label}`)}`,
      `DESCRIPTION:${esc(`${doc.subject || ""}${me.name ? `（${me.name}）` : ""}`)}`, "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(label)}`, "TRIGGER:-P1D", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n") + "\r\n";
  }

  // 取引先ごとの一覧：取引先名でまとめ、未入金の合計（請求書の差引）と件数。新しい書類がある取引先が先
  function groupByClient(docs, opt) {
    const m = new Map();
    (docs || []).slice().sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no)).forEach(d => {
      const k = String(d.to || "").trim() || "（取引先なし）";
      if (!m.has(k)) m.set(k, { name: k, docs: [], unpaid: 0, unpaidCount: 0, total: 0 });
      const g = m.get(k); g.docs.push(d);
      const amt = shownAmount(d, calc(d.lines, docCalcOpt(d, opt)));
      if (SALES_KINDS.includes(d.kind)) g.total += amt;
      if (d.kind === "請求書" && !d.paid) { g.unpaid += amt; g.unpaidCount++; }
    });
    return [...m.values()];
  }

  // 発行者（自分）の情報が未設定か（初回の導線）
  const meMissing = me => !me || !String(me.name || "").trim();

  // 書類の中身の確認（PDF にする前）
  function validate(doc, me) {
    const bad = [];
    if (!doc.to || !String(doc.to).trim()) bad.push("取引先名を入れてください");
    if (!(doc.lines || []).some(l => String(l.item || "").trim())) bad.push("品目を 1 行以上入れてください");
    if (me && me.reg && !isRegNo(me.reg)) bad.push("インボイス登録番号は T＋13 桁です（設定で直してください）");
    return bad;
  }

  const api = { KINDS, PREFIX, FREE_DOCS, TRASH_DAYS, SALES_KINDS, DEFAULT_REDUCED, DUE_LABEL, hasDue, isSubtotal, subtotals, moveLine, duplicateLine, purgeTrash, trashDaysLeft, matchDoc, salesCsv, COLORS, WH_LIMIT, roundBy, hasPrice, lineAmount, calc, docCalcOpt, shownAmount, nextNo, defaultDue, isOverdue, setPaid, isRegNo, normalizeRegNo, convert, canCreate, freeLeft, reviewUnlocked, applyReviewCode, isPro, backup, restore, mergeDocs, sealLines, sealColumns, sealParts, sealSquareText, SEAL_FONTS, SEAL_PRESETS, SEAL_WEIGHTS, SEAL_INKS, SEAL_FRAMES, SEAL_COLORS, SEAL_DIRS, SEAL_WORNS, sealRows, sealNormalize, sealManual, sealPreset, sealEffective, sealSuggest, sealUnits, sealCenterDefault, isReduced, groupByMonth, monthTotalLabel, clientSuggest, clientFromDoc, applyClient, recentClients, recentItems, shouldAskReview, backupWarning, meMissing, validate, fmtDate, yen, todayStr, HOLIDAY_TABLE_UNTIL, isHoliday, isBusinessDay, prevBusinessDay, businessDue, reminderDate, reminders, icsEvent, groupByClient, shiftDays, REMIND_OFFSETS, REMIND_HOURS };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SeikyushoCore = api;
})(typeof window !== "undefined" ? window : globalThis);
