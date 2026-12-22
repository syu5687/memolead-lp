/**
 * @version v0006 | 2026-12-22 | ホテルフラッグス諫早 幹事おまかせサポートプラン 申込フォーム送信Worker | Cloudflare Workers
 *
 * フォーム(HTML)からのJSONを受け取り、Brevoで
 *   ①担当者へ通知 ②申込者へ受付確認(自動返信) ③任意でコンタクト登録。
 * さらに2週間に1回（水曜 9:00）、稼働確認メールを送る(Cron Trigger)。
 * ※ bridal-ring/worker.js と同じ構成。違いは CONFIG と本文の文言・色のみ。
 *
 * 秘密情報は BREVO_API_KEY のみ： npx wrangler secret put BREVO_API_KEY
 * 通知先・送信元・文言はこの CONFIG で管理（vars 不要）。
 */

var CONFIG = {
  // 管理者への通知先（★テスト中は社内アドレスのみ。本番化の際にホテル側アドレスを追加して再デプロイ）
  TO: [
    "kazu.hasegawa@memolead.co.jp"
  ],
  CC: [],                                 // CC（複数可）
  BCC: ['emaweb@emanet.jp'],                                // BCC（複数可）
  FROM_NAME: "ホテルフラッグス諫早",
  FROM_EMAIL: "noreply@nfz33.com",        // ★ Brevo認証済みドメインのアドレス（bridal-ringと同じ）
  ADMIN_SUBJECT: "幹事おまかせサポートプランに申し込みがありました",   // 管理側通知の件名（固定）
  ALLOWED_ORIGINS: [                      // 受付を許可するオリジン（設置元のみ）
    "https://memolead-lp-665477084949.asia-northeast1.run.app"
  ],
  AUTO_REPLY: true,
  // 署名（管理側通知・自動返信の末尾に表示。1行ずつ）
  SIGNATURE: ["ホテルフラッグス諫早", "〒854-0004 長崎県諫早市金谷町8-7", "Tel. 0957-22-3360", "© Hotel Flags Isahaya"],
  AUTO_REPLY_SUBJECT: "【ホテルフラッグス諫早】幹事おまかせサポートプランのお申し込みを承りました",
  AUTO_REPLY_NOTE: "※このメールは自動送信用メールアドレスです。返信はできません。",
  BREVO_LIST_ID: null,                    // コンタクト登録する場合のみリストID
  MONITOR_TO: "matsufuji@emanet.jp",             // 稼働確認メール宛先（管理側のみ。ホテルには送らない）
  MONITOR_START: "2026-12-23T00:00:00Z",  // 隔週の起点（UTC。日本時間 12/23(水) 9:00）。ここから2週間ごとに送る
  MONITOR_SUBJECT: "【自動稼働確認】幹事おまかせサポートプラン 申込フォーム 正常稼働中",
  FORM_NAME: "ホテルフラッグス諫早 幹事おまかせサポートプラン 申込フォーム",
  FORM_URL: "https://memolead-lp-665477084949.asia-northeast1.run.app/public/hfi_daiko/",
  // メール本文に出す項目（キー: 表示ラベル）。フォーム側の送信キーに合わせる。値が空の項目は出さない。
  FIELDS: {
    plan: "サポートプラン", course: "お料理", unitPrice: "お一人様料金", people: "人数", estimate: "料金の目安",
    scene: "ご利用シーン", date1: "開催希望日（第1希望）", date2: "開催希望日（第2希望）", startTime: "開始希望時間",
    org: "団体名・会社名", name: "幹事様のお名前", tel: "電話番号", email: "メール", note: "ご要望・ご相談"
  },
  REQUIRED: ["name", "tel", "email", "plan", "course", "scene", "people", "date1"]   // 最低限の必須チェック
};

