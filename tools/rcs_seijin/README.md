# ロイヤルチェスター佐賀 成人式振袖展示会 LP（お問い合わせフォーム）

- @version v0004 | 2026-12-22（Worker一式とこのREADMEを public/rcs_seijin/ から tools/rcs_seijin/ へ移動。稼働確認メールを隔週水曜9:00に変更）
- v0003 | 2026-12-01（PCでもスマホと同じ幅（最大430px）で中央表示。背景画像はなし）
- v0002 | 2026-12-01（来館希望日を 2027/1/22〜1/25 の4日に限定し、日ごとに時間帯を変更）
- v0001 | 2026-12-01（form-mailer の埋め込みフォームを Brevo API 送信の自前フォームに置き換え）
- 配置先：ページ `/public/rcs_seijin/`（index.html・_assets・thanks）／Worker `/tools/rcs_seijin/`（このREADMEもここ）
- 公開URL：https://memolead-lp-665477084949.asia-northeast1.run.app/public/rcs_seijin/
- 構成：Cloud Run（LP設置）＋ Cloudflare Worker `memolead-rcs-seijin` ＋ Brevo（管理者通知＋お客様自動返信）。ftk-amu05 と同じ構成

## ファイル
| ファイル | 内容 |
|---|---|
| public/rcs_seijin/index.html | LP本体。フォームは末尾の `#rcsForm`（form-mailer の embed.js は削除済み） |
| public/rcs_seijin/_assets/css/form.css | フォーム・完了ページのCSS。修正したら index.html の `form.css?` の値を上げる |
| public/rcs_seijin/_assets/js/form.js | フォームのスクリプト（`FORM_CONFIG`：送信先・来館日と時間帯／項目の切り替え／送信／計測）。修正したら `form.js?` の値を上げる |
| public/rcs_seijin/thanks/index.html | 送信完了ページ（noindex） |
| tools/rcs_seijin/worker.js | Brevo送信Worker（管理者通知・お客様自動返信・隔週の稼働確認メール） |
| tools/rcs_seijin/wrangler.toml | Worker設定（Cron=毎週水曜JST 9:00に起動し、worker.js側で隔週に間引く。停止は `crons = []`） |
| tools/rcs_seijin/.htaccess | Require all denied（外部からの閲覧を拒否） |
| tools/rcs_seijin/.gitignore | .wrangler/・.dev.vars・.env を除外 |

## 項目（form-mailer と同じ）
1. お問い合わせ内容（必須）… `visit`＝来館問い合わせ／`consult`＝予定が合わない方はいつでも相談
2. 来館問い合わせのときだけ表示
   - 来館希望日（必須）… 下の4日からボタンで選択。過ぎた日は自動で表示されない（日本時間で判定）
   - 来館希望時間（必須）… 選んだ日の時間帯だけ表示

   | 日付 | 時間帯 |
   |---|---|
   | 2027/1/22（金） | 10:00〜／12:30〜／15:00〜 |
   | 2027/1/23（土） | 9:00〜／11:30〜／14:00〜／16:30〜 |
   | 2027/1/24（日） | 9:00〜／11:30〜／14:00〜／16:30〜 |
   | 2027/1/25（月） | 10:00〜／12:30〜／15:00〜 |

   4日とも過ぎると「来館問い合わせ」は選べなくなり、受付終了の案内が出る（相談は引き続き送信できる）。
3. 予定が合わない方…のときだけ表示：ご相談内容（必須）
4. 名前（姓・名）・ふりがな（せい・めい）・電話番号（必須）
5. メールアドレス・その他、ご相談内容など（任意）

日付・時間帯を変えるときは **form.js の `FORM_CONFIG.SCHEDULE` と worker.js の `CONFIG.SCHEDULE` の両方** を同じ内容に直す（Worker 側は設定にない日時を拒否するため）。form.js を直したら index.html の `form.js?` の値を上げ、worker.js を直したら `npx wrangler deploy`。

## メール
| | 宛先 | 差出人名 | 件名 |
|---|---|---|---|
| 管理者通知 | TO：kawakami-toru@memolead.co.jp／BCC：emaweb@emanet.jp | ロイヤルチェスター佐賀 | 【RCS】成人式振袖展示会に問い合わせがありました |
| お客様自動返信 | 入力されたメールアドレス（**未入力なら送らない**） | ロイヤルチェスター佐賀 | ロイヤルチェスター佐賀成人式振袖展示会へのお問い合わせありがとうございます |

- 本文は form-mailer の文面と同じ。`%%_ALL_FORM_DATA_%%` は入力のあった項目だけを【項目名】＋値で並べる。
- 管理者通知は、お客様がメールアドレスを入力した場合 Reply-To がお客様になる（そのまま返信できる）。
- 送信元アドレス：`noreply@nfz33.com`（Brevo認証済みドメイン）。

## 受付前ロック（worker.js の CONFIG.OPEN）
- `OPEN: true`（現在）：受付中。
- `OPEN: false`：合言葉（シークレット `TEST_KEY`）付きの送信だけ受け付ける。管理者通知は `TEST_TO` だけに届き、件名に【テスト送信】が付く。
- テスト送信：ページURLの末尾に `?test=合言葉` を付けて開き、送信する。
- 切り替え：値を変更 → `npx wrangler deploy`。

## Worker デプロイ（初回）
`tools/rcs_seijin` フォルダで実行：
```bash
npx wrangler deploy
```
```bash
npx wrangler secret put BREVO_API_KEY
```
```bash
npx wrangler secret put TEST_KEY
```
デプロイ時に表示されたURL（`https://memolead-rcs-seijin.〜.workers.dev`）が form.js の `ENDPOINT` と一致しているか確認する。

## 計測
- 送信成功時 `rcs_seijin_submit`（form_name, inquiry）を dataLayer に送り、`./thanks/` へ移動。
- 完了ページでは、フォームから来た場合だけ `rcs_seijin_thanks_view`（inquiry）を送る。
- 広告のCVはどちらか **一方** に設定する（両方だと二重計上）。form-mailer 時代の CV 設定（form-mailer の完了画面・URL等）が GTM にあれば差し替えが必要。

## スパム対策
- 設置元（ALLOWED_ORIGINS）以外からの送信は拒否。
- 見えない入力欄（website）に入力がある送信は、成功を返すがメールは送らない。
