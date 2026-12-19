#!/usr/bin/env python3
"""くらしの道具箱：公開前の確認（読み取りのみ。サイトにもmainにも触らない）
使い方: python3 -I check_branch.py <リポジトリのパス> <確認するブランチ 例: origin/moka/instruction-7> [基準=origin/main]
出力は短くしてある。NGがあれば終了コード1。"""
import sys, re, os, subprocess, tempfile, shutil, html
REPO, REF = sys.argv[1], sys.argv[2]
BASE = sys.argv[3] if len(sys.argv) > 3 else "origin/main"
CONFIG_ID, VERIF = "owsLjYmoyuqcd0jhghby", "google65e1eb5e9045c453.html"
fails, warns = [], []
def sh(c, cwd=REPO): return subprocess.run(c, shell=True, cwd=cwd, capture_output=True, text=True)
def ok(m): print("  OK   " + m)
def ng(m): fails.append(m); print("  NG   " + m)
def wn(m): warns.append(m); print("  注意 " + m)
def sec(t): print("== " + t + " ==")
strip = lambda t: re.sub(r"<script\b[^>]*>.*?</script>", "", t, flags=re.S)

sh("git fetch -q origin")
if sh("git rev-parse --verify -q %s" % REF).returncode: print("ブランチが見つかりません:", REF); sys.exit(2)

sec("1. 誰が・何を（ブランチ名とコミット）")
name = REF.replace("origin/", "", 1)
(ok if re.fullmatch(r"moka/instruction-\d+", name) else wn)("ブランチ名 %s" % name if re.fullmatch(r"moka/instruction-\d+", name) else "ブランチ名が moka/instruction-番号 の形でない: %s（指示との対応が取れない）" % name)
log = sh("git log --format=%h\\|%an\\|%s " + BASE + ".." + REF).stdout.strip().splitlines()
print("   %s のコミット（%s より先）: %s件" % (name, BASE, len(log)))
for l in log[:8]:
    h, a, s = l.split("|", 2); print("     %s %s" % (h, s[:70]))
    if not s.startswith("【モカ】"): wn("コミット %s のメッセージが【モカ】で始まっていない" % h)
if not log: wn("基準より先のコミットがありません")
behind = sh("git rev-list --count %s..%s" % (REF, BASE)).stdout.strip()
(ok if behind == "0" else wn)("基準（%s）に追いついている" % BASE if behind == "0" else "基準に %s コミット遅れている（mainの更新を取り込んでいない）" % behind)

sec("2. 変更されたファイル")
files = sh("git diff --name-status %s...%s" % (BASE, REF)).stdout.strip().splitlines()
allowed = re.compile(r"^(index\.html|sitemap\.xml|robots\.txt|item/|privacy/|public/|assets/(?!tools/)|space\.json)")
cnt = {}
for f in files:
    st, path = f.split("\t")[0], f.split("\t")[-1]
    area = path.split("/")[0] if "/" in path else path
    cnt[area] = cnt.get(area, 0) + 1
    if not allowed.match(path): wn("通常は触らないファイルが変わっている: %s %s" % (st, path))
    if st.startswith("D") and (path.endswith(VERIF) or path.startswith("assets/")): ng("削除されている: %s" % path)
    if "wrangler" in path: ng("公開設定が変わっている: %s" % path)
print("   変更 %s件: %s" % (len(files), "、".join("%s %s件" % k_v for k_v in sorted(cnt.items()))))

