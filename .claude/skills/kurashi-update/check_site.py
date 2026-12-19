#!/usr/bin/env python3
"""くらしの道具箱：公開サイトとリポジトリの確認（読み取りのみ）
使い方: python3 -I check_site.py <リポジトリのパス> [公開URL]"""
import sys, re, urllib.request, urllib.error, urllib.parse, subprocess, tempfile, shutil, os, html
from concurrent.futures import ThreadPoolExecutor
REPO = sys.argv[1]
BASE = (sys.argv[2] if len(sys.argv) > 2 else "https://dougubako.kurashi-lab-2026.workers.dev").rstrip("/")
CONFIG_ID = "owsLjYmoyuqcd0jhghby"
VERIF = "google65e1eb5e9045c453.html"
fails, warns = [], []
def ok(m): print("  OK   " + m)
def ng(m): fails.append(m); print("  NG   " + m)
def wn(m): warns.append(m); print("  注意 " + m)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
op = urllib.request.build_opener(NoRedirect)
def get(url, follow=True, n=0):
    try:
        r = (urllib.request.urlopen if follow else op.open)(urllib.request.Request(url, headers={"Cache-Control": "no-cache", "User-Agent": "check"}), timeout=30)
        return r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        if not follow and e.code in (301, 302, 307, 308) and n < 5:
            return get(urllib.parse.urljoin(url, e.headers["Location"]), False, n + 1)
        return e.code, b"", e.headers
    except Exception as e:
        return 0, str(e).encode(), {}

print("== 1. サイトマップと全ページ ==")
st, body, _ = get(BASE + "/sitemap.xml")
locs = re.findall(r"<loc>([^<]+)</loc>", body.decode("utf-8", "replace")) if st == 200 else []
(ok if locs else ng)("sitemap.xml: %s件（HTTP %s）" % (len(locs), st))
pages = {}
def fetch(u): return u, get(u)
with ThreadPoolExecutor(8) as ex:
    for u, (s, b, h) in ex.map(fetch, locs):
        pages[u] = (s, b.decode("utf-8", "replace"))
bad = [u for u, (s, _) in pages.items() if s != 200]
(ok if not bad else ng)("全ページがHTTP 200" if not bad else "開けないページ: %s" % bad)

print("== 2. リンクマネージャーのタグ ==")
no_tag = [u for u, (s, t) in pages.items() if s == 200 and (t.count("a8linkmgr.js") != 1 or CONFIG_ID not in t)]
(ok if not no_tag else ng)("全%s件にタグが1つずつある" % len(pages) if not no_tag else "タグが無い／重複: %s" % no_tag)
bad_head = [u for u, (s, t) in pages.items() if s == 200 and t.find("a8linkmgr") > t.find("</head>")]
(ok if not bad_head else ng)("タグがhead内にある" if not bad_head else "headの外にある: %s" % bad_head)

print("== 3. Search Console確認ファイル ==")
st, body, _ = get(BASE + "/" + VERIF)
txt = body.decode("utf-8", "replace").strip()
(ok if st == 200 and txt == "google-site-verification: " + VERIF else ng)("確認ファイル HTTP %s／中身 %r" % (st, txt[:60]))
(ok if os.path.exists(os.path.join(REPO, "public", VERIF)) else ng)("リポジトリ public/ に確認ファイルがある")
(ok if os.path.exists(os.path.join(REPO, VERIF)) else ng)("リポジトリのルートに確認ファイルがある（再生成で消えない）")

print("== 4. Amazonプライムの確認日 ==")
am = pages.get(BASE + "/item/amazon-prime-trial/", (0, ""))[1]
n = len(re.findall(r"2026/12/18確認|dateModified", am))
(ok if am and n == 0 else ng)("amazon-prime-trial に「2026/12/18確認」やdateModifiedが無い" if n == 0 else "amazon-prime-trial に確認日の表示が%s件ある" % n)
top = pages.get(BASE + "/", (0, ""))[1]
m = re.search(r'id:"amazon-prime-trial".*?checked:"([^"]*)"', top, re.S)
(ok if m and m.group(1) == "" else ng)("トップのデータで amazon-prime-trial の checked が空" if m and m.group(1) == "" else "トップのデータの checked=%r" % (m and m.group(1)))

print("== 5. リンク切れ（公開サイト内） ==")
def strip_scripts(t): return re.sub(r"<script\b[^>]*>.*?</script>", "", t, flags=re.S)
def internal_targets(u, t):
    t = strip_scripts(t)
    out = set()
    for attr in ("href", "src"):
        for v in re.findall(r'\b%s="([^"]+)"' % attr, t):
            v = html.unescape(v)
            if re.match(r"(mailto:|tel:|javascript:|data:|#)", v): continue
            full = urllib.parse.urljoin(u, v).split("#")[0]
            if full.startswith(BASE): out.add(full)
    return out
targets = {}
for u, (s, t) in pages.items():
    for tg in internal_targets(u, t): targets.setdefault(tg, u)
