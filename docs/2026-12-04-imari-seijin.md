# 伊万里 成人式衣裳展示会 申込フォーム

@version v20261204-0001 | 2026-12-04

## 変更計画
- 目的：LPではなく来館希望申込の受付。通知先は mk@emanet.jp、自動返信あり。
- 新規：public/imari/seijin/index.html、imari/seijin/index.php、tools/imari-seijin/（Worker）。
- 既存のフォーム・共通Apache設定・DBの変更なし。DB保存なし。Brevoコンタクト登録なし。Cronなし。
- 指定URLの専用PHP入口からpublic内のHTMLを表示。既存URLの書き換えなし。
- Workerは独立。OPENフラグ、バックエンド検証、同一IPあたり5件/分、ハニーポット、最短入力時間、Brevo UUID冪等キー。
- 本番反映：Workerデプロイとsecret登録・サンドボックス検証後、対象ファイルだけcommit/pushしCloud Buildを確認。
- ロールバック：新規コミットをrevert。WorkerはOPEN=falseで受付停止可能。
- 完了条件：指定URL200、入力→確認→送信完了、Brevo形式受理。実メールの着信確認は別途。

## 仕様
- 伊万里：2027-01-22/23/24、山本：2027-01-23/24。
- 希望時間：10:00〜16:00、30分単位（定員管理・確約ではなく来館希望）。
- 会場、希望日、希望時間、氏名、ふりがな、電話、メール必須。相談内容任意。同意必須。
- 個人情報はメール送信にだけ利用。ログ・DB・ブラウザ永続ストレージへ保存しない。
- 自動返信に受付内容と予約未確定の説明。管理者通知が成功したときだけ受付成功。
- WorkerソースはWeb非公開にするため tools/imari-seijin/.htaccess で配信拒否。

## Worker
`tools/imari-seijin` で `npx wrangler deploy`。
必要secret：`BREVO_API_KEY`。`npx wrangler secret put BREVO_API_KEY` で入力（キーをGitやチャットへ貼り付けない）。
初期OPEN未設定は受付停止。wrangler.tomlのvarsで `OPEN=true`、`SANDBOX=false` を管理。停止する場合はOPEN=falseにして再デプロイ。
キーは既存同用途のものを使用。APIキー・申込者情報はログに出さない。

## 検証記録（2026-12-04）
- Worker単体テスト6件通過。JavaScript構文チェック・Wrangler dry-run通過。
- スマホ320px（文字特大）と390pxで横はみ出しなし。会場変更で希望日がリセットされ、会場別の日程になることを確認。
- Brevoキーを指定ローカルファイルからWorker secretへ直接登録。値の画面出力・Git保存なし。
- Brevo公式サンドボックスdropで担当者通知と自動返信が両方受理（HTTP 200、ok/user=true）。実メールは配信していない。
- Cloud Build成功後、指定URLのHTTP 200を確認。公開フォームから入力→確認→送信完了までサンドボックスでE2E通過。
- 最終状態：OPEN=true、SANDBOX=false。受信箱への実際の到達確認は未実施。

## 通知先追加（2026-12-04 / Worker v20261204-0002）
担当者通知のTo：
- mk@emanet.jp
- uragou-rin@memolead.co.jp
- rin.tvxq.102@icloud.com
- sakaiasa@memolead.com
- nishikawamino@memolead.com
申込者への自動返信先は入力されたメールアドレス。通知先追加に伴う実配信テストは行わず、モックテストで5宛先の一致を検証。

## 通知先追加・実配信テスト（2026-12-04 / Worker v20261204-0003）
- nishino-yuu@memolead.co.jpを追加。担当者通知は合計6宛先。
- 15:04 JST、テスト・予約不要と明記した申込を1件送信。Brevo受付成功、受付番号 f7e59030-bf49-4ae0-b2e4-1837aea703eb。
- mk@emanet.jp受信トレイで申込通知と自動返信の両方を確認。通知メールのToヘッダーで6宛先を確認。その他の宛先の受信箱は未確認。

## 希望時間・会員有無の変更（2026-12-04）
- 希望時間を10:00・12:00・14:00・16:00の4枠へ限定。画面とWorkerで同じ制限。
- メール欄の下に「メモリード互助会の会員の有無」を必須ラジオ（会員である／会員ではない）として追加。未選択の初期状態。
- 確認画面・担当者通知・申込者自動返信にも会員有無を表示。通知先6件は維持。
- ロールバック：当該コミットをrevert、旧Worker再デプロイ。DB変更なし。

## 通知先メール修正（2026-12-10）
担当者通知のsakaiasa@memolead.comをsakaiasa@memolead.co.jpへ修正。その他5宛先と申込者自動返信は維持。Worker v20261210-0001。

## 通知先メール修正（2026-12-10 / 2件目）
nishikawamino@memolead.comをnishikawamino@memolead.co.jpへ修正。その他5宛先と自動返信は維持。Worker v20261210-0002。

## 通知先2件差し替え（2026-12-15）
- sakaiasa@memolead.co.jp → sakai-asa@memolead.co.jp
- nishikawamino@memolead.co.jp → nishikawa-mino@memolead.co.jp
旧2件は現行設定から削除。他4宛先を維持し、合計6件。Worker v20261215-0001。実配信テストは行わない。

## 満枠の受付停止（v0005）
伊万里のみ1/22 14:00、1/23 12:00、1/24 10:00を選択肢から除外。Workerでも同じ3枠を拒否。山本は1/23・24とも全4枠を維持。
