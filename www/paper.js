/* 書類（A4）の HTML。アプリのプレビューと PDF の両方で同じものを使う。Node からも require できる */
(function (root) {
  const C = typeof module !== "undefined" && module.exports ? require("./core.js") : root.SeikyushoCore;
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const br = s => esc(s).replace(/\n/g, "<br>");
  const COLOR = Object.fromEntries(C.COLORS.map(([k, , hex]) => [k, hex]));

  const TITLE = { "見積書": "見 積 書", "納品書": "納 品 書", "請求書": "請 求 書", "領収書": "領 収 書", "発注書": "発 注 書", "注文書": "注 文 書" };
  const GO = { "見積書": "御 見 積 書", "納品書": "御 納 品 書", "請求書": "御 請 求 書" };   // 設定「御」を付けるとき
  // 文言の既定。設定「書類の文言」で変えられる（opt.text）。挨拶文は種類ごと、feeNote は請求書の振込手数料の一文（空にすれば出ない）
  const DEFAULT_TEXT = {
    greet: { "見積書": "下記のとおりお見積り申し上げます。", "納品書": "下記のとおり納品いたしました。", "請求書": "下記のとおりご請求申し上げます。", "領収書": "下記の金額を正に領収いたしました。", "発注書": "下記のとおり発注いたします。", "注文書": "下記のとおり注文いたします。" },
    feeNote: "恐れ入りますが、振込手数料はご負担をお願いいたします。",
    memoDefault: "",
  };
  const LABEL = { "見積書": "お見積金額", "納品書": "合計金額", "請求書": "ご請求金額", "領収書": "領収金額", "発注書": "発注金額", "注文書": "注文金額" };
  // 設定の文言と既定を合わせる（空文字は「消す」の意味なので残す。undefined だけ既定にする）
  function mergeText(t) {
    const g = Object.assign({}, DEFAULT_TEXT.greet, (t && t.greet) || {});
    return { greet: g, feeNote: t && t.feeNote !== undefined ? t.feeNote : DEFAULT_TEXT.feeNote, memoDefault: (t && t.memoDefault) || "" };
  }

  // 書類のスタイル。mm で固定し、表の列幅も固定（PDF で幅がずれないため）
  const CSS = `
.sheet{box-sizing:border-box;width:210mm;min-height:297mm;padding:16mm 16mm 14mm;background:#fff;color:#222;font-family:-apple-system,"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic",sans-serif;font-size:10.5pt;line-height:1.55;position:relative;--c:#1f4e8c}
.sheet *{box-sizing:border-box}
.sheet h1{margin:0 0 7mm;text-align:center;font-size:22pt;letter-spacing:.35em;font-weight:700;color:var(--c)}
.sheet .top{display:flex;justify-content:space-between;gap:8mm}
.sheet .left{width:100mm}
.sheet .right{width:70mm;text-align:left;font-size:9.5pt;position:relative}
.sheet .to-addr{font-size:9pt;color:#333;margin-bottom:1mm;line-height:1.45}
.sheet .to{font-size:14pt;font-weight:700;border-bottom:1.5pt solid #333;padding-bottom:1mm;margin-bottom:1.5mm;word-break:break-all}
.sheet .to small{font-size:11pt;font-weight:400;margin-left:2mm}
.sheet .to-person{font-size:10.5pt;margin-bottom:3mm}
.sheet .meta div{margin:0 0 1mm}
.sheet .me{margin-top:3mm;padding-right:24mm}
.sheet .me b{font-size:11.5pt}
.sheet .logo{max-width:40mm;max-height:14mm;display:block;margin-bottom:2mm}
.sheet .seal{position:absolute;right:0;top:9mm;width:22mm;height:22mm}
.sheet .seal.large{width:30mm;height:30mm;top:6mm}
.sheet .seal img{width:100%;height:100%;object-fit:contain;mix-blend-mode:multiply}
.sheet .seal svg{width:100%;height:100%;display:block}
.sheet .col-date{width:17mm}
.sheet .amount{margin:6mm 0 4mm;font-size:11pt;font-weight:700;display:flex;align-items:flex-end;gap:4mm}
.sheet .amount b{font-size:20pt;border-bottom:1.5pt solid #333;min-width:70mm;padding:0 2mm 0.5mm;text-align:right;font-variant-numeric:tabular-nums}
.sheet .amount small{font-weight:400;font-size:9pt}
.sheet table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9.5pt}
.sheet thead th{background:var(--c);color:#fff;padding:1.8mm 1.5mm;font-weight:700;text-align:center;border:0.4pt solid var(--c);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet tbody td{border-bottom:0.4pt solid #9aa5b5;padding:1.8mm 1.5mm;vertical-align:top;word-break:break-all;overflow-wrap:anywhere}
.sheet tbody tr.blank td{height:7.2mm}
.sheet tbody tr.sub td{font-weight:700;background:#f2f4f7;border-bottom:0.6pt solid #9aa5b5}
.sheet tbody tr.neg td{color:#c0392b}
.sheet tbody tr.head td{font-weight:700}
.sheet .role{font-size:8.5pt;color:#555;margin-bottom:0.5mm}
.sheet td.n,.sheet th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.sheet td.c{text-align:center}
.sheet .col-no{width:9mm}.sheet .col-item{width:auto}.sheet .col-qty{width:14mm}.sheet .col-unit{width:14mm}.sheet .col-price{width:26mm}.sheet .col-amt{width:30mm}
.sheet .bottom{display:flex;gap:6mm;margin-top:4mm;align-items:flex-start}
.sheet .breakdown{flex:1;font-size:9pt;color:#333}
.sheet .breakdown div{margin-bottom:0.8mm}
.sheet .sums{width:84mm;border-collapse:collapse;table-layout:fixed}
.sheet .sums td{border:0.3pt solid #c9d1dc;padding:1.6mm 2mm;font-size:9.5pt}
.sheet .sums td:first-child{width:42mm;background:#f2f4f7}
.sheet .sums tr.grand td{font-weight:700;background:#fff;border-top:1pt solid var(--c)}
.sheet .foot{margin-top:5mm;font-size:9.5pt}
.sheet .foot .box{border:0.3pt solid #c9d1dc;border-left:3pt solid var(--c);padding:2mm 3mm;margin-top:2mm;background:#fafbfc}
.sheet .foot .memo{margin-top:3mm;white-space:pre-wrap}
.sheet .note{font-size:8.5pt;color:#555;margin-top:2mm}
.sheet .stamp-area{margin-top:3mm;font-size:8.5pt;color:#555}
.sheet.mono{--c:#222}
.sheet.mono thead th{background:#fff;color:#222;border:0.3pt solid #222;border-bottom:1pt solid #222}
.sheet.mono .sums td:first-child{background:#fff}
`;

  // 印影を SVG で描く（プレビューと PDF で同じ見た目）。
  // 文字は同梱フォントの輪郭（パス）で描く（SealFont）。フォントが無いときは端末の書体の <text> で描く。
  // 角印：印章店の定番どおり「株式会社／社名／之印」を右から列に置き、枡目を埋めるように文字を伸ばす（伸びは 1.6 倍まで）。
  // 丸印：外周の回し文字＋内円＋中央の役職、または横書きで法人格を小さく上に。白文：朱地に白抜き。落款：縦長の白文。朱色は少し透かして紙になじませる
  let sealSeq = 0;
  const SF = () => (typeof SealFont !== "undefined" ? SealFont : (typeof require === "function" ? require("./sealfont.js") : null));
  function sealSvg(seal, size = "22mm") {
    if (!seal || seal.type !== "text") return "";
    // 型（プリセット）を土台に、利用者の選択（書体・太さ・朱文/白文・枠・かすれ）を重ねる
    const preset = C.sealEffective(seal);
    const fontId = (C.SEAL_FONTS.find(f => f[0] === (seal.font || preset.font)) || C.SEAL_FONTS[0])[0];
    const font = C.SEAL_FONTS.find(f => f[0] === fontId)[2];
    const sf = SF(); const usePath = !!(sf && sf.has(fontId));
    const red = preset.color || (preset.light ? "#e0493a" : "#c8372b");
    const ink = preset.hakubun ? "#ffffff" : red;                  // 白文は朱地に白抜き
    const id = "s" + (++sealSeq) + Math.random().toString(36).slice(2, 6);
    const text = C.sealNormalize(seal.text);
    if (!text) return "";
    const E = esc;
    // 縁取り（太らせ）：型の太さ × 選んだ太さ。複雑な字（線が多い）ほど細くして潰れないようにする
    const heavyBase = preset.heavy === true ? 1.1 : (preset.heavy || 0);
    const strokeAttr = w => w > 0.05 ? ` stroke="${ink}" stroke-width="${w.toFixed(2)}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"` : "";
    const heavy = strokeAttr(usePath ? heavyBase : Math.min(heavyBase, 0.9));
    // 縦書きの決まり（端末の書体で描くときの代替）：長音「ー」やダッシュ・括弧は 90 度回して縦線に、小さい仮名は右上に寄せる。パスで描くときはフォントの縦書き字形（vert）を使う
    const ROT = /^[ー〜～―‐－…‥（）()「」『』【】［］\[\]〈〉《》＜＞<>]$/;
    const SMALL = /^[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]$/;
    // 1 文字を枡目（cx,cy、幅 w、高さ h）に収める：横は枡いっぱい、縦は枡に合わせて伸ばす
    const glyph = (ch, cx, cy, w, h, vert = false) => {
      const fs = Math.min(w, h);
      let sy = Math.min(1.6, h / fs), sx = Math.min(1.12, w / fs), rot = "", dx = 0, dy = 0;
      if (usePath) {
        const g = sf.glyph(fontId, ch, vert);
        if (g && g.d) {
          // 代替書体（かな・英数）は縁取りを半分に。線が多い字（n が大きい）は細く：500 本を基準に反比例（下限 0.35 倍）
          const cplx = g.n ? Math.max(0.35, Math.min(1, Math.pow(500 / g.n, 0.8))) : 1;
          const hv = strokeAttr(heavyBase * cplx * (g.fb ? 0.5 : 1));
          const latin = /^[\x20-\x7e\uff01-\uff5e]$/.test(ch);
          if (latin && vert && g.x2 > g.x1) {
            // 縦に積む英字：字形を縦横同じ倍率で枡目いっぱいに（細い枡でも読める大きさに）
            const bw = g.x2 - g.x1, bh = g.y2 - g.y1, k = Math.min(w / bw, h / bh);
            const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
            return `<path d="${g.d}" transform="translate(${(cx - mx * k).toFixed(2)} ${(cy - my * k).toFixed(2)}) scale(${k.toFixed(3)})" fill="${ink}"${hv}/>`;
          }
          if (preset.inkFit && !latin && g.x2 > g.x1) {
            // 篆書：印章店の割り付けどおり、1 文字の墨の範囲を枡目いっぱいに広げる（細長い字は 1.8 倍まで）
            const bw = g.x2 - g.x1, bh = g.y2 - g.y1, k = Math.max(bw, bh);
            const kx = Math.min(w / bw, (w / k) * 1.8), ky = Math.min(h / bh, (h / k) * 1.8);
            const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
            return `<path d="${g.d}" transform="translate(${(cx - mx * kx).toFixed(2)} ${(cy - my * ky).toFixed(2)}) scale(${kx.toFixed(3)} ${ky.toFixed(3)})" fill="${ink}"${hv}/>`;
          }
          return `<path d="${g.d}" transform="translate(${cx.toFixed(2)} ${cy.toFixed(2)}) scale(${(fs * sx).toFixed(3)} ${(fs * sy).toFixed(3)})" fill="${ink}"${hv}/>`;
        }
        if (g && g.empty) return "";
      }
      if (vert && ROT.test(ch)) { rot = " rotate(90)"; [sx, sy] = [Math.min(1.12, h / fs), Math.min(1.6, w / fs)]; }
      else if (vert && SMALL.test(ch)) { dx = w * 0.07; dy = -h * 0.06; }
      return `<text transform="translate(${(cx + dx).toFixed(1)} ${(cy + dy).toFixed(1)})${rot} scale(${sx.toFixed(3)} ${sy.toFixed(3)})" font-size="${(fs * 0.98).toFixed(1)}" font-weight="700" text-anchor="middle" dominant-baseline="central" style="font-family:${E(font)}" fill="${ink}"${heavy}>${E(ch)}</text>`;
    };
    // 縦書きの列を枡目に割り付ける（角印・落款）。x0..x1 が印面の内側、y は 50 を中心
    const columns = (cols, x0, x1, inner, fillK) => {
      const units = cols.map(c => C.sealUnits(c));
      const weight = us => us.reduce((a, u) => a + u.w, 0);
      const rows = Math.max(...units.map(weight));
      const cw = (x1 - x0) / cols.length;
      let out = "";
      units.forEach((us, k) => {
        const cx = x1 - cw * (k + 0.5);                          // 右の列から
        const n = weight(us), ch = inner / n;
        const stretch = Math.min(ch, (inner / rows) * 1.6);      // 短い列は伸ばすが、伸びすぎない
        let y = 50 - (stretch * n) / 2;
        us.forEach(u => {
          if (u.t === " ") { y += stretch * u.w; return; }
          if (u.t.length === 1) { out += glyph(u.t, cx, y + stretch * 0.5, cw * fillK, stretch * (fillK + 0.03), true); y += stretch; return; }
          // 英字の語：1 字ずつ正立で縦に積む（印章店の英字角印の定番。横倒しにはしない）
          const runH = stretch * u.w, lh = runH / u.t.length, lw = cw * 0.9;
          [...u.t].forEach((c2, i) => { out += glyph(c2, cx, y + lh * (i + 0.5), lw, lh * 0.9, true); });
          y += runH;
        });
      });
      return out;
    };
    // 横書きの行を枡目に割り付ける（角印・落款の横書き）。x0..x1 × y0..y1 の内側、上の行から左→右
    const rowsLayout = (rows, x0, x1, y0, y1, fillK) => {
      const units = rows.map(r => C.sealUnits(r));
      const weight = us => us.reduce((a, u) => a + u.w, 0);
      const colsMax = Math.max(...units.map(weight));
      const rh = (y1 - y0) / rows.length;
      let out = "";
      units.forEach((us, k) => {
        const cy = y0 + rh * (k + 0.5);
        const n = weight(us), cwAll = (x1 - x0) / n;
        const stretch = Math.min(cwAll, ((x1 - x0) / colsMax) * 1.25);    // 短い行は広げるが、広げすぎない
        let x = 50 - (stretch * n) / 2;
        us.forEach(u => {
          if (u.t === " ") { x += stretch * u.w; return; }
          if (u.t.length === 1) { out += glyph(u.t, x + stretch * 0.5, cy, stretch * (fillK + 0.03), rh * fillK, false); x += stretch; return; }
          const runW = stretch * u.w, lw = runW / u.t.length;
          [...u.t].forEach((c2, i) => { out += glyph(c2, x + lw * (i + 0.5), cy, lw * 0.96, rh * fillK * 0.9); });
          x += runW;
        });
      });
      return out;
    };
    let body = "";
    if (preset.shape === "square") {
      const cols = C.sealColumns(text, seal.noin !== false);
      const pad = preset.hakubun ? 9 : 10;                        // 枠と文字の間
      if (preset.hakubun) body += `<rect x="4" y="4" width="92" height="92" rx="2" fill="${red}"/>`;
      else if (!preset.noFrame) body += `<rect x="5" y="5" width="90" height="90" rx="1.5" fill="none" stroke="${red}" stroke-width="${preset.stroke}"/>`;
      if (preset.double) body += `<rect x="9.5" y="9.5" width="81" height="81" rx="1" fill="none" stroke="${ink}" stroke-width="1"/>`;
      const d = preset.double ? 3 : 0, p0 = preset.noFrame ? 6 : pad;
      if (preset.dir === "h") body += rowsLayout(C.sealRows(text, seal.noin !== false), p0 + d, 100 - p0 - d, p0 + d, 100 - p0 - d, preset.fill || 0.92);
      else body += columns(cols, p0 + d, 100 - p0 - d, 100 - p0 * 2 - d * 2, preset.fill || 0.92);
    } else if (preset.shape === "tall") {
      // 落款：縦長（幅 62）。社名を 1〜2 列に。白文が定番
      // 社名が長いときは法人格を外し、社名だけを 2〜3 列に（落款は名前だけを刻むのが普通）
      const parts = C.sealParts(text), bodyTxt = parts.body || text;
      let cols = C.sealColumns(text, false);
      if (cols.length > 2 || cols.some(c => c.length > 5)) cols = C.sealColumns(bodyTxt, false);
      const x0 = 50 - 31, x1 = 50 + 31;
      if (preset.hakubun) body += `<rect x="${x0}" y="3" width="62" height="94" rx="2.5" fill="${red}"/>`;
      else if (!preset.noFrame) body += `<rect x="${x0 + 1.5}" y="4.5" width="59" height="91" rx="2" fill="none" stroke="${red}" stroke-width="${preset.stroke || 2.6}"/>`;
      if (preset.double) body += `<rect x="${x0 + 5}" y="8" width="52" height="84" rx="1.5" fill="none" stroke="${ink}" stroke-width="1"/>`;
      const d = preset.double ? 2.5 : 0;
      if (preset.dir === "h") body += rowsLayout(C.sealRows(text, false).slice(0, 5), x0 + 5 + d, x1 - 5 - d, 8 + d, 92 - d, 0.9);
      else body += columns(cols, x0 + 6 + d, x1 - 6 - d, 94 - 14 - d * 2, 0.9);
    } else if (preset.mawashi) {
      // 外周に社名（上から時計回り）、内円、中央に役職（縦書き 1〜2 列）
      const center = String(seal.center || C.sealCenterDefault(seal.text)).slice(0, 8);
      const ring = text.replace(/ /g, ""), n = ring.length;                                   // 回し文字は区切りなしでつなげる
      if (preset.hakubun) body += `<circle cx="50" cy="50" r="47" fill="${red}"/>`;
      else body += `<circle cx="50" cy="50" r="46" fill="none" stroke="${red}" stroke-width="${preset.stroke}"/>`;
      body += `<circle cx="50" cy="50" r="27.5" fill="none" stroke="${ink}" stroke-width="1.3"/>`;
      // 回し文字：1 文字ずつ円周に置く（パスでも同じ）。上端（12 時）を中心に時計回り
      // 印章店の丸印どおり、社名は円周いっぱいに均等に回す（短い社名ほど 1 文字が大きい）。1 文字目が 12 時
      const rr = 36.8, step = (2 * Math.PI) / Math.max(n, 1), fs = Math.min(15, (2 * Math.PI * rr) / Math.max(n, 1) * 0.8);
      const start = 0;
      [...ring].forEach((c2, i) => {
        const a2 = start + step * i;                               // 12 時を 0、時計回り
        const cx = 50 + rr * Math.sin(a2), cy = 50 - rr * Math.cos(a2);
        const deg = (a2 * 180) / Math.PI;
        body += `<g transform="rotate(${deg.toFixed(2)} ${cx.toFixed(2)} ${cy.toFixed(2)})">${glyph(c2, cx, cy, fs, fs)}</g>`;
      });
      const two = center.length > 3, cc = two ? Math.ceil(center.length / 2) : center.length;
      const c1 = center.slice(0, cc), c2 = center.slice(cc);
      const ch = Math.min(15, 46 / Math.max(cc, 2));
      const cols2 = c2 ? [c1, c2] : [c1];
      cols2.forEach((col, k) => {
        const cx = cols2.length === 2 ? (k === 0 ? 50 + ch * 0.6 : 50 - ch * 0.6) : 50;
        const top = 50 - (ch * col.length) / 2;
        [...col].forEach((c3, i) => { body += glyph(c3, cx, top + ch * (i + 0.5), ch * 1.0, ch * 0.98, true); });
      });
    } else {
      // 横書き（丸印）：法人格の行は小さく、社名の行は大きく。行の幅は円に収める
      const lines = C.sealLines(text);
      const corp = /^(株式会社|有限会社|合同会社|合資会社|合名会社|一般社団法人|一般財団法人|公益社団法人|公益財団法人|特定非営利活動法人|NPO法人|医療法人|社会福祉法人|学校法人|宗教法人)$/;
      const r = 46 - (preset.stroke || 0) / 2 - 4;
      const big = Math.max(...lines.filter(l => !corp.test(l)).map(l => l.length), 1);
      let fsBig = Math.min(30, 76 / big, 70 / lines.length);
      const fsSmall = Math.min(fsBig * 0.6, 11.5);
      const hs = lines.map(l => corp.test(l) ? fsSmall * 1.3 : fsBig * 1.1);
      const total = hs.reduce((x, y) => x + y, 0);
      if (preset.hakubun) body += `<circle cx="50" cy="50" r="47" fill="${red}"/>`;
      else if (!preset.noFrame) body += `<circle cx="50" cy="50" r="46" fill="none" stroke="${red}" stroke-width="${preset.stroke}"/>`;
      if (preset.double) body += `<circle cx="50" cy="50" r="41.5" fill="none" stroke="${ink}" stroke-width="1"/>`;
      let y = 50 - total / 2;
      lines.forEach((l, k) => {
        const fs = corp.test(l) ? fsSmall : fsBig, cy = y + hs[k] / 2; y += hs[k];
        const half = Math.sqrt(Math.max(0, r * r - (cy - 50) * (cy - 50)));        // その高さで円に入る幅
        const w = Math.min(fs * l.length * 1.02, half * 2 - 2), cw = w / l.length;
        [...l].forEach((c2, i) => { body += glyph(c2, 50 - w / 2 + cw * (i + 0.5), cy, cw * 0.98, fs); });
      });
    }
    // 朱肉の表情：輪郭を少し乱し（にじみ）、細かく欠けさせる（かすれ）
    // 朱肉の表情：かすれ（軽い揺れ＋細かな欠け）／手彫り風（印章店の「吉相◎手彫り」のように線が大きくうねり、欠けも粗い）
    const hand = preset.worn === "hand";
    const worn = preset.worn ? `<filter id="${id}w" x="-6%" y="-6%" width="112%" height="112%"><feTurbulence type="fractalNoise" baseFrequency="${hand ? 0.35 : 0.9}" numOctaves="2" seed="11" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="${hand ? 3.4 : 1.6}" xChannelSelector="R" yChannelSelector="G" result="d"/><feTurbulence type="fractalNoise" baseFrequency="${hand ? 0.3 : 0.5}" numOctaves="3" seed="7" result="n2"/><feColorMatrix in="n2" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${hand ? -3 : -2.6} ${hand ? 2.9 : 2.4}" result="m"/><feComposite in="d" in2="m" operator="in"/></filter>` : "";
    // 古印体の味：大和古印のように線の角を丸め（太らせて削る）、虫食いの小さな欠けを控えめに入れる。書体が古印体のときだけ（2026-11-28 ユーザー「虫食いが強すぎる」→ 欠けを 1/3 程度に、揺れを 0.7 に）
    const koin = usePath && fontId === "koin" ? `<filter id="${id}k" x="-6%" y="-6%" width="112%" height="112%"><feMorphology in="SourceGraphic" operator="dilate" radius="0.75" result="a"/><feMorphology in="a" operator="erode" radius="0.6" result="b"/><feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="5" result="kn"/><feColorMatrix in="kn" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -6 5.6" result="km"/><feComposite in="b" in2="km" operator="in" result="c"/><feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="2" seed="3" result="kn2"/><feDisplacementMap in="c" in2="kn2" scale="0.7" xChannelSelector="R" yChannelSelector="G"/></filter>` : "";
    const inner = koin ? `<g filter="url(#${id}k)">${body}</g>` : body;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" class="seal-svg" aria-label="印影"><defs>${worn}${koin}</defs>${worn ? `<g filter="url(#${id}w)" opacity=".92">${inner}</g>` : `<g opacity=".92">${inner}</g>`}</svg>`;
  }
  // 印影の大きさ：標準 22mm／大 30mm（seal.size === "large"）
  function sealHtml(seal) {
    if (!seal || seal.type === "none") return "";
    const cls = seal.size === "large" ? "seal large" : "seal";
    if (seal.type === "image" && seal.data) return `<div class="${cls}"><img src="${esc(seal.data)}" alt=""></div>`;
    if (seal.type === "text") { const svg = sealSvg(seal, "100%"); return svg ? `<div class="${cls}">${svg}</div>` : ""; }
    return "";
  }
  // 明細の日付列：1 行でも日付が入っていれば列を出す（工事・日報型の請求）
  const hasDates = lines => (lines || []).some(l => l && !C.isSubtotal(l) && l.date);
  const shortDate = s => s ? `${+s.slice(5, 7)}/${+s.slice(8, 10)}` : "";

  // 金額の表記（負は「−」）
  const money = v => (v < 0 ? "−" : "") + C.yen(Math.abs(v));

  /**
   * 書類の中身（<div class="sheet">…</div>）。
   * doc: 書類（inclusive＝単価が税込、toZip/toAddr/toDept/toPerson＝取引先の住所・部署・担当者）
   * me: 自分の情報（person＝担当者、fax）
   * opt: { color, rounding, seal, logo, go, reduced（※を付ける税率）, text（文言） }
   */
  function paperHtml(doc, me = {}, opt = {}) {
    const taxable = me.taxable !== false;
    const inclusive = taxable && !!doc.inclusive;
    const c = C.calc(doc.lines, { taxable, rounding: opt.rounding || "floor", withholding: !!doc.wh, inclusive });
    const color = COLOR[opt.color] || COLOR.navy;
    const kind = doc.kind || "請求書";
    const shown = C.shownAmount(doc, c);
    const text = mergeText(opt.text);
    const reduced = opt.reduced;
    const anyReduced = taxable && c.byRate.some(g => C.isReduced(g.rate, reduced));
    const minRows = 8;
    // 行：品目は番号つき、小計行は太字で直前の小計からの合計、値引き（負の金額）は赤。単価が空の行は見出し行（数量・単価・金額を空欄）
    const subs = new Map(C.subtotals(doc.lines).map(s => [s.index, s.amount]));
    const dated = hasDates(doc.lines);
    const dcol = dated ? "<td></td>" : "";
    let n = 0, printed = 0;
    const rows = (doc.lines || []).map((l, i) => {
      if (C.isSubtotal(l)) { printed++; return `<tr class="sub"><td></td>${dcol}<td>${esc(l.item || "小計")}</td><td></td><td></td><td></td><td class="n">${money(subs.get(i) || 0)}</td></tr>`; }
      if (!l || !String(l.item || "").trim()) return "";
      const amt = C.lineAmount(l); n++; printed++;
      const priced = C.hasPrice(l);
      const mark = taxable && C.isReduced(l.rate, reduced) && l.rate !== null && l.rate !== undefined && l.rate !== "" ? "※" : "";
      const cls = amt < 0 ? ' class="neg"' : !priced && (l.qty === "" || l.qty === undefined) ? ' class="head"' : "";
      return `<tr${cls}><td class="c">${mark}${n}</td>${dated ? `<td class="c">${esc(shortDate(l.date))}</td>` : ""}<td>${esc(l.item)}</td>` +
        `<td class="n">${l.qty !== "" && l.qty !== undefined && l.qty !== null ? esc(Number(l.qty).toLocaleString("ja-JP")) : ""}</td><td class="c">${esc(l.unit || "")}</td>` +
        `<td class="n">${priced ? money(l.discount ? -Math.abs(Number(l.price) || 0) : Number(l.price) || 0) : ""}</td><td class="n">${priced ? money(amt) : ""}</td></tr>`;
    }).join("") + Array.from({ length: Math.max(0, minRows - printed) }, () => `<tr class="blank"><td></td>${dcol}<td></td><td></td><td></td><td></td><td></td></tr>`).join("");
    const sums = [["小計（税抜）", c.base]];
    if (taxable) c.byRate.forEach(g => sums.push([`消費税（${g.rate}%）`, g.tax]));
    sums.push(["合計", c.total, !doc.wh]);
    if (doc.wh) { sums.push(["源泉徴収税額", -c.wh]); sums.push(["差引お支払額", c.net, true]); }
    const breakdown = taxable
      ? c.byRate.map(g => inclusive
        ? `<div>${g.rate}%対象（税込） ${money(g.gross)}円　内消費税 ${money(g.tax)}円</div>`
        : `<div>${g.rate}%対象 ${money(g.base)}円　消費税 ${money(g.tax)}円</div>`).join("")
        + (c.exempt ? `<div>対象外 ${money(c.exempt)}円</div>` : "")
        + (anyReduced ? `<div>（※は軽減税率対象）</div>` : "")
      : `<div>※当方は免税事業者のため、消費税額は記載していません。</div>`;
    let foot = "";
    if (kind === "請求書") foot = `<div class="box">${me.bank ? `<div>お振込先：${br(me.bank)}</div>` : ""}${doc.due ? `<div>お支払期限：${C.fmtDate(doc.due)}</div>` : ""}${text.feeNote ? `<div class="note">${esc(text.feeNote)}</div>` : ""}</div>`;
    else if (kind === "見積書") foot = doc.due ? `<div>有効期限：${C.fmtDate(doc.due)}</div>` : "";
    else if (kind === "発注書" || kind === "注文書") foot = doc.due ? `<div>納期：${C.fmtDate(doc.due)}</div>` : "";
    else if (kind === "領収書") foot = `<div>但し、${esc(doc.subject || "お品代")}として</div>` + (shown >= 50000 ? `<div class="stamp-area">収入印紙（紙で渡す場合）：</div>` : "");
    const regLine = taxable && me.reg ? `<div>登録番号 ${esc(C.normalizeRegNo(me.reg))}</div>` : "";
    const toAddr = (doc.toZip || doc.toAddr) ? `<div class="to-addr">${doc.toZip ? `〒${esc(doc.toZip)}　` : ""}${br(doc.toAddr || "")}</div>` : "";
    const toPerson = (doc.toDept || doc.toPerson) ? `<div class="to-person">${esc(doc.toDept || "")}${doc.toDept && doc.toPerson ? "　" : ""}${doc.toPerson ? `${esc(doc.toPerson)} 様` : ""}</div>` : "";
    const telLine = me.tel || me.fax ? `<div>${me.tel ? `TEL ${esc(me.tel)}` : ""}${me.tel && me.fax ? "　" : ""}${me.fax ? `FAX ${esc(me.fax)}` : ""}</div>` : "";
    return `<div class="sheet ${opt.color === "mono" ? "mono" : ""}" style="--c:${color}">
<h1>${doc.title ? esc(String(doc.title).trim().split("").join(" ")) : (opt.go && GO[kind]) || TITLE[kind] || esc(kind)}</h1>
<div class="top">
  <div class="left">
    ${kind === "発注書" || kind === "注文書" ? '<div class="role">受注者</div>' : ""}${toAddr}<div class="to">${esc(doc.to || "（取引先名）")}<small>${esc(doc.honor || "御中")}</small></div>${toPerson}
    ${doc.subject && kind !== "領収書" ? `<div>件名：${esc(doc.subject)}</div>` : ""}
    ${text.greet[kind] ? `<div>${esc(text.greet[kind])}</div>` : ""}
  </div>
  <div class="right">
    <div class="meta">${doc.no ? `<div>No. ${esc(doc.no)}</div>` : ""}${doc.date ? `<div>発行日 ${C.fmtDate(doc.date)}</div>` : ""}</div>
    <div class="me">${kind === "発注書" || kind === "注文書" ? '<div class="role">発注者</div>' : ""}${opt.logo ? `<img class="logo" src="${esc(opt.logo)}" alt="">` : ""}<b>${esc(me.name || "")}</b>${me.person ? `<div>担当：${esc(me.person)}</div>` : ""}${me.addr ? `<div>${br(me.addr)}</div>` : ""}${telLine}${me.mail ? `<div>${esc(me.mail)}</div>` : ""}${regLine}</div>
    ${sealHtml(opt.seal)}
  </div>
</div>
<div class="amount">${LABEL[kind] || "金額"}<b>¥${money(shown)}-</b>${taxable ? "<small>（税込）</small>" : ""}</div>
<table>
<colgroup><col class="col-no">${dated ? '<col class="col-date">' : ""}<col class="col-item"><col class="col-qty"><col class="col-unit"><col class="col-price"><col class="col-amt"></colgroup>
<thead><tr><th>No.</th>${dated ? "<th>日付</th>" : ""}<th>品目</th><th>数量</th><th>単位</th><th>${inclusive ? "単価（税込）" : "単価"}</th><th>${inclusive ? "金額（税込）" : "金額"}</th></tr></thead>
<tbody>${rows}</tbody>
</table>
<div class="bottom">
  <div class="breakdown">${breakdown}</div>
  <table class="sums">${sums.map(([k, v, grand]) => `<tr${grand ? ' class="grand"' : ""}><td>${k}</td><td class="n">${v < 0 ? "−" : ""}¥${C.yen(Math.abs(v))}</td></tr>`).join("")}</table>
</div>
<div class="foot">${foot}${doc.memo ? `<div class="memo">備考：${br(doc.memo)}</div>` : ""}</div>
</div>`;
  }

  // PDF 用：1 つの HTML 文書に包む（iOS 側が WKWebView に読み込む）
  function pdfDocument(inner) {
    return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><style>@page{size:A4;margin:0}html,body{margin:0;padding:0;background:#fff}${CSS}
.sheet{min-height:0;page-break-after:always}.sheet:last-child{page-break-after:auto}thead{display:table-header-group}tr{page-break-inside:avoid}</style></head><body>${inner}</body></html>`;
  }

  const pdfFileName = doc => `${doc.kind || "書類"}_${String(doc.no || "").replace(/[\\/:*?"<>|\s]/g, "")}_${String(doc.to || "").replace(/[\\/:*?"<>|\s]/g, "").slice(0, 20)}.pdf`;

  const api = { CSS, DEFAULT_TEXT, mergeText, paperHtml, pdfDocument, pdfFileName, sealSvg };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SeikyushoPaper = api;
})(typeof window !== "undefined" ? window : globalThis);
