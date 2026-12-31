// Firebase Authentication REST is routed through our own HTTPS Worker domain.
// This avoids direct browser DNS/VPN filtering of identitytoolkit.googleapis.com.
const AUTH_API = 'https://creator.cinemaparty.ir';
const SALES_API = 'https://cinema-party-admin-api.rieiskwkdkkdidhzxxnxxkdsmd9-c42.workers.dev';
const AUTH_STORAGE_KEY = 'cinema_party_web_auth_v1';
// Set this to the Web OAuth client ID created for Firebase project cinema-party-248be.
const GOOGLE_WEB_CLIENT_ID = '1019297525182-jr1lmrra0pgjp0oft5a2c1kt0fc1sj0b.apps.googleusercontent.com';
let authUser = null;
const authListeners = new Set();
const auth = { get currentUser() { return authUser; } };
function authError(message) {
  const map = {
    EMAIL_EXISTS:'auth/email-already-in-use', INVALID_EMAIL:'auth/invalid-email',
    WEAK_PASSWORD:'auth/weak-password', INVALID_PASSWORD:'auth/wrong-password',
    EMAIL_NOT_FOUND:'auth/user-not-found', USER_DISABLED:'auth/user-disabled',
    INVALID_LOGIN_CREDENTIALS:'auth/invalid-credential', OPERATION_NOT_ALLOWED:'auth/operation-not-allowed',
    TOO_MANY_ATTEMPTS_TRY_LATER:'auth/too-many-requests', EXPIRED_OOB_CODE:'auth/expired-action-code',
    INVALID_OOB_CODE:'auth/invalid-action-code', TOKEN_EXPIRED:'auth/user-token-expired',
    INVALID_ID_TOKEN:'auth/invalid-user-token', AUTH_UPSTREAM_UNAVAILABLE:'auth/network-request-failed',
    TOKEN_UPSTREAM_UNAVAILABLE:'auth/network-request-failed'
  };
  const raw = String(message || 'UNKNOWN');
  const code = raw.split(':')[0].trim();
  return Object.assign(new Error(raw), { code: map[code] || 'auth/internal-error' });
}
async function salesApi(path,user,options={}) {
  const headers = new Headers(options.headers || {});
  headers.set('Authorization','Bearer '+await user.getIdToken());
  const isForm = options.body instanceof FormData;
  if (options.body && !isForm && !headers.has('Content-Type')) headers.set('Content-Type','application/json');
  const response = await fetch(SALES_API+path,{...options,headers,cache:'no-store'});
  const data = options.responseType==='blob' ? await response.blob() : await response.json().catch(()=>({}));
  if(!response.ok) throw Error(data.error || `سرویس فروش پاسخ نامعتبر داد (HTTP ${response.status})`);
  return data;
}
async function authRequest(path, body, form=false) {
  let response;
  try {
    response = await fetch(AUTH_API + path, {
      method:'POST', headers: form ? {'Content-Type':'application/x-www-form-urlencoded'} : {'Content-Type':'application/json'},
      body: form ? body.toString() : JSON.stringify(body), cache:'no-store'
    });
  } catch (e) { throw authError('AUTH_UPSTREAM_UNAVAILABLE'); }
  const data = await response.json().catch(()=>({}));
  if (!response.ok || data.error) throw authError(data.error?.message || 'AUTH_UPSTREAM_UNAVAILABLE');
  return data;
}
function saveAuthUser(user) {
  authUser = user;
  try {
    if (user) localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({idToken:user.idToken,refreshToken:user.refreshToken,expiresAt:user.expiresAt,uid:user.uid,email:user.email,displayName:user.displayName,emailVerified:user.emailVerified}));
    else localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch (_) {}
  authListeners.forEach(fn=>{ try { fn(user); } catch (_) {} });
}
function makeAuthUser(data, previous={}) {
  const user = {
    uid:data.localId || data.user_id || previous.uid || '', email:data.email || previous.email || '',
    displayName:data.displayName || data.displayName === '' ? data.displayName : (previous.displayName || ''),
    emailVerified:typeof data.emailVerified==='boolean'?data.emailVerified:!!previous.emailVerified,
    idToken:data.idToken || data.id_token || previous.idToken || '',
    refreshToken:data.refreshToken || data.refresh_token || previous.refreshToken || '',
    expiresAt:Number(data.expiresAt) || (Date.now() + Number(data.expiresIn || data.expires_in || 3600)*1000),
    async getIdToken(forceRefresh=false) {
      if (forceRefresh || !this.idToken || this.expiresAt < Date.now()+60000) {
        if (!this.refreshToken) throw authError('TOKEN_EXPIRED');
        const form = new URLSearchParams({grant_type:'refresh_token',refresh_token:this.refreshToken});
        const fresh = await authRequest('/auth/token',form,true);
        Object.assign(this,{idToken:fresh.id_token,refreshToken:fresh.refresh_token||this.refreshToken,uid:fresh.user_id||this.uid,expiresAt:Date.now()+Number(fresh.expires_in||3600)*1000});
        saveAuthUser(this);
      }
      return this.idToken;
    }
  };
  return user;
}
async function setPersistence() { return true; }
async function createUserWithEmailAndPassword(_auth,email,password) {
  const d=await authRequest('/auth/v1/accounts:signUp',{email,password,returnSecureToken:true});
  const user=makeAuthUser(d); saveAuthUser(user); return {user};
}
async function signInWithEmailAndPassword(_auth,email,password) {
  const d=await authRequest('/auth/v1/accounts:signInWithPassword',{email,password,returnSecureToken:true});
  const user=makeAuthUser(d); saveAuthUser(user); return {user};
}
async function signInWithGoogleCredential(accessToken) {
  const postBody = new URLSearchParams({access_token:accessToken,providerId:'google.com'}).toString();
  const d = await authRequest('/auth/v1/accounts:signInWithIdp',{postBody,requestUri:SITE_URL,returnSecureToken:true,returnIdpCredential:true});
  const user = makeAuthUser(d); saveAuthUser(user); return {user};
}
async function updateProfile(user,profile) {
  const d=await authRequest('/auth/v1/accounts:update',{idToken:await user.getIdToken(),displayName:profile.displayName,returnSecureToken:true});
  Object.assign(user,{displayName:d.displayName||profile.displayName,idToken:d.idToken||user.idToken,refreshToken:d.refreshToken||user.refreshToken}); saveAuthUser(user);
}
async function sendEmailVerification(user,settings) {
  return authRequest('/auth/v1/accounts:sendOobCode',{requestType:'VERIFY_EMAIL',idToken:await user.getIdToken(),continueUrl:settings?.url});
}
async function sendPasswordResetEmail(_auth,email,settings) {
  return authRequest('/auth/v1/accounts:sendOobCode',{requestType:'PASSWORD_RESET',email,continueUrl:settings?.url});
}
async function reload(user) {
  const d=await authRequest('/auth/v1/accounts:lookup',{idToken:await user.getIdToken()});
  const info=d.users?.[0]; if(!info) throw authError('USER_NOT_FOUND');
  Object.assign(user,{email:info.email||user.email,displayName:info.displayName||user.displayName,emailVerified:!!info.emailVerified}); saveAuthUser(user);
}
async function signOut() { saveAuthUser(null); }
function onAuthStateChanged(_auth,callback) {
  authListeners.add(callback);
  (async()=>{
    try {
      const raw=localStorage.getItem(AUTH_STORAGE_KEY);
      if(raw){const saved=JSON.parse(raw);let user=makeAuthUser(saved);await user.getIdToken(false);await reload(user);}
      else saveAuthUser(null);
    } catch (_) { saveAuthUser(null); }
    callback(authUser);
  })();
  return ()=>authListeners.delete(callback);
}
const SITE_URL = 'https://cinemaparty.ir/';
const actionSettings = { url: SITE_URL, handleCodeInApp: false }; 
const $ = id => document.getElementById(id);
// Escape untrusted text before inserting it into HTML templates.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>\"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;'
  })[ch]);
}
const nav = $('mainNav');
$('menuToggle')?.addEventListener('click',()=>nav?.classList.toggle('open'));
nav?.querySelectorAll('a').forEach(a=>a.addEventListener('click',e=>{nav.classList.remove('open');if(a.id==='dashboardMenuLink'){e.preventDefault();openModal();}}));
const modal=$('accountModal');
const openModal=()=>{modal?.classList.add('show');modal?.setAttribute('aria-hidden','false');document.body.style.overflow='hidden';if(currentUser)renderProfile(currentUser);else setMode('login')};
const openAccountDashboard=()=>{if(!modal)return;modal.classList.add('show');modal.setAttribute('aria-hidden','false');document.body.style.overflow='hidden';if(currentUser)renderProfile(currentUser);};
const closeModal=()=>{modal?.classList.remove('show');modal?.setAttribute('aria-hidden','true');document.body.style.overflow=''};
$('accountBtn')?.addEventListener('click',openModal);$('accountBtn2')?.addEventListener('click',openModal);$('modalClose')?.addEventListener('click',closeModal);
// Keep the public landing page compatible with both the older three-card HTML
// and the refreshed four-plan source package.
const carouselBeforePlanState=$('plansCarousel');
if(carouselBeforePlanState&&!carouselBeforePlanState.querySelector('[data-plan-days="60"]')){
 const slide=document.createElement('article');slide.className='plan-slide';slide.dataset.slide='1';
 slide.innerHTML='<div class="plan-slide-glow"></div><div class="plan-slide-head"><span class="plan-tier">02 / BIMONTHLY</span><span class="plan-symbol">◈</span></div><div class="plan-slide-body"><small>برای همراهی بیشتر</small><h3>اشتراک دوماهه</h3><div class="plan-duration">۶۰ <span>روز</span></div><p>دو ماه تماشای گروهی و ساخت لحظه‌های سینمایی با دوستان.</p><ul><li>دسترسی به امکانات اشتراک</li><li>ساخت و پیوستن به لابی</li><li>تمدید با خرید پلن جدید</li></ul></div><button type="button" class="btn btn-glass plan-buy" data-plan-days="60" aria-pressed="false">انتخاب پلن دوماهه <span>←</span></button>';
 const old=[...carouselBeforePlanState.querySelectorAll('.plan-slide')];carouselBeforePlanState.insertBefore(slide,old[1]||null);
 [...carouselBeforePlanState.querySelectorAll('.plan-slide')].forEach((el,i)=>{el.dataset.slide=String(i);const tier=el.querySelector('.plan-tier');if(tier&&i===2)tier.textContent='03 / QUARTERLY';if(tier&&i===3)tier.textContent='04 / HALF YEAR';});
 const dots=$('plansDots');if(dots){const dot=document.createElement('button');dot.type='button';dot.setAttribute('aria-label','پلن دوماهه');dots.insertBefore(dot,dots.children[1]||null);[...dots.children].forEach((el,i)=>{el.dataset.goSlide=String(i);if(i===0)el.classList.add('active');else el.classList.remove('active');});}
 const small=document.querySelector('.plans-accordion-main summary small');if(small)small.textContent='۳۰، ۶۰، ۹۰ و ۱۸۰ روزه · برای جابه‌جایی، کارت‌ها را بکش';
 const intro=document.querySelector('#plans .section-head p');if(intro)intro.textContent='چهار پلن اشتراک در یک پنل سینمایی قرار دارند. کارت‌ها را با انگشت از راست به چپ بکش تا پلن دلخواهت را انتخاب کنی.';
 const note=document.querySelector('.plans-note');if(note)note.textContent='قیمت و اطلاعات پرداخت به‌صورت زنده از پنل مدیریت فروش دریافت می‌شود. برای مشاهده مبلغ دقیق، ارسال رسید و پیگیری سفارش وارد داشبورد کاربری شو. سفارش‌ها پس از بررسی دستی تأیید می‌شوند.';
}
const planCarousel=$('plansCarousel');
const planSlides=[...(planCarousel?.querySelectorAll('.plan-slide')||[])];
const planDots=[...($('plansDots')?.querySelectorAll('[data-go-slide]')||[])];
function setPlanSlide(index){const safe=Math.max(0,Math.min(planSlides.length-1,index));planDots.forEach((dot,i)=>dot.classList.toggle('active',i===safe));const counter=$('plansSlideCount');if(counter)counter.textContent=`0${safe+1} / 0${planSlides.length}`;}
planDots.forEach(dot=>dot.addEventListener('click',()=>{const slide=planSlides[Number(dot.dataset.goSlide)];slide?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest',inline:'center'});setPlanSlide(Number(dot.dataset.goSlide));}));
if(planCarousel&&planSlides.length){let raf=0;planCarousel.addEventListener('scroll',()=>{if(raf)return;raf=requestAnimationFrame(()=>{raf=0;const box=planCarousel.getBoundingClientRect();const center=box.left+box.width/2;let nearest=0,best=Infinity;planSlides.forEach((slide,i)=>{const r=slide.getBoundingClientRect();const d=Math.abs((r.left+r.width/2)-center);if(d<best){best=d;nearest=i;}});setPlanSlide(nearest);});},{passive:true});setPlanSlide(0);}
document.querySelectorAll('.plan-buy').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.plan-buy').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));window.sessionStorage.setItem('cp_selected_plan_days',button.dataset.planDays||'');openModal();if(currentUser?.emailVerified){renderProfile(currentUser);notice('به داشبورد خرید منتقل شدی. پلن انتخابی را در فرم سفارش بررسی کن.','success');}else{notice('برای ثبت سفارش، ابتدا وارد حساب کاربری شو و ایمیل خود را تأیید کن.','');}}));
modal?.addEventListener('click',e=>{if(e.target===modal)closeModal()});document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});
let mode='login',currentUser=null;
function notice(message,type=''){const el=$('authNotice');if(!el)return;el.textContent=message;el.className='auth-notice show '+type;}
function clearNotice(){const el=$('authNotice');if(el){el.textContent='';el.className='auth-notice';}}
function setMode(next){
  mode=next;clearNotice();$('authForm').hidden=false;$('profileView').hidden=true;
  $('nameField').hidden=mode!=='register';$('passwordField').hidden=mode==='reset';
  $('password').required=mode!=='reset';$('password').autocomplete=mode==='register'?'new-password':'current-password';
  $('modalTitle').textContent=mode==='register'?'ساخت حساب Cinema Party':mode==='reset'?'بازیابی رمز عبور':'ورود به حساب';
  $('authIntro').textContent=mode==='register'?'با ایمیل خود یک حساب امن بساز.':mode==='reset'?'لینک بازیابی رمز به ایمیل تو ارسال می‌شود.':'برای ادامه وارد حساب Cinema Party شو.';
  $('authSubmit').textContent=mode==='register'?'ساخت حساب':mode==='reset'?'ارسال لینک بازیابی':'ورود';
  $('authActions').hidden=mode==='reset';$('googleSignIn').hidden=mode==='reset';$('googleAuthHint').hidden=mode==='reset';$('switchRegister').textContent=mode==='register'?'قبلاً حساب داری؟ ورود':'ساخت حساب جدید';
  $('forgotPassword').hidden=mode!=='login';$('resendVerify').hidden=true;$('refreshVerify').hidden=true;$('signOutBtn').hidden=true;
}
$('switchRegister')?.addEventListener('click',()=>setMode(mode==='register'?'login':'register'));
$('forgotPassword')?.addEventListener('click',()=>setMode('reset'));
function friendlyError(error){
 const code=error?.code||'';
 const map={
 'auth/invalid-email':'آدرس ایمیل معتبر نیست.','auth/user-not-found':'حسابی با این ایمیل پیدا نشد.','auth/wrong-password':'رمز عبور اشتباه است.','auth/invalid-credential':'ایمیل یا رمز عبور صحیح نیست.',
 'auth/email-already-in-use':'این ایمیل قبلاً ثبت شده است.','auth/weak-password':'رمز عبور باید حداقل ۸ کاراکتر باشد.','auth/too-many-requests':'تلاش‌های زیادی انجام شده؛ کمی بعد دوباره امتحان کن.',
 'auth/network-request-failed':'ارتباط با درگاه امن احراز هویت برقرار نشد. اتصال دامنه creator.cinemaparty.ir و وضعیت سرویس را بررسی کن؛ برای ورود عادی نباید نیاز به VPN باشد.',
 'auth/operation-not-allowed':'ورود ایمیلی در Firebase فعال نیست. در Firebase Console بخش Authentication → Sign-in method، گزینه Email/Password را فعال کن.',
 'auth/unauthorized-domain':'دامنه فعلی سایت در Firebase مجاز نشده است. در Authentication → Settings → Authorized domains دامنه‌های cinemaparty.ir و www.cinemaparty.ir را اضافه کن.',
 'auth/api-key-not-valid':'Firebase Web API Key معتبر نیست یا محدودیت آن دامنه سایت را مسدود کرده است. تنظیمات API key و Web App را بررسی کن.',
 'auth/app-not-authorized':'این Web App یا دامنه برای Firebase مجاز نیست؛ تنظیمات Authorized domains و API key را بررسی کن.',
 'auth/configuration-not-found':'پیکربندی ورود ایمیلی در پروژه Firebase پیدا نشد؛ Email/Password را فعال کن.',
 'auth/internal-error':'Firebase خطای داخلی برگرداند. چند دقیقه بعد دوباره امتحان کن و تنظیمات Authentication را بررسی کن.'
 };
 return map[code]||(code ? ('کد خطا: '+code+' — '+(error?.message||'خطای ناشناخته')) : (error?.message||'خطای ناشناخته'));
}
$('authForm')?.addEventListener('submit',async e=>{
 e.preventDefault();clearNotice();const email=$('email').value.trim();const password=$('password').value;const btn=$('authSubmit');
 btn.disabled=true;btn.textContent='در حال ارتباط امن…';
 try{
  if(mode==='register'){
   const name=$('displayName').value.trim();if(name.length<2)throw new Error('نام نمایشی باید حداقل دو حرف داشته باشد.');
   const result=await createUserWithEmailAndPassword(auth,email,password);await updateProfile(result.user,{displayName:name});
   await sendEmailVerification(result.user,actionSettings);await reload(result.user);currentUser=result.user;closeModal();$('accountBtn').textContent='داشبورد کاربری';if($('accountBtn2'))$('accountBtn2').textContent='داشبورد کاربری';showSiteToast('حساب ساخته شد؛ ایمیل خود را برای فعال‌شدن خرید تأیید کن.');
   notice('حساب ساخته شد. لینک تأیید به ایمیل تو ارسال شد. پوشه Spam را هم بررسی کن.','success');
  }else if(mode==='login'){
   const result=await signInWithEmailAndPassword(auth,email,password);await reload(result.user);
   currentUser=result.user;closeModal();$('accountBtn').textContent='داشبورد کاربری';if($('accountBtn2'))$('accountBtn2').textContent='داشبورد کاربری';showSiteToast(result.user.emailVerified?'خوش آمدی؛ برای مدیریت حساب، داشبورد را باز کن.':'وارد شدی؛ برای خرید، ایمیل را تأیید کن.');
   if(!result.user.emailVerified){notice('ورود انجام شد، اما ایمیل هنوز تأیید نشده است. از دکمه ارسال دوباره ایمیل تأیید استفاده کن.','warning');}
   else notice('ورود موفق بود. خوش آمدی!','success');
  }else{
   await sendPasswordResetEmail(auth,email,actionSettings);notice('اگر این ایمیل در سامانه ثبت شده باشد، لینک بازیابی برای آن ارسال شده است.','success');
  }
 }catch(err){notice(friendlyError(err),'error');}
 finally{btn.disabled=false;btn.textContent=mode==='register'?'ساخت حساب':mode==='reset'?'ارسال لینک بازیابی':'ورود';}
});
$('resendVerify')?.addEventListener('click',async()=>{const user=auth.currentUser;if(!user)return;try{await sendEmailVerification(user,actionSettings);notice('ایمیل تأیید دوباره ارسال شد. صندوق ورودی و Spam را بررسی کن.','success');}catch(e){notice(friendlyError(e),'error');}});
$('refreshVerify')?.addEventListener('click',async()=>{const user=auth.currentUser;if(!user)return;try{await reload(user);const fresh=auth.currentUser;if(fresh?.emailVerified){renderProfile(fresh);notice('ایمیل تأیید شد؛ حساب فعال است.','success');}else notice('هنوز تأیید ایمیل دریافت نشده است. پس از کلیک روی لینک، دوباره بررسی کن.','warning');}catch(e){notice(friendlyError(e),'error');}});
$('signOutBtn')?.addEventListener('click',async()=>{try{await signOut(auth);currentUser=null;setMode('login');notice('از حساب خارج شدی.','success');}catch(e){notice(friendlyError(e),'error');}});

function showSiteToast(message){const el=$('toast');if(!el)return;el.textContent=message;el.classList.add('show');clearTimeout(showSiteToast.timer);showSiteToast.timer=setTimeout(()=>el.classList.remove('show'),3600);}
$('googleSignIn')?.addEventListener('click',()=>{
 if(!GOOGLE_WEB_CLIENT_ID||GOOGLE_WEB_CLIENT_ID.startsWith('YOUR_')){notice('برای فعال‌سازی ورود Google، شناسه OAuth وب پروژه cinema-party-248be باید در GOOGLE_WEB_CLIENT_ID قرار بگیرد و دامنه cinemaparty.ir در Google Cloud مجاز شود.','warning');return;}
 if(!window.google?.accounts?.oauth2){notice('سرویس ورود Google بارگذاری نشد؛ اتصال اینترنت و محدودیت اسکریپت accounts.google.com را بررسی کن.','error');return;}
 const client=window.google.accounts.oauth2.initTokenClient({client_id:GOOGLE_WEB_CLIENT_ID,scope:'openid email profile',callback:async response=>{if(response.error||!response.access_token){notice('دریافت مجوز Google ناموفق بود. دوباره تلاش کن.','error');return;}try{const result=await signInWithGoogleCredential(response.access_token);currentUser=result.user;closeModal();$('accountBtn').textContent='داشبورد کاربری';if($('accountBtn2'))$('accountBtn2').textContent='داشبورد کاربری';showSiteToast('ورود با Google موفق بود.');}catch(e){notice(friendlyError(e),'error');}}});
 client.requestAccessToken({prompt:'select_account'});
});

function renderProfile(user){
 currentUser=user;const verified=!!user.emailVerified;
 $('authForm').hidden=true;$('profileView').hidden=false;$('authActions').hidden=true;
 // Unverified users need the resend action; verified users can refresh verification state.
 $('resendVerify').hidden=verified;$('refreshVerify').hidden=verified;$('signOutBtn').hidden=false;
 $('modalTitle').textContent='پنل کاربری من';$('authIntro').textContent='پروفایل، اشتراک‌ها و سفارش‌های Cinema Party';
 $('profileView').innerHTML=`<section class="profile-summary"><h3>اطلاعات حساب</h3><div>نام نمایشی: <b>${escapeHtml(user.displayName||'کاربر Cinema Party')}</b></div><div>ایمیل: <b dir="ltr">${escapeHtml(user.email||'')}</b></div><div>وضعیت ایمیل: <b>${verified?'تأیید شده ✓':'در انتظار تأیید'}</b></div></section><section class="profile-edit"><h3>ویرایش حساب</h3><label>نام نمایشی<input id="profileNameEdit" maxlength=50 value="${escapeHtml(user.displayName||'')}" autocomplete="name"></label><button type="button" class="btn btn-glass" id="saveProfileName">ذخیره نام</button><label>ایمیل جدید<input id="profileEmailEdit" type="email" dir="ltr" value="${escapeHtml(user.email||'')}" autocomplete="email"></label><button type="button" class="btn btn-glass" id="saveProfileEmail">تغییر ایمیل</button><small>برای تغییر ایمیل ممکن است Firebase ورود مجدد را درخواست کند.</small></section><div id="subscriptionSummary" class="subscription-summary"><h3>وضعیت اشتراک</h3><p>پس از فعال‌سازی لایسنس در برنامه و همگام‌سازی حساب، وضعیت اشتراک اینجا نمایش داده می‌شود.</p></div><div id="salesPortal" class="license-pending">${verified?'در حال دریافت پلن‌ها…':'برای خرید ابتدا ایمیل را تأیید کن.'}</div>`;
 $('accountBtn').textContent='داشبورد کاربری';if($('accountBtn2'))$('accountBtn2').textContent='داشبورد کاربری';
 $('saveProfileName')?.addEventListener('click',async()=>{const name=$('profileNameEdit')?.value.trim()||'';if(name.length<2){notice('نام نمایشی باید حداقل دو حرف باشد.','warning');return;}try{await updateProfile(user,{displayName:name});notice('نام نمایشی ذخیره شد.','success');renderProfile(user);}catch(e){notice(friendlyError(e),'error');}});
 $('saveProfileEmail')?.addEventListener('click',async()=>{const email=$('profileEmailEdit')?.value.trim()||'';if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){notice('ایمیل جدید معتبر نیست.','warning');return;}if(email===user.email){notice('ایمیل تغییری نکرده است.','');return;}try{const d=await authRequest('/auth/v1/accounts:update',{idToken:await user.getIdToken(),email,returnSecureToken:true});Object.assign(user,{email:d.email||email,idToken:d.idToken||user.idToken,refreshToken:d.refreshToken||user.refreshToken,emailVerified:false});saveAuthUser(user);notice('ایمیل تغییر کرد؛ لینک تأیید ایمیل جدید را بررسی کن.','success');renderProfile(user);}catch(e){notice(friendlyError(e),'error');}});
 if(verified)loadSalesPortal(user);else{const root=$('salesPortal');if(root)root.innerHTML='<h3>پلن‌های اشتراک</h3><p class="verify-gate">برای مشاهده قیمت و اطلاعات پرداخت، ابتدا ایمیل خود را از طریق لینک ارسال‌شده تأیید کن.</p><div class="sales-card"><b>اشتراک یک‌ماهه</b> · ۳۰ روز</div><div class="sales-card"><b>اشتراک دوماهه</b> · ۶۰ روز</div><div class="sales-card"><b>اشتراک سه‌ماهه</b> · ۹۰ روز</div><div class="sales-card"><b>اشتراک شش‌ماهه</b> · ۱۸۰ روز</div>';}
}
async function loadSalesPortal(user){
 const root=$('salesPortal');if(!root)return;
 try{
  await salesApi('/api/auth/sync',user,{method:'POST',body:'{}'});
  const [planData,paymentData,orderData,licenseData]=await Promise.all([
   salesApi('/api/plans',user),salesApi('/api/payment-config',user),salesApi('/api/my/orders',user),salesApi('/api/my/license',user)
  ]);
  const plans=(planData.plans||[]).filter(p=>p.is_active&&Number(p.price_toman)>0);
  const bank=paymentData.bank||{};
  const activeLicense=licenseData.active&&licenseData.license?licenseData.license:null;
  const upcoming=licenseData.upcoming||null;
  const summary=$('subscriptionSummary');
  if(summary){
   if(activeLicense) summary.innerHTML=`<h3>وضعیت اشتراک</h3><p><b>${escapeHtml(activeLicense.plan_name||'اشتراک فعال')}</b> · ${Number(activeLicense.duration_days||0)} روز</p><p>پایان اعتبار: ${new Date(Number(activeLicense.expires_at)*1000).toLocaleString('fa-IR')}</p><p>${Math.max(0,Math.ceil(Number(activeLicense.remaining_seconds||0)/86400)).toLocaleString('fa-IR')} روز باقی‌مانده</p>`;
   else if(upcoming) summary.innerHTML=`<h3>وضعیت اشتراک</h3><p>اشتراک بعدی: ${escapeHtml(upcoming.plan_name||'اشتراک رزروشده')} · شروع ${new Date(Number(upcoming.starts_at)*1000).toLocaleDateString('fa-IR')}</p>`;
   else summary.innerHTML='<h3>وضعیت اشتراک</h3><p>در حال حاضر اشتراک فعالی روی این حساب ثبت نشده است.</p>';
  }
  if(!paymentData.enabled||!plans.length){
   root.innerHTML=`<h3>خرید اشتراک</h3><p>${!paymentData.enabled?'درگاه پرداخت دستی هنوز توسط مدیر فعال نشده است.':'در حال حاضر پلن قیمت‌گذاری‌شده و فعالی برای خرید وجود ندارد.'}</p><p class="muted">پس از فعال‌سازی پلن و اطلاعات بانکی در پنل مدیریت، امکان ثبت سفارش از همین بخش فراهم می‌شود.</p><div id="saleOrders"></div>`;
   await loadSaleOrders(user,orderData);return;
  }
  root.innerHTML=`<h3>خرید اشتراک</h3><p>پلن موردنظر را انتخاب کن. سفارش پس از ثبت، با انتقال بانکی و بررسی دستی تأیید می‌شود.</p>
   <label>پلن اشتراک<select id="salePlan">${plans.map(p=>`<option value="${escapeHtml(p.id)}" data-price="${Number(p.price_toman)}" data-days="${Number(p.duration_days)}">${escapeHtml(p.name)} · ${Number(p.duration_days)} روز · ${Number(p.price_toman).toLocaleString('fa-IR')} تومان</option>`).join('')}</select></label>
   <div class="sales-card"><b>اطلاعات واریز</b><p>بانک: ${escapeHtml(bank.bank_name||'—')}<br>صاحب حساب: ${escapeHtml(bank.account_holder||'—')}<br>شماره کارت: <b dir="ltr">${escapeHtml(bank.card_number||'—')}</b><br>شبا: <b dir="ltr">${escapeHtml(bank.iban||'—')}</b><br>شماره حساب: <b dir="ltr">${escapeHtml(bank.account_number||'—')}</b></p><p>${escapeHtml(bank.instructions||'پس از واریز، مشخصات پرداخت و تصویر رسید را ثبت کن.')}</p></div>
   <button type="button" class="btn btn-main" id="createSaleOrder">ایجاد سفارش</button><div id="salePaymentForm"></div><div id="saleStatus" aria-live="polite"></div><div id="saleOrders"></div>`;
  const preferredDays=Number(window.sessionStorage.getItem('cp_selected_plan_days')||0);
  if(preferredDays){const preferred=plans.find(p=>Number(p.duration_days)===preferredDays);if(preferred)$('salePlan').value=preferred.id;}
  $('createSaleOrder').onclick=async()=>{
   const btn=$('createSaleOrder'),st=$('saleStatus');btn.disabled=true;st.textContent='در حال ایجاد سفارش…';
   try{
    const created=await salesApi('/api/orders',user,{method:'POST',body:JSON.stringify({plan_id:$('salePlan').value})});
    const order=created.order;if(!order?.id)throw Error('شناسه سفارش دریافت نشد.');
    const amount=Number(order.amount_toman||0);
    $('salePaymentForm').innerHTML=`<section class="sales-card"><h4>پرداخت سفارش ${escapeHtml(order.order_number||'')}</h4><p>مبلغ قابل پرداخت: <b>${amount.toLocaleString('fa-IR')} تومان</b></p><label>نام پرداخت‌کننده<input id="payerName" maxlength="120"></label><label>شماره پیگیری بانکی<input id="bankTracking" maxlength="120" dir="ltr"></label><label>تاریخ و زمان پرداخت<input id="paidAt" type="datetime-local"></label><label>توضیحات (اختیاری)<textarea id="paymentNote" maxlength="500"></textarea></label><label>تصویر رسید (حداکثر ۱ مگابایت)<input id="saleReceipt" type="file" accept="image/jpeg,image/png,image/webp"></label><button type="button" class="btn btn-main" id="submitSalePayment">ثبت پرداخت و ارسال رسید</button></section>`;
    $('submitSalePayment').onclick=async()=>{
     const submit=$('submitSalePayment'),file=$('saleReceipt').files[0],status=$('saleStatus');
     const payer=$('payerName').value.trim(),tracking=$('bankTracking').value.trim();
     if(!payer||!tracking){status.textContent='نام پرداخت‌کننده و شماره پیگیری را وارد کن.';return;}
     if(!file){status.textContent='تصویر رسید را انتخاب کن.';return;}
     if(file.size>1024*1024){status.textContent='حجم رسید باید حداکثر ۱ مگابایت باشد.';return;}
     if(!['image/jpeg','image/png','image/webp'].includes(file.type)){status.textContent='فرمت رسید باید JPG، PNG یا WebP باشد.';return;}
     submit.disabled=true;status.textContent='در حال ثبت اطلاعات پرداخت…';
     try{
      const paidAt=$('paidAt').value?new Date($('paidAt').value).toISOString():null;
      await salesApi(`/api/orders/${encodeURIComponent(order.id)}/payment`,user,{method:'POST',body:JSON.stringify({payer_name:payer,bank_tracking_code:tracking,amount_toman:amount,paid_at:paidAt,customer_note:$('paymentNote').value.trim()})});
      const form=new FormData();form.append('receipt',file,file.name||'receipt');
      await salesApi(`/api/orders/${encodeURIComponent(order.id)}/receipt`,user,{method:'POST',body:form});
      status.textContent='اطلاعات پرداخت و رسید ثبت شد. سفارش در انتظار بررسی مدیر است.';
      $('salePaymentForm').innerHTML='';await loadSaleOrders(user);
     }catch(e){status.textContent='ثبت پرداخت/رسید ناموفق بود: '+e.message;submit.disabled=false;}
    };
    st.textContent='سفارش ایجاد شد؛ مشخصات واریز و رسید را تکمیل کن.';
   }catch(e){st.textContent='ایجاد سفارش ناموفق بود: '+e.message;}
   finally{btn.disabled=false;}
  };
  await loadSaleOrders(user,orderData);
 }catch(e){root.innerHTML='اتصال به سامانه اشتراک ناموفق بود: '+escapeHtml(e.message)+'. لطفاً بعداً دوباره تلاش کن.';}
}
async function loadSaleOrders(user,knownData=null){
 const box=$('saleOrders');if(!box)return;
 try{
  const d=knownData||await salesApi('/api/my/orders',user);
  let legacyOrders=[];
  try{const token=await user.getIdToken();const lr=await fetch(AUTH_API+'/creator/sales/orders',{headers:{Authorization:'Bearer '+token},cache:'no-store'});const ld=await lr.json().catch(()=>({}));if(lr.ok&&ld.ok)legacyOrders=ld.orders||[];}catch(_){ }
  const labels={awaiting_payment:'در انتظار پرداخت',submitted:'در انتظار بررسی',under_review:'در حال بررسی',approved:'تأییدشده',rejected:'ردشده',cancelled:'لغوشده',expired:'منقضی',pending:'در انتظار بررسی'};
  const current=(d.orders||[]).map(o=>`<article class="sale-order"><b>${escapeHtml(o.order_number||String(o.id||'').slice(0,8))}</b><p>${escapeHtml(o.plan_name||'پلن')} · ${Number(o.duration_days||0)} روز · ${Number(o.amount_toman||0).toLocaleString('fa-IR')} تومان</p><span class="sale-state sale-${escapeHtml(o.status||'unknown')}">${escapeHtml(labels[o.status]||o.status||'نامشخص')}</span><p>پرداخت: ${escapeHtml(o.payment_status||'ثبت نشده')} · رسید: ${o.has_receipt?'دریافت شد':'ثبت نشده'}</p>${o.admin_note?`<p>${escapeHtml(o.admin_note)}</p>`:''}</article>`).join('');
  const legacy=legacyOrders.map(o=>`<article class="sale-order"><b>سفارش قدیمی · ${escapeHtml(String(o.id||'').slice(0,10))}</b><p>${Number(o.durationDays||0)} روز · ${Number(o.amount||0).toLocaleString('fa-IR')} ریال</p><span class="sale-state">${escapeHtml(labels[o.status]||o.status||'نامشخص')}</span>${o.licenseCode?`<p>کد فعال‌سازی: <b dir="ltr">${escapeHtml(o.licenseCode)}</b></p>`:''}${o.reviewNote?`<p>${escapeHtml(o.reviewNote)}</p>`:''}</article>`).join('');
  box.innerHTML='<h4>سفارش‌های جدید</h4>'+(current||'<p>سفارش جدیدی ثبت نکرده‌ای.</p>')+(legacy?'<h4>سفارش‌های قدیمی و کدهای قبلی</h4>'+legacy:'');
 }catch(e){box.textContent='نمایش سفارش‌ها ناموفق بود: '+e.message;}
}

onAuthStateChanged(auth,user=>{currentUser=user;if(user){if(modal?.classList.contains('show'))renderProfile(user);else{$('accountBtn').textContent='داشبورد کاربری';if($('accountBtn2'))$('accountBtn2').textContent='داشبورد کاربری';}}else{$('accountBtn').innerHTML='<span>◉</span> حساب کاربری';if($('accountBtn2'))$('accountBtn2').textContent='ورود و ثبت‌نام';if(modal?.classList.contains('show')&&mode!=='reset'){setMode('login');}}});
$('downloadButton')?.addEventListener('click',e=>{e.preventDefault();window.location.href='/download.html';});
setMode('login');
