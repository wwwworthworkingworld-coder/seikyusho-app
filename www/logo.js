/* ロゴの自動生成（手続き型。端末内だけで完結、通信なし）。Node からも require できる。
   屋号から頭文字と文字組みを作り、型 × 色 × 書体の組み合わせを SVG で描く。アプリ側で PNG にして設定のロゴに入れる */
(function (root) {
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // 色：主色・補助色・文字色（アプリの色テンプレと同じ系統＋2 つ）
  // 色：日本のビジネスロゴで定番の 2 色（主色・補助色・文字色）。調査 2026-11-19（02_画面設計.md 11 章）
  const PALETTES = [
    ["navy-gold", "ネイビー×ゴールド", "#0B1D3A", "#D4AF37", "#0B1D3A"],
    ["black-white", "黒×白", "#111111", "#888888", "#111111"],
    ["green-cream", "深緑×生成り", "#00552E", "#C9B99A", "#1f2a24"],
    ["wine-beige", "ワイン×ベージュ", "#640125", "#C9A27A", "#3a1f28"],
    ["navy-white", "ネイビー×白", "#223A70", "#6B86C4", "#223A70"],
    ["charcoal-orange", "チャコール×オレンジ", "#524E4D", "#ED6D3D", "#2b2928"],
    ["teal-white", "青緑×白", "#0E7C7B", "#6FC2C1", "#0E4F4E"],
    ["sumi-shu", "墨×朱", "#595857", "#EB6101", "#2f2e2d"],
  ];
  // 書体：iOS 内蔵（Hiragino）を基本に、Android・パソコンの代替を並べる
  const FONTS = [
    ["sans", "ゴシック", '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic","Meiryo",sans-serif', 600],
    ["maru", "丸ゴシック", '"Hiragino Maru Gothic ProN","Hiragino Maru Gothic Pro","Noto Sans JP","Yu Gothic","Meiryo",sans-serif', 700],
    ["mincho", "明朝", '"Hiragino Mincho ProN","Hiragino Mincho Pro","Noto Serif JP","Yu Mincho","YuMincho",serif', 600],
  ];
  // 型（調査 2026-11-19・2026-11-27：小規模事業のロゴは「文字主体・細い罫線・広い字間・アクセント 1 色・幾何学のモノグラム」が好まれる。
  // 小さく白黒で印刷しても潰れないよう、グラデーション無し、2 色まで、線は 1.2 以上）
  const TEMPLATES = [
    ["wordmark", "ワードマーク（細い下線）"],
    ["badge-circle", "リングのモノグラム"],
    ["badge-square", "菱形のモノグラム"],
    ["wordmark-frame", "コーナーブラケット"],
    ["initial-stack", "頭文字＋縦の仕切り"],
    ["wafu-rakkan", "和風（明朝＋落款）"],
    ["inverse", "反転色の帯"],
    ["line-frame", "両側の細線"],
    ["hexagon", "六角形のモノグラム"],
    ["monogram", "頭文字だけ（正方形）"],
  ];

  // 法人格・敬称を除いた本体と、頭文字（英字なら単語の頭 1〜2 字、和文なら先頭 1〜2 字）
  function nameParts(name) {
    const raw = String(name || "").trim();
    const core = raw.replace(/^(株式会社|有限会社|合同会社|合資会社|一般社団法人|一般財団法人|特定非営利活動法人|NPO法人)\s*/, "").replace(/\s*(株式会社|有限会社|合同会社)$/, "").trim() || raw;
    let initials;
    const words = core.split(/[\s　・\-_/]+/).filter(Boolean);
    if (/^[A-Za-z0-9]/.test(core)) initials = words.slice(0, 2).map(w => w[0].toUpperCase()).join("");
    else initials = [...core].slice(0, core.length >= 4 ? 2 : 1).join("");
    const cm = raw.match(/^(株式会社|有限会社|合同会社|合資会社|一般社団法人|一般財団法人|特定非営利活動法人|NPO法人)/) || raw.match(/(株式会社|有限会社|合同会社)$/);
    return { raw, core, initials: initials || core.slice(0, 1), words, corp: cm && core !== raw ? cm[1] : "" };
  }

  // 乱数（seed があれば再現できる）
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }
  function randomSpec(seed) {
    const r = rng(seed);
    return { template: TEMPLATES[Math.floor(r() * TEMPLATES.length)][0], palette: PALETTES[Math.floor(r() * PALETTES.length)][0], font: FONTS[Math.floor(r() * FONTS.length)][0], seed };
  }

  // 文字幅の見積もり（英数 0.62em、和文 1.0em）→ 文字の大きさを枠に合わせる
  const textWidth = (s, fs) => [...String(s)].reduce((w, ch) => w + (/[\x20-\x7e]/.test(ch) ? 0.62 : 1.0), 0) * fs;
  const fitSize = (s, maxW, maxFs, minFs = 8) => { let fs = maxFs; while (fs > minFs && textWidth(s, fs) > maxW) fs -= 1; return fs; };
  // 屋号を枠に収める：9 まで縮め、それでも入らなければ末尾を「…」にする
  function fitText(s, maxW, maxFs, minFs = 9) {
    let fs = fitSize(s, maxW, maxFs, minFs), t = String(s);
    while (t.length > 2 && textWidth(t, fs) > maxW) t = t.slice(0, -2) + "…";
    return { s: t, fs };
  }
  // 安全領域：横長 300×100 の 8%（左右 24、上下 8）。すべての図形と文字をこの中に収める
  const SAFE = { x0: 24, x1: 276, y0: 8, y1: 92 };

  // 字間つきの幅と、枠に収める大きさ（ls は em 単位の字間）
  const widthLs = (s2, fs, ls) => textWidth(s2, fs) + fs * ls * [...String(s2)].length;
  function fitLs(s2, maxW, maxFs, ls, minFs = 9) {
    let fs = maxFs, t = String(s2);
    while (fs > minFs && widthLs(t, fs, ls) > maxW) fs -= 1;
    while (t.length > 2 && widthLs(t, fs, ls) > maxW) t = t.slice(0, -2) + "…";
    return { s: t, fs, w: widthLs(t, fs, ls) };
  }

  /**
   * ロゴの SVG。横長（viewBox 300×100）。monogram だけ正方形（100×100）。
   * spec: { template, palette, font }
   */
  function logoSvg(name, spec = {}) {
    const { core, initials, corp } = nameParts(name);
    if (!core) return "";
    const pal = PALETTES.find(p => p[0] === spec.palette) || PALETTES[0];
    const fnt = FONTS.find(f => f[0] === spec.font) || FONTS[0];
    const [, , main, sub, ink] = pal;
    const family = fnt[2], weight = fnt[3];
    const mincho = FONTS[2][2];
    // 文字：ls は em 単位の字間（属性 letter-spacing に px 換算で入れる。外接枠の見積もりも同じ属性を読む）
    const T = (x, y, s2, fs, fill, anchor = "start", fam = family, ls = 0, w = weight) => {
      const lsAttr = ls ? ` letter-spacing="${(fs * ls).toFixed(1)}"` : "";
      // 字間つきで中央・右揃えにするときは、最後の字間ぶんを戻す
      const shift = ls ? (anchor === "middle" ? fs * ls / 2 : anchor === "end" ? fs * ls : 0) : 0;
      return `<text x="${(+x + shift).toFixed(1)}" y="${y}" font-size="${fs}" font-weight="${w}" fill="${fill}" text-anchor="${anchor}" dominant-baseline="central" style="font-family:${esc(fam)}"${lsAttr}>${esc(s2)}</text>`;
    };
    const ini1 = initials.slice(0, 1), ini = initials.slice(0, 2);
    // 字間：和文は詰め気味（+3%）、英字の大文字は広め（12%）。小さな補助文字だけ 0.3em
    const latin = /^[ -~]+$/.test(core);
    const LS = latin ? 0.12 : 0.03, LSW = latin ? 0.18 : 0.06;
    const { x0, x1 } = SAFE;
    const W = x1 - x0;
    // 副文字（株式会社など）：細く・小さく・字間広め
    const subLine = (x, y, anchor = "middle") => corp ? T(x, y, corp, 9, sub === "#888888" ? "#666" : sub, anchor, family, 0.3, 500) : "";
    const hair = (xa, xb, y, color = sub, wdt = 1.2) => `<rect x="${xa.toFixed(1)}" y="${(y - wdt / 2).toFixed(1)}" width="${(xb - xa).toFixed(1)}" height="${wdt}" fill="${color}"/>`;
    // 左の図形（中心 58、半径 34）と、右の屋号（104 から）
    const BC = 58, BR = 34, NX = 104, NW = x1 - NX;
    // 図形の右に屋号＋副文字を置く定番の組み
    const lockup = (fsMax = 26) => {
      const nm = fitLs(core, NW, fsMax, LS);
      return corp ? `${T(NX, 42, nm.s, nm.fs, ink, "start", family, LS)}${hair(NX, NX + Math.min(nm.w, 60), 60)}${subLine(NX, 72, "start")}` : T(NX, 50, nm.s, nm.fs, ink, "start", family, LS);
    };
    let inner = "", vb = "0 0 300 100";
    switch (spec.template) {
      case "badge-circle": {   // 細い二重のリング＋頭文字 1 字（明朝）
        const ifs = fitSize(ini1, BR * 2 - 18, 40);
        inner = `<circle cx="${BC}" cy="50" r="${BR}" fill="none" stroke="${main}" stroke-width="2"/><circle cx="${BC}" cy="50" r="${BR - 5}" fill="none" stroke="${sub}" stroke-width="0.8"/>${T(BC, 51, ini1, ifs, main, "middle", mincho, 0, 600)}${lockup()}`; break;
      }
      case "badge-square": {   // 菱形（45° に回した正方形の細枠）＋頭文字
        const d = 24, ifs = fitSize(ini1, 30, 30);
        inner = `<rect x="${BC - d}" y="${50 - d}" width="${d * 2}" height="${d * 2}" transform="rotate(45 ${BC} 50)" fill="none" stroke="${main}" stroke-width="2"/>${T(BC, 51, ini1, ifs, main, "middle", family, 0, 700)}${lockup()}`; break;
      }
      case "wordmark": {       // 字間を広く取ったワードマーク。下に細い線と小さな法人格
        const nm = fitLs(core, W, 36, LSW);
        const under = corp ? `${hair(150 - nm.w / 2, 150 + nm.w / 2, 68)}${subLine(150, 80)}` : hair(138, 162, 70, sub, 2);
        inner = `${T(150, corp ? 44 : 46, nm.s, nm.fs, main, "middle", family, LSW)}${under}`; break;
      }
      case "wordmark-frame": { // 四隅のブラケット（細線）の中に屋号
        const nm = fitLs(core, W - 70, 30, LS);
        const L = 150 - nm.w / 2 - 22, R = 150 + nm.w / 2 + 22, t = 16, bt = 84, k = 14;
        const br = `<path d="M${L} ${t + k}V${t}h${k}M${R - k} ${t}h${k}v${k}M${L} ${bt - k}v${k}h${k}M${R - k} ${bt}h${k}v${-k}" fill="none" stroke="${main}" stroke-width="1.6"/>`;
        inner = `${br}${T(150, corp ? 45 : 50, nm.s, nm.fs, ink, "middle", family, LS)}${corp ? subLine(150, 67) : ""}`; break;
      }
      case "initial-stack": {  // 大きな頭文字（細め）＋縦の細線＋屋号と法人格の 2 段
        const ifs = fitSize(ini, 74, 56);
        const nm = fitLs(core, x1 - 120, 24, LS);
        inner = `${T(62, 50, ini, ifs, main, "middle", family, 0, 300)}${hair(107.4, 108.6, 50, sub, 48).replace(/width="[\d.]+" height="48"/, 'width="1.2" height="48"').replace(/y="[\d.]+"/, 'y="26"')}${T(120, corp ? 42 : 50, nm.s, nm.fs, ink, "start", family, LS)}${corp ? subLine(120, 64, "start") : ""}`; break;
      }
      case "wafu-rakkan": {    // 明朝＋字間＋右に小さな朱の落款（頭文字）
        const nm = fitLs(core, W - 40, 32, LSW);
        const w = nm.w, sx = 150 - (w + 34) / 2;
        const shu = sub === "#888888" ? "#C0392B" : (spec.palette === "sumi-shu" ? sub : "#C0392B");
        inner = `${T(sx.toFixed(1), 50, nm.s, nm.fs, ink, "start", mincho, LSW, 600)}`
          + `<rect x="${(sx + w + 14).toFixed(1)}" y="40" width="20" height="20" rx="1.5" fill="${shu}"/>`
          + `${T((sx + w + 24).toFixed(1), 50.5, ini1, 13, "#fff", "middle", mincho, 0, 600)}`; break;
      }
      case "inverse": {        // 細めの帯（濃い地に白）。左に小さなアクセント
        const nm = fitLs(core, W - 60, 28, LS);
        inner = `<rect x="${x0}" y="22" width="${W}" height="56" rx="6" fill="${main}"/><circle cx="${x0 + 18}" cy="50" r="3" fill="${sub === "#888888" ? "#fff" : sub}"/>${T(150 + 6, 50, nm.s, nm.fs, "#fff", "middle", family, LS)}`; break;
      }
      case "line-frame": {     // 両側に細い線と小さな点。下に法人格
        const nm = fitLs(core, W - 100, 30, LS);
        const l = 150 - nm.w / 2 - 14, r = 150 + nm.w / 2 + 14;
        const y = corp ? 44 : 50;
        inner = `${T(150, y, nm.s, nm.fs, ink, "middle", family, LS)}${hair(l - 30, l, y, main)}${hair(r, r + 30, y, main)}<circle cx="${(l - 34).toFixed(1)}" cy="${y}" r="2.4" fill="${sub}"/><circle cx="${(r + 34).toFixed(1)}" cy="${y}" r="2.4" fill="${sub}"/>${corp ? subLine(150, 66) : ""}`; break;
      }
      case "hexagon": {        // 六角形の細枠＋頭文字
        const ifs = fitSize(ini1, 30, 30);
        const pts = Array.from({ length: 6 }, (_, k) => { const a2 = Math.PI / 3 * k - Math.PI / 6; return `${(BC + 30 * Math.cos(a2)).toFixed(1)},${(50 + 30 * Math.sin(a2)).toFixed(1)}`; }).join(" ");
        inner = `<polygon points="${pts}" fill="none" stroke="${main}" stroke-width="2"/>${T(BC, 51, ini1, ifs, main, "middle", family, 0, 700)}${lockup()}`; break;
      }
      case "monogram": {       // 正方形：二重のリングに頭文字（明朝）
        vb = "0 0 100 100";
        const ifs = fitSize(ini, 58, 50);
        inner = `<circle cx="50" cy="50" r="42" fill="none" stroke="${main}" stroke-width="2.4"/><circle cx="50" cy="50" r="36" fill="none" stroke="${sub}" stroke-width="0.8"/>${T(50, 51, ini, ifs, main, "middle", mincho, 0, 600)}`; break;
      }
      default: {               // 念のため：ワードマーク
        const nm = fitLs(core, W, 36, LSW);
        inner = `${T(150, 46, nm.s, nm.fs, main, "middle", family, LSW)}${hair(138, 162, 70, sub, 2)}`;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="${esc(core)}">${inner}</svg>`;
  }

  // 生成した SVG の外接枠を見積もる（試験用：すべての図形・文字が安全領域に収まるか）
  function logoBounds(svg) {
    let b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const add = (x0, y0, x1, y1) => { b = { x0: Math.min(b.x0, x0), y0: Math.min(b.y0, y0), x1: Math.max(b.x1, x1), y1: Math.max(b.y1, y1) }; };
    const attr = (tag, k) => { const m = tag.match(new RegExp(` ${k}="([^"]*)"`)); return m ? m[1] : ""; };
    (svg.match(/<rect [^>]*>/g) || []).forEach(t => {
      const x = +attr(t, "x"), y = +attr(t, "y"), w = +attr(t, "width"), h = +attr(t, "height");
      const rot = attr(t, "transform").match(/rotate\(45 ([\d.]+) ([\d.]+)\)/);
      if (rot) { const cx = +rot[1], cy = +rot[2], d = Math.hypot(w, h) / 2; add(cx - d, cy - d, cx + d, cy + d); } else add(x, y, x + w, y + h);
    });
    (svg.match(/<circle [^>]*>/g) || []).forEach(t => { const cx = +attr(t, "cx"), cy = +attr(t, "cy"), r = +attr(t, "r"); add(cx - r, cy - r, cx + r, cy + r); });
    (svg.match(/<path [^>]*>/g) || []).forEach(t => { const nums = (attr(t, "d").match(/-?[\d.]+/g) || []).map(Number); let x = 0, y = 0; const cmds = attr(t, "d").match(/[MVHhv][^MVHhv]*/g) || []; cmds.forEach(c => { const v = (c.slice(1).match(/-?[\d.]+/g) || []).map(Number); if (c[0] === "M") { x = v[0]; y = v[1]; } else if (c[0] === "V") y = v[0]; else if (c[0] === "v") y += v[0]; else if (c[0] === "h") x += v[0]; add(x, y, x, y); }); void nums; });
    (svg.match(/<polygon [^>]*>/g) || []).forEach(t => attr(t, "points").split(" ").forEach(pt => { const [x, y] = pt.split(",").map(Number); add(x, y, x, y); }));
    (svg.match(/<text [^>]*>[^<]*<\/text>/g) || []).forEach(t => {
      const x = +attr(t, "x"), y = +attr(t, "y"), fs = +attr(t, "font-size"), anchor = attr(t, "text-anchor");
      const text = t.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
      const w = textWidth(text, fs) + (+(attr(t, "letter-spacing") || 0)) * text.length;
      const left = anchor === "middle" ? x - w / 2 : anchor === "end" ? x - w : x;
      add(left, y - fs / 2, left + w, y + fs / 2);
    });
    return b;
  }

  const api = { PALETTES, FONTS, TEMPLATES, SAFE, nameParts, randomSpec, logoSvg, logoBounds, textWidth };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SeikyushoLogo = api;
})(typeof window !== "undefined" ? window : globalThis);
