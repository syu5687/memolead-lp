/**
 * @version v0002 | 2026-12-01 | 成人式振袖展示会 お問い合わせフォーム（Brevo Worker 送信・来館日は指定4日＋日ごとの時間帯）
 * form-mailer の埋め込みフォームの置き換え。送信先は Cloudflare Worker（worker.js）。
 */
const FORM_CONFIG = {
  ENDPOINT: "https://memolead-rcs-seijin.mk-cbe.workers.dev/submit",
  FORM_NAME: "ロイヤルチェスター佐賀 成人式振袖展示会 お問い合わせフォーム",
  // 来館できる日と、日ごとの時間帯。過ぎた日は自動で表示されなくなる。
  // ★ 変更するときは worker.js の CONFIG.SCHEDULE も同じ内容にする（Worker 側でも同じチェックをしているため）
  SCHEDULE: {
    "2027-01-22": ["10:00〜", "12:30〜", "15:00〜"],
    "2027-01-23": ["9:00〜", "11:30〜", "14:00〜", "16:30〜"],
    "2027-01-24": ["9:00〜", "11:30〜", "14:00〜", "16:30〜"],
    "2027-01-25": ["10:00〜", "12:30〜", "15:00〜"]
  }
};

document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("rcsForm");
  if (!form) return;
  const msg = document.getElementById("rcsFormMsg");
  const submitBtn = document.getElementById("rcsSubmit");
  const WEEK = ["日", "月", "火", "水", "木", "金", "土"];

  // 送信後の計測（GTM のカスタムイベント）。GTMが読めない環境でも止まらないよう eventCallback が来なくても進める
  const track = (o) => { (window.dataLayer = window.dataLayer || []).push(o); };

  function setMsg(text, isErr) {
    msg.textContent = text;
    msg.className = "rcs-msg" + (isErr ? " is-err" : "");
    if (isErr && text) msg.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // ---- 来館希望日・時間のボタンを SCHEDULE から作る ----
  const datesBox = document.getElementById("rcsDates");
  const timesBox = document.getElementById("rcsTimes");
  const timeField = document.getElementById("rcsTimeField");
  // 「今日」は日本時間で判定する（海外設定の端末でも Worker 側の判定とずれないように）
  const todayStr = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  // 過ぎた日は出さない（文字列の YYYY-MM-DD はそのまま大小比較できる）
  const dates = Object.keys(FORM_CONFIG.SCHEDULE).filter((d) => d >= todayStr).sort();
  const label = (d) => { const dt = new Date(d + "T00:00:00"); return `${dt.getMonth() + 1}月${dt.getDate()}日（${WEEK[dt.getDay()]}）`; };
  // 値は固定の設定からしか作らないが、念のためHTMLに入れる前にエスケープしておく
  const esc = (t) => String(t).replace(/[<>&"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[ch]));
  const radio = (name, value, text, req) =>
    `<label class="rcs-choice"><input type="radio" name="${name}" value="${esc(value)}"${req ? " required" : ""}><span>${esc(text)}</span></label>`;

  datesBox.innerHTML = dates.map((d, i) => radio("visitDate", d, label(d), i === 0)).join("");
  // 日付を選ぶたびに、その日の時間帯だけを並べ直す（前に選んだ時間はリセット）
  datesBox.addEventListener("change", (e) => {
    const times = FORM_CONFIG.SCHEDULE[e.target.value] || [];
    timesBox.innerHTML = times.map((t, i) => radio("visitTime", t, t, i === 0)).join("");
    timeField.hidden = times.length === 0;
  });

  // 受付できる日が残っていないときは「来館問い合わせ」を選べなくし、相談の方を選んだ状態にする
  if (!dates.length) {
    document.getElementById("rcsDatesClosed").hidden = false;
    const visitRadio = form.querySelector("input[name=inquiry][value=visit]");
    visitRadio.disabled = true;
    visitRadio.closest(".rcs-choice").classList.add("is-disabled");
    form.querySelector("input[name=inquiry][value=consult]").checked = true;
  }

  // ---- お問い合わせ内容で表示する項目を切り替える ----
  // 非表示側の required を外さないと、見えない欄のせいで送信できなくなるため disabled も切り替える
  function switchInquiry() {
    const v = (form.querySelector("input[name=inquiry]:checked") || {}).value;
    form.querySelectorAll("[data-show]").forEach((box) => {
      const on = box.dataset.show === v;
      box.hidden = !on;
      box.querySelectorAll("input,textarea").forEach((el) => { el.disabled = !on; });
    });
  }
  form.querySelectorAll("input[name=inquiry]").forEach((r) => r.addEventListener("change", switchInquiry));
  switchInquiry();

  form.addEventListener("input", () => { if (msg.classList.contains("is-err")) setMsg(""); });

  // ---- 送信 ----
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const g = (k) => (fd.get(k) || "").toString().trim();
    const inquiry = g("inquiry");

    // 画面側のチェック（ブラウザ標準の required チェックの後に、カレンダーなど標準で見られない項目を確認）
    const telDigits = g("tel").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^\d]/g, "");
    if (!/^0\d{9,10}$/.test(telDigits)) { setMsg("電話番号は0から始まる10〜11桁で入力してください。", true); form.elements.tel.focus(); return; }

    const d = {
      inquiry,
      visitDate: g("visitDate"), visitTime: g("visitTime"), consult: g("consult"),
      sei: g("sei"), mei: g("mei"), seiKana: g("seiKana"), meiKana: g("meiKana"),
      tel: g("tel"), email: g("email"), note: g("note"),
      website: g("website"), // スパム対策用の見えない欄
      formName: FORM_CONFIG.FORM_NAME, source: location.href.split("?")[0],
      testKey: new URLSearchParams(location.search).get("test") || ""
    };

    submitBtn.disabled = true; submitBtn.textContent = "送信中…"; setMsg("");
    const fail = (t) => { setMsg(t, true); submitBtn.disabled = false; submitBtn.textContent = "送信する"; };
    try {
      const r = await fetch(FORM_CONFIG.ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) });
      const res = await r.json().catch(() => ({}));
      if (r.status === 403 && res.error === "closed") return fail("ただいま調整中のため、送信できません。しばらくお待ちください。");
      if (!r.ok || !res.ok) return fail("送信に失敗しました。入力内容をご確認のうえ、時間をおいて再度お試しください。");
      // 完了ページでの計測を「フォームから来たときだけ」にするための目印
      try { sessionStorage.setItem("rcs_seijin_submitted", inquiry); } catch (_) {}
      let moved = false;
      const go = () => { if (!moved) { moved = true; location.href = "./thanks/"; } };
      track({ event: "rcs_seijin_submit", form_name: FORM_CONFIG.FORM_NAME, inquiry, eventCallback: go, eventTimeout: 1000 });
      setTimeout(go, 1200); // GTM が読み込まれていない場合の保険
    } catch (_) {
      fail("送信に失敗しました。通信環境をご確認のうえ、再度お試しください。");
    }
  });
});
