var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var FIREBASE_ORIGIN = "https://cinema-party-248be-default-rtdb.europe-west1.firebasedatabase.app";
var ALLOWED_METHODS = /* @__PURE__ */ new Set([
  "GET",
  "PUT",
  "PATCH",
  "POST",
  "DELETE"
]);
var ALLOWED_QUERY = /* @__PURE__ */ new Set([
  "orderBy",
  "limitToFirst",
  "limitToLast",
  "startAt",
  "endAt",
  "equalTo",
  "shallow",
  "print",
  "format",
  "timeout",
  "writeSizeLimit"
]);
function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, PUT, PATCH, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, X-Firebase-ETag",
    "Access-Control-Max-Age": "86400"
  };
}
__name(corsHeaders, "corsHeaders");
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(),
      ...extra
    }
  });
}
__name(json, "json");
async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sha256,"sha256");
async function deriveSaleCode(secret,orderId,durationDays){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(`cinema-party-sale-v1:${orderId}:${durationDays}`)));const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";let code="CP";for(let i=0;i<20;i++)code+=alphabet[bytes[i]%alphabet.length];return code}
__name(deriveSaleCode,"deriveSaleCode");
function randomLicenseCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return "CP" + [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
}
__name(randomLicenseCode, "randomLicenseCode");
async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
__name(readJson, "readJson");
function safePath(pathname) {
  const raw = pathname.slice("/db/".length);
  if (!raw || raw.includes("..") || raw.includes("\\") || raw.startsWith("/") || raw.includes("//")) return null;
  const decoded = raw.split("/").map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return "";
    }
  });
  if (decoded.some((part) => !part || part === "." || part === "..")) {
    return null;
  }
  if (decoded[0] !== "rooms") return null;
  return decoded.map((part) => encodeURIComponent(part)).join("/");
}
__name(safePath, "safePath");
async function callLicenseObject(env, path, body) {
  if (!env.LICENSE_CODES) {
    throw new Error("LICENSE_CODES binding is not configured");
  }
  const id = env.LICENSE_CODES.idFromName("license-registry");
  const stub = env.LICENSE_CODES.get(id);
  return stub.fetch("https://license-object" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}
__name(callLicenseObject, "callLicenseObject");
function withSseKeepAlive(body, intervalMs = 20000) {
  if (!body) return body;
  const reader = body.getReader();
  let timer;
  let closed = false;
  return new ReadableStream({
    start(controller) {
      const pump = async () => {
        try {
          while (!closed) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) controller.enqueue(value);
          }
          if (!closed) controller.close();
        } catch (error) { if (!closed) controller.error(error); }
        finally { closed = true; if (timer) clearInterval(timer); try { reader.releaseLock(); } catch {} }
      };
      timer = setInterval(() => { if (!closed) { try { controller.enqueue(new TextEncoder().encode(": keep-alive\n\n")); } catch { closed = true; clearInterval(timer); } } }, intervalMs);
      pump();
    },
    async cancel(reason) { closed = true; if (timer) clearInterval(timer); try { await reader.cancel(reason); } catch {} }
  });
}
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders()
      });
    }
    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        ok: true,
        service: "cinema-party-firebase-bridge",
        version: "2.5.12-sse",
        licenseSystem: true,
        sseKeepAlive: true
      });
    }
    if (url.pathname === "/admin/updates" && request.method === "GET") return new Response("<!doctype html><html lang=\"fa\" dir=\"rtl\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>پنل سازنده Cinema Party</title><style>body{background:#0b1220;color:#eef3ff;font:16px Tahoma;padding:18px}main{max-width:700px;margin:auto;background:#18243a;padding:22px;border-radius:18px}label{display:block;margin:12px 0 5px}input,textarea,select{box-sizing:border-box;width:100%;padding:12px;background:#0d1728;color:white;border:1px solid #405371;border-radius:9px}textarea{min-height:100px}button{padding:12px;margin:12px 5px 0 0;border:0;border-radius:9px;background:#4789ff;color:white;font-weight:bold}.muted{color:#aab8cf;font-size:13px}#status{white-space:pre-wrap;margin-top:12px}</style><main><h2>پنل سازنده Cinema Party</h2><p id=\"current\" class=\"muted\">در حال دریافت وضعیت...</p><label>رمز مدیریت Worker</label><small>رمز محرمانه پنل برای اجازه انتشار؛ آن را با کسی به اشتراک نگذارید.</small><input id=\"secret\" type=\"password\" autocomplete=\"off\"><label>شماره نسخه (versionCode)</label><small>عدد داخلی نسخه؛ برای هر انتشار باید از نسخه قبلی بزرگ‌تر باشد.</small><input id=\"code\" type=\"number\" min=\"1\"><label>نام نسخه</label><small>نام نمایشی نسخه، مانند 2.5.14.</small><input id=\"name\" placeholder=\"2.5.14\"><label>حداقل نسخه مجاز</label><small>قدیمی‌ترین کد نسخه‌ای که اجازه استفاده دارد.</small><input id=\"min\" type=\"number\" value=\"1\"><label>لینک مستقیم HTTPS فایل APK</label><small>آدرس مستقیم دانلود فایل APK؛ نه صفحه اشتراک‌گذاری.</small><input id=\"apk\" type=\"url\"><label>توضیحات تغییرات</label><small>خلاصه امکانات جدید و اصلاحات این نسخه که به کاربران نمایش داده می‌شود.</small><textarea id=\"notes\"></textarea><label>سیاست به‌روزرسانی</label><small>اختیاری یعنی انتخاب با کاربر؛ اجباری فقط برای اصلاحات ضروری.</small><select id=\"force\"><option value=\"false\">اختیاری</option><option value=\"true\">اجباری</option></select><button id=\"publish\">انتشار نسخه</button><button id=\"disable\">غیرفعال‌کردن اعلان</button><button id=\"refresh\">تازه‌سازی</button><div id=\"status\">اطلاعات نسخه را وارد کنید.</div><p class=\"muted\">رمز در صفحه ذخیره نمی‌شود. APK باید با کلید امضای قبلی برنامه امضا شده و لینک مستقیم HTTPS داشته باشد.</p></main><script src=\"/admin/updates.js\" defer></script></html>",{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});

    if (url.pathname === "/admin/updates.js" && request.method === "GET") return new Response("document.addEventListener(\"DOMContentLoaded\",function(){const el=id=>document.getElementById(id);let busy=false;async function refresh(){const out=el(\"current\");out.textContent=\"در حال دریافت وضعیت...\";const c=new AbortController(),t=setTimeout(()=>c.abort(),8000);try{const r=await fetch(\"/updates/latest?ts=\"+Date.now(),{cache:\"no-store\",signal:c.signal});const raw=await r.text();let d;try{d=JSON.parse(raw)}catch(_){throw new Error(\"پاسخ نامعتبر سرور؛ HTTP \"+r.status)}if(!r.ok)throw new Error((d.error||\"خطای سرور\")+\"؛ HTTP \"+r.status);out.textContent=d.enabled?\"به‌روزرسانی فعال است: نسخه \"+(d.versionName||\"؟\")+\" (کد \"+d.versionCode+\")\":\"فعلاً به‌روزرسانی فعالی منتشر نشده است.\";out.dataset.enabled=String(!!d.enabled)}catch(e){out.textContent=e.name===\"AbortError\"?\"خطا: سرور پس از ۸ ثانیه پاسخ نداد.\":\"خطا در دریافت وضعیت: \"+e.message}finally{clearTimeout(t)}}async function send(enabled){if(busy)return;const secret=el(\"secret\").value.trim();if(!secret){el(\"status\").textContent=\"رمز مدیریت را وارد کنید.\";return}if(!enabled&&!confirm(\"اعلان به‌روزرسانی غیرفعال شود؟ اطلاعات نسخه و لینک حفظ می‌شود.\"))return;if(enabled&&!confirm(\"نسخه جدید منتشر شود و به کاربران نمایش داده شود؟\"))return;busy=true;const p=el(\"publish\"),d=el(\"disable\");p.disabled=d.disabled=true;el(\"status\").textContent=enabled?\"در حال انتشار نسخه...\":\"در حال غیرفعال‌کردن اعلان...\";const body=enabled?{enabled:true,versionCode:Number(el(\"code\").value),versionName:el(\"name\").value,minVersionCode:Number(el(\"min\").value),apkUrl:el(\"apk\").value,releaseNotes:el(\"notes\").value,force:el(\"force\").value===\"true\"}:{enabled:false};try{const r=await fetch(\"/admin/updates/publish\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\",\"Authorization\":\"Bearer \"+secret},body:JSON.stringify(body)});const raw=await r.text();let result;try{result=JSON.parse(raw)}catch(_){throw new Error(\"پاسخ نامعتبر؛ HTTP \"+r.status)}el(\"status\").textContent=\"HTTP \"+r.status+\" | \"+JSON.stringify(result);if(r.ok)await refresh()}catch(e){el(\"status\").textContent=\"خطا: \"+e.message}finally{busy=false;p.disabled=d.disabled=false}}el(\"publish\").onclick=()=>send(true);el(\"disable\").onclick=()=>send(false);el(\"refresh\").onclick=refresh;refresh()});",{headers:{"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"no-store"}});
    if (url.pathname === "/updates/latest" && request.method === "GET") { const r=await callLicenseObject(env,"/update-get",{}); return json(await r.json(),r.status,{"Cache-Control":"no-store"}); }
    if (url.pathname === "/admin/updates/publish" && request.method === "POST") { const secret=env.LICENSE_ADMIN_SECRET, auth=request.headers.get("Authorization")||""; if(!secret||auth!=="Bearer "+secret)return json({error:"Unauthorized"},401); const v=await readJson(request); if(!v)return json({error:"Invalid JSON"},400); if(v.enabled===false){ const currentResponse=await callLicenseObject(env,"/update-get",{}); const current=await currentResponse.json(); if(!currentResponse.ok)return json({error:"Could not read current update metadata"},currentResponse.status); const data={...current,enabled:false,updatedAt:new Date().toISOString()}; const saved=await callLicenseObject(env,"/update-put",data); const result=await saved.json(); return json({...result,enabled:false,preserved:true},saved.status); } const versionCode=Number(v.versionCode), minVersionCode=Number(v.minVersionCode||1), versionName=String(v.versionName||"").trim(), apkUrl=String(v.apkUrl||"").trim(), releaseNotes=String(v.releaseNotes||"").trim(); let valid=false; try{const u=new URL(apkUrl);valid=u.protocol==="https:"&&u.pathname.toLowerCase().endsWith(".apk")}catch{} if(!Number.isInteger(versionCode)||versionCode<1||!Number.isInteger(minVersionCode)||minVersionCode<1||minVersionCode>versionCode||!versionName||versionName.length>64||!valid||releaseNotes.length>6000)return json({error:"Invalid update metadata"},400); const currentResponse=await callLicenseObject(env,"/update-get",{}); const current=await currentResponse.json(); if(currentResponse.ok&&Number(current.versionCode||0)>0&&versionCode<=Number(current.versionCode||0))return json({error:"versionCode must be greater than the currently published versionCode"},409); const data={enabled:true,versionCode,versionName,minVersionCode,apkUrl,releaseNotes,force:v.force===true,updatedAt:new Date().toISOString()}; const saved=await callLicenseObject(env,"/update-put",data); return json(await saved.json(),saved.status); }if (url.pathname === "/probe" && request.method === "GET") {
      try {
        const upstream = await fetch(
          `${FIREBASE_ORIGIN}/.json?shallow=true`,
          {
            method: "GET",
            headers: { Accept: "application/json" }
          }
        );
        const body = await upstream.text();
        return json({
          worker: "ok",
          firebaseReachable: true,
          firebaseHttpStatus: upstream.status,
          firebaseResponse: body.slice(0, 1200),
          note: upstream.status === 401 || upstream.status === 403 ? "Cloudflare reached Firebase; database rules require authentication." : "Cloudflare reached Firebase."
        });
      } catch (error) {
        return json({
          worker: "ok",
          firebaseReachable: false,
          error: String(error).slice(0, 500)
        }, 502);
      }
    }
    if(url.pathname==="/admin/license/issue-order"&&request.method==="POST"){const a=env.LICENSE_ADMIN_SECRET||"";if(!a||(request.headers.get("Authorization")||"")!==`Bearer ${a}`)return json({error:"Admin authorization failed"},401);const secret=env.LICENSE_SALE_HMAC_SECRET||"";if(secret.length<32)return json({error:"Signing secret missing"},503);const body=await readJson(request);if(!body)return json({error:"Invalid JSON"},400);const orderId=String(body.orderId||""),durationDays=Number(body.durationDays),ownerUid=String(body.ownerUid||"");if(!/^[A-Za-z0-9_-]{8,80}$/.test(orderId)||![30,60,90,180].includes(durationDays)||!/^[A-Za-z0-9_-]{10,128}$/.test(ownerUid))return json({error:"Invalid order, duration, or owner"},400);try{const code=await deriveSaleCode(secret,orderId,durationDays),licenseHash=await sha256(code),r=await callLicenseObject(env,"/sale-issue",{orderId,durationDays,licenseHash,ownerUid}),d=await r.json();if(!r.ok||!d.ok)return json(d,r.status);return json({ok:true,orderId,code,licenseId:licenseHash,durationDays,idempotent:d.idempotent===true})}catch(e){return json({error:"License issuance failed"},500)}}
    if (url.pathname === "/admin/license/create" && request.method === "POST") {
      return json({error:"Perpetual license issuance is disabled. Use timed plans only."},410);
      const secret = env.LICENSE_ADMIN_SECRET;
      const auth = request.headers.get("Authorization") || "";
      if (!secret || auth !== `Bearer ${secret}`) {
        return json({ error: "Unauthorized" }, 401);
      }
      try {
        const code = randomLicenseCode();
        const licenseHash = await sha256(code);
        const result = await callLicenseObject(
          env,
          "/create",
          { licenseHash }
        );
        const data = await result.json();
        if (!result.ok) {
          return json(data, result.status);
        }
        return json({
          ok: true,
          code,
          licenseId: licenseHash,
          status: "available",
          message: "License created. Save this code securely."
        });
      } catch (error) {
        return json({
          error: "License creation failed",
          detail: String(error).slice(0, 300)
        }, 500);
      }
    }
    if (url.pathname === "/admin/license/status" && request.method === "POST") {
      const secret = env.LICENSE_ADMIN_SECRET; const auth = request.headers.get("Authorization") || "";
      if (!secret || auth !== `Bearer ${secret}`) return json({ error: "Unauthorized" }, 401);
      const body = await readJson(request); if (!body || typeof body.licenseId !== "string" || !/^[a-f0-9]{64}$/.test(body.licenseId)) return json({ error: "Valid licenseId required" }, 400);
      try { const result = await callLicenseObject(env, "/status", { licenseHash: body.licenseId }); const data = await result.json(); return json(data, result.status); }
      catch (error) { return json({ error: "License status unavailable", detail: String(error).slice(0, 200) }, 502); }
    }
    if (url.pathname === "/license/redeem" && request.method === "POST") {
      const body = await readJson(request);
      if (!body || typeof body.code !== "string" || typeof body.deviceId !== "string" || !body.code.trim() || !body.deviceId.trim()) {
        return json({
          error: "code and deviceId are required"
        }, 400);
      }
      try {
        const code = body.code.trim().toUpperCase();
        const deviceId = body.deviceId.trim();
        const licenseHash = await sha256(code);
        const deviceHash = await sha256(deviceId);
        const result = await callLicenseObject(
          env,
          "/redeem",
          { licenseHash, deviceHash }
        );
        const data = await result.json();
        return json(data, result.status);
      } catch (error) {
        return json({
          error: "License activation failed",
          detail: String(error).slice(0, 300)
        }, 500);
      }
    }
    if (url.pathname === "/license/check" && request.method === "POST") {
      const body = await readJson(request);
      if (!body || typeof body.licenseId !== "string" || typeof body.deviceId !== "string" || !body.licenseId.trim() || !body.deviceId.trim()) {
        return json({
          error: "licenseId and deviceId are required"
        }, 400);
      }
      try {
        const deviceHash = await sha256(body.deviceId.trim());
        const result = await callLicenseObject(
          env,
          "/check",
          {
            licenseHash: body.licenseId.trim(),
            deviceHash
          }
        );
        const data = await result.json();
        return json(data, result.status);
      } catch (error) {
        return json({
          error: "License verification failed",
          detail: String(error).slice(0, 300)
        }, 500);
      }
    }
    if (!url.pathname.startsWith("/db/")) {
      return json({ error: "Not found" }, 404);
    }
    if (!ALLOWED_METHODS.has(request.method)) {
      return json({ error: "Method not allowed" }, 405);
    }
    const firebasePath = safePath(url.pathname);
    if (!firebasePath) {
      return json({ error: "Path not allowed" }, 400);
    }
    const bearer = request.headers.get("Authorization") || "";
    const match = bearer.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return json({
        error: "Firebase ID token required in Authorization: Bearer header"
      }, 401);
    }
    const target = new URL(
      `${FIREBASE_ORIGIN}/${firebasePath}.json`
    );
    for (const [key, value] of url.searchParams.entries()) {
      if (key === "auth") continue;
      if (ALLOWED_QUERY.has(key)) {
        target.searchParams.append(key, value);
      }
    }
    target.searchParams.set("auth", match[1]);
    const headers = new Headers();
    const accept = request.headers.get("Accept");
    if (accept) headers.set("Accept", accept);
    const contentType = request.headers.get("Content-Type");
    if (contentType) headers.set("Content-Type", contentType);
    const etag = request.headers.get("X-Firebase-ETag");
    if (etag) headers.set("X-Firebase-ETag", etag);
    const init = {
      method: request.method,
      headers,
      redirect: "follow"
    };
    if (!["GET", "DELETE"].includes(request.method)) {
      init.body = request.body;
    }
    try {
      const upstream = await fetch(target.toString(), init);
      const responseHeaders = new Headers(upstream.headers);
      for (const [key, value] of Object.entries(corsHeaders())) {
        responseHeaders.set(key, value);
      }
      responseHeaders.delete("set-cookie");
      responseHeaders.set("Cache-Control", "no-store");
      const isSse = (request.headers.get("Accept") || "").toLowerCase().includes("text/event-stream") && upstream.ok && upstream.body;
      if (isSse) {
        responseHeaders.set("Content-Type", "text/event-stream; charset=utf-8");
        responseHeaders.set("Cache-Control", "no-store");
        return new Response(withSseKeepAlive(upstream.body, 20000), { status: upstream.status, statusText: upstream.statusText, headers: responseHeaders });
      }
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders
      });
    } catch (error) {
      return json({
        error: "Firebase upstream request failed",
        detail: String(error).slice(0, 500)
      }, 502);
    }
  }
};
var LicenseCodeObject = class {
  static {
    __name(this, "LicenseCodeObject");
  }
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== "POST") return json({ error: "Method not allowed" },405);
    const body = await readJson(request);
    if (!body) return json({ error: "Invalid JSON" },400);
    if (url.pathname === "/update-get") { const x=await this.ctx.storage.get("updateMetadata"); return json(x||{enabled:false,versionCode:0,versionName:"",minVersionCode:1,apkUrl:"",releaseNotes:"",force:false}); }
    if(url.pathname==="/update-put"){await this.ctx.storage.put("updateMetadata",body);return json({ok:true,published:true})}
    if(url.pathname==="/sale-issue"){const {orderId,durationDays,licenseHash,ownerUid}=body;if(typeof orderId!=="string"||!/^[A-Za-z0-9_-]{8,80}$/.test(orderId)||![30,60,90,180].includes(Number(durationDays))||typeof licenseHash!=="string"||!/^[a-f0-9]{64}$/.test(licenseHash)||typeof ownerUid!=="string"||!/^[A-Za-z0-9_-]{10,128}$/.test(ownerUid))return json({error:"Invalid sale data"},400);const r=await this.ctx.storage.transaction(async()=>{const sk="saleOrder:"+orderId,lk="license:"+licenseHash,prior=await this.ctx.storage.get(sk);if(prior){if(prior.licenseHash!==licenseHash||Number(prior.durationDays)!==Number(durationDays)||prior.ownerUid!==ownerUid)return{conflict:true};const e=await this.ctx.storage.get(lk);if(!e||e.saleOrderId!==orderId||e.ownerUid!==ownerUid)return{bad:true};return{idempotent:true}}if(await this.ctx.storage.get(lk))return{conflict:true};const now=Date.now();await this.ctx.storage.put(lk,{status:"available",deviceHash:null,createdAt:now,redeemedAt:null,activatedAt:null,expiresAt:null,durationDays:Number(durationDays),saleOrderId:orderId,ownerUid});await this.ctx.storage.put(sk,{orderId,licenseHash,durationDays:Number(durationDays),ownerUid,createdAt:now});return{idempotent:false}});if(r.conflict)return json({error:"Order/license conflict"},409);if(r.bad)return json({error:"Registry inconsistency"},500);return json({ok:true,idempotent:r.idempotent===true})}
    if (url.pathname === "/create") {
      const {licenseHash,durationDays}=body; if(typeof licenseHash!=="string"||!/^[a-f0-9]{64}$/.test(licenseHash)||![30,60,90,180].includes(Number(durationDays)))return json({error:"Valid hash and duration 30, 60, 90, or 180 required"},400);
      const key = "license:" + licenseHash;
      const result = await this.ctx.storage.transaction(async () => {
        const existing = await this.ctx.storage.get(key);
        if (existing) {
          return { conflict: true };
        }
        await this.ctx.storage.put(key, {
          status:"available",deviceHash:null,createdAt:Date.now(),redeemedAt:null,durationDays:Number(durationDays),activatedAt:null,expiresAt:null
        });
        return { conflict: false };
      });
      if (result.conflict) {
        return json({ error: "License already exists" }, 409);
      }
      return json({ ok: true, status: "available" });
    }
    if (url.pathname === "/redeem") {
      const { licenseHash, deviceHash } = body;
      if (typeof licenseHash !== "string" || typeof deviceHash !== "string" || !licenseHash || !deviceHash) {
        return json({ error: "Invalid license data" }, 400);
      }
      const key = "license:" + licenseHash;
      const result = await this.ctx.storage.transaction(async () => {
        const record = await this.ctx.storage.get(key);
        if (!record) {
          return { status: "not_found" };
        }
        if(![30,60,90,180].includes(Number(record.durationDays)))return{status:"legacy_perpetual_revoked"};const activatedAt=Date.now();if(record.status==="available"){const expiresAt=activatedAt+Number(record.durationDays)*86400000;await this.ctx.storage.put(key,{...record,status:"used",deviceHash,activatedAt,expiresAt,redeemedAt:activatedAt});return{status:"activated",durationDays:Number(record.durationDays),activatedAt,expiresAt}}if(record.status==="used"&&record.deviceHash===deviceHash){if(!Number.isFinite(record.expiresAt)||record.expiresAt<=activatedAt)return{status:"expired"};return{status:"already_activated",durationDays:Number(record.durationDays),activatedAt:record.activatedAt,expiresAt:record.expiresAt}}
        return { status: "used_elsewhere" };
      });
      if (result.status === "not_found") {
        return json({
          ok: false,
          error: "Invalid license code"
        }, 404);
      }
      if(result.status==="used_elsewhere")return json({ok:false,error:"License already used on another device"},409);if(result.status==="legacy_perpetual_revoked")return json({ok:false,revoked:true,error:"Legacy perpetual license revoked"},410);if(result.status==="expired")return json({ok:false,expired:true,error:"License expired"},410);return json({ok:true,status:result.status,licenseId:licenseHash,durationDays:result.durationDays,activatedAt:result.activatedAt,expiresAt:result.expiresAt});
    }
    if (url.pathname === "/status") {
      const { licenseHash } = body; if (typeof licenseHash !== "string" || !/^[a-f0-9]{64}$/.test(licenseHash)) return json({ error: "Invalid license hash" }, 400);
      const record = await this.ctx.storage.get("license:" + licenseHash); if (!record) return json({ ok: false, status: "not_found" }, 404);
      const active = record.status === "used" && Number.isFinite(record.expiresAt) && record.expiresAt > Date.now();
      return json({ ok: true, status: active ? "active" : record.status === "used" ? "expired" : "available", durationDays: Number(record.durationDays) || 0, activatedAt: record.activatedAt || null, expiresAt: record.expiresAt || null, remainingMs: active ? record.expiresAt - Date.now() : 0 });
    }
    if (url.pathname === "/check") {
      const { licenseHash, deviceHash } = body;
      if (typeof licenseHash !== "string" || typeof deviceHash !== "string" || !licenseHash || !deviceHash) {
        return json({ error: "Invalid verification data" }, 400);
      }
      const record = await this.ctx.storage.get(
        "license:" + licenseHash
      );
      if(!record||record.status!=="used"||record.deviceHash!==deviceHash)return json({ok:false,valid:false,error:"Invalid license or device"},403);if(![30,60,90,180].includes(Number(record.durationDays)))return json({ok:false,valid:false,revoked:true},410);if(!Number.isFinite(record.expiresAt)||record.expiresAt<=Date.now())return json({ok:false,valid:false,expired:true},410);return json({ok:true,valid:true,status:"active",durationDays:Number(record.durationDays),activatedAt:record.activatedAt,expiresAt:record.expiresAt,remainingMs:record.expiresAt-Date.now()});
    }
    return json({ error: "Not found" }, 404);
  }
};
export {
  LicenseCodeObject,
  worker_default as default
};
//# sourceMappingURL=worker.js.map