var BREVO_EMAIL = "https://api.brevo.com/v3/smtp/email";
var BREVO_CONTACT = "https://api.brevo.com/v3/contacts";
var COLOR = "#14284b";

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

      const esc = (s) => String(s ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
      const validEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || ""));
      const emailOk = validEmail(d.email);   // 不正なメールでも担当者通知だけは必ず届くようにする
      const sender = { name: CONFIG.FROM_NAME, email: CONFIG.FROM_EMAIL };

      // 項目テーブル（値がある項目のみ。ご要望・ご相談もこの表の中に出す）
      let rows = "";
      for (const [k, label] of Object.entries(CONFIG.FIELDS)) {
        if (d[k]) rows += `<tr><th style="text-align:left;padding:8px 12px;color:#888;width:34%;vertical-align:top;border-bottom:1px solid #eee;font-weight:normal;">${esc(label)}</th><td style="padding:8px 12px;border-bottom:1px solid #eee;${k === "name" || k === "plan" ? "font-weight:bold;" : ""}">${esc(d[k]).replace(/\n/g, "<br>")}</td></tr>`;
      }
      const table = `<table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:12px;">${rows}</table>`;

      // 送信元フォーム（どのフォームからの申込かを判別）。生URLは出さずアンカー化。
      // フロントは d.source = location.href、d.formName を送る。
      const srcAdmin = d.source
        ? `<p style="margin-top:22px;font-size:13px;color:#555;">送信元フォーム：<a href="${esc(d.source)}" style="color:${COLOR};">${esc(d.formName || d.source)}</a></p>`
        : "";
      const srcCust = d.source
        ? `<p style="margin-top:14px;font-size:13px;color:#777;">お申し込みページ：<a href="${esc(d.source)}" style="color:${COLOR};">${esc(d.formName || "こちら")}</a></p>`
        : "";

      // 署名（管理側・お客様側で共通）
      const signature = `<div style="margin-top:28px;padding-top:14px;border-top:1px solid #ddd;font-size:13px;color:#555;line-height:1.8;">${CONFIG.SIGNATURE.map((l) => {
        const tel = l.match(/^Tel\.\s*([\d-]+)$/);
        return tel ? `Tel. <a href="tel:${esc(tel[1].replace(/-/g, ""))}" style="color:#555;">${esc(tel[1])}</a>` : esc(l);
      }).join("<br>")}</div>`;

      const adminHtml = `
        <div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:20px;color:#222;line-height:1.8;">
          <p style="margin:0;">幹事おまかせサポートプランに申し込みがありました<br>以下入力内容です。</p>
          ${table}
          ${srcAdmin}
          ${signature}
        </div>`;

      const adminBody = {
        sender, to: [].concat(CONFIG.TO).map((e) => ({ email: e })),
        subject: CONFIG.ADMIN_SUBJECT,
        htmlContent: adminHtml,
        replyTo: emailOk ? { email: d.email, name: d.name } : undefined
      };
      if (CONFIG.CC.length) adminBody.cc = CONFIG.CC.map((e) => ({ email: e }));
      if (CONFIG.BCC.length) adminBody.bcc = CONFIG.BCC.map((e) => ({ email: e }));

      const adminRes = await fetch(BREVO_EMAIL, { method: "POST", headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", "accept": "application/json" }, body: JSON.stringify(adminBody) });
      const adminResult = await adminRes.json().catch(() => ({}));

      let autoReplyOk = null;
      if (CONFIG.AUTO_REPLY && emailOk) {
        const custHtml = `
          <div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:20px;color:#222;line-height:1.8;">
            <p>${esc(d.name || "")} 様</p>
            <p>この度はホテルフラッグス諫早「幹事おまかせサポートプラン」にお申し込みいただき、ありがとうございます。<br>以下の内容で承りました。開催日・内容につきましては、宴会予約担当より改めてご連絡いたします。</p>
            ${table}
            <p style="margin-top:16px;font-size:14px;">ご不明な点や内容の変更は、下記お電話（宴会予約担当／9:00〜18:00）までご連絡ください。</p>
            ${srcCust}
            <p style="margin-top:8px;font-size:13px;color:#777;">${esc(CONFIG.AUTO_REPLY_NOTE)}</p>
            ${signature}
          </div>`;
        const cr = await fetch(BREVO_EMAIL, { method: "POST", headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", "accept": "application/json" }, body: JSON.stringify({ sender, to: [{ email: d.email, name: d.name }], subject: CONFIG.AUTO_REPLY_SUBJECT, htmlContent: custHtml }) });
        autoReplyOk = cr.ok;
      }

      if (CONFIG.BREVO_LIST_ID && d.email) {
        await fetch(BREVO_CONTACT, { method: "POST", headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", "accept": "application/json" }, body: JSON.stringify({ email: d.email, attributes: { NOM: d.name, SMS: d.tel }, listIds: [Number(CONFIG.BREVO_LIST_ID)], updateEnabled: true }) });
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
