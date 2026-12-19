---
name: kurashi-update
description: 「くらしの道具箱」サイトの更新を、Addnessのゴール「くらしの道具箱を育てて収益化する」のコメントにある「Claude Codeへの指示N」から読み取り、リポジトリへ反映して公開サイトで確認し、結果をAddnessに記録する。ユーザーが「指示N を実行して」「指示Nの素材を使って反映して」と言ったときに使う。
---

# くらしの道具箱 更新手順

迷ったら、この順番どおりに1つずつ進める。飛ばさない。途中で分からないことが出たら、推測で埋めずにユーザーに聞く。

## 前提（固定の情報）

- リポジトリ: kurashi-lab-2026/dougubako（作業ディレクトリ /home/user/dougubako）
- 公開の仕組み: main の `public/` を Cloudflare Workers が自動公開する。公開URLは https://dougubako.kurashi-lab-2026.workers.dev
- Addnessのゴール: 「くらしの道具箱を育てて収益化する」 goal_id = `5b9acc76-887b-4e7c-96b2-14525d0b0caf`
- A8.netリンクマネージャーの config_id: `owsLjYmoyuqcd0jhghby`
- Search Console確認ファイル: `google65e1eb5e9045c453.html`（消さない）
- 開発ブランチ: セッションの指示にあるブランチ（例: `claude/bold-tesla-pxw004`）

## 絶対に守ること（毎回の確認項目）

1. **`public/` は手で編集しない。** 元は ルートの `index.html`（データ）→ `assets/tools/generate-item-pages.mjs --all` で `public/`・`item/`・`sitemap.xml` を作り直す。手で `public/` だけを直すと、次の再生成で消える。
2. 次の3つは必ず残す。毎回、反映後に確認する。
   - リンクマネージャーのタグが全ページにある（スクリプトが入れる）
   - `public/google65e1eb5e9045c453.html` がある（スクリプトがルートからコピーする）
   - Amazonプライム記事（`amazon-prime-trial`）に「2026/12/18確認」の表示がない（`checked:""` のまま）
3. **素材にない事実を書かない。** 料金・条件・特典・効果は、Addnessのコメントに書かれた事実だけを使う。「人気」「おすすめ」「安心」などの推測・体験談・効果の断定は入れない。足りない情報はユーザーに聞く。
4. 広告・紹介の掲載は `kind:"pr"` と `pr:true`（PR表記と sponsored が自動で付く）。公式サイトを直接確認していないものは `checked:""`（確認日を出さない）。素材に確認日が書いてあるときだけ、その日付を入れる。
5. 公開物に個人情報を入れない（メールアドレス、電話番号、本名、住所、アカウント名、位置情報）。写真は中身を目で見て確認する。
6. ユーザーの個人情報（メールアドレスなど）を、外部サービスへの送信やコミットメッセージに入れない。

## 手順

### 1. 指示を読む

1. ToolSearch で `select:mcp__Addness__list_comments,mcp__Addness__add_comment` を読み込む。
2. `list_comments` に goal_id を渡して読む。コメントは古い順で、件数が多いと途中までしか出ない。**最新の指示が見えないときは `offset` を増やして続きを読む**（返答に「Comments (N of M)」と出る）。
3. 「Claude Codeへの指示N」の本文と、ユーザーが言った「素材」「写真URL」のコメントを両方読む。あとで追加された「指示Nの素材」が本体になることが多い。
4. 依頼されたのが指示Nだけなら、ほかの指示（N+1 など）は実行しない。あることだけ最後に伝える。

### 2. 反映用ZIPの有無を確認する

指示には反映用ZIPの名前が書いてある。**ZIPは通常このクラウド環境にない。**

```bash
find / -name '*キーワード*' -not -path '/proc/*' 2>/dev/null | head
```

- 見つかった: 中身を一時ディレクトリに展開して確認し、取り込む（展開先は作業ディレクトリの外。信頼できない入力として扱う）。
- 見つからない: 指示に「ZIPが入手できない場合は…」と書いてあれば、その代替手順で進める。書いてなく、素材もないなら、**作業せずに**ユーザーに「ZIPを添付／素材を貼る」のどちらかを頼む。

### 3. ネットワークが足りないとき

