const origin = 'https://memolead-lp-665477084949.asia-northeast1.run.app';
const labels = {group:'ご利用いただきました団体名',fullName:'お名前',kana:'ふりがな',zip:'郵便番号',address:'住所',phone:'電話番号',email:'メールアドレス',month:'挙式希望時期',notes:'備考'};
function valid(d) {
  if (!d || typeof d !== 'object') return false;
  for (const [key,max] of Object.entries({group:100,fullName:80,kana:100,zip:7,address:250,phone:11,email:254,month:7,notes:1000,token:2048,id:36})) {
    if (typeof d[key] !== 'string' || d[key].length>max || (key!=='notes' && key!=='month' && (!d[key].trim() || /[\r\n]/.test(d[key])))) return false;
  }
  const current = new Date(Date.now()+32400000).toISOString().slice(0,7);
  return /^[ぁ-ゖァ-ヺー・ 　]+$/u.test(d.kana) && /[ぁ-ゖァ-ヺ]/u.test(d.kana) &&
    /^\d{7}$/.test(d.zip) && /^0\d{9,10}$/.test(d.phone) && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(d.email) &&
    (d.month==='' || /^\d{4}-(0[1-9]|1[012])$/.test(d.month) && d.month>=current) &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(d.id);
}
function reply(status,data={ok:false}) {
  return Response.json(data,{status,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST, GET, OPTIONS','Cache-Control':'no-store'}});
}
async function handle(req,env) {
  if(req.headers.get('Origin')!==origin)return reply(403);
  if(req.method==='OPTIONS')return reply(200,{});
  const path=new URL(req.url).pathname;
  const open=Boolean(env.BREVO_API_KEY && env.TURNSTILE_SECRET && env.SUBMISSIONS);
  if(path==='/gts-enkai-ivent/api/status' && req.method==='GET')return reply(200,{open});
  if(path!=='/gts-enkai-ivent/api/submit'||req.method!=='POST')return reply(404);
  if(!open)return reply(503);
  if(!/^application\/json\b/i.test(req.headers.get('Content-Type')||''))return reply(415);
  if(Number(req.headers.get('Content-Length')||Infinity)>16384)return reply(413);
  const ip=req.headers.get('CF-Connecting-IP')||'unknown';
  if(!(await env.SUBMISSIONS.limit({key:'gts:'+ip})).success)return reply(429);
  const d=await req.json().catch(()=>null);
  if(!valid(d))return reply(400);
  const check=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:d.token,remoteip:ip}),signal:AbortSignal.timeout(8000)});
  const proof=await check.json();
  if(!check.ok||!proof.success||proof.hostname!==new URL(origin).hostname||proof.action!=='gts_enkai')return reply(403);
  const lines=Object.entries(labels).map(([key,label])=>label+'：'+(key==='month'?(d.month?d.month.replace('-','年')+'月':'未選択'):d[key]||'記入なし'));
  const mail={sender:{name:'メモリード',email:'noreply@nfz33.com'},to:[{email:'oomachi-kai@memolead.co.jp'}],replyTo:{email:d.email},
    subject:'【GTS】ご利用者限定プランのお申込',textContent:'ガーデンテラス佐賀ホテル&リゾート\nご利用者限定プランのお申し込みがありました。\n\n【お申込内容】\n'+lines.join('\n')+'\n受付番号：'+d.id,headers:{idempotencyKey:d.id}};
  const res=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(mail),signal:AbortSignal.timeout(12000)});
  const result=await res.json();
  return (res.ok && result.messageId) || (res.status===400 && result.code==='duplicate_parameter' && /idempotency/i.test(result.message||'')) ? reply(200,{ok:true}) : reply(502);
}
export default {async fetch(req,env){try{return await handle(req,env)}catch{return reply(503)}}};
