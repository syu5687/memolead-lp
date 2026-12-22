/**
 * @version v0005 | 2026-12-22 | ロイヤルチェスター佐賀 成人式振袖展示会 お問い合わせフォーム送信Worker（来館日を1/22〜1/25の4日に限定・日ごとの時間帯） | Cloudflare Workers
 *
 * ftk-amu05 の Worker と同じ構成（form-mailer からの置き換え）。
 * フォーム(HTML)からのJSONを受け取り、Brevoで
 *   ①管理者へ投稿通知 ②お客様へ自動返信（メールアドレスの入力があるときだけ）。
 * さらに2週間に1回（水曜 9:00）、稼働確認メールを送る(Cron Trigger)。
 *
 * 秘密情報： npx wrangler secret put BREVO_API_KEY
 *           npx wrangler secret put TEST_KEY（受付前のテスト送信用の合言葉）
 * 通知先・送信元・文言はこの CONFIG で管理（vars 不要）。
 */

var CONFIG = {
  // ★受付スイッチ。false の間は「テスト用の合言葉（TEST_KEY）付きの送信」以外はすべて拒否する。
  //   テストが終わったら true にして npx wrangler deploy する。
  OPEN: true,
  // 管理者への通知先（form-mailer の「送信先メールアドレス」と同じ）
  TO: ["kawakami-toru@memolead.co.jp"],
  CC: [],
  BCC: ["emaweb@emanet.jp"],              // 会社共有
  // 受付前ロック中（OPEN: false）の合言葉付きテスト送信は、管理者宛てをここだけに送る（先方に届かないように）
  TEST_TO: ["matsufuji@emanet.jp"],       // ★ テストを受け取るアドレス
  FROM_NAME: "ロイヤルチェスター佐賀",
  FROM_EMAIL: "noreply@nfz33.com",         // ★ Brevo認証済みドメインのアドレス
  ADMIN_SUBJECT: "【RCS】成人式振袖展示会に問い合わせがありました",
  USER_SUBJECT: "ロイヤルチェスター佐賀成人式振袖展示会へのお問い合わせありがとうございます",
  // お客様が自動返信メールに「返信」したときの宛先（空なら設定しない＝noreply宛てになる）
  USER_REPLY_TO: "",
  ALLOWED_ORIGINS: [                       // 受付を許可するオリジン（設置元のみ）
    "https://memolead-lp-665477084949.asia-northeast1.run.app"
  ],
  MONITOR_TO: "matsufuji@emanet.jp",       // ★ 稼働確認メール宛先（管理側のみ）
  MONITOR_START: "2026-12-23T00:00:00Z",   // 隔週の起点（UTC。日本時間 12/23(水) 9:00）。ここから2週間ごとに送る
  MONITOR_SUBJECT: "【自動稼働確認】RCS成人式振袖展示会 お問い合わせフォーム 正常稼働中",
  FORM_NAME: "ロイヤルチェスター佐賀 成人式振袖展示会 お問い合わせフォーム",
  FORM_URL: "https://memolead-lp-665477084949.asia-northeast1.run.app/public/rcs_seijin/",
  // お問い合わせ内容（フォームの value → メールに出す表示名）。ここにない value は受け付けない。
  INQUIRIES: { visit: "来館問い合わせ", consult: "予定が合わない方はいつでも相談" },
  // 来館できる日と、日ごとの時間帯。ここにない日付・時間は受け付けない。
  // ★ 変更するときはフォーム側（_assets/js/form.js の FORM_CONFIG.SCHEDULE）も同じ内容にする
  SCHEDULE: {
    "2027-01-22": ["10:00〜", "12:30〜", "15:00〜"],
    "2027-01-23": ["9:00〜", "11:30〜", "14:00〜", "16:30〜"],
    "2027-01-24": ["9:00〜", "11:30〜", "14:00〜", "16:30〜"],
    "2027-01-25": ["10:00〜", "12:30〜", "15:00〜"]
  }
};

var BREVO_EMAIL = "https://api.brevo.com/v3/smtp/email";
var WEEK = ["日", "月", "火", "水", "木", "金", "土"];

