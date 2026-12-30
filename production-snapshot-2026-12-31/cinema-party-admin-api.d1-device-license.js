const PROJECT_ID="cinema-party-248be";
const ALLOWED=new Set(["https://cinemaparty.ir","https://www.cinemaparty.ir","https://cinema-party.pages.dev","https://cinema-party-admin.pages.dev"]);
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
const out=(v,s=200,o="")=>new Response(JSON.stringify(v),{status:s,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","access-control-allow-origin":o,"access-control-allow-methods":"GET,POST,PATCH,OPTIONS","access-control-allow-headers":"Authorization,Content-Type","vary":"Origin"}});
async function claims(req){
 const a=req.headers.get("authorization")||"";if(!a.startsWith("Bearer "))throw Error("AUTH_REQUIRED");
 const p=a.slice(7).split(".");if(p.length!==3)throw Error("BAD_TOKEN");
 const h=JSON.parse(dec.decode(b64(p[0]))),c=JSON.parse(dec.decode(b64(p[1])));
 if(h.alg!=="RS256"||!h.kid)throw Error("BAD_TOKEN");
 const r=await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");if(!r.ok)throw Error("AUTH_KEYS_UNAVAILABLE");
 const k=(await r.json()).keys.find(x=>x.kid===h.kid);if(!k)throw Error("BAD_TOKEN");
 const key=await crypto.subtle.importKey("jwk",k,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
 const ok=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,b64(p[2]),enc.encode(p[0]+"."+p[1]));
 const n=Math.floor(Date.now()/1000);
 if(!ok||c.iss!=="https://securetoken.google.com/"+PROJECT_ID||c.aud!==PROJECT_ID||!c.sub||!c.exp||c.exp<n||c.iat>n+60||c.email_verified!==true||!c.email)throw Error("INVALID_FIREBASE_TOKEN");
 return c;
}
async function user(req,env){const c=await claims(req),n=Math.floor(Date.now()/1000);
 const allowed=await env.DB.prepare("SELECT 1 AS ok FROM cp_admin_allowlist WHERE lower(email)=lower(?) LIMIT 1").bind(c.email).first();
 const assignedRole=allowed?"admin":"user";
 await env.DB.prepare("INSERT INTO cp_users(id,google_sub,email,display_name,photo_url,role,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'active',?,?) ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email,display_name=excluded.display_name,photo_url=excluded.photo_url,role=CASE WHEN EXISTS(SELECT 1 FROM cp_admin_allowlist WHERE lower(email)=lower(excluded.email)) THEN 'admin' ELSE 'user' END,updated_at=excluded.updated_at").bind(c.sub,c.sub,c.email,c.name||null,c.picture||null,assignedRole,n,n).run();
 const u=await env.DB.prepare("SELECT id,email,display_name,role,status FROM cp_users WHERE google_sub=?").bind(c.sub).first();
 if(!u||u.status!=="active")throw Error("ACCOUNT_DISABLED");return u;}
async function admin(req,env){const u=await user(req,env);if(u.role!=="admin")throw Error("ADMIN_ONLY");return u;}
async function list(env){const r=await env.DB.prepare("SELECT id,name,duration_days,price_irr,is_active,sort_order,description,is_featured,price_updated_at FROM cp_plans ORDER BY sort_order,duration_days").all();return(r.results||[]).map(x=>({id:x.id,name:x.name,duration_days:x.duration_days,price_toman:x.price_irr===null?null:x.price_irr/10,is_active:!!x.is_active,sort_order:x.sort_order,description:x.description,is_featured:!!x.is_featured,price_updated_at:x.price_updated_at}));}
export default{async fetch(req,env){
 const origin=req.headers.get("origin")||"",o=ALLOWED.has(origin)?origin:"https://cinemaparty.ir",u=new URL(req.url),p=u.pathname.replace(/\/+$/,"")||"/";
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{"access-control-allow-origin":o,"access-control-allow-methods":"GET,POST,PATCH,OPTIONS","access-control-allow-headers":"Authorization,Content-Type","access-control-max-age":"86400","vary":"Origin"}});
 try{
 if(p==="/health"&&req.method==="GET")return out({ok:true,service:"cinema-party-admin-api",version:"1.1.0"},200,o);

 
 // payment-receipts-v1
 const receiptUpload=p.match(/^\/api\/orders\/([a-zA-Z0-9_-]+)\/receipt$/);
 const receiptAdmin=p.match(/^\/api\/admin\/orders\/([a-zA-Z0-9_-]+)\/receipt$/);
 if(receiptUpload&&req.method==="POST"){
  const a=await user(req,env),orderId=receiptUpload[1];
  if(!env.RECEIPTS)return out({error:"RECEIPT_STORAGE_UNAVAILABLE"},503,o);
  const order=await env.DB.prepare("SELECT id,status FROM cp_orders WHERE id=? AND user_id=?").bind(orderId,a.id).first();
  if(!order)return out({error:"ORDER_NOT_FOUND"},404,o);
  if(order.status!=="submitted")return out({error:"ORDER_NOT_SUBMITTED"},409,o);
  const payment=await env.DB.prepare("SELECT id,status FROM cp_payment_submissions WHERE order_id=? ORDER BY created_at DESC LIMIT 1").bind(orderId).first();
  if(!payment||payment.status!=="pending")return out({error:"PENDING_PAYMENT_REQUIRED"},409,o);
  if(!(req.headers.get("content-type")||"").toLowerCase().startsWith("multipart/form-data;"))return out({error:"MULTIPART_REQUIRED"},415,o);
  let form;try{form=await req.formData()}catch(_){return out({error:"INVALID_MULTIPART"},400,o)}
  const file=form.get("receipt");
  if(!file||typeof file.arrayBuffer!=="function")return out({error:"RECEIPT_FILE_REQUIRED"},400,o);
  if(file.size<1||file.size>1048576)return out({error:"RECEIPT_SIZE_LIMIT_1MB"},413,o);
  const bytes=new Uint8Array(await file.arrayBuffer());let mime="";
  if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)mime="image/jpeg";
  else if(bytes.length>=8&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10)mime="image/png";
  else if(bytes.length>=12&&dec.decode(bytes.slice(0,4))==="RIFF"&&dec.decode(bytes.slice(8,12))==="WEBP")mime="image/webp";
  if(!mime)return out({error:"UNSUPPORTED_IMAGE_CONTENT"},415,o);
  const digest=await crypto.subtle.digest("SHA-256",bytes),sha=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
  const id=crypto.randomUUID(),key="payment-receipts/"+orderId+"/"+id,now=Math.floor(Date.now()/1000);
  const old=await env.DB.prepare("SELECT storage_key FROM cp_payment_receipts WHERE order_id=?").bind(orderId).first();
  await env.RECEIPTS.put(key,bytes,{metadata:{order_id:orderId,mime_type:mime,sha256:sha}});
  try{await env.DB.batch([env.DB.prepare("INSERT INTO cp_payment_receipts(id,order_id,payment_submission_id,storage_key,mime_type,size_bytes,sha256,uploaded_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(order_id) DO UPDATE SET id=excluded.id,payment_submission_id=excluded.payment_submission_id,storage_key=excluded.storage_key,mime_type=excluded.mime_type,size_bytes=excluded.size_bytes,sha256=excluded.sha256,uploaded_by=excluded.uploaded_by,updated_at=excluded.updated_at").bind(id,orderId,payment.id,key,mime,bytes.length,sha,a.id,now,now),env.DB.prepare("INSERT INTO cp_payment_receipt_events(id,order_id,receipt_id,actor_user_id,event_type,mime_type,size_bytes,sha256,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),orderId,id,a.id,old?"replaced":"uploaded",mime,bytes.length,sha,now)]);}
  catch(e){await env.RECEIPTS.delete(key);throw e;}
  if(old&&old.storage_key&&old.storage_key!==key)await env.RECEIPTS.delete(old.storage_key);
  return out({ok:true,receipt:{id,mime_type:mime,size_bytes:bytes.length,sha256:sha,updated_at:now}},201,o);
 }
 if(receiptAdmin&&req.method==="GET"||receiptUpload&&req.method==="GET"){
  const orderId=(receiptAdmin||receiptUpload)[1];
  if(receiptAdmin)await admin(req,env);else{const a=await user(req,env),own=await env.DB.prepare("SELECT id FROM cp_orders WHERE id=? AND user_id=?").bind(orderId,a.id).first();if(!own)return out({error:"ORDER_NOT_FOUND"},404,o);}
  if(!env.RECEIPTS)return out({error:"RECEIPT_STORAGE_UNAVAILABLE"},503,o);
  const rec=await env.DB.prepare("SELECT storage_key,mime_type,size_bytes FROM cp_payment_receipts WHERE order_id=?").bind(orderId).first();
  if(!rec)return out({error:"RECEIPT_NOT_FOUND"},404,o);
  const obj=await env.RECEIPTS.get(rec.storage_key,"arrayBuffer");if(!obj)return out({error:"RECEIPT_FILE_MISSING"},404,o);
  return new Response(obj,{status:200,headers:{"content-type":rec.mime_type,"content-length":String(rec.size_bytes),"cache-control":"private, no-store, max-age=0","x-content-type-options":"nosniff","content-disposition":"inline; filename=payment-receipt","access-control-allow-origin":o,"vary":"Origin"}});
 }
 
 if(p==="/api/payment-config"&&req.method==="GET"){const c=await env.DB.prepare("SELECT bank_name,account_holder,card_number,iban,account_number,instructions,is_enabled FROM cp_payment_config WHERE id='default'").first();if(!c||!c.is_enabled)return out({enabled:false},200,o);return out({enabled:true,bank:c},200,o);}
 if(p==="/api/plans"&&req.method==="GET")return out({plans:await list(env),currency:"TOMAN"},200,o);
 if(p==="/api/auth/sync"&&req.method==="POST")return out({user:await user(req,env)},200,o);
 if(p==="/api/orders"&&req.method==="POST"){
  const a=await user(req,env);let b;try{b=await req.json()}catch(_){return out({error:"INVALID_JSON"},400,o)}
  if(typeof b.plan_id!=="string"||b.plan_id.length>128)return out({error:"INVALID_PLAN"},400,o);
  const plan=await env.DB.prepare("SELECT id,name,duration_days,price_irr FROM cp_plans WHERE id=? AND is_active=1").bind(b.plan_id).first();
  if(!plan||plan.price_irr===null||plan.price_irr<=0)return out({error:"PLAN_UNAVAILABLE"},404,o);
  const now=Math.floor(Date.now()/1000),id=crypto.randomUUID(),orderNumber="CP-"+now.toString(36).toUpperCase()+"-"+crypto.randomUUID().slice(0,8).toUpperCase();
  await env.DB.prepare("INSERT INTO cp_orders(id,order_number,user_id,plan_id,amount_irr,status,created_at,updated_at) VALUES(?,?,?,?,?,'awaiting_payment',?,?)").bind(id,orderNumber,a.id,plan.id,plan.price_irr,now,now).run();
  return out({ok:true,order:{id,order_number:orderNumber,status:"awaiting_payment",plan_name:plan.name,duration_days:plan.duration_days,amount_toman:plan.price_irr/10,created_at:now}},201,o);
 }
 if(p==="/api/my/orders"&&req.method==="GET"){
  const a=await user(req,env);
  const r=await env.DB.prepare("SELECT o.id,o.order_number,o.status,o.amount_irr,o.created_at,o.submitted_at,o.reviewed_at,o.admin_note,p.name AS plan_name,p.duration_days,ps.id AS payment_id,ps.status AS payment_status,ps.payer_name,ps.bank_tracking_code,ps.declared_amount_irr,EXISTS(SELECT 1 FROM cp_payment_receipts pr WHERE pr.order_id=o.id) AS has_receipt FROM cp_orders o JOIN cp_plans p ON p.id=o.plan_id LEFT JOIN cp_payment_submissions ps ON ps.order_id=o.id WHERE o.user_id=? ORDER BY o.created_at DESC LIMIT 100").bind(a.id).all();
  return out({orders:(r.results||[]).map(x=>({...x,amount_toman:x.amount_irr/10,declared_amount_toman:x.declared_amount_irr===null?null:x.declared_amount_irr/10,amount_irr:undefined,declared_amount_irr:undefined}))},200,o);
 }

 if(p==="/api/my/license"&&req.method==="GET"){
  const a=await user(req,env),now=Math.floor(Date.now()/1000);
  const active=await env.DB.prepare("SELECT l.id,l.status,l.starts_at,l.expires_at,p.name AS plan_name,p.duration_days FROM cp_licenses l JOIN cp_plans p ON p.id=l.plan_id WHERE l.user_id=? AND l.status='active' AND l.starts_at<=? AND l.expires_at>? ORDER BY l.expires_at DESC LIMIT 1").bind(a.id,now,now).first();
  if(active)return out({ok:true,active:true,license:{id:active.id,plan_name:active.plan_name,duration_days:active.duration_days,starts_at:active.starts_at,expires_at:active.expires_at,remaining_seconds:Math.max(0,active.expires_at-now)}},200,o);
  const upcoming=await env.DB.prepare("SELECT l.id,l.starts_at,l.expires_at,p.name AS plan_name,p.duration_days FROM cp_licenses l JOIN cp_plans p ON p.id=l.plan_id WHERE l.user_id=? AND l.status='active' AND l.starts_at>? ORDER BY l.starts_at ASC LIMIT 1").bind(a.id,now).first();
  return out({ok:true,active:false,upcoming:upcoming?{id:upcoming.id,plan_name:upcoming.plan_name,duration_days:upcoming.duration_days,starts_at:upcoming.starts_at,expires_at:upcoming.expires_at}:null},200,o);
 }
 if(p==="/api/my/license/device"&&req.method==="POST"){
  const a=await user(req,env);let b;try{b=await req.json()}catch(_){return out({error:"INVALID_JSON"},400,o)}
  const installId=String(b.install_id||"");
  if(!/^[a-f0-9]{64}$/.test(installId))return out({error:"INVALID_DEVICE_ID"},400,o);
  const now=Math.floor(Date.now()/1000);
  const lic=await env.DB.prepare("SELECT l.id,l.device_id,l.starts_at,l.expires_at,p.name AS plan_name,p.duration_days FROM cp_licenses l JOIN cp_plans p ON p.id=l.plan_id WHERE l.user_id=? AND l.status='active' AND l.starts_at<=? AND l.expires_at>? ORDER BY l.expires_at DESC LIMIT 1").bind(a.id,now,now).first();
  if(!lic)return out({ok:true,active:false,reason:"NO_ACTIVE_LICENSE"},200,o);
  let device=await env.DB.prepare("SELECT id,status,install_id FROM cp_devices WHERE user_id=? AND install_id=?").bind(a.id,installId).first();
  if(device&&device.status!=="active")return out({error:"DEVICE_REVOKED"},403,o);
  const activeDevices=await env.DB.prepare("SELECT id,install_id FROM cp_devices WHERE user_id=? AND status='active'").bind(a.id).all();
  const activeRows=activeDevices.results||[];
  if(activeRows.some(x=>x.install_id!==installId))return out({error:"DEVICE_LIMIT_REACHED"},409,o);
  if(!device){
   const deviceId=crypto.randomUUID();
   const label=typeof b.device_label==="string"?b.device_label.trim().slice(0,80):"Android";
   await env.DB.prepare("INSERT INTO cp_devices(id,user_id,install_id,device_label,platform,status,first_seen_at,last_seen_at) SELECT ?,?,?,?,'android','active',?,? WHERE NOT EXISTS(SELECT 1 FROM cp_devices WHERE user_id=? AND status='active') AND NOT EXISTS(SELECT 1 FROM cp_devices WHERE user_id=? AND install_id=?)").bind(deviceId,a.id,installId,label||"Android",now,now,a.id,a.id,installId).run();
   device=await env.DB.prepare("SELECT id,status,install_id FROM cp_devices WHERE user_id=? AND install_id=?").bind(a.id,installId).first();
   if(!device){
    const conflict=await env.DB.prepare("SELECT id FROM cp_devices WHERE user_id=? AND status='active' LIMIT 1").bind(a.id).first();
    return out({error:conflict?"DEVICE_LIMIT_REACHED":"DEVICE_REGISTRATION_FAILED"},conflict?409:500,o);
   }
  }
  if(lic.device_id&&lic.device_id!==device.id)return out({error:"LICENSE_BOUND_TO_OTHER_DEVICE"},409,o);
  await env.DB.batch([
   env.DB.prepare("UPDATE cp_devices SET last_seen_at=? WHERE id=? AND status='active'").bind(now,device.id),
   env.DB.prepare("UPDATE cp_licenses SET device_id=?,updated_at=? WHERE id=? AND user_id=? AND (device_id IS NULL OR device_id=?)").bind(device.id,now,lic.id,a.id,device.id)
  ]);
  const bound=await env.DB.prepare("SELECT device_id FROM cp_licenses WHERE id=? AND user_id=?").bind(lic.id,a.id).first();
  if(!bound||bound.device_id!==device.id)return out({error:"LICENSE_DEVICE_MISMATCH"},409,o);
  return out({ok:true,active:true,license:{id:lic.id,plan_name:lic.plan_name,duration_days:lic.duration_days,starts_at:lic.starts_at,expires_at:lic.expires_at,remaining_seconds:Math.max(0,lic.expires_at-now)},device:{id:device.id}},200,o);
 }

 const paymentMatch=p.match(/^\/api\/orders\/([a-zA-Z0-9_-]+)\/payment$/);
 if(paymentMatch&&req.method==="POST"){
  const a=await user(req,env),orderId=paymentMatch[1];let b;try{b=await req.json()}catch(_){return out({error:"INVALID_JSON"},400,o)}
  const payer=typeof b.payer_name==="string"?b.payer_name.trim():"",tracking=typeof b.bank_tracking_code==="string"?b.bank_tracking_code.trim():"";
  if(!payer||payer.length>120||!tracking||tracking.length>120)return out({error:"PAYER_AND_TRACKING_REQUIRED"},400,o);
  if(!Number.isSafeInteger(b.amount_toman)||b.amount_toman<1||b.amount_toman>1000000000)return out({error:"INVALID_AMOUNT"},400,o);
  const paidAt=b.paid_at?Math.floor(Date.parse(b.paid_at)/1000):null;
  if(b.paid_at&&(!Number.isFinite(paidAt)||paidAt<0||paidAt>Math.floor(Date.now()/1000)+300))return out({error:"INVALID_PAID_AT"},400,o);
  const order=await env.DB.prepare("SELECT id,status,amount_irr FROM cp_orders WHERE id=? AND user_id=?").bind(orderId,a.id).first();
  if(!order)return out({error:"ORDER_NOT_FOUND"},404,o);
  if(order.status!=="awaiting_payment")return out({error:"ORDER_NOT_PAYABLE"},409,o);
  const declared=b.amount_toman*10;
  if(declared!==order.amount_irr)return out({error:"AMOUNT_MISMATCH",expected_toman:order.amount_irr/10},409,o);
  const now=Math.floor(Date.now()/1000),paymentId=crypto.randomUUID();
  try{await env.DB.batch([
   env.DB.prepare("INSERT INTO cp_payment_submissions(id,order_id,method,payer_name,bank_tracking_code,paid_at,declared_amount_irr,customer_note,status,created_at) SELECT ?,?,'iran_bank_transfer',?,?,?,?,?,'pending',? WHERE EXISTS(SELECT 1 FROM cp_orders WHERE id=? AND user_id=? AND status='awaiting_payment')").bind(paymentId,orderId,payer,tracking,paidAt,declared,typeof b.customer_note==="string"?b.customer_note.slice(0,500):null,now,orderId,a.id),
   env.DB.prepare("UPDATE cp_orders SET status='submitted',submitted_at=?,updated_at=? WHERE id=? AND user_id=? AND status='awaiting_payment'").bind(now,now,orderId,a.id)
  ])}catch(e){if(String(e&&e.message||e).toLowerCase().includes("unique"))return out({error:"TRACKING_CODE_ALREADY_USED"},409,o);throw e}
  const saved=await env.DB.prepare("SELECT id,status,created_at FROM cp_payment_submissions WHERE id=?").bind(paymentId).first();
  if(!saved)return out({error:"PAYMENT_SUBMISSION_FAILED"},409,o);
  return out({ok:true,payment:saved,order_status:"submitted",message:"Payment details submitted for manual review."},201,o);
 }

 if(p==="/api/admin/payment-config"&&req.method==="GET"){
  await admin(req,env);
  const c=await env.DB.prepare("SELECT bank_name,account_holder,card_number,iban,account_number,instructions,is_enabled,updated_at FROM cp_payment_config WHERE id='default'").first();
  return out({config:c?{...c,is_enabled:!!c.is_enabled}:{is_enabled:false}},200,o);
 }
 if(p==="/api/admin/payment-config"&&req.method==="PATCH"){
  const a=await admin(req,env);let b;
  try{b=await req.json()}catch(_){return out({error:"INVALID_JSON"},400,o)}
  const old=await env.DB.prepare("SELECT bank_name,account_holder,card_number,iban,account_number,instructions,is_enabled FROM cp_payment_config WHERE id='default'").first();
  if(!old)return out({error:"PAYMENT_CONFIG_MISSING"},500,o);
  const next={...old};
  for(const k of ["bank_name","account_holder","card_number","iban","account_number","instructions"]){
   if(Object.hasOwn(b,k)){if(b[k]!==null&&typeof b[k]!=="string")return out({error:"INVALID_FIELD"},400,o);const v=b[k]===null?null:b[k].trim();if(v!==null&&v.length>1000)return out({error:"FIELD_TOO_LONG"},400,o);next[k]=v||null;}
  }
  if(Object.hasOwn(b,"is_enabled")){if(typeof b.is_enabled!=="boolean")return out({error:"INVALID_IS_ENABLED"},400,o);next.is_enabled=b.is_enabled?1:0;}
  if(next.is_enabled&&(!next.bank_name||!next.account_holder||(!next.card_number&&!next.iban&&!next.account_number)))return out({error:"BANK_DETAILS_REQUIRED_BEFORE_ENABLE"},400,o);
  const now=Math.floor(Date.now()/1000);
  await env.DB.batch([
   env.DB.prepare("UPDATE cp_payment_config SET bank_name=?,account_holder=?,card_number=?,iban=?,account_number=?,instructions=?,is_enabled=?,updated_at=?,updated_by=? WHERE id='default'").bind(next.bank_name,next.account_holder,next.card_number,next.iban,next.account_number,next.instructions,next.is_enabled,now,a.id),
   env.DB.prepare("INSERT INTO cp_admin_audit(id,admin_user_id,action,target_type,target_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),a.id,"payment_config_updated","payment_config","default",JSON.stringify({is_enabled:!!next.is_enabled}),now)
  ]);
  return out({ok:true,config:{...next,is_enabled:!!next.is_enabled,updated_at:now}},200,o);
 }
 
 if(p==="/api/admin/me"&&req.method==="GET")return out({user:await admin(req,env),admin:true},200,o);
 if(p==="/api/admin/plans"&&req.method==="GET"){await admin(req,env);return out({plans:await list(env)},200,o);}
 if(p==="/api/admin/orders"&&req.method==="GET"){
  await admin(req,env);const r=await env.DB.prepare("SELECT o.id,o.order_number,o.status,o.amount_irr,o.created_at,o.submitted_at,o.reviewed_at,o.admin_note,u.email,u.display_name,p.name AS plan_name,p.duration_days,ps.id AS payment_id,ps.payer_name,ps.bank_tracking_code,ps.declared_amount_irr,ps.paid_at,ps.status AS payment_status,ps.customer_note AS payment_note,EXISTS(SELECT 1 FROM cp_payment_receipts pr WHERE pr.order_id=o.id) AS has_receipt FROM cp_orders o JOIN cp_users u ON u.id=o.user_id JOIN cp_plans p ON p.id=o.plan_id LEFT JOIN cp_payment_submissions ps ON ps.order_id=o.id ORDER BY o.created_at DESC LIMIT 200").all();
  return out({orders:(r.results||[]).map(x=>({...x,amount_toman:x.amount_irr/10,declared_amount_toman:x.declared_amount_irr===null?null:x.declared_amount_irr/10,amount_irr:undefined,declared_amount_irr:undefined}))},200,o);
 }
 if(p==="/api/admin/users"&&req.method==="GET"){
  await admin(req,env);const r=await env.DB.prepare("SELECT u.id,u.email,u.display_name,u.role,u.status,u.created_at,(SELECT COUNT(*) FROM cp_licenses l WHERE l.user_id=u.id AND l.status='active' AND l.expires_at>strftime('%s','now')) AS active_licenses,(SELECT COUNT(*) FROM cp_devices d WHERE d.user_id=u.id AND d.status='active') AS active_devices FROM cp_users u ORDER BY u.created_at DESC LIMIT 300").all();return out({users:r.results||[]},200,o);
 }

 if(p==="/api/admin/devices"&&req.method==="GET"){
  await admin(req,env);
  const r=await env.DB.prepare("SELECT d.id,d.device_label,d.platform,d.status,d.first_seen_at,d.last_seen_at,d.revoked_at,u.email,u.display_name FROM cp_devices d JOIN cp_users u ON u.id=d.user_id ORDER BY d.last_seen_at DESC LIMIT 500").all();
  return out({devices:r.results||[]},200,o);
 }
 const deviceRevoke=p.match(/^\/api\/admin\/devices\/([a-zA-Z0-9_-]+)\/revoke$/);
 if(deviceRevoke&&req.method==="POST"){
  const a=await admin(req,env),id=deviceRevoke[1],now=Math.floor(Date.now()/1000);
  const d=await env.DB.prepare("SELECT id,user_id,status FROM cp_devices WHERE id=?").bind(id).first();
  if(!d)return out({error:"DEVICE_NOT_FOUND"},404,o);
  if(d.status!=="active")return out({error:"DEVICE_NOT_ACTIVE"},409,o);
  await env.DB.batch([
   env.DB.prepare("UPDATE cp_devices SET status='replaced',revoked_at=?,last_seen_at=? WHERE id=? AND status='active'").bind(now,now,id),
   env.DB.prepare("UPDATE cp_licenses SET device_id=NULL,updated_at=? WHERE device_id=? AND status='active'").bind(now,id),
   env.DB.prepare("INSERT INTO cp_admin_audit(id,admin_user_id,action,target_type,target_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),a.id,"device_revoked","device",id,JSON.stringify({user_id:d.user_id}),now)
  ]);
  return out({ok:true,device_id:id,status:"replaced"},200,o);
 }

 if(p==="/api/admin/licenses"&&req.method==="GET"){
  await admin(req,env);const r=await env.DB.prepare("SELECT l.id,l.status,l.starts_at,l.expires_at,u.email,p.name AS plan_name,o.order_number FROM cp_licenses l JOIN cp_users u ON u.id=l.user_id JOIN cp_plans p ON p.id=l.plan_id JOIN cp_orders o ON o.id=l.order_id ORDER BY l.created_at DESC LIMIT 200").all();return out({licenses:r.results||[]},200,o);
 }
 const pay=p.match(/^\/api\/admin\/payments\/([a-zA-Z0-9_-]+)\/review$/);
 if(pay&&req.method==="POST"){
  const a=await admin(req,env),b=await req.json(),id=pay[1],decision=b.decision;
  if(!["verify","reject"].includes(decision))return out({error:"INVALID_DECISION"},400,o);
  const rec=await env.DB.prepare("SELECT ps.id,ps.order_id,ps.status AS payment_status,ps.declared_amount_irr,o.user_id,o.plan_id,o.amount_irr,o.status AS order_status,p.duration_days FROM cp_payment_submissions ps JOIN cp_orders o ON o.id=ps.order_id JOIN cp_plans p ON p.id=o.plan_id WHERE ps.id=?").bind(id).first();
  if(!rec)return out({error:"PAYMENT_NOT_FOUND"},404,o);
  if(rec.payment_status!=="pending"||!["submitted","under_review"].includes(rec.order_status))return out({error:"PAYMENT_ALREADY_REVIEWED_OR_ORDER_NOT_SUBMITTED"},409,o);
  if(decision==="verify"&&rec.declared_amount_irr!==rec.amount_irr)return out({error:"AMOUNT_MISMATCH",expected_toman:rec.amount_irr/10,declared_toman:rec.declared_amount_irr/10},409,o);
  const now=Math.floor(Date.now()/1000),adminNote=typeof b.admin_note==="string"?b.admin_note.slice(0,500):null;
  if(decision==="reject"){
   await env.DB.batch([
    env.DB.prepare("UPDATE cp_payment_submissions SET status='rejected',reviewed_at=?,reviewed_by=? WHERE id=? AND status='pending'").bind(now,a.id,id),
    env.DB.prepare("UPDATE cp_orders SET status='rejected',admin_note=?,reviewed_at=?,reviewed_by=?,updated_at=? WHERE id=? AND status IN ('submitted','under_review')").bind(adminNote,now,a.id,now,rec.order_id),
    env.DB.prepare("INSERT INTO cp_admin_audit(id,admin_user_id,action,target_type,target_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),a.id,"payment_rejected","payment",id,JSON.stringify({order_id:rec.order_id,note:adminNote}),now)
   ]);
   return out({ok:true,decision:"reject"},200,o);
  }
  const active=await env.DB.prepare("SELECT MAX(expires_at) AS expiry FROM cp_licenses WHERE user_id=? AND status='active' AND expires_at>?").bind(rec.user_id,now).first();
  const starts=Math.max(now,active?.expiry||now),expires=starts+rec.duration_days*86400,licenseId=crypto.randomUUID();
  await env.DB.batch([
   env.DB.prepare("UPDATE cp_payment_submissions SET status='verified',reviewed_at=?,reviewed_by=? WHERE id=? AND status='pending'").bind(now,a.id,id),
   env.DB.prepare("UPDATE cp_orders SET status='approved',admin_note=?,reviewed_at=?,reviewed_by=?,updated_at=? WHERE id=? AND status IN ('submitted','under_review')").bind(adminNote,now,a.id,now,rec.order_id),
   env.DB.prepare("INSERT INTO cp_licenses(id,user_id,order_id,plan_id,status,starts_at,expires_at,created_at,updated_at) SELECT ?,?,?,?,'active',?,?,?,? WHERE EXISTS(SELECT 1 FROM cp_orders WHERE id=? AND status='approved') AND EXISTS(SELECT 1 FROM cp_payment_submissions WHERE id=? AND status='verified')").bind(licenseId,rec.user_id,rec.order_id,rec.plan_id,starts,expires,now,now,rec.order_id,id),
   env.DB.prepare("INSERT INTO cp_admin_audit(id,admin_user_id,action,target_type,target_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),a.id,"payment_verified_license_issued","payment",id,JSON.stringify({order_id:rec.order_id,license_id:licenseId,expires_at:expires}),now)
  ]);
  const lic=await env.DB.prepare("SELECT id,status,starts_at,expires_at FROM cp_licenses WHERE order_id=?").bind(rec.order_id).first();
  if(!lic)return out({error:"LICENSE_ISSUE_FAILED"},500,o);
  return out({ok:true,decision:"verify",license:lic},200,o);
 }
 const m=p.match(/^\/api\/admin\/plans\/([a-zA-Z0-9_-]+)$/);
 if(m&&req.method==="PATCH"){
  const a=await admin(req,env),id=m[1],b=await req.json(),old=await env.DB.prepare("SELECT id,price_irr FROM cp_plans WHERE id=?").bind(id).first();
  if(!old)return out({error:"PLAN_NOT_FOUND"},404,o);
  const set=[],v=[];let price=old.price_irr;
  if(Object.hasOwn(b,"price_toman")){if(!Number.isSafeInteger(b.price_toman)||b.price_toman<0||b.price_toman>1000000000)return out({error:"INVALID_PRICE_TOMAN"},400,o);price=b.price_toman*10;set.push("price_irr=?","price_updated_at=?","price_updated_by=?");v.push(price,Math.floor(Date.now()/1000),a.id);}
  if(Object.hasOwn(b,"is_active")){if(typeof b.is_active!=="boolean")return out({error:"INVALID_IS_ACTIVE"},400,o);if(b.is_active&&price===null)return out({error:"PRICE_REQUIRED_BEFORE_ACTIVATION"},400,o);set.push("is_active=?");v.push(b.is_active?1:0);}
  if(Object.hasOwn(b,"is_featured")){if(typeof b.is_featured!=="boolean")return out({error:"INVALID_IS_FEATURED"},400,o);set.push("is_featured=?");v.push(b.is_featured?1:0);}
  if(Object.hasOwn(b,"description")){if(typeof b.description!=="string"||b.description.length>500)return out({error:"INVALID_DESCRIPTION"},400,o);set.push("description=?");v.push(b.description);}
  if(!set.length)return out({error:"NO_CHANGES"},400,o);
  set.push("updated_at=?");v.push(Math.floor(Date.now()/1000),id);
  const q=[env.DB.prepare("UPDATE cp_plans SET "+set.join(",")+" WHERE id=?").bind(...v)];
  if(price!==old.price_irr)q.push(env.DB.prepare("INSERT INTO cp_plan_price_history(id,plan_id,old_price_irr,new_price_irr,changed_by,changed_at,reason) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),id,old.price_irr,price,a.id,Math.floor(Date.now()/1000),typeof b.reason==="string"?b.reason.slice(0,300):null));
  await env.DB.batch(q);return out({ok:true,plans:await list(env)},200,o);
 }
 return out({error:"NOT_FOUND"},404,o);
 }catch(e){const x=String(e&&e.message||e),s=["AUTH_REQUIRED","BAD_TOKEN","INVALID_FIREBASE_TOKEN","EMAIL_REQUIRED"].includes(x)?401:x==="ADMIN_ONLY"||x==="ACCOUNT_DISABLED"?403:500;return out({error:s===500?"INTERNAL_ERROR":x},s,o);}
}};