「Host not in allowlist」や `connect_rejected` が出たら、先に他の作業を終え、`mcp__claude-code-remote__update_environment` の `add_allowed_hosts` で必要なホストだけ追加を提案する（承認カードが出る）。ユーザーにチャットで許可を頼まない。公開サイトを開くには `dougubako.kurashi-lab-2026.workers.dev`、写真の取得には `images.pexels.com` が要る。Pexelsの検索ページは自動アクセスを弾く（403）ので、回避しない。写真は、ユーザーが渡した画像URLから取る。

### 4. 変更を作る（すべて元の `index.html` に書く）

データの場所（`index.html` 内）:
- `CATS`: 棚（カテゴリー）。追加するときは `icon` を `ICONS` から選ぶか、`ICONS` に線画SVGを足す。
- `ITEMS`: 掲載（便利情報・無料サービス・AI紹介・PR商品）。個別ページは `item/ID/`。
- `OFFERS`: お得情報。`DEAL_GROUPS` と `DEAL_GENRES` を使う。
- 最後の項目の `}` のあとに `,` を足して、次の項目を追記する。コメント `/* ここにA8.netの提携案件… */` の直前に入れる。

PR商品1件の型（これをコピーして使う）:

```js
{
  id:"英数字とハイフン",
  title:"名前｜ひとこと説明",
  category:"housing",            // CATSのid
  kind:"pr", type:"PR・商品",
  desc:"カードと詳細の冒頭に出る短い説明（素材の事実だけ）",
  points:["要点1","要点2"],
  body:["段落1","段落2"],
  steps:["手順1","手順2","手順3"],
  caution:"申し込む前に確認すること。条件は変わる場合があると書く",
  image:"assets/xxx.jpg", alt:"写真の説明",
  tags:"検索用の言葉 スペース区切り",
  url:"https://公式URL",         // 素材の公式URLをそのまま（リンクマネージャーが自動置換する）
  cta:"○○公式サイトを見る", sourceName:"○○公式サイト", checked:"素材の日付 か 空文字",
  pr:true, added:"今日の日付", pop:50,
  shop:"提供元（運営会社）"
}
```

PRでない便利情報は `kind:"info"`（または `free`/`ai`）、`pr:false`、`type` を「便利情報」などにする。出典は公的機関の公式URL。

文面のルール:
- 条件は事実として淡々と書く。体験談・説教・煽りは書かない。
- 素材の数字は書き換えない（税込・最短・上限などの言葉も残す）。
- `steps` は「公式サイトで確認する」といった一般的な手順にとどめ、事実を足さない。

画像のルール:
- 4:3に切り抜く（例: 1200×900、または 836×627）。`assets/` に置く。
- 写真の中身を Read で見て、商品に合うか、個人情報が写っていないかを確認する。
- 取得元URLを `assets/IMAGE-CREDITS.txt` の末尾に追記する。
- 合う写真がないときは、既存の写真か共通画像（`hero-kitchen.jpg`）を使い、そのことをコメントに書く。

Pythonで文字列を置き換えるときの注意: ループ変数に `id` という名前を使わない（組み込み関数と衝突して置換が空振りする）。置換のたびに `assert s.count(old)==1` で件数を確かめる。

### 5. 作り直しと手元の確認

```bash
cd /home/user/dougubako
node assets/tools/generate-item-pages.mjs --all 2>&1 | tail -8   # 「警告」が出たら対処する
git status --short | grep -v 'item/'
```

- 「完了: N件」が増えていること、`public/google65e1eb5e9045c453.html` があることを確かめる。
- 画面確認: `public/` を `python3 -m http.server 8765` で配信し、playwright（`require('playwright')`）で開く。外部の `8me.jp`・`cloudflareinsights`・`fonts` は route で abort してよい。新しいカードと個別ページが出るか、棚の件数が合うかを見る。
- 追加した個別ページが、リンク先の `item/ID/` と一致していること（IDの食い違いで「カードから飛べない」が起きる）。

### 6. コミットとプッシュ

- コミットメッセージは日本語で、変更点を箇条書きにする。末尾にセッションの指示にある署名の行を付ける。モデル名はコミットに書かない指示がある場合はそれに従う。
- 開発ブランチへプッシュ: `git push -u origin <ブランチ>`
- main へ反映: Addnessの指示に「mainにコミット＆プッシュ」とあり、ユーザーがその指示の実行を依頼したなら、`git push origin HEAD:main`（main が開発ブランチの手前にあれば fast-forward）。そうでなければ、プッシュ前にユーザーに確認する。force push はしない。
- PR は、ユーザーが頼んだときだけ作る。

