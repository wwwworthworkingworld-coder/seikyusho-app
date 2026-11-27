/* 印影用の書体。フォントの輪郭（パス）に変えて描くので、PDF 側（WKWebView にフォント無し）でも同じ見た目になる。
   ブラウザーでは window.SealFont、Node（試験）では require できる。opentype.js（MIT）を使う */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./vendor/opentype.min.js"));
  else root.SealFont = factory(root.opentype);
})(typeof self !== "undefined" ? self : this, function (opentype) {
  const fonts = {};          // id → opentype.Font
  const cache = {};          // id+ch → パス情報
  const has = id => !!fonts[id];
  const register = (id, font) => { fonts[id] = font; };
  // ブラウザー：fetch で読み込む。読み込みは一度だけ
  const loading = {};
  function load(id, url) {
    if (fonts[id]) return Promise.resolve(fonts[id]);
    if (!loading[id]) loading[id] = fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.arrayBuffer(); }).then(buf => { fonts[id] = opentype.parse(buf); return fonts[id]; }).catch(e => { delete loading[id]; throw e; });
    return loading[id];
  }
  // Node：ファイルから読み込む
  function loadFile(id, path) {
    const b = require("fs").readFileSync(path);
    fonts[id] = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    return fonts[id];
  }
  // 縦書き用の字形（vert 機能：「ー」→縦線、括弧、小さい仮名の位置）があれば差し替える
  function vertGlyph(font, glyph) {
    try {
      const subs = font.substitution.getSingle("vert", "DFLT") || [];
      const hit = subs.find(s => s.sub === glyph.index);
      if (hit) return font.glyphs.get(hit.by);
    } catch (e) { /* 機能なし */ }
    return null;
  }
  // 1 文字のパス。1em = 1 の座標で、字の中心（em ボックスの中央）が原点。vert=true なら縦書き字形
  function glyph(id, ch, vert = false) {
    const font = fonts[id];
    if (!font) return null;
    const key = id + (vert ? "v" : "h") + ch;
    if (cache[key]) return cache[key];
    let g = font.charToGlyph(ch);
    if (!g || g.index === 0) return null;
    let rotated = false;
    if (vert) { const v = vertGlyph(font, g); if (v) g = v; }
    const upm = font.unitsPerEm;
    const asc = (font.tables.os2 && font.tables.os2.sTypoAscender) || font.ascender, desc = (font.tables.os2 && font.tables.os2.sTypoDescender) || font.descender;
    // em ボックス（上 asc、下 desc）を正方形とみなし、その中央を原点にする
    const adv = (g.advanceWidth || upm) / upm;
    const cy = (asc + desc) / 2 / upm;             // ベースラインから中央までの高さ
    const p = g.getPath(-adv / 2, cy, 1);
    const d = p.toPathData(4);
    const out = { d, rotated, empty: !d };
    cache[key] = out;
    return out;
  }
  return { has, register, load, loadFile, glyph, fonts };
});
