# ホテルフラッグス諫早 幹事おまかせサポートプラン 申込フォーム

- @version v0010 | 2026-12-11（Worker一式を public/hfi_daiko/ から tools/hfi_daiko/ へ移動。公開URLからWorkerのソースが見えていたため）
- 配置先：ページ `/public/hfi_daiko/`（index.html・_assets・.htaccess）／Worker `/tools/hfi_daiko/`（このREADMEもここ）
- 公開URL（push後）：https://memolead-lp-665477084949.asia-northeast1.run.app/public/hfi_daiko/
- 構成：Cloud Run（フォーム設置）＋ Cloudflare Worker `memolead-hfi-daiko` ＋ Brevo（担当者通知＋自動返信）
- ベース：`/public/bridal-ring/`（同じ書き方・同じWorker構成）
- 元資料：チラシ「料理・飲み放題込み 幹事おまかせサポートプラン（20名様以上）」

## ファイル
| ファイル | 内容 |
|---|---|
| public/hfi_daiko/index.html | フォーム本体（noindex・GTM-KG9CZ8Q4・文字サイズ切替なし） |
| public/hfi_daiko/_assets/img/flyer.jpg | チラシ画像（フォーム最上部に表示。差し替え時は同名で上書き） |
| public/hfi_daiko/_assets/css/form.css | フォームのCSS（変更したら index.html の `?v=` を上げてキャッシュ更新） |
| tools/hfi_daiko/worker.js | Brevo送信Worker（担当者通知・自動返信・隔週の稼働確認メール） |
| tools/hfi_daiko/wrangler.toml | Worker設定（Cron=毎週水曜JST 9:00に起動し、worker.js側で隔週に間引く。停止は `crons = []`） |
| tools/hfi_daiko/.htaccess | Require all denied（Cloud Runはリポジトリ全体を配信するため必須） |
| tools/hfi_daiko/.gitignore | .wrangler/・.dev.vars・.env を除外 |
| public/hfi_daiko/.htaccess | HTMLキャッシュ無効化 |

## 会場
ホテルフラッグス諫早／〒854-0004 長崎県諫早市金谷町8-7／TEL 0957-22-3360（宴会予約担当／9:00〜18:00）

## 項目
1. サポートプラン（ライト／スタンダード／プレミアム／相談して決めたい・必須）
2. お料理（ビュッフェ／卓盛り／会席／相談して決めたい・必須）… 選んだプランのお一人様料金を表示
3. ご利用シーン（チラシの7シーン＋その他・必須）
4. 人数（必須・20名以上）（料金の目安は `CONFIG.SHOW_ESTIMATE` で表示切替。現在 false＝非表示）
5. 開催希望日 第1希望（必須）・第2希望（任意）／開始希望時間（任意・11:00〜20:00の30分刻み＋未定）
6. 団体名・会社名（任意）／幹事様のお名前・電話・メール（必須）
7. ご質問・ご要望（任意）
- 概要枠（.notice／.info）は `hidden` で非表示中。再表示するときは index.html の2か所の `hidden` を外す。

## 料金の差し替え（index.html の CONFIG.PLANS）
```js
{ id: "light", name: "ライトサポート", ..., prices: { buffet: 6600, takumori: 7700, kaiseki: 8800 } }
```
- HTMLだけの変更なので Worker 再デプロイ不要。
- 開催希望日の最短日は `CONFIG.MIN_DAYS_AHEAD`（現在1＝明日以降）。ホテル側の受付締切が決まれば変更。

## Worker デプロイ（初回のみ）
```bash
cd tools/hfi_daiko
npx wrangler deploy
npx wrangler secret put BREVO_API_KEY   # 既存フォームと同じキー
```
- deploy 後に表示される URL が `https://memolead-hfi-daiko.mk-cbe.workers.dev` と一致するか確認。違う場合は index.html の `CONFIG.ENDPOINT` を書き換える。
- 通知先 `CONFIG.TO`：kazu.hasegawa@memolead.co.jp／BCC：emaweb@emanet.jp。稼働確認メール `MONITOR_TO`：matsufuji@emanet.jp（隔週水曜9:00。起点は `CONFIG.MONITOR_START`）。変更したら `npx wrangler deploy`。

## 計測
送信成功時に `dataLayer.push({event:"hfi_daiko_submit", form_name, plan, course, people, value, currency:"JPY"})`。
value は料金の目安（税込合計）。GTMでこのカスタムイベントをトリガーにGA4 `generate_lead`／Google広告CVを設定する。
