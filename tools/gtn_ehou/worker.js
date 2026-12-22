/**
 * @version v0008 | 2026-12-22 | ガーデンテラス長崎ホテル&リゾート 恵方巻きオードブル 予約フォーム送信Worker | Cloudflare Workers
 *
 * フォーム(HTML)からのJSONを受け取り、Brevoで
 *   ①担当者へ通知 ②予約者へ確認メール(自動返信) ③任意でコンタクト登録。
 * さらに2週間に1回（水曜 9:00）、稼働確認メールを送る(Cron Trigger)。
 * ※ hfi_daiko/worker.js と同じ構成。メール本文は旧form-mailerと同じテキスト形式。
 *
 * 秘密情報は BREVO_API_KEY のみ： npx wrangler secret put BREVO_API_KEY
 */

var CONFIG = {
  // 管理者への通知先（旧form-mailerの「常に送信」と同じ）
  // 本番の通知先。テスト時は matsufuji@emanet.jp のみ・BCCなしにして再デプロイ（2026-12-11 テスト済み）
  TO: [
    "shigeru.goto@memolead.co.jp",
    "restaurant-tikusai@memolead.co.jp"
  ],
  CC: [],
  BCC: ["emaweb@emanet.jp"],
  FROM_NAME: "ガーデンテラス長崎ホテル&リゾート",
  FROM_EMAIL: "noreply@nfz33.com",        // ★ Brevo認証済みドメインのアドレス（hfi_daikoと同じ）
  ADMIN_SUBJECT: "【GTN】恵方巻に予約が入りました",
  // 管理側通知のReply-Toを予約者にするか（旧form-mailerは「設定しない」＝false）
  ADMIN_REPLY_TO_CUSTOMER: false,
  ALLOWED_ORIGINS: [
    "https://memolead-lp-665477084949.asia-northeast1.run.app"
  ],
  AUTO_REPLY: true,
  AUTO_REPLY_SUBJECT: "【ガーデンテラス長崎ホテル&リゾート】恵方巻のご予約ありがとうございました。",
  HOTEL_NAME: "ガーデンテラス長崎ホテル&リゾート",
  TEL: "0570-014-173",
  BREVO_LIST_ID: null,
  MONITOR_TO: "matsufuji@emanet.jp",
  MONITOR_START: "2026-12-23T00:00:00Z",  // 隔週の起点（UTC。日本時間 12/23(水) 9:00）。ここから2週間ごとに送る
  MONITOR_SUBJECT: "【自動稼働確認】恵方巻きオードブル 予約フォーム 正常稼働中",
  FORM_NAME: "ガーデンテラス長崎 恵方巻きオードブル 予約フォーム",
  FORM_URL: "https://memolead-lp-665477084949.asia-northeast1.run.app/public/_form/gtn_ehou.html",
  REQUIRED: ["name", "kana", "email", "tel"],
  // 商品・受取日（gtn_ehou.html の表示と必ず同じ内容にする）
  ITEMS: [
    { key: "qtyTenku", name: "天空巻きオードブル", price: 8000, max: 80 },
    { key: "qtyNankan", name: "恵方巻きオードブル 南関巻きセット", price: 10000, max: 20 }
  ],
  PICKUP_DATES: ["2月1日(月)", "2月2日(火)", "2月3日(水)"],
  PICKUP_TIME: "11:00〜20:00",
  PICKUP_PLACE: "鮨ダイニング 天空"
};

var BREVO_EMAIL = "https://api.brevo.com/v3/smtp/email";
var BREVO_CONTACT = "https://api.brevo.com/v3/contacts";
var COLOR = "#14284b";

// 更新前のフォーム（箱数のみ）を開いたままのお客様からの送信かどうか
function isOldForm(d) {
  return d.boxes !== undefined && CONFIG.ITEMS.every((it) => d[it.key] === undefined);
}

// 注文内容のチェック。問題があればエラー名、なければ null を返す（フォームを経由しない不正な値を弾くため）
function checkOrder(d) {
  if (isOldForm(d)) return /^[1-9]\d*$/.test(String(d.boxes)) ? null : "invalid boxes";
  if (!CONFIG.ITEMS.every((it) => Number.isInteger(d[it.key]) && d[it.key] >= 0 && d[it.key] <= it.max)) return "invalid quantity";
  if (CONFIG.ITEMS.every((it) => d[it.key] === 0)) return "no items";
  if (!CONFIG.PICKUP_DATES.includes(d.pickup)) return "invalid pickup";
  return null;
}

// 注文内容の行。合計金額はブラウザから受け取らず、ここの単価で計算する（金額の改ざん防止）
function buildOrder(d) {
  if (isOldForm(d)) return [["【恵方巻きオードブル】", `${d.boxes} 箱`]];
  const ordered = CONFIG.ITEMS.filter((it) => d[it.key] > 0);
  const total = ordered.reduce((sum, it) => sum + it.price * d[it.key], 0);
  return [
    ...ordered.map((it) => [`【${it.name}】`, `${d[it.key]} セット`]),
    ["【合計金額】", `${total.toLocaleString("ja-JP")}円（税込）`],
    ["【お受け取り日】", `${d.pickup} ${CONFIG.PICKUP_TIME}`],
    ["【お受け取り場所】", CONFIG.PICKUP_PLACE]
  ];
}