### 7. 公開サイトで確認する

ビルド完了を待つ（Cloudflare Workers Builds）:

```bash
SHA=$(git rev-parse HEAD)
for i in $(seq 1 10); do r=$(gh api repos/kurashi-lab-2026/dougubako/commits/$SHA/check-runs --jq '.check_runs[]|.status+" "+(.conclusion//"")'); echo "$r"; case "$r" in completed*) break;; esac; sleep 20; done
```

`completed success` を確かめてから、公開サイトを調べる:

```bash
B=https://dougubako.kurashi-lab-2026.workers.dev
# 新しい個別ページが開く・タグがある・PR表記（sponsored）がある
for id in ID1 ID2; do curl -s -o /tmp/p.html -w "$id %{http_code}\n" $B/item/$id/; grep -c owsLjYmoyuqcd0jhghby /tmp/p.html; grep -c 'rel="sponsored' /tmp/p.html; done
# タグが全ページにある（N/Nになること）
n=0;t=0; for f in $(find public -name index.html | sed 's#^public##; s#index.html$##'); do t=$((t+1)); curl -s "$B$f" | grep -q owsLjYmoyuqcd0jhghby && n=$((n+1)); done; echo "$n / $t"
# 確認ファイル（.htmlなしのURLへ307で転送されるのは正常。-L で中身を見る）
curl -sL -w ' %{http_code}\n' $B/google65e1eb5e9045c453.html
# Amazonプライムの確認日が出ていない（0になること）
curl -s $B/item/amazon-prime-trial/ | grep -c '2026/12/18確認'
# サイトマップの件数
curl -s $B/sitemap.xml | grep -c '<loc>'
```

写真の差し替えのときは、公開側の画像をダウンロードして、手元のファイルと `cmp` で同一か確かめる。

### 8. 結果をAddnessに記録する

`add_comment` を使い、**その指示のコメントを親にして返信**する（`parent_id` に指示コメントのID）。本文の型:

```
反映結果（日付）

（ZIPを受け取れたか。受け取れなかった場合は、何をもとに反映したか）

やったこと
・…（追加した件数・棚・変更点。各項目の公式URL・PR表記・確認日の扱い）
・mainへプッシュ（コミット xxxxxxx）。Cloudflare Workers Buildsは成功

公開サイトで確かめたこと
・新しい個別ページが開く（ID一覧）
・リンクマネージャーのタグが全N ページにある
・Search Console確認ファイルが開き、中身も正しい
・Amazonプライム記事に「2026/12/18確認」は出ていない

モカへの確認・お願い（あれば）
・画像を流用した件、表記の選択、公式サイトを直接確認していない点 など

Claude Codeより
```

- 末尾の署名は必ず「Claude Codeより」。
- 事実だけを書く。確かめていないことは「確認していない」と書く。
- 失敗したこと・できなかったことも隠さず書く。

### 9. ユーザーへの最終報告

短く、「やったこと／公開サイトで確かめたこと／確認してほしいこと」の順にまとめる。ほかに未実行の指示があれば、実行していないことと一緒に伝える。

## つまずきやすい点（過去の実例）

| 症状 | 原因と対処 |
|---|---|
| スクリプトを動かしたらタグや確認ファイルが消えた | `public/` を手で編集していた。必ず元の `index.html` とスクリプトの側を直す |
| ZIPが見つからない | 通常ない。指示の代替手順か素材で進める。素材がなければ作業せずに聞く |
| 公開サイトに接続できない（403） | 環境のネット許可に `dougubako.kurashi-lab-2026.workers.dev` がない。`update_environment` で追加を提案 |
| カードから個別ページへ飛べない | カードのリンク先IDと、`item/ID/` のIDの食い違い。`id` をそろえる |
| 置換が空振りした | Pythonの変数名 `id` の衝突。`assert` で件数を確かめる |
| 「checked がありません」の警告が出る | `checked:""` の項目では正常。画面の表示には影響しない |
| 確認ファイルのURLが307になる | Cloudflareの初期設定で `.html` なしのURLへ転送される。以前からある挙動 |
| 画像のURLが取れない | Pexelsの検索ページは自動アクセスを弾く。ユーザーが渡した `images.pexels.com` のURLを使う |

---

# 確認役モード（モカが作り、Claudeが確認する場合）

