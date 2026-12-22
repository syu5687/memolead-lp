# ガーデンテラス長崎ホテル&リゾート 恵方巻きオードブル 予約フォーム

- @version v0004 | 2026-12-22（2027年チラシに合わせて商品2種の注文数・合計金額・受取日を追加）
- v0003 | 2026-12-22（稼働確認メールを隔週水曜9:00で開始。受付開始 OPEN: true）
- v0002 | 2026-12-11（_form の1ファイル構成に合わせて作り直し・配色を墨／朱に変更）
- 配置先：`/public/_form/gtn_ehou.html`（1ファイル完結・CSSはHTML内の<style>）
- Worker：`/tools/gtn_ehou/`（.htaccess で Web 公開を拒否、.gitignore で .wrangler/ 等を除外。tools/imari-seijin と同じ形）
- 公開URL（push後）：https://memolead-lp-665477084949.asia-northeast1.run.app/public/_form/gtn_ehou.html
- 構成：Cloud Run（フォーム設置）＋ Cloudflare Worker `memolead-gtn-ehou` ＋ Brevo（担当者通知＋自動返信）
- ベース：`/public/hfi_daiko/`（同じWorker構成）
- 元資料：去年のチラシ・form-mailer設定（今年のチラシが届いたら項目・文言を見直す）

## ファイル
| ファイル | 内容 |
|---|---|
| _form/gtn_ehou.html | フォーム本体（noindex・GTM-KG9CZ8Q4）。チラシ画像は gt-nagasaki.jp のWordPress上の eho.jpg を直接表示 |
| tools/gtn_ehou/worker.js | Brevo送信Worker（担当者通知・自動返信・隔週の稼働確認メール） |
| tools/gtn_ehou/wrangler.toml | Worker設定（Cron=毎週水曜JST 9:00に起動し、worker.js側で隔週に間引く。停止は `crons = []`） |
| tools/gtn_ehou/.htaccess | Require all denied（Cloud Runはリポジトリ全体を配信するため必須） |
| tools/gtn_ehou/.gitignore | .wrangler/・.dev.vars・.env を除外 |

## 項目
1. お名前（必須）
2. フリガナ（必須）
3. メールアドレス（必須）
4. 電話番号（必須）
5. ご注文数（必須・2商品の合計で1セット以上。−／＋ボタンまたは数字入力。全角数字も可）
   - 天空巻きオードブル 8,000円（税込）：1回の注文の上限80
   - 恵方巻きオードブル 南関巻きセット 10,000円（税込）：1回の注文の上限20
6. お受け取り日（必須・2月1日(月)／2月2日(火)／2月3日(水) から1つ）
7. 備考（任意）

- 商品名・価格・上限・受取日は gtn_ehou.html と worker.js の `CONFIG.ITEMS`／`PICKUP_DATES` の両方にある。変更時は必ず両方直す。
- 上限は1回の注文に対するもの。累計の在庫管理はしていない（限定数に達したら手動で対応）。
- フォームの項目を変えたときは Worker を先にデプロイし、その後に HTML を push する。

## 受付開始（gtn_ehou.html の CONFIG.OPEN）
```js
OPEN: true,   // 受付中。false にすると準備中（フォームは表示、送信ボタンは「ただいま準備中です」で押せない）
```
- 受付開始は必ず Worker デプロイ後に。

## 売り切れ表示（gtn_ehou.html の CONFIG.SOLD_OUT）
```js
SOLD_OUT: false,   // true にすると チラシに黒の半透明＋「sold out」、フォームを非表示にして受付終了メッセージを表示
```
- HTMLだけの変更なので Worker 再デプロイ不要。

## メール
- 管理側：件名「【GTN】恵方巻に予約が入りました」／Reply-Toなし（旧form-mailerと同じ。予約者に変える場合は worker.js の `ADMIN_REPLY_TO_CUSTOMER: true`）
- 通知先 `CONFIG.TO`：shigeru.goto@memolead.co.jp・restaurant-tikusai@memolead.co.jp／BCC：emaweb@emanet.jp（本番設定。2026-12-11 に matsufuji 宛てでテスト送信済み）
- 自動返信：件名「【ガーデンテラス長崎ホテル&リゾート】恵方巻のご予約ありがとうございました。」
- 本文はテキスト形式（旧form-mailerと同じ文面）。HTML版も同じ内容で同時に送信。
- 稼働確認メール：隔週水曜9:00（起点は worker.js の `CONFIG.MONITOR_START`）。停止は wrangler.toml を `crons = []` にして再デプロイ。送信先 `MONITOR_TO`：matsufuji@emanet.jp

## Worker デプロイ（初回のみ）
```bash
cd tools/gtn_ehou
npx wrangler deploy
npx wrangler secret put BREVO_API_KEY   # 既存フォームと同じキー
```
- deploy 後に表示される URL が `https://memolead-gtn-ehou.mk-cbe.workers.dev` と一致するか確認。違う場合は gtn_ehou.html の `CONFIG.ENDPOINT` を書き換える。
- 通知先などを変更したら `npx wrangler deploy`。

## 計測
GTMのコンテナタグのみ（_formの他ページと同じ）。送信完了のCV計測は設定しない。
