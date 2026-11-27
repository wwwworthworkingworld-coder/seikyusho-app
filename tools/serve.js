// 開発用の静的サーバー（www を 8768 で配る）。アプリ本体では使わない
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "www");
const types = { ".html": "text/html;charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff": "font/woff", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json" };
http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split("?")[0]); if (u === "/") u = "/index.html";
  fs.readFile(path.join(root, u), (e, d) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { "content-type": types[path.extname(u)] || "application/octet-stream", "cache-control": "no-store" }); r.end(d);
  });
}).listen(8768, () => console.log("http://localhost:8768"));