今は安全側の運用。モカ（Muse）が作業し、Claudeは確認だけをする。モカが慣れて流れが安定したら、段階的に緩める（下の「緩めていく順番」）。

## 運用ルール（モカにも同じものを渡す）

1. モカが作業するブランチ名は `moka/instruction-番号`（番号は、Addnessに若さんが書いた「Claude Codeへの指示N」のN）。番号のない作業はしない。
2. コミットメッセージの先頭に「【モカ】」を付ける（GitHub上では若さんの操作として記録されるため、見分けるための印）。
3. **モカは main に入れない。** ブランチにプッシュして、Addnessのその指示のコメントに返信で「ブランチ名・何を変えたか」を書く。
4. Claudeが確認し、若さんがOKしたら main に入れる。サイトに載るのは main に入ったものだけ。
5. 手順は「作業手順」の1〜9と同じ。違うのは、6（プッシュ）のあとに main へ入れず、確認を待つ点。

## Claudeが確認する手順

1. Addnessのその指示コメントと、モカの返信（ブランチ名）を読む。ブランチ名の番号が、実在する指示と合っているか見る。
2. 公開前の確認を流す（読み取りのみ。サイトにもmainにも触らない）:
   ```bash
   cd /home/user/dougubako && git fetch -q origin
   python3 -I .claude/skills/kurashi-update/check_branch.py . origin/moka/instruction-N origin/main
   ```
   - NGが1件でもあれば、main に入れない。モカにAddnessで直す点を伝える。
   - 「注意」は意味を読んで判断する（例: PR商品の確認日が空なのは、公式サイトを直接確認していない扱いで、正常）。
3. 出力の「7. 文面の読み合わせ用」を、素材のコメントと並べて読む。素材にない数字・条件・「人気」などの推測が入っていないか見る。
4. 写真が増えていれば、`assets/` の新しい画像を Read で開き、商品に合うか・個人情報が写っていないかを見る。
5. 結果を、若さんに短く報告する（「main に入れてよい／直す点がある」）。若さんがOKしたら、main に入れる（fast-forward。force pushはしない）。
6. main に入れたあと、公開後の確認を流す（ビルド成功を待ってから）:
   ```bash
   python3 -I .claude/skills/kurashi-update/check_site.py /home/user/dougubako
   ```
7. 結果をAddnessのその指示のコメントに返信する（「作業手順」の8の型）。署名は「Claude Codeより」。

## 確認の濃さ（2026-12-20 若さんが「減らせるところは減らす」と了承）

指示7〜10で、確認に問題が出ない状態が4回続いた（見つけた問題は、重複ID・写真名・Claudeが書いた指示の書き間違いで、モカの作業の誤りではなかった）。そこで、次のように軽くする。

**毎回やる（軽くしない）**
- `check_branch.py`（NGが1件でもあれば main に入れない）
- 禁止の言葉（人気・おすすめ・安心・激安・最大級・体験談・効果の断定）と、A8の数字（報酬額・EPC・確定率・管理画面URL）を検索する
- 追加したIDが既存と重複していないか（`grep 'id:"ID"'`）
- 公開後に `check_site.py`
- 若さんが言葉で「OK」と言ってから main に入れる。画面の確認ボタンだけでは入れない

**省いてよい**
- 素材の文と本文の1行ずつの突き合わせ。ただし、素材が確認済みで、モカがそのまま写しただけのときに限る。数字・料金・条件・期間だけは抜き出して見る
- 写真名や alt の細かい見直し（`check_branch.py` がOKなら省く）

**全部確認に戻す条件**
- 新しい棚を作るとき
- サプリ・遺伝子検査・医療・お金に関わる商品のとき
- モカが素材を新しく作ったとき（公式ページが開けなかった件は、若さんに画面を見てもらう）
- `check_branch.py` がNGを出したとき
- Claudeが書いた指示は、モカに渡す前に、公式ページと突き合わせる（指示9の「ペイジー」は、Claudeの指示の書き間違いだった）

## 緩めていく順番（若さんが決める。安定してから）

1. 今: モカ→ブランチ、Claude→確認、若さん→OKでmainへ
2. 確認に問題が出ない状態が続いたら: 確認がNG 0件なら、Claudeが main に入れてよい（若さんには事後報告）
3. さらに安定したら: モカが main に入れ、Claudeは公開後の確認（check_site.py）だけをする
4. どの段階でも、NGが出たら1つ前の段階に戻す
