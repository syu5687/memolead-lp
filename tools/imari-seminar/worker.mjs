const origin = 'https://memolead-lp-665477084949.asia-northeast1.run.app';
const dates = new Map([['2026-12-09','伊万里地区'],['2026-12-16','武雄地区'],['2026-12-17','唐津地区'],['2026-12-19','嬉野地区'],['2026-12-22','有田地区']]);
const times = new Set(['10:00','12:30','15:00']);
const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const dateJST = () => new Date(Date.now()+9*3600000).toISOString().slice(0,10);
function validChoices(items, allowed) {
  return Array.isArray(items) && items.length > 0 && items.length <= allowed.size && new Set(items).size === items.length && items.every(value => allowed.has(value));
}
function validate(d) {
  if (!d || !validChoices(d.dates, dates) || d.dates.some(date=>date<=dateJST()) || !validChoices(d.times,times)) return false;
  for(const [key,max] of Object.entries({fullName:80,kana:100,address:250,email:254,phone:11,postalCode:7,campaign:80,notes:1000,staffName:80,birthYear:4,birthMonth:2,birthDay:2,token:2048,requestId:36})) {
    if(typeof d[key]!=='string'||d[key].length>max)return false;
  }
  if(!d.fullName.trim()||!d.address.trim()||!/^[ァ-ヶー・　 ]+$/.test(d.kana)||!/^0\d{9,10}$/.test(d.phone)||!/^\d{7}$/.test(d.postalCode)||!d.token)return false;
  if(d.email&&!emailPattern.test(d.email))return false;
  if(d.birthYear||d.birthMonth||d.birthDay){
    const iso=d.birthYear+'-'+d.birthMonth.padStart(2,'0')+'-'+d.birthDay.padStart(2,'0');
    const date=new Date(iso+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==iso||iso>dateJST()||Number(d.birthYear)<Number(dateJST().slice(0,4))-120)return false;
  }
  return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(d.requestId);
}
async function send(env,address,subject,text,key){
  const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({sender:{name:'メモリード 伊万里営業所',email:'noreply@nfz33.com'},to:[{email:Array.isArray(address)?address[0]:address}],...(Array.isArray(address)?{bcc:address.slice(1).map(email=>({email}))}:{}),subject,textContent:text,headers:{idempotencyKey:key}}),signal:AbortSignal.timeout(12000)});
  if(response.ok)return true;
  const failure=await response.json().catch(()=>({}));
  return failure.code==='duplicate_parameter' && /idempotenc/i.test(failure.message||'');
}
export default {async fetch(req,env){
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Cache-Control':'no-store','Vary':'Origin'};
  const reply=(data,status=200)=>Response.json(data,{status,headers});
  const path=new URL(req.url).pathname;
  if(req.headers.get('Origin')!==origin)return reply({ok:false},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  const open=Boolean(env.BREVO_API_KEY && env.TURNSTILE_SECRET && env.SUBMISSIONS && dateJST()<'2026-12-22');
  if(path==='/api/status'&&req.method==='GET')return reply({open});
  if(path!=='/api/submit'||req.method!=='POST')return reply({ok:false},404);
  if(!open)return reply({ok:false,error:'closed'},503);
  if(!req.headers.get('Content-Type')?.startsWith('application/json'))return reply({ok:false},415);
  if(!(await env.SUBMISSIONS.limit({key:req.headers.get('CF-Connecting-IP')||'unknown'})).success)return reply({ok:false,error:'rate_limit'},429);
  const reader=req.body?.getReader();if(!reader)return reply({ok:false},400);
  const decoder=new TextDecoder();let raw='',size=0;
  for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>16000){await reader.cancel();return reply({ok:false},413)}raw+=decoder.decode(part.value,{stream:true})}
  let d;try{d=JSON.parse(raw+decoder.decode())}catch{return reply({ok:false},400)}
  if(!validate(d))return reply({ok:false},400);
  const check=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:d.token}),signal:AbortSignal.timeout(8000)}).then(r=>r.json());
  if(!check.success||check.hostname!==new URL(origin).hostname||check.action!=='imari_seminar')return reply({ok:false,error:'verification'},403);
  const receipt='IM-'+d.requestId;
  const fields=[['受付番号',receipt],['参加希望日・地区',d.dates.map(day=>day+' '+dates.get(day)).join('、')],['時間帯',d.times.join('、')],['お名前',d.fullName],['カナ',d.kana],['電話番号',d.phone],['郵便番号',d.postalCode],['住所',d.address],['メールアドレス',d.email],['生年月日',[d.birthYear,d.birthMonth,d.birthDay].filter(Boolean).join('/')],['キャンペーンコード',d.campaign],['備考',d.notes],['担当者名',d.staffName]];
  const text=fields.map(([label,value])=>'【'+label+'】'+(value||'記入なし')).join('\n');
  if(!await send(env,['mk@emanet.jp','y.konishi@memolead.co.jp','kagami-eigyo@memolead.co.jp'],'【伊万里営業所】終活セミナー参加申込',text,d.requestId))return reply({ok:false,error:'delivery'},502);
  let replySent=false;
  if(d.email){
    const key=d.requestId.slice(0,-1)+(d.requestId.endsWith('0')?'1':'0');
    replySent=await send(env,d.email,'終活セミナーのお申し込みを受け付けました','お申し込みを受け付けました。\n'+fields.slice(0,3).map(([k,v])=>k+'：'+v).join('\n')+'\nメモリード伊万里営業所　0955-23-6986',key).catch(()=>false);
  }
  return reply({ok:true,receipt,replySent});
}};