tmp = tempfile.mkdtemp()
try:
    sh("git archive %s | tar -x -C %s" % (REF, tmp))
    pub = os.path.join(tmp, "public")
    pages = [os.path.join(d, f) for d, _, fs in os.walk(pub) for f in fs if f == "index.html"]

    sec("3. 必ず残すもの")
    bad = [p for p in pages if (lambda t: t.count("a8linkmgr.js") != 1 or CONFIG_ID not in t or t.find("a8linkmgr") > t.find("</head>"))(open(p, encoding="utf-8").read())]
    (ok if not bad else ng)("リンクマネージャーのタグ: 全%s件に1つずつ、headの中" % len(pages) if not bad else "タグが無い・重複・head外: %s" % [b.replace(pub, "") for b in bad[:5]])
    for where, path in (("public/", os.path.join(pub, VERIF)), ("ルート", os.path.join(tmp, VERIF))):
        (ok if os.path.exists(path) and open(path).read().strip() == "google-site-verification: " + VERIF else ng)("確認ファイル（%s）あり・中身が正しい" % where)
    ap = open(os.path.join(pub, "item/amazon-prime-trial/index.html"), encoding="utf-8").read()
    (ok if not re.search(r"2026/12/18確認|dateModified", ap) else ng)("Amazonプライムに「2026/12/18確認」なし")
    top = open(os.path.join(tmp, "index.html"), encoding="utf-8").read()
    m = re.search(r'id:"amazon-prime-trial".*?checked:"([^"]*)"', top, re.S)
    (ok if m and m.group(1) == "" else ng)("元のindex.htmlでも amazon-prime-trial の checked が空")

    sec("4. リンク切れ・カードの行き先（公開前なのでファイルで確認）")
    broken = []
    nlinks = 0
    for p in pages:
        for attr in ("href", "src"):
            for v in re.findall(r'\b%s="([^"]+)"' % attr, strip(open(p, encoding="utf-8").read())):
                v = html.unescape(v)
                if re.match(r"(https?:|//|mailto:|tel:|javascript:|data:|#)", v): continue
                t = os.path.normpath(os.path.join(os.path.dirname(p), v.split("#")[0].split("?")[0]))
                if os.path.isdir(t): t = os.path.join(t, "index.html")
                nlinks += 1
                if not os.path.exists(t): broken.append((p.replace(pub, "") or "/", v))
    (ok if not broken else ng)("サイト内リンク・画像 %s件すべて存在する" % nlinks if not broken else "リンク切れ %s件: %s" % (len(broken), broken[:6]))
    ids = re.findall(r'^\s{4}id:"([a-z0-9-]+)"', top, re.M)
    miss = [i for i in ids if not os.path.exists(os.path.join(pub, "item", i, "index.html"))]
    (ok if ids and not miss else ng)("データのID %s件すべてに個別ページがある" % len(ids) if not miss else "個別ページが無いID: %s" % miss)
    for h in set(re.findall(r'#item/([a-z0-9-]+)', "".join(open(p, encoding="utf-8").read() for p in pages))):
        if h not in ids: ng("存在しないID への #item/%s リンク" % h)
    sm = open(os.path.join(pub, "sitemap.xml"), encoding="utf-8").read()
    (ok if sm.count("<loc>") == len(pages) else ng)("sitemapの件数(%s)とページ数(%s)が一致" % (sm.count("<loc>"), len(pages)))

    sec("5. 広告のルール")
    nosp = []
    for p in pages:
        t = strip(open(p, encoding="utf-8").read())
        if "PR・紹介リンク" in t or "PR・紹介特典" in t:
            nosp += [p.replace(pub, "") for mm in re.finditer(r'<a class="cta"[^>]*>', t) if 'href="http' in mm.group(0) and "sponsored" not in mm.group(0)]
    (ok if not nosp else ng)("PR表記ページの公式リンクに sponsored が付いている" if not nosp else "sponsoredなし: %s" % nosp)
    prs = re.findall(r'kind:"pr"[^}]*?checked:"([^"]*)"', top, re.S)
    wn("PR商品の確認日: %s（空 = 公式サイトを直接確認していない扱い。素材に日付があるものだけ入れる決まり）" % ("、".join(sorted(set(prs))) or "なし")) if prs else None

    sec("6. 元のindex.htmlから作り直した結果と、public/ が一致するか（手直しの検出）")
    r = sh("node assets/tools/generate-item-pages.mjs --all", cwd=tmp)
    if r.returncode: ng("作り直しに失敗: " + (r.stderr or r.stdout)[-300:])
    else:
        # 作り直し後の public/ とアーカイブ時点の public/ を比べるため、もう一度アーカイブを別に展開する
        t2 = tempfile.mkdtemp(); sh("git archive %s public | tar -x -C %s" % (REF, t2))
        diff = sh("diff -rq %s %s" % (os.path.join(t2, "public"), os.path.join(tmp, "public"))).stdout.strip()
        shutil.rmtree(t2, ignore_errors=True)
        (ok if not diff else ng)("public/ は作り直し結果と一致（手で直された形跡なし）" if not diff else "public/ が作り直し結果と違う（手で直された可能性。再生成が必要）:\n" + diff[:500])
        w = [l for l in (r.stdout + r.stderr).splitlines() if "警告" in l]
        (ok if not w else wn)("生成スクリプトの警告なし" if not w else "生成スクリプトの警告: %s" % w[:3])

    sec("7. 文面の読み合わせ用（index.html に足された行。素材のコメントと並べて見る）")
    add = [l[1:].strip() for l in sh("git diff -U0 %s...%s -- index.html" % (BASE, REF)).stdout.splitlines() if l.startswith("+") and not l.startswith("+++")]
    txt = [l for l in add if re.search(r'(title|desc|period|condition|caution|price|checked|url|"[^"]{12,}")', l)]
    print("   追加・変更 %s行（うち文面 %s行）。先頭40行:" % (len(add), len(txt)))
    for l in txt[:40]: print("     " + l[:150])
finally:
    shutil.rmtree(tmp, ignore_errors=True)

sec("8. main の様子（モカが main に直接入れていないか）")
print("   main 最新3件:")
for l in sh("git log --format=%h\\ %an\\ %s -3 " + BASE).stdout.strip().splitlines(): print("     " + l[:90])
print("\n== まとめ ==\nNG %s件／注意 %s件" % (len(fails), len(warns)))
for f in fails: print("  NG:", f[:300])
sys.exit(1 if fails else 0)