// 送信内容ブロック（管理側・お客様側で共通）。複数行の備考は2行目以降も全角スペースで字下げする
// 項目ごとに空行を1行入れて、見出しと値のまとまりを見分けやすくする
function buildDetail(d) {
  const indent = (v) => "　" + String(v ?? "").replace(/\r\n?/g, "\n").replace(/\n/g, "\n　");
  return [
    ["【名前】", indent(`${d.name}（${d.kana}）`)],
    ["【メールアドレス】", indent(d.email)],
    ["【電話番号】", indent(d.tel)],
    ...buildOrder(d).map(([label, value]) => [label, indent(value)]),
    ["【備考】", indent(d.note || "")]
  ].map((item) => item.join("\n")).join("\n\n");
}

// テキスト本文をHTML版にも変換する（HTML表示のメールソフトでも改行が崩れないようにするため）
function textToHtml(text) {
  const esc = String(text).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
  return `<div style="font-family:sans-serif;font-size:14px;line-height:1.5;color:#222;">${esc.replace(/\n/g, "<br>")}</div>`;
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
      const d = await request.json();
      for (const k of CONFIG.REQUIRED) if (!d[k]) return json({ ok: false, error: `missing ${k}` }, 400);
      const orderError = checkOrder(d);
      if (orderError) return json({ ok: false, error: orderError }, 400);

      const validEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || ""));
      const emailOk = validEmail(d.email);   // 不正なメールでも担当者通知だけは必ず届くようにする
      const sender = { name: CONFIG.FROM_NAME, email: CONFIG.FROM_EMAIL };
      const headers = { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", "accept": "application/json" };
      const detail = buildDetail(d);

      const adminText = [
        "以下送信内容です。",
        "------------------------",
        detail
      ].join("\n");

      const adminBody = {
        sender, to: [].concat(CONFIG.TO).map((e) => ({ email: e })),
        subject: CONFIG.ADMIN_SUBJECT,
        textContent: adminText,
        htmlContent: textToHtml(adminText)
      };
      if (CONFIG.ADMIN_REPLY_TO_CUSTOMER && emailOk) adminBody.replyTo = { email: d.email, name: d.name };
      if (CONFIG.CC.length) adminBody.cc = CONFIG.CC.map((e) => ({ email: e }));
      if (CONFIG.BCC.length) adminBody.bcc = CONFIG.BCC.map((e) => ({ email: e }));

      const adminRes = await fetch(BREVO_EMAIL, { method: "POST", headers, body: JSON.stringify(adminBody) });
      const adminResult = await adminRes.json().catch(() => ({}));

      let autoReplyOk = null;
      if (CONFIG.AUTO_REPLY && emailOk) {
        const custText = [
          `${d.name}様`,
          "",
          `${CONFIG.HOTEL_NAME}の恵方巻きの`,
          "ご予約ありがとうございました。",
          "",
          "後ほど担当者より以下の電話番号から確認のご連絡をいたします。",
          `${CONFIG.HOTEL_NAME} ${CONFIG.TEL}`,
          "",
          "以下、送信内容です。",
          "※このメールは自動で送信されています。",
          "※このメールには返信できません。",
          "----------------",
          detail,
          "----------------"
        ].join("\n");
        const cr = await fetch(BREVO_EMAIL, { method: "POST", headers, body: JSON.stringify({ sender, to: [{ email: d.email, name: d.name }], subject: CONFIG.AUTO_REPLY_SUBJECT, textContent: custText, htmlContent: textToHtml(custText) }) });
        autoReplyOk = cr.ok;
      }

      if (CONFIG.BREVO_LIST_ID && d.email) {
        await fetch(BREVO_CONTACT, { method: "POST", headers, body: JSON.stringify({ email: d.email, attributes: { NOM: d.name, SMS: d.tel }, listIds: [Number(CONFIG.BREVO_LIST_ID)], updateEnabled: true }) });
      }

      return json({ ok: adminRes.ok, autoReply: autoReplyOk, ...adminResult }, adminRes.ok ? 200 : 500);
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
    const escM = (s) => String(s ?? "").replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]));
    const formLink = CONFIG.FORM_URL
      ? `<p style="font-size:13px;color:#555;">対象フォーム：<a href="${escM(CONFIG.FORM_URL)}" style="color:${COLOR};">${escM(CONFIG.FORM_NAME || CONFIG.FORM_URL)}</a></p>`
      : "";
    const body = {
      sender: { name: CONFIG.FROM_NAME, email: CONFIG.FROM_EMAIL },
      to: [{ email: CONFIG.MONITOR_TO }],
      subject: CONFIG.MONITOR_SUBJECT,
      htmlContent: `<div style="font-family:sans-serif;line-height:1.8;color:#222;"><p>フォームのメール送信機能は<b>正常に稼働しています</b>。</p>${formLink}<p>この自動確認メールが2週間に1回（水曜 9:00頃）届いていれば正常です。届かない回があれば要確認。</p><p style="font-size:12px;color:#888;">自動送信／${now} UTC</p></div>`
    };
    ctx.waitUntil(fetch(BREVO_EMAIL, { method: "POST", headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", "accept": "application/json" }, body: JSON.stringify(body) }));
  }
};
