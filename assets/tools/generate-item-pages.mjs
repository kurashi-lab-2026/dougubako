#!/usr/bin/env node
/* ============================================================
   くらしの道具箱：記事ごとの静的ページ生成スクリプト

   index.html の中にあるデータ（ITEMS＝掲載 / OFFERS＝お得情報）を
   そのまま読み取り、記事ごとに /item/記事ID/index.html を書き出します。
   データを二重に持たないので、index.html を直して再実行すれば
   個別ページにも反映されます。

   使い方（サイトのフォルダで実行）:
     node assets/tools/generate-item-pages.mjs --only disaster-stockpile,furusato-nozei
         … 指定した記事だけ生成（試作用）
     node assets/tools/generate-item-pages.mjs --all
         … 全記事を生成（本番用）。あわせて privacy/index.html と
           sitemap.xml・robots.txt を出力し、トップページ（index.html）の
           canonical・og:url・og:image を SITE_URL で書き直し、公開して
           よいものだけを public/ に集めます
           （index.html / item/全件 / privacy/ / assets/の画像 /
           sitemap.xml / robots.txt。
           このスクリプトや画像の取得元記録などの作業用ファイルは入れません）。

   公開URLについて:
     公開URLは下の SITE_URL の1か所だけで設定します。変えたいときは
     ここを書き換えて --all で再実行してください（各ページの canonical・
     og:url・og:image、sitemap.xml、robots.txt、public/ が全部そろいます）。
     環境変数 SITE_URL でも一時的に上書きできます。

   アクセス解析（Cloudflare Web Analytics）について:
     入れる場所は全ページ共通で、閉じる body タグの直前です
     （トップ・記事全件・プライバシーポリシー）。タグは下の
     analyticsTag() で1か所だけ定義し、--all で再実行するたびに
     全ページへ1つずつ入ります（何度実行しても重複しません）。

   A8.netリンクマネージャーについて:
     入れる場所は全ページ共通で、閉じる head タグの直前です
     （トップ・記事全件・プライバシーポリシー）。タグは下の
     a8LinkTag() で1か所だけ定義し、--all で再実行するたびに
     全ページへ1つずつ入ります（何度実行しても重複しません）。

   Search Console の確認ファイルについて:
     --all は public/ を作り直すため、サイトのルートに置いた確認ファイル
     （下の VERIFICATION_FILES）を public/ の直下へ毎回コピーします。
     消すと Search Console の所有権確認が外れるので、残してください。

   OGP画像について:
     掲載（ITEMS）は各記事の image、お得情報（OFFERS）は下の
     OFFER_OG_IMAGES で記事に合う既存写真を割り当てます。
     合う写真がない記事はサイト共通画像（hero-kitchen.jpg）を使い、
     生成後に共通画像を使った件数を表示します。

   出力先について:
     試作・本番とも、index.html と同じフォルダ直下の
     item/記事ID/index.html に書き出します（公開時のURLは
     /item/記事ID/）。相対パスもその深さ（トップへは ../../、
     画像は ../../assets/）で生成します。
   ============================================================ */
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

/* ★ 公開URLはここ1か所で設定する（末尾の / は付けない）。
   2026-12-18 に https://dougubako.kurashi-lab-2026.workers.dev に確定。
   変えるときはここを差し替えて --all で再実行する。 */
const SITE_URL = (process.env.SITE_URL || "https://dougubako.kurashi-lab-2026.workers.dev").replace(/\/+$/, "");

/* ★ Cloudflare Web Analytics のトークンはここ1か所で設定する
   （2026-12-18 設定済み）。環境変数 CF_ANALYTICS_TOKEN でも
   一時的に上書きできる。 */
const CF_ANALYTICS_TOKEN = (process.env.CF_ANALYTICS_TOKEN || "6ca479759c0143e3a79a57211e3bdd18").trim();

/* 全ページ共通：閉じる body タグの直前に入れる解析タグ。
   Cloudflare が発行したコードをそのまま出力する。 */
function analyticsTag() {
  return `<!-- Cloudflare Web Analytics --><script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "${CF_ANALYTICS_TOKEN}"}'></script><!-- End Cloudflare Web Analytics -->`;
}

/* ★ A8.netリンクマネージャーの設定はここ1か所（2026-12-19 設定）。
   A8.netが発行したコードをそのまま出力する。目印のコメントで囲み、
   再実行しても重複しないようにしている。 */
const A8_LINKMGR_CONFIG_ID = "owsLjYmoyuqcd0jhghby";
function a8LinkTag() {
  return `<!-- A8.net Link Manager -->
<script src="//statics.8me.jp/a8link/a8linkmgr.js"></script>
<script>
  a8linkmgr({
    "config_id": "${A8_LINKMGR_CONFIG_ID}"
  });
</script>
<!-- End A8.net Link Manager -->`;
}

/* ★ Search Console の確認ファイル（サイトのルートに置き、public/ 直下へコピーする） */
const VERIFICATION_FILES = ["google65e1eb5e9045c453.html"];

const here = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(here, "..", ".."); // assets/tools から2つ上 = サイトのルート