// 日本時間の「今日」を YYYY-MM-DD で返す（Worker は UTC で動くため、日付判定のずれを防ぐ）
function todayJST() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowOrigin = CONFIG.ALLOWED_ORIGINS.includes(origin) ? origin : CONFIG.ALLOWED_ORIGINS[0];
    const cors = {
      "Access-Control-Allow-Origin": allowOrigin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...cors } });

    try {
      if (!env.BREVO_API_KEY) return json({ ok: false, error: "BREVO_API_KEY 未設定" }, 500);
      // 設置元以外のサイトからの送信は受け付けない
      if (!CONFIG.ALLOWED_ORIGINS.includes(origin)) return json({ ok: false, error: "forbidden" }, 403);
      const d = await request.json();

      // 受付前ロック：OPEN が false の間は、合言葉が一致する送信だけ通す
      const isTest = !CONFIG.OPEN;
      if (isTest && (!env.TEST_KEY || d.testKey !== env.TEST_KEY)) return json({ ok: false, error: "closed" }, 403);

      // スパム対策：人には見えない欄（website）に入力があれば、成功したふりをして何も送らない
      if (d.website) return json({ ok: true });

      // 画面のチェックを通らずに直接送られる場合に備え、サーバー側でも値を確かめる
      const s = (v, max) => String(v ?? "").trim().slice(0, max);
      const inquiryLabel = CONFIG.INQUIRIES[d.inquiry];
      if (!inquiryLabel) return json({ ok: false, error: "invalid inquiry" }, 400);

      let visitDateLabel = "", visitTime = "", consult = "";
      if (d.inquiry === "visit") {
        // 来館希望日：SCHEDULE にある日だけ、かつ過ぎた日は不可。時間はその日の時間帯の中から
        const vd = s(d.visitDate, 10);
        const times = Object.prototype.hasOwnProperty.call(CONFIG.SCHEDULE, vd) ? CONFIG.SCHEDULE[vd] : null;
        if (!times || vd < todayJST()) return json({ ok: false, error: "invalid visitDate" }, 400);
        const dt = new Date(vd + "T00:00:00Z");
        visitDateLabel = `${dt.getUTCFullYear()}年${dt.getUTCMonth() + 1}月${dt.getUTCDate()}日（${WEEK[dt.getUTCDay()]}）`;
        visitTime = s(d.visitTime, 20);
        if (!times.includes(visitTime)) return json({ ok: false, error: "invalid visitTime" }, 400);
      } else {
        consult = s(d.consult, 2000);
        if (!consult) return json({ ok: false, error: "missing consult" }, 400);
      }

      const sei = s(d.sei, 30), mei = s(d.mei, 30), seiKana = s(d.seiKana, 30), meiKana = s(d.meiKana, 30);
      if (!sei || !mei || !seiKana || !meiKana) return json({ ok: false, error: "missing name" }, 400);
      // 全角数字→半角、ハイフン等を除去してから桁数を確認（メールにも数字だけで載せる）
      const telDigits = String(d.tel ?? "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^\d]/g, "");
      if (!/^0\d{9,10}$/.test(telDigits)) return json({ ok: false, error: "invalid tel" }, 400);
      const email = s(d.email, 254);
      if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) return json({ ok: false, error: "invalid email" }, 400);
      const note = s(d.note, 2000);

      const fullName = `${sei} ${mei}`;
      // form-mailer の %%_ALL_FORM_DATA_%% に相当する一覧（入力のない項目は出さない）
      const rows = [
        ["お問い合わせ内容", inquiryLabel],
        ["来館希望日", visitDateLabel],
        ["来館希望時間", visitTime],
        ["ご相談内容", consult],
        ["名前", fullName],
        ["ふりがな", `${seiKana} ${meiKana}`],
        ["電話番号", telDigits],
        ["メールアドレス", email],
        ["その他、ご相談内容など", note]
      ].filter(([, v]) => v);
      // 元の form-mailer と同じ詰めた形：見出しの次の行に値を2文字下げで並べ、項目の間に空行を入れない
      const allText = rows.map(([k, v]) => `【${k}】\n` + String(v).split("\n").map((l) => "  " + l).join("\n")).join("\n");

      const esc = (t) => String(t ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
      // プレーンテキストを、改行と行頭の字下げを保ったままHTMLメールにする（HTMLでは連続スペースが詰まるため &nbsp; に置き換える）
      // extraHtml はリンクなど、テキストから作れない部分を末尾に足すときに使う
      const toHtml = (text, extraHtml = "") => `<div style="font-family:sans-serif;font-size:14px;line-height:1.6;color:#222;max-width:640px;">${esc(text).replace(/^ +/gm, (m) => "&nbsp;".repeat(m.length)).replace(/\n/g, "<br>")}${extraHtml}</div>`;
      const sender = { name: CONFIG.FROM_NAME, email: CONFIG.FROM_EMAIL };
      const headers = { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", "accept": "application/json" };
      const send = (body) => fetch(BREVO_EMAIL, { method: "POST", headers, body: JSON.stringify(body) });
      const testMark = isTest ? "【テスト送信】" : "";

      // ① 管理者へ投稿通知（form-mailer の「管理者宛て投稿通知メール」と同じ文面）
      // 送信元フォームはURLをそのまま載せず、フォーム名の文字にリンクを付ける（URL直書きは届かなかった経緯があるため）。
      // リンク先はブラウザから送られた値ではなく CONFIG の固定URLにする（第三者が任意のURLを差し込めないように）
      const adminText = `以下内容です。\n-----------\n${allText}\n--------`;
      const srcLink = `<br><br>送信元フォーム：<a href="${esc(CONFIG.FORM_URL)}" style="color:#1a5fb4;">${esc(CONFIG.FORM_NAME)}</a>`;
      const adminBody = {
        sender,
        to: [].concat(isTest ? CONFIG.TEST_TO : CONFIG.TO).map((e) => ({ email: e })),
        subject: `${testMark}${CONFIG.ADMIN_SUBJECT}`,
        htmlContent: toHtml(adminText, srcLink),
        textContent: `${adminText}\n\n送信元フォーム：${CONFIG.FORM_NAME}` // テキスト版にはURLを載せない
      };
      if (!isTest && CONFIG.CC.length) adminBody.cc = CONFIG.CC.map((e) => ({ email: e }));
      if (!isTest && CONFIG.BCC.length) adminBody.bcc = CONFIG.BCC.map((e) => ({ email: e }));
      // 担当者がそのまま「返信」すればお客様に届くようにする（メールアドレスの入力があるときだけ）
      if (email) adminBody.replyTo = { email, name: fullName };
      const adminRes = await send(adminBody);
      if (!adminRes.ok) console.error("Brevo admin error", adminRes.status, await adminRes.text());

      // ② お客様へ自動返信（メールアドレスは任意項目なので、入力があるときだけ）
      let userOk = null;
      if (email) {
        const userText = `${fullName}様\n\n成人式振袖展示会への\nお問い合わせありがとうございました\n現在担当者が確認を行っております。\n\nご本人様確認を行わせて頂きたく、\n式場からお電話をさせて頂いております。\n後ほど担当者より確認のご連絡を致します。\n以下送信内容です。\n\n--------\n${allText}\n--------\n\nロイヤルチェスター佐賀`;
        const userBody = { sender, to: [{ email, name: fullName }], subject: `${testMark}${CONFIG.USER_SUBJECT}`, htmlContent: toHtml(userText), textContent: userText };
        if (CONFIG.USER_REPLY_TO) userBody.replyTo = { email: CONFIG.USER_REPLY_TO };
        const userRes = await send(userBody);
        userOk = userRes.ok;
        if (!userRes.ok) console.error("Brevo user error", userRes.status, await userRes.text());
      }

      // 管理者への通知が届けば受付成功（自動返信の失敗ではお客様にエラーを出さない）
      return json({ ok: adminRes.ok, user: userOk }, adminRes.ok ? 200 : 500);
    } catch (e) {
      return json({ ok: false, error: e.message }, 500);
    }
  },

  // 2週間に1回の稼働確認（Cron Trigger）。届いていれば Worker＋Brevo は正常。
  async scheduled(event, env, ctx) {
    if (!env.BREVO_API_KEY) return;
    // Cronは毎週水曜に起動するので、起点から奇数週目は送らずに終了して隔週にする
    const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    const weeks = Math.round((event.scheduledTime - Date.parse(CONFIG.MONITOR_START)) / WEEK_MS);
    if (weeks % 2 !== 0) return;
    const now = new Date().toISOString();
    const body = {
      sender: { name: CONFIG.FROM_NAME, email: CONFIG.FROM_EMAIL },
      to: [{ email: CONFIG.MONITOR_TO }],
      subject: CONFIG.MONITOR_SUBJECT,
      htmlContent: `<div style="font-family:sans-serif;line-height:1.8;color:#222;"><p>フォームのメール送信機能は<b>正常に稼働しています</b>。</p><p style="font-size:13px;color:#555;">対象フォーム：<a href="${CONFIG.FORM_URL}">${CONFIG.FORM_NAME}</a></p><p>この自動確認メールが2週間に1回（水曜 9:00頃）届いていれば正常です。届かない回があれば要確認。</p><p style="font-size:12px;color:#888;">自動送信／${now} UTC</p></div>`
    };
    ctx.waitUntil(fetch(BREVO_EMAIL, { method: "POST", headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", "accept": "application/json" }, body: JSON.stringify(body) }));
  }
};
