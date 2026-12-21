// @version v0005 | 2026-12-15 | imari-seijin | Brevo mail handler
export const CONFIG={origin:'https://memolead-lp-665477084949.asia-northeast1.run.app',url:'https://memolead-lp-665477084949.asia-northeast1.run.app/imari/seijin/',to:['mk@emanet.jp','uragou-rin@memolead.co.jp','rin.tvxq.102@icloud.com','sakai-asa@memolead.co.jp','nishikawa-mino@memolead.co.jp','nishino-yuu@memolead.co.jp'],from:{name:'ロイヤルチェスター伊万里',email:'noreply@nfz33.com'},blocked:{imari:{'2027-01-22':['14:00'],'2027-01-23':['12:00'],'2027-01-24':['10:00']}},times:['10:00','12:00','14:00','16:00'],membership:{yes:'会員である',no:'会員ではない'},venues:{imari:'ロイヤルチェスター伊万里',yamamoto:'メモリードホール山本'},schedule:{imari:['2027-01-22','2027-01-23','2027-01-24'],yamamoto:['2027-01-23','2027-01-24']}};
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function validate(d,now=Date.now()){
 if(!d||typeof d!=='object'||Array.isArray(d))return null;
 const out={};for(const[k,max]of Object.entries({name:60,kana:60,tel:20,email:254,note:2000,venue:20,date:10,time:5,membership:3,requestId:36})){if(typeof d[k]!=='string'&&k!=='note')return null;out[k]=String(d[k]||'').trim();if(out[k].length>max)return null}
 if(!out.name||!out.kana||/[\r\n]/.test(out.name+out.kana))return null;
 out.tel=out.tel.replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replace(/[\s()（）ー−－-]/g,'');
 if(!/^0\d{9,10}$/.test(out.tel)||! /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(out.email))return null;
 const dates=Object.hasOwn(CONFIG.schedule,out.venue)?CONFIG.schedule[out.venue]:[];
 const today=new Date(now+9*3600000).toISOString().slice(0,10);
 if(!dates.includes(out.date)||out.date<today||!CONFIG.times.includes(out.time)||CONFIG.blocked[out.venue]?.[out.date]?.includes(out.time))return null;
 if(!Object.hasOwn(CONFIG.membership,out.membership))return null;
 if(d.consent!==true||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(out.requestId))return null;
 if(!Number.isFinite(d.startedAt)||now-d.startedAt<2500||d.startedAt>now)return null;
 return out;
}
async function mailKey(id,kind){const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id+':'+kind)));hash[6]=(hash[6]&15)|64;hash[8]=(hash[8]&63)|128;const h=Array.from(hash.slice(0,16),b=>b.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`}
export default{async fetch(request,env){
 const origin=request.headers.get('Origin')||'';
 const cors={'Access-Control-Allow-Origin':CONFIG.origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Vary':'Origin','Cache-Control':'no-store'};
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json; charset=utf-8'}});
 if(new URL(request.url).pathname!=='/submit')return json({ok:false,error:'not_found'},404);
 if(origin!==CONFIG.origin)return json({ok:false,error:'forbidden'},403);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(request.method!=='POST')return json({ok:false,error:'method'},405);
 if(env.OPEN!=='true'||!env.BREVO_API_KEY)return json({ok:false,error:'not_ready'},503);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({ok:false,error:'content_type'},415);
 if(Number(request.headers.get('Content-Length'))>16000)return json({ok:false,error:'too_large'},413);
 let d;try{const reader=request.body?.getReader();if(!reader)return json({ok:false,error:'invalid'},400);let count=0;const chunks=[];while(true){const{done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>16000){await reader.cancel();return json({ok:false,error:'too_large'},413)}chunks.push(value)}const body=new Uint8Array(count);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.length}d=JSON.parse(new TextDecoder().decode(body))}catch{return json({ok:false,error:'invalid_json'},400)}
 if(d?.website)return json({ok:false,error:'invalid'},400);
 const v=validate(d);if(!v)return json({ok:false,error:'invalid'},400);
 if(env.SUBMISSIONS){const result=await env.SUBMISSIONS.limit({key:request.headers.get('CF-Connecting-IP')||'unknown'});if(!result.success)return json({ok:false,error:'rate_limit'},429)}
 const date=new Date(v.date+'T00:00:00Z');const dateText=`${date.getUTCFullYear()}年${date.getUTCMonth()+1}月${date.getUTCDate()}日（${'日月火水木金土'[date.getUTCDay()]}）`;
 const rows=[['来館希望会場',CONFIG.venues[v.venue]],['来館希望日',dateText],['来館希望時間',v.time],['氏名',v.name],['ふりがな',v.kana],['電話番号',v.tel],['メールアドレス',v.email],['メモリード互助会の会員の有無',CONFIG.membership[v.membership]],['ご相談内容',v.note||'なし']];
 const text=rows.map(([k,val])=>`【${k}】\n${val}`).join('\n\n');
 const html=t=>`<div style="font-family:sans-serif;line-height:1.8">${esc(t).replace(/\n/g,'<br>')}<br><br>送信元フォーム：<a href="${CONFIG.url}">成人式衣裳展示会 来館お申し込み</a></div>`;
 const sandbox=env.SANDBOX==='true';
 const send=async(body,kind)=>{const res=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json','accept':'application/json'},body:JSON.stringify({...body,headers:{idempotencyKey:await mailKey(v.requestId,kind),...(sandbox?{'X-Sib-Sandbox':'drop'}:{})}}),signal:AbortSignal.timeout(15000)});if(res.ok)return true;let code='unknown';try{code=(await res.json()).code||'unknown'}catch{}if(code==='duplicate_parameter')return true;console.error('Brevo',kind,res.status,code);return false};
 try{const adminText=`成人式衣裳展示会の来館希望を受け付けました。\n担当者よりお客様へ確認のご連絡をお願いいたします。\n\n${text}\n\n受付番号：${v.requestId}`;const adminOk=await send({sender:CONFIG.from,to:CONFIG.to.map(email=>({email})),replyTo:{name:v.name,email:v.email},subject:'【伊万里】成人式衣裳展示会 来館のお申し込み',textContent:adminText,htmlContent:html(adminText)},'admin');if(!adminOk)return json({ok:false,error:'mail_failed'},502);
 let user=false;try{const userText=`${v.name} 様\n\n成人式衣裳展示会へのお申し込みありがとうございます。\n以下の内容で来館希望を受け付けました。\n\nこのメールは予約確定のご案内ではありません。\n担当者からの確認のご連絡をもって予約確定となります。\n\n${text}\n\n受付番号：${v.requestId}\n\nロイヤルチェスター伊万里\n電話：0955-22-2021\n営業時間：10:00〜19:00（火曜・水曜定休）\nこのメールは自動送信です。お問い合わせはお電話でお願いいたします。`;user=await send({sender:CONFIG.from,to:[{email:v.email,name:v.name}],subject:'【ロイヤルチェスター伊万里】成人式衣裳展示会のお申し込みを受け付けました',textContent:userText,htmlContent:html(userText)},'user')}catch{console.error('Brevo user timeout')}
 return json({ok:true,user,receipt:v.requestId});
 }catch{console.error('Brevo admin unavailable');return json({ok:false,error:'mail_unavailable'},502)}
}};