def chk(tg):
    s, _, _ = get(tg)
    return tg, s
with ThreadPoolExecutor(8) as ex:
    res = list(ex.map(chk, sorted(targets)))
broken = [(tg, s, targets[tg]) for tg, s in res if s != 200]
(ok if not broken else ng)("サイト内リンク・画像 %s件すべて開く" % len(res) if not broken else "リンク切れ: %s" % broken[:10])

print("== 6. カードのリンク先（トップのデータのID ⇔ 個別ページ） ==")
ids = re.findall(r'^\s{4}id:"([a-z0-9-]+)"', top, re.M)
miss = [i for i in ids if (BASE + "/item/%s/" % i) not in pages]
(ok if ids and not miss else ng)("掲載・お得情報 %s件のIDがすべて個別ページにある" % len(ids) if not miss else "個別ページが無いID: %s" % miss)
extra = [u for u in pages if "/item/" in u and u.split("/item/")[1].strip("/") not in ids]
(ok if not extra else wn)("個別ページに対応するIDがある" if not extra else "データに無い個別ページ: %s" % extra)
for u, (s, t) in pages.items():
    for h in re.findall(r'href="([^"]*#item/[^"]*)"', t):
        i = h.split("#item/")[1]
        if i not in ids: ng("%s の #item/%s は存在しないID" % (u, i))

print("== 7. 外部リンク（広告・公式サイトのURL） ==")
ext = {}
for u, (s, t) in pages.items():
    for v in re.findall(r'href="(https?://[^"]+)"', html.unescape(strip_scripts(t))):
        if not v.startswith(BASE) and "fonts.g" not in v and "8me.jp" not in v: ext.setdefault(v, u)
bad_url = [v for v in ext if not re.match(r"https://[a-z0-9.-]+\.[a-z]{2,}(/|$)", v)]
(ok if not bad_url else ng)("外部リンク %s件のURLの形が正しい" % len(ext) if not bad_url else "URLの形が不正: %s" % bad_url)
nosp = []
for u, (s, t) in pages.items():
    t2 = strip_scripts(t)
    if "PR・紹介リンク" in t2 or "PR・紹介特典" in t2:
        for mm in re.finditer(r'<a class="cta"[^>]*>', t2):
            if 'href="http' in mm.group(0) and "sponsored" not in mm.group(0): nosp.append(u)
(ok if not nosp else ng)("PR表記のあるページの公式リンクに sponsored が付いている" if not nosp else "sponsoredが無い: %s" % nosp)
wn("外部サイト（広告主）への接続はこの環境では確認できないため、リンク先が開くかは未確認（URLの形と属性のみ確認）")

print("== 8. リポジトリ（作り直しと公開内容の一致） ==")
def sh(c, cwd=REPO): return subprocess.run(c, shell=True, cwd=cwd, capture_output=True, text=True)
print("   最新コミット:", sh("git log --oneline -1").stdout.strip(), "／ ブランチ:", sh("git rev-parse --abbrev-ref HEAD").stdout.strip())
dirty = sh("git status --short").stdout.strip()
(ok if not dirty else wn)("作業ツリーはきれい" if not dirty else "未コミットの変更あり:\n" + dirty[:400])
tmp = tempfile.mkdtemp()
try:
    sh("git archive HEAD | tar -x -C %s" % tmp)
    r = sh("node assets/tools/generate-item-pages.mjs --all", cwd=tmp)
    (ok if r.returncode == 0 else ng)("元のindex.htmlからpublic/を作り直せる" if r.returncode == 0 else "作り直しに失敗: " + r.stderr[-300:])
    d = sh("diff -rq %s/public %s/public" % (REPO, tmp)).stdout.strip()
    (ok if not d else ng)("リポジトリのpublic/は、元から作り直した結果と一致（手で直された形跡なし）" if not d else "public/ が作り直し結果と違う:\n" + d[:600])
    (ok if "警告" not in r.stdout + r.stderr else wn)("生成スクリプトの警告なし" if "警告" not in r.stdout + r.stderr else "生成スクリプトの警告:\n" + (r.stdout + r.stderr)[-400:])
finally:
    shutil.rmtree(tmp, ignore_errors=True)
local_urls = len(re.findall(r"<loc>", open(os.path.join(REPO, "public/sitemap.xml"), encoding="utf-8").read()))
(ok if local_urls == len(locs) else ng)("公開サイトのsitemap(%s件)とリポジトリ(%s件)が一致" % (len(locs), local_urls))
sh("git fetch -q origin main")
head = sh("git rev-parse origin/main").stdout.strip()[:7]
print("   origin/main:", head, sh("git log --oneline -1 origin/main").stdout.strip()[8:])

print("\n== まとめ ==")
print("NG %s件／注意 %s件" % (len(fails), len(warns)))
for f in fails: print("  NG:", f[:300])
sys.exit(1 if fails else 0)