const args = process.argv.slice(2);
function opt(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const only = opt("--only", "").split(",").map(s => s.trim()).filter(Boolean);
const all = args.includes("--all");
const outDir = join(siteRoot, opt("--out", "item"));
const rootPrefix = opt("--root-prefix", "../../");   // 個別ページからトップへの相対パス
const assetPrefix = opt("--asset-prefix", "../../assets/"); // 個別ページから assets/ への相対パス
/* 関連掲載のリンク先: "hash" = トップの #item/ID（現行） / "page" = ../ID/（全件生成後） */
const relatedMode = opt("--related", all ? "page" : "hash");

if (!all && only.length === 0) {
  console.error("使い方: --only 記事ID,記事ID または --all を指定してください");
  process.exit(1);
}

/* ---------- index.html からデータを読み取る ---------- */
const indexHtml = readFileSync(join(siteRoot, "index.html"), "utf8");
const start = indexHtml.indexOf("var SITE");
const endMarker = "状態と共通関数";
const end = indexHtml.indexOf(endMarker);
if (start < 0 || end < 0) throw new Error("index.html からデータ部分が見つかりません");
const dataCode = indexHtml.slice(start, indexHtml.lastIndexOf("/*", end));
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(dataCode + "\n;this.__data = {SITE, CATS, KINDS, ITEMS, DEAL_GROUPS, DEAL_GENRES, OFFERS};", sandbox);
const { SITE, CATS, KINDS, ITEMS, DEAL_GROUPS, DEAL_GENRES, OFFERS } = sandbox.__data;

/* ---------- 共通ヘルパー ---------- */
const esc = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmtDate = d => (d ? String(d).replace(/-/g, "/") : "");
const catOf = id => CATS.find(c => c.id === id) || CATS[0];
const kindOf = id => KINDS.find(k => k.id === id) || KINDS[0];
const genreOf = id => DEAL_GENRES.find(g => g.id === id) || DEAL_GENRES[0];
const groupName = id => (DEAL_GROUPS.find(g => g.id === id) || {}).name || id;
const home = rootPrefix + "index.html";
const assetUrl = p => assetPrefix + String(p || "").replace(/^assets\//, "");
const pageUrl = id => (SITE_URL ? SITE_URL + "/item/" + id + "/" : "");
const ogImageUrl = p => (SITE_URL ? SITE_URL + "/" + p : assetUrl(p));

/* サイト共通のOGP画像（トップページの og:image と同じ） */
const COMMON_OG_IMAGE = "assets/hero-kitchen.jpg";
const COMMON_OG_IMAGE_ALT = "くらしの道具箱";
/* お得情報のOGP画像：記事の内容に合う既存写真だけを割り当てる。
   ここに無い記事は共通画像を使う（無理に当てはめない）。 */
const OFFER_OG_IMAGES = {
  "rakuten-mobile-20000": ["assets/phone-consult.jpg", "スマートフォンで電話をかける人"],
  "furusato-nozei": ["assets/etax.jpg", "書類と電卓で計算する手元"],
  "muse-invite": ["assets/ai-intro.jpg", "スマートフォンを手に作業する手元"],
  "nisa": ["assets/budget.jpg", "ノートと電卓を前に、家計を計算する手元"],
  "ideco": ["assets/passbook.jpg", "硬貨が入った貯金瓶"],
  "iryo-kojo": ["assets/emergency-7119.jpg", "毛布にくるまって体温計を見る人"],
  "amazon-prime-trial": ["assets/appliance-recycle.jpg", "リビングに置かれたテレビ"],
  "unext-trial": ["assets/appliance-recycle.jpg", "リビングに置かれたテレビ"],
  "rakuten-card-5000": ["assets/passbook.jpg", "硬貨が入った貯金瓶"],
  "google-15gb": ["assets/ai-notebook.jpg", "机の上のノートパソコンとコーヒー、メモ"],
  "canva-free": ["assets/ai-research.jpg", "ノートパソコンで作業する手元"],
  "libreoffice-free": ["assets/ai-notebook.jpg", "机の上のノートパソコンとコーヒー、メモ"],
  "chatgpt-free-deal": ["assets/ai-research.jpg", "ノートパソコンで文章を書く手元"],
  "povo2-zero": ["assets/ai-chat-phone.jpg", "スマートフォンを使う手元"],
  "jutaku-loan-kojo": ["assets/house-documents.jpg", "契約書に署名する手元"],
  "nenkin-zenno": ["assets/nenkin-net.jpg", "ソファでノートパソコンを使う高齢の人"],
  "aoiro-shinkoku": ["assets/etax.jpg", "書類と電卓で計算する手元"],
  "koutou-kyouiku-shien": ["assets/library.jpg", "本棚に本が並ぶ図書館の写真"],
  "youtube-premium-trial": ["assets/appliance-recycle.jpg", "リビングに置かれたテレビ"],
  "spotify-premium-trial": ["assets/ai-chat-phone.jpg", "スマートフォンを使う手元"],
  "gemini-free-deal": ["assets/ai-chat-phone.jpg", "スマートフォンでメッセージを送る手元"],
  "claude-free-deal": ["assets/ai-notebook.jpg", "机の上のノートパソコンとコーヒー、メモ"],
  "ms365-web-free": ["assets/ai-notebook.jpg", "机の上のノートパソコンとコーヒー、メモ"],
  "zoom-basic-free": ["assets/ai-research.jpg", "ノートパソコンで作業する手元"],
  "notion-free": ["assets/ai-notebook.jpg", "机の上のノートパソコンとコーヒー、メモ"],
  "kyouiku-kunren-kyufu": ["assets/library.jpg", "本棚に本が並ぶ図書館の写真"],
  "kougaku-ryouyouhi": ["assets/emergency-7119.jpg", "毛布にくるまって体温計を見る人"],
  "shoubyou-teate": ["assets/emergency-7119.jpg", "毛布にくるまって体温計を見る人"],
  "rakuten-bank-10000": ["assets/passbook.jpg", "硬貨が入った貯金瓶"],
  "kakutei-shinkoku-r8": ["assets/etax.jpg", "書類と電卓で計算する手元"]
};
/* 画像ファイルが実在しない場合は共通画像へ落とし、その旨を警告する */
function ogImageFor(image, alt, id) {
  if (image && existsSync(join(siteRoot, image)))
    return { image, alt: alt || "", common: image === COMMON_OG_IMAGE };
  if (image) console.warn("警告: OGP画像が見つかりません（共通画像を使います）: " + id + " / " + image);
  return { image: COMMON_OG_IMAGE, alt: COMMON_OG_IMAGE_ALT, common: true };
}

function readMinutes(item) {
  const chars = [item.desc, (item.points || []).join(""), (item.body || []).join(""),
    (item.steps || []).join(""), item.caution || ""].join("").length;
  return Math.max(1, Math.round(chars / 650));
}
/* showUntil（任意）：その日（日本時間）の終わりまで表示する最後の日。
   生成時点で過ぎている掲載は関連掲載に入れない。生成後に過ぎた分は、
   個別ページのスクリプトが関連掲載から外し、上部に終了表示を出す。 */
function todayJst() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo",
    year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function itemVisible(x) { return !x.showUntil || String(x.showUntil) >= todayJst(); }
function relatedItems(item) {
  return ITEMS.filter(x => x.id !== item.id && itemVisible(x))
    .map(x => ({ x, score: (x.category === item.category ? 2 : 0) + (x.kind === item.kind ? 1 : 0) }))
    .sort((a, b) => b.score - a.score || (b.x.pop || 0) - (a.x.pop || 0))
    .slice(0, 4).map(r => r.x);
}

/* ---------- ページ共通の見た目（トップと同系統：四角・線なし・背景色で区切る） ---------- */
const CSS = `
:root{
  --bg:#e8efeb; --panel:#ffffff; --ink:#101a15; --muted:#33493f; --line:#dde7e0;
  --accent:#0a6b56; --accent-dark:#074f3f; --accent-ink:#ffffff; --chip:#dce8df;
  --k-info:#0a6b56; --k-info-bg:#e2f0ea;
  --k-free:#145a92; --k-free-bg:#e3eef7;
  --k-ai:#553aa3;   --k-ai-bg:#ece7f8;
  --k-pr:#9e3506;   --k-pr-bg:#fae9dd;
  --serif:"Shippori Mincho B1","Hiragino Mincho ProN","Yu Mincho",serif;
  --sans:"Zen Kaku Gothic New","Hiragino Kaku Gothic ProN","Yu Gothic",sans-serif;
}
@media (prefers-color-scheme: dark){
  :root{ --bg:#090f0c; --panel:#1b2821; --ink:#f2f7f4; --muted:#ccdacf; --line:#2a3a32;
    --accent:#45d3ac; --accent-dark:#7ee0c2; --accent-ink:#06231b; --chip:#2a3b32;
    --k-info:#63d8b5; --k-info-bg:#1d332a;
    --k-free:#8ac4ef; --k-free-bg:#1d2f3f;
    --k-ai:#c4aff5;   --k-ai-bg:#2c2545;
    --k-pr:#f7a878;   --k-pr-bg:#3d281a; }
}
*{box-sizing:border-box;border-radius:0!important}
html{scroll-behavior:smooth}
@media (prefers-reduced-motion: reduce){ html{scroll-behavior:auto} *{transition:none!important} }
body{margin:0;background:var(--bg);color:var(--ink);font-size:17px;font-weight:500;line-height:1.75;font-family:var(--sans);
  padding-bottom:max(env(safe-area-inset-bottom,0px),var(--bottom-padding,0px));}
a{color:var(--accent)}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.wrap{max-width:860px;margin:0 auto;padding:0 18px}
.head{background:var(--panel)}
.head-in{display:flex;align-items:center;gap:18px;padding:14px 0;flex-wrap:wrap}
.logo{display:flex;align-items:center;gap:10px;font-family:var(--serif);font-weight:800;
  font-size:23px;letter-spacing:.06em;white-space:nowrap;color:var(--ink);text-decoration:none}
.logo svg{width:29px;height:29px;color:var(--accent);flex:none}
.logo em{font-style:normal;color:var(--accent)}
.nav{display:flex;gap:18px;font-size:15px;font-weight:700;flex-wrap:wrap;margin-left:auto}
.nav a{color:var(--muted);text-decoration:none;padding:6px 0}
.nav a:hover{color:var(--accent)}
.crumbs{font-size:14px;color:var(--muted);padding:18px 0 0}
.crumbs a{color:var(--muted);text-decoration:none;font-weight:700}
.crumbs a:hover{color:var(--accent)}
article{background:var(--panel);margin:14px 0 26px;padding:30px 34px 34px}
.hero-img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;background:var(--chip);margin-bottom:22px}
.badges{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.badge{display:inline-flex;align-items:center;font-size:12.5px;font-weight:900;letter-spacing:.04em;
  padding:4px 11px;background:var(--chip);color:var(--accent-dark)}
.badge.k-info{background:var(--k-info-bg);color:var(--k-info)}
.badge.k-free{background:var(--k-free-bg);color:var(--k-free)}
.badge.k-ai{background:var(--k-ai-bg);color:var(--k-ai)}
.badge.k-pr{background:var(--k-pr-bg);color:var(--k-pr)}
.badge.k-deal{background:var(--k-pr-bg);color:var(--k-pr)}
.badge.k-ended{background:var(--muted);color:var(--panel)}
h1{margin:14px 0 10px;font-family:var(--serif);font-weight:800;
  font-size:clamp(24px,4.6vw,32px);line-height:1.5}
.meta-line{font-size:14.5px;color:var(--muted);line-height:1.9;margin:0 0 6px}
.desc{color:var(--muted);line-height:2;font-size:16.5px;margin:0 0 8px}
.benefit-box{background:var(--chip);padding:22px 24px;margin:20px 0 6px;text-align:center}
.benefit-box .benefit{font-family:var(--serif);font-weight:800;font-size:clamp(28px,6vw,40px);
  line-height:1.35;color:var(--accent-dark)}
.benefit-box .benefit-note{font-size:14px;color:var(--muted);margin-top:4px}
.benefit-box .deadline{margin-top:12px;font-weight:900;font-size:15px;color:var(--k-pr)}
.benefit-box .deadline.ended{color:var(--muted)}
.condition-box{background:var(--k-pr-bg);padding:20px 24px 18px;margin:14px 0 6px}
.condition-box h2{margin:0 0 8px;color:var(--k-pr)}
.condition-box ul{margin:0;padding-left:1.4em;line-height:2;font-size:16px;font-weight:700}
table.spec{width:100%;border-collapse:collapse;font-size:15.5px;margin:18px 0 4px}
table.spec th,table.spec td{padding:12px 16px;text-align:left;line-height:1.85;vertical-align:top}
table.spec th{background:var(--chip);width:150px;font-weight:900;white-space:nowrap}
table.spec tr:nth-child(even) td{background:var(--bg)}
h2{margin:34px 0 12px;font-size:16.5px;letter-spacing:.08em;color:var(--accent-dark);font-weight:900}
ul.points,ol.points{margin:0;padding-left:1.4em;line-height:2.1;font-size:16px}
.body-text p{margin:0 0 14px;line-height:2;font-size:16px;overflow-wrap:anywhere}
.caution{background:var(--k-pr-bg);padding:17px 20px;font-size:15.5px;line-height:1.95}
.prbox{background:var(--bg);padding:16px 20px;font-size:14px;color:var(--muted);line-height:1.9;margin-top:26px}
.code-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:22px}
.code-row code{background:var(--k-ai-bg);color:var(--k-ai);font-weight:900;font-size:18px;
  padding:10px 18px;letter-spacing:.08em}
.code-row button{border:0;background:var(--chip);color:var(--accent-dark);font:inherit;
  font-weight:900;padding:12px 20px;cursor:pointer;min-height:48px}
.code-row button:hover{background:var(--accent);color:var(--accent-ink)}
.cta-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:26px}
.cta{flex:1;min-width:240px;text-align:center;background:var(--accent);color:var(--accent-ink);
  font-weight:900;padding:16px 20px;text-decoration:none;font-size:16.5px;
  display:flex;align-items:center;justify-content:center;min-height:56px}
.cta:hover{background:var(--accent-dark)}
.back{display:flex;align-items:center;justify-content:center;background:var(--bg);color:var(--muted);
  font-weight:700;padding:16px 22px;text-decoration:none;min-height:56px}
.back:hover{background:var(--chip);color:var(--accent-dark)}
.ended-note{background:var(--chip);color:var(--ink);padding:14px 18px;margin:18px 0;font-weight:700;line-height:1.8}
.related{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.rel{background:var(--bg);text-decoration:none;color:var(--ink);display:block;overflow:hidden}
.rel:hover{background:var(--chip)}
.rel img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:var(--chip)}
.rel .rel-in{display:block;padding:12px 14px 15px}
.rel h3{margin:8px 0 0;font-size:15.5px;line-height:1.6}
footer{background:var(--panel);padding:28px 24px 42px;margin-bottom:34px;
  font-size:14.5px;color:var(--muted);line-height:1.9}
.foot-logo{font-family:var(--serif);font-weight:800;font-size:20px;color:var(--ink);letter-spacing:.06em}
.foot-logo em{font-style:normal;color:var(--accent)}
footer a{color:var(--muted);font-weight:700}
@media (max-width:640px){
  article{padding:22px 19px 26px}
  table.spec th{width:104px;white-space:normal}
  .related{grid-template-columns:1fr}
  .nav{gap:14px}
}
@media print{ .head .nav,.cta-row,.code-row button{display:none!important} article{margin:0} }
`;

function headHtml({ title, desc, image, imageAlt, id }) {
  const url = pageUrl(id);
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(ogImageUrl(image))}">
${imageAlt ? `<meta property="og:image:alt" content="${esc(imageAlt)}">` : ""}
${url ? `<meta property="og:url" content="${esc(url)}">\n<link rel="canonical" href="${esc(url)}">`
      : `<!-- 公開URLが決まったら assets/tools/generate-item-pages.mjs の SITE_URL を設定して再生成すると、canonical と og:url が入ります -->`}
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:,">
<title>${esc(title)}｜${esc(SITE.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Shippori+Mincho+B1:wght@600;800&family=Zen+Kaku+Gothic+New:wght@500;700;900&display=swap" rel="stylesheet">
<style>${CSS}</style>
${a8LinkTag()}
</head>
<body>
<header class="head">
  <div class="wrap head-in">
    <a class="logo" href="${home}" aria-label="${esc(SITE.name)} トップへ">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20c8 0 16-6 16-16C10 4 4 10 4 20Z"/><path d="M4 20C7 14 11 10 17 7"/></svg>
      くらしの<em>道具箱</em>
    </a>
    <nav class="nav" aria-label="サイト内メニュー">
      <a href="${home}#items">掲載一覧</a>
      <a href="${home}#deals">お得情報</a>
      <a href="${home}#categories">カテゴリー</a>
      <a href="${home}#about">このサイトについて</a>
      <a href="${home}#operator">運営者情報</a>
    </nav>
  </div>
</header>
<div class="wrap">`;
}

function footHtml() {
  return `
<footer>
  <div class="foot-logo">くらしの<em>道具箱</em></div>
  <div>暮らしの便利情報・無料サービス・AI紹介と、お得情報を、使う場面と条件から探せる紹介サイトです。</div>
  <div>※「PR」と表示されたものは広告・紹介リンクを含みます。価格や条件はリンク先でご確認ください。</div>
  <div><a href="${home}#operator">運営者情報</a> ／ <a href="${home}#ad-policy">広告表記</a> ／ <a href="${rootPrefix}privacy/">プライバシーポリシー</a> ／ <a href="mailto:W46789093@gmail.com">お問い合わせ</a></div>
  <div>© ${esc(SITE.name)}</div>
</footer>
</div>
${analyticsTag()}
</body>
</html>
`;
}

/* ---------- プライバシーポリシー（/privacy/） ---------- */
function privacyPage() {
  const url = SITE_URL ? SITE_URL + "/privacy/" : "";
  const desc = "くらしの道具箱における個人情報、アクセス解析、広告・紹介リンクなどの取り扱いについて説明します。";
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta property="og:title" content="プライバシーポリシー">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(SITE_URL ? SITE_URL + "/" + COMMON_OG_IMAGE : "../" + COMMON_OG_IMAGE)}">
<meta property="og:image:alt" content="${esc(COMMON_OG_IMAGE_ALT)}">
${url ? `<meta property="og:url" content="${esc(url)}">\n<link rel="canonical" href="${esc(url)}">`
      : `<!-- 公開URLが決まったら assets/tools/generate-item-pages.mjs の SITE_URL を設定して再生成すると、canonical と og:url が入ります -->`}
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:,">
<title>プライバシーポリシー｜${esc(SITE.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Shippori+Mincho+B1:wght@600;800&family=Zen+Kaku+Gothic+New:wght@500;700;900&display=swap" rel="stylesheet">
<style>${CSS}
.policy h2{margin-top:38px;font-size:19px;letter-spacing:.03em}
.policy p{margin:0 0 14px;line-height:2.05;font-size:16.5px}
.policy .lead{margin-top:18px}
.policy-meta{background:var(--bg);padding:18px 20px;margin-top:38px}
.policy-meta p{margin:0;font-size:15.5px}
</style>
${a8LinkTag()}
</head>
<body>
<header class="head">
  <div class="wrap head-in">
    <a class="logo" href="../index.html" aria-label="${esc(SITE.name)} トップへ">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20c8 0 16-6 16-16C10 4 4 10 4 20Z"/><path d="M4 20C7 14 11 10 17 7"/></svg>
      くらしの<em>道具箱</em>
    </a>
    <nav class="nav" aria-label="サイト内メニュー">
      <a href="../index.html#items">掲載一覧</a>
      <a href="../index.html#deals">お得情報</a>
      <a href="../index.html#categories">カテゴリー</a>
      <a href="../index.html#about">このサイトについて</a>
      <a href="../index.html#operator">運営者情報</a>
    </nav>
  </div>
</header>
<div class="wrap">
<nav class="crumbs" aria-label="パンくず"><a href="../index.html">トップ</a> ＞ プライバシーポリシー</nav>
<article class="policy">
  <h1>プライバシーポリシー</h1>
  <p class="lead">くらしの道具箱（以下「当サイト」）は、ご利用の方の情報を次のとおり取り扱います。</p>

  <h2>1. 当サイトが集める情報</h2>
  <p>当サイトには会員登録はありません。ページ下の「困りごと箱」は、Googleフォームを使った、ご意見の受け付けです。いただいた回答は、運営が読むために使い、回答そのものは公開しません。内容は、記事作りの参考にすることがあります。個人が分かる形では載せません。回答は、Googleのサービス上に保存されます。お名前・住所・電話番号・メールアドレス・病気や健康のことは、書かないようお願いしています。</p>
  <p>お問い合わせをいただいた場合は、いただいた内容とご連絡先を、お返事のためにだけ使います。</p>

  <h2>2. アクセス解析</h2>
  <p>当サイトでは、ページの閲覧数などを知るために、Cloudflare社の「Cloudflare Web Analytics」を使っています。このサービスはCookieを使わず、個人を特定する情報は集めません。</p>

  <h2>3. 広告・紹介リンク</h2>
  <p>当サイトでは、商品やサービスの紹介に、アフィリエイトプログラム（成果報酬型の広告）を使うことがあります。広告・紹介リンクには「PR」と表示します。</p>
  <p>紹介リンクを経由した場合、リンク先の会社や広告の仲介会社が、成果を確認するためにCookieなどを使うことがあります。その取り扱いは、各社のプライバシーポリシーをご確認ください。</p>

  <h2>4. 外部サイトへのリンク</h2>
  <p>当サイトから移動した先のサイトでの情報の取り扱いについて、当サイトは責任を負いません。</p>

  <h2>5. 免責事項</h2>
  <p>当サイトの情報は、確認日時点の公式情報をもとに作っていますが、制度や条件は変わることがあります。お申し込みや手続きの前に、必ずリンク先の公式情報をご確認ください。当サイトの情報を利用したことで生じた損害について、当サイトは責任を負いません。</p>

  <h2>6. このポリシーの変更</h2>
  <p>このポリシーは、必要に応じて変更することがあります。変更後の内容は、このページに載せた時点から有効になります。</p>

  <div class="policy-meta">
    <p>制定日：2026年12月18日</p>
    <p>改定日：2026年12月21日</p>
    <p>お問い合わせ：<a href="../index.html#operator">運営者情報</a>のページをご覧ください。</p>
  </div>
</article>

<footer>
  <div class="foot-logo">くらしの<em>道具箱</em></div>
  <div>暮らしの便利情報・無料サービス・AI紹介と、お得情報を、使う場面と条件から探せる紹介サイトです。</div>
  <div>※「PR」と表示されたものは広告・紹介リンクを含みます。価格や条件はリンク先でご確認ください。</div>
  <div><a href="../index.html#operator">運営者情報</a> ／ <a href="../index.html#ad-policy">広告表記</a> ／ <a href="./">プライバシーポリシー</a> ／ <a href="mailto:W46789093@gmail.com">お問い合わせ</a></div>
  <div>© ${esc(SITE.name)}</div>
</footer>
</div>
${analyticsTag()}
</body>
</html>
`;
}

function jsonLd(obj) {
  return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</` + `script>`;
}

/* ---------- 掲載（便利情報・無料サービス・AI紹介・PR）のページ ---------- */
function itemPage(item, og) {
  const kind = kindOf(item.kind), cat = catOf(item.category);
  const spec = [];
  if (item.maker) spec.push(["メーカー", item.maker]);
  if (item.shop) spec.push(["販売店・サービス", item.shop]);
  if (item.price) spec.push(["価格", item.price + "（" + fmtDate(item.checked) + "確認時点）"]);
  const src = "出典：" + (item.sourceName || "")
    + (item.checked ? "（" + fmtDate(item.checked) + "確認）" : "") + "。";
  const prText = item.pr
    ? src + "この掲載は広告・紹介リンクを含みます。リンク先で購入・申し込みがあった場合、当サイトに紹介料が入ることがあります。価格・在庫・条件は変更される場合がありますので、リンク先で最新の内容をご確認ください。"
    : src + "料金・条件・機能は変更される場合がありますので、リンク先で最新の内容をご確認ください。";
  const relHref = x => (relatedMode === "page" ? "../" + x.id + "/" : home + "#item/" + x.id);

  return headHtml({ title: item.title, desc: item.desc, image: og.image, imageAlt: og.alt, id: item.id })
    + `
<nav class="crumbs" aria-label="パンくず"><a href="${home}">トップ</a> ＞ <a href="${home}#items">掲載一覧</a> ＞ ${esc(cat.name)} ＞ ${esc(kind.name)}</nav>
<article>
  ${item.image ? `<img class="hero-img" src="${esc(assetUrl(item.image))}" alt="${esc(item.alt || "")}">` : ""}
  <div class="badges"><span class="badge k-${esc(item.kind)}">${esc(item.type || kind.name)}</span><span class="badge">${esc(cat.name)}</span>${item.pr ? '<span class="badge k-pr">PR・紹介リンク</span>' : ""}</div>
  ${item.showUntil ? `<div class="ended-note" id="endedNote" data-show-until="${esc(item.showUntil)}" hidden>この掲載の表示期間は終了しています（${esc(fmtDate(item.showUntil))}まで）。内容は当時の案内です。最新は公式ページでご確認ください。</div>` : ""}
  <h1>${esc(item.title)}</h1>
  <p class="meta-line">出典：${esc(item.sourceName || "")}${item.checked ? "（" + fmtDate(item.checked) + "確認）" : ""} ／ 掲載日：${fmtDate(item.added)} ／ 読む目安：約${readMinutes(item)}分</p>
  <p class="desc">${esc(item.desc)}</p>
  ${spec.length ? `<table class="spec">${spec.map(r => `<tr><th>${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join("")}</table>` : ""}
  ${(item.points || []).length ? `<h2>まず知ること</h2><ul class="points">${item.points.map(p => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}
  ${(item.body || []).length ? `<h2>詳しく</h2><div class="body-text">${item.body.map(p => `<p>${esc(p)}</p>`).join("")}</div>` : ""}
  ${(item.steps || []).length ? `<h2>使い方・手順</h2><ol class="points">${item.steps.map(p => `<li>${esc(p)}</li>`).join("")}</ol>` : ""}
  ${item.caution ? `<h2>使う前に確認</h2><div class="caution">${esc(item.caution)}</div>` : ""}
  <div class="prbox">${esc(prText)}</div>
  <div class="cta-row">
    ${item.url ? `<a class="cta" href="${esc(item.url)}" target="_blank" rel="${item.pr ? "sponsored noopener" : "noopener"}">${esc(item.cta || "公式ページで確認する")} →</a>` : ""}
    <a class="back" href="${home}#items">掲載一覧へ戻る</a>
  </div>
  <h2>あわせて見ると役立つ掲載</h2>
  <div class="related">${relatedItems(item).map(x => `
    <a class="rel" href="${esc(relHref(x))}"${x.showUntil ? ` data-show-until="${esc(x.showUntil)}"` : ""}>
      ${x.image ? `<img src="${esc(assetUrl(x.image))}" alt="${esc(x.alt || "")}" loading="lazy" decoding="async">` : ""}
      <span class="rel-in"><span class="badges"><span class="badge k-${esc(x.kind)}">${esc(x.type || kindOf(x.kind).name)}</span></span><h3>${esc(x.title)}</h3></span>
    </a>`).join("")}
  </div>
</article>
<script>
(function(){
  /* showUntil を過ぎた掲載：上部に終了表示を出し、関連掲載から外す。
     日付の判断は日本時間。公式ページへのボタンは残す。 */
  function todayJst(){
    try{
      return new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Tokyo",
        year:"numeric", month:"2-digit", day:"2-digit"}).format(new Date());
    }catch(e){
      var n = new Date();
      return n.getFullYear() + "-" + String(n.getMonth()+1).padStart(2,"0")
        + "-" + String(n.getDate()).padStart(2,"0");
    }
  }
  var today = todayJst();
  var note = document.getElementById("endedNote");
  if(note && note.getAttribute("data-show-until") < today) note.hidden = false;
  document.querySelectorAll(".related .rel[data-show-until]").forEach(function(a){
    if(a.getAttribute("data-show-until") < today) a.remove();
  });
})();
</` + `script>
${jsonLd({
    "@context": "https://schema.org", "@type": "Article",
    headline: item.title, description: item.desc, image: ogImageUrl(og.image),
    ...(pageUrl(item.id) ? { url: pageUrl(item.id) } : {}),
    ...(item.added ? { datePublished: item.added } : {}),
    ...(item.checked ? { dateModified: item.checked } : {}),
    author: { "@type": "Organization", name: SITE.name },
    publisher: { "@type": "Organization", name: SITE.name }
  })}
` + footHtml();
}

/* ---------- お得情報のページ ---------- */
function offerPage(x, og) {
  const genre = genreOf(x.genre);
  const external = /^https?:/.test(x.url || "");
  /* サイト内の個別ページ（item/ID/）とトップ内アンカー（#…）の両方を受ける */
  const ctaHref = external ? x.url
    : /^item\//.test(x.url || "") ? rootPrefix + x.url
    : home + (x.url || "#deals");
  const facts = [
    ["提供元", x.provider],
    ["期間", x.period],
    ["条件", x.condition]
  ].filter(r => r[1]);
  const src = "出典：" + (x.sourceName || "")
    + (x.checked ? "（" + fmtDate(x.checked) + "確認）" : "") + "。";
  const prText = x.pr
    ? src + "このお得情報は紹介リンク・招待特典を含みます。リンク先で申し込みがあった場合、当サイトや運営者に特典が入ることがあります。条件は変更される場合がありますので、リンク先で最新の内容をご確認ください。"
    : src + "条件・期限は変更される場合がありますので、申し込む前にリンク先で最新の内容をご確認ください。";

  return headHtml({ title: x.title, desc: x.desc, image: og.image, imageAlt: og.alt, id: x.id })
    + `
<nav class="crumbs" aria-label="パンくず"><a href="${home}">トップ</a> ＞ <a href="${home}#deals">お得情報</a> ＞ ${esc(genre.name)}</nav>
<article>
  <div class="badges">${(x.groups || []).map(g => `<span class="badge k-deal">${esc(groupName(g))}</span>`).join("")}${x.pr ? '<span class="badge k-pr">PR・紹介特典</span>' : ""}<span class="badge" id="endedBadge" hidden>終了</span></div>
  <h1>${esc(x.title)}</h1>
  <p class="meta-line">提供元：${esc(x.provider || "")} ／ 出典：${esc(x.sourceName || "")}${x.checked ? "（" + fmtDate(x.checked) + "確認）" : ""}</p>
  <p class="desc">${esc(x.desc)}</p>
  <div class="benefit-box">
    <div class="benefit">${esc(x.benefit)}</div>
    ${x.benefitNote ? `<div class="benefit-note">${esc(x.benefitNote)}</div>` : ""}
    ${x.deadline
      ? `<div class="deadline" id="deadlineLine" data-deadline="${esc(x.deadline)}"${x.deadlineLabel ? ` data-deadline-label="${esc(x.deadlineLabel)}"` : ""}>${esc(x.deadlineLabel || ("申込期限：" + fmtDate(x.deadline)))}</div>`
      : (x.periodLabel ? `<div class="deadline ended">${esc(x.periodLabel)}</div>` : "")}
  </div>
  ${(x.benefitConditions || []).length ? `<section class="condition-box" aria-label="${esc(x.benefit)}になる条件"><h2>「${esc(x.benefit)}」になる条件</h2><ul>${x.benefitConditions.map(c => `<li>${esc(c)}</li>`).join("")}</ul></section>` : ""}
  <table class="spec">${facts.map(r => `<tr><th>${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join("")}</table>
  ${x.caution ? `<h2>先に確認</h2><div class="caution">${esc(x.caution)}</div>` : ""}
  ${x.code ? `<div class="code-row" id="codeRow"><span>コード</span><code>${esc(x.code)}</code><button type="button" id="copyBtn" data-code="${esc(x.code)}">コードをコピー</button></div>` : ""}
  <div class="prbox">${esc(prText)}</div>
  <div class="cta-row">
    <a class="cta" id="ctaBtn" href="${esc(ctaHref)}"${external ? ` target="_blank" rel="${x.pr ? "sponsored noopener" : "noopener"}"` : ""}>${esc(x.cta || "公式ページで確認する")} →</a>
    <a class="back" href="${home}#deals">お得情報一覧へ戻る</a>
  </div>
</article>
<script>
(function(){
  /* 期限の残り日数と終了表示は、開いた日で判定します（トップの一覧と同じ考え方） */
  var line = document.getElementById("deadlineLine");
  if(line){
    var d = line.getAttribute("data-deadline").split("-");
    var end = new Date(+d[0], +d[1]-1, +d[2], 23, 59, 59);
    var left = Math.ceil((end - new Date()) / 86400000);
    if(left < 0){
      line.textContent = "このお得情報は終了しています（期限：" + d.join("/") + "）。最新は公式ページでご確認ください。";
      line.className = "deadline ended";
      var badge = document.getElementById("endedBadge");
      if(badge) badge.hidden = false;
      var code = document.getElementById("codeRow");
      if(code) code.style.display = "none";
    } else {
      var label = line.getAttribute("data-deadline-label");
      var remain = left === 0 ? "今日まで" : "あと" + left + "日";
      line.textContent = label
        ? label + "（" + remain + "）"
        : (left === 0
            ? "申込期限は今日までです（" + d.join("/") + "）"
            : "申込期限：" + d.join("/") + "（あと" + left + "日）");
    }
  }
  var btn = document.getElementById("copyBtn");
  if(btn) btn.addEventListener("click", function(){
    var code = btn.getAttribute("data-code");
    function done(){ btn.textContent = "コピーしました"; }
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(code).then(done, function(){ fallback(); });
    } else fallback();
    function fallback(){
      var ta = document.createElement("textarea");
      ta.value = code; document.body.appendChild(ta); ta.select();
      try{ document.execCommand("copy"); done(); }catch(e){}
      document.body.removeChild(ta);
    }
  });
})();
</` + `script>
${jsonLd({
    "@context": "https://schema.org", "@type": "Article",
    headline: x.title, description: x.desc, image: ogImageUrl(og.image),
    ...(pageUrl(x.id) ? { url: pageUrl(x.id) } : {}),
    ...(x.checked ? { dateModified: x.checked } : {}),
    author: { "@type": "Organization", name: SITE.name },
    publisher: { "@type": "Organization", name: SITE.name }
  })}
` + footHtml();
}

/* ---------- 生成 ---------- */
const targets = [];
for (const item of ITEMS) if (all || only.includes(item.id)) {
  const og = ogImageFor(item.image, item.alt, item.id);
  targets.push({ id: item.id, html: itemPage(item, og), checked: item.checked || item.added, commonOg: og.common });
}
for (const x of OFFERS) if (all || only.includes(x.id)) {
  const mapped = OFFER_OG_IMAGES[x.id];
  const og = ogImageFor(mapped && mapped[0], mapped && mapped[1], x.id);
  targets.push({ id: x.id, html: offerPage(x, og), checked: x.checked, commonOg: og.common });
}
const found = new Set(targets.map(t => t.id));
for (const id of only) if (!found.has(id)) console.warn("警告: 記事IDが見つかりません: " + id);

for (const t of targets) {
  const dir = join(outDir, t.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), t.html, "utf8");
  console.log("生成: " + join(dir, "index.html"));
}

if (all) {
  const privacyDir = join(siteRoot, "privacy");
  mkdirSync(privacyDir, { recursive: true });
  writeFileSync(join(privacyDir, "index.html"), privacyPage(), "utf8");
  console.log("生成: " + join(privacyDir, "index.html"));

  const base = SITE_URL || "__SITE_URL__";
  const urls = [{ loc: base + "/", lastmod: "" },
                { loc: base + "/privacy/", lastmod: "2026-12-18" }]
    .concat(targets.map(t => ({ loc: base + "/item/" + t.id + "/", lastmod: t.checked || "" })));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
    + urls.map(u => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${esc(u.lastmod)}</lastmod>` : ""}</url>`).join("\n")
    + `\n</urlset>\n`;
  writeFileSync(join(siteRoot, "sitemap.xml"), xml, "utf8");
  console.log("生成: " + join(siteRoot, "sitemap.xml") + (SITE_URL ? "" : "（SITE_URL未設定のため __SITE_URL__ のままです）"));

  /* robots.txt：全ページの読み取りを許可し、sitemap.xml の場所を示す */
  const robots = "User-agent: *\nAllow: /\n\nSitemap: " + base + "/sitemap.xml\n";
  writeFileSync(join(siteRoot, "robots.txt"), robots, "utf8");
  console.log("生成: " + join(siteRoot, "robots.txt"));

  /* トップページの canonical・og:url・og:image を SITE_URL で書き直し、
     解析タグを閉じる body タグの直前に入れる
     （何度実行しても同じ結果で、タグは1つだけ） */
  if (SITE_URL) {
    const indexPath = join(siteRoot, "index.html");
    let top = readFileSync(indexPath, "utf8");
    top = top.replace(/<meta property="og:url"[^>]*>\n?/, "")
             .replace(/<link rel="canonical"[^>]*>\n?/, "");
    const ogImageLine = `<meta property="og:image" content="${SITE_URL}/${COMMON_OG_IMAGE}">`;
    if (!/<meta property="og:image"[^>]*>/.test(top))
      throw new Error("index.html に og:image が見つかりません");
    top = top.replace(/<meta property="og:image"[^>]*>/,
      ogImageLine + `\n<meta property="og:url" content="${SITE_URL}/">`
                  + `\n<link rel="canonical" href="${SITE_URL}/">`);
    /* 解析タグの場所：旧・目印ブロック（head内）と既存の解析タグを
       すべて外してから、閉じる body タグの直前に入れ直す */
    top = top.replace(/<!-- cf-web-analytics:start -->[\s\S]*?<!-- cf-web-analytics:end -->\n?/g, "");
    top = top.replace(/<!-- Cloudflare Web Analytics -->[\s\S]*?<!-- End Cloudflare Web Analytics -->\n?/g, "");
    if (!top.includes("\n</body>"))
      throw new Error("index.html に </body> が見つかりません");
    top = top.replace("\n</body>", "\n" + analyticsTag() + "\n</body>");
    /* A8.netリンクマネージャー：目印つき・目印なし（手で入れたもの）の
       どちらも外してから、閉じる head タグの直前に1つだけ入れ直す */
    top = top.replace(/<!-- A8\.net Link Manager -->[\s\S]*?<!-- End A8\.net Link Manager -->\n?/g, "");
    top = top.replace(/<script src="\/\/statics\.8me\.jp\/a8link\/a8linkmgr\.js"><\/script>\n<script>\n\s*a8linkmgr\(\{[\s\S]*?\}\);\n<\/script>\n?/g, "");
    if (!top.includes("\n</head>"))
      throw new Error("index.html に </head> が見つかりません");
    top = top.replace("\n</head>", "\n" + a8LinkTag() + "\n</head>");
    writeFileSync(indexPath, top, "utf8");
    console.log("更新: " + indexPath + "（canonical・og:url・og:image・解析タグ・A8.netタグの場所）");
  }

  /* public/ に公開してよいものだけを集める（作業用ファイルは入れない）。
     wrangler.jsonc の assets.directory はこの ./public を指す。 */
  const publicDir = join(siteRoot, "public");
  rmSync(publicDir, { recursive: true, force: true });
  mkdirSync(publicDir, { recursive: true });
  for (const name of ["index.html", "sitemap.xml", "robots.txt"])
    cpSync(join(siteRoot, name), join(publicDir, name));
  for (const name of VERIFICATION_FILES) {
    if (!existsSync(join(siteRoot, name)))
      throw new Error("Search Console の確認ファイルが見つかりません（消さないでください）: " + name);
    cpSync(join(siteRoot, name), join(publicDir, name));
  }
  for (const t of targets)
    cpSync(join(outDir, t.id), join(publicDir, "item", t.id), { recursive: true });
  cpSync(privacyDir, join(publicDir, "privacy"), { recursive: true });
  const assetsDir = join(siteRoot, "assets");
  cpSync(assetsDir, join(publicDir, "assets"), {
    recursive: true,
    /* ページの表示に要らないものは除く：生成スクリプト（tools/）と画像の取得元記録 */
    filter: src => {
      const rel = src.slice(assetsDir.length + 1);
      return rel !== "tools" && !rel.startsWith("tools/") && rel !== "IMAGE-CREDITS.txt";
    }
  });
  console.log("生成: " + publicDir + "（公開用一式）");
}
const commonOgCount = targets.filter(t => t.commonOg).length;
console.log("完了: " + targets.length + "件");
console.log("og:imageを共通画像にした記事: " + commonOgCount + "件");
if (all) console.log("sitemap.xml: 生成済み（" + (targets.length + 2) + "URL）");
if (all) console.log("Cloudflare Web Analytics: 解析タグを全ページ（トップ・記事"
  + targets.length + "件・プライバシーポリシー）の </body> 直前に入れました");
if (all) console.log("A8.netリンクマネージャー: タグを全ページの </head> 直前に入れました");
