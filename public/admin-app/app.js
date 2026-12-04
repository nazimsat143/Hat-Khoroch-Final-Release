import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const ADMIN_APP_VERSION = '1.0.0';
const ADMIN_APK_VERSION_CODE = 1;
const cfg=window.ADMIN_APP_CONFIG||{};const ready=!!(cfg.supabaseUrl&&cfg.supabaseAnonKey);const $=id=>document.getElementById(id);const money=n=>'৳'+(Number(n||0)/100).toLocaleString('bn-BD',{maximumFractionDigits:2});const normPin=v=>String(v||'').replace(/[০-৯]/g,d=>'০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/\D/g,'').slice(0,4);let sb=null,profile=null,authMode='login',depositFilter='all',depositBusy=false,users=[],depositRows=[],activationRows=[],withdrawalRows=[],walletRows=[],pointWalletRows=[],paymentAccountRows=[],referrals=[],referralAttributions=[],tickets=[],businessSettings={},supportSettings={},swRegistration=null,swHasWaiting=false,baselineBuildId='',adminDismissedTag='';
const show=(id,on=true)=>$(id).classList.toggle('hidden',!on);function notice(msg,login=false){const el=$(login?'loginNotice':'notice');el.textContent=msg;show(el.id,true)}function clearNotice(){show('notice',false);show('loginNotice',false)}function dateStart(){const d=new Date();d.setHours(0,0,0,0);return d.toISOString()}function monthStart(){const d=new Date();d.setDate(1);d.setHours(0,0,0,0);return d.toISOString()}function card(title,desc,tag=''){return `<article class="item"><div class="row"><strong>${esc(title)}</strong>${tag?`<span class="badge ${tag==='pending'?'pending':tag==='good'?'good':tag==='bad'?'bad':''}">${esc(tag)}</span>`:''}</div><p class="muted small" style="margin:6px 0 0">${esc(desc||'—')}</p></article>`}function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}function statusClass(s){return ['paid','approved','active','qualified','rewarded','completed'].includes(String(s).toLowerCase())?'good':['rejected','failed','banned'].includes(String(s).toLowerCase())?'bad':'pending'}
function formatDepositErr(err,ctx='admin_review'){const raw=String(err?.message||'');const code=String(err?.code||'');const low=raw.toLowerCase();if(low.includes('admin_required')||low.includes('not authorized')||low.includes('unauthorized'))return 'এই কাজ করার অনুমতি নেই।';if(low.includes('request_not_found'))return 'Deposit Request পাওয়া যায়নি।';if(low.includes('request_already_processed')||low.includes('deposit_already_credited'))return 'এই Request ইতোমধ্যে Approve করা হয়েছে।';if(code==='42501'||low.includes('permission denied')||low.includes('row-level security')||low.includes('insufficient_privilege'))return 'এই কাজ করার অনুমতি নেই।';if(['PGRST202','PGRST204','PGRST205','42P01','42883','42703'].includes(code)||/does not exist|could not find|schema cache/i.test(raw))return 'ডাটাবেজে ডিপোজিট স্কিমা বা অনুমোদন ফাংশন আপডেট প্রয়োজন। Hat-Khoroch-Final-Supabase-Migration.sql রান করুন।';return ctx==='admin_load'?'ডিপোজিট তালিকা লোড করা যায়নি। পরে আবার চেষ্টা করুন।':'Request প্রক্রিয়াকরণ করা যায়নি। পরে আবার চেষ্টা করুন।'}
function publicBaseUrl(){const raw=(supportSettings.developer_website_url||'').trim().replace(/\/+$/,'');if(/^https?:/i.test(location.origin)&&!/^(localhost|127\.0\.0\.1)$/i.test(location.hostname))return location.origin;return /^https?:\/\//i.test(raw)?raw:'https://pocket-money-pro.netlify.app'}
function cmpVer(a,b){const pa=String(a||'1.0.0').replace(/^v/i,'').split('.').map(n=>parseInt(n,10)||0);const pb=String(b||'1.0.0').replace(/^v/i,'').split('.').map(n=>parseInt(n,10)||0);for(let i=0;i<Math.max(pa.length,pb.length,3);i++){if((pa[i]||0)>(pb[i]||0))return 1;if((pa[i]||0)<(pb[i]||0))return -1;}return 0;}
if($('adminVersionTag'))$('adminVersionTag').textContent=`v${ADMIN_APP_VERSION}`;
if(ready){sb=createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:'hat-khoroch-admin-auth-token'}});$('connection').textContent='Supabase কনফিগার্ড'}else{$('connection').textContent='সেটআপ দরকার';notice('Supabase URL বা publishable key পাওয়া যায়নি। public/admin-app/config.js পরীক্ষা করুন।',true)}
function setAuthMode(mode){authMode=mode;clearNotice();if($('password'))$('password').value='';$('modeLoginBtn').className=mode==='login'?'btn':'btn secondary';$('modeSignupBtn').className=mode==='signup'?'btn':'btn secondary';$('modeForgotBtn').className=mode==='forgot'?'btn':'btn secondary';show('passwordGroup',mode!=='forgot');show('confirmGroup',mode==='signup');show('pinGroup',mode!=='login');show('newPassGroup',mode==='forgot');$('authHeading').textContent=mode==='login'?'Admin Login':mode==='signup'?'Admin Sign Up':'Admin Password Reset (PIN)';$('authSub').textContent=mode==='login'?'শুধু অনুমোদিত অ্যাডমিন প্রবেশ করতে পারবেন':mode==='signup'?'জিমেইল, পাসওয়ার্ড ও ৪ ডিজিটের ব্যাকআপ পিন দিন':'জিমেইল ও ৪ ডিজিটের পিন দিয়ে নতুন পাসওয়ার্ড সেট করুন';$('loginBtn').textContent=mode==='login'?'নিরাপদে লগইন':mode==='signup'?'অ্যাডমিন সাইন আপ':'পাসওয়ার্ড রিসেট করুন'}
if($('email'))$('email').value='';if($('password'))$('password').value='';
$('modeLoginBtn')?.addEventListener('click',()=>setAuthMode('login'));$('modeSignupBtn')?.addEventListener('click',()=>setAuthMode('signup'));$('modeForgotBtn')?.addEventListener('click',()=>setAuthMode('forgot'));$('adminPin')?.addEventListener('input',e=>{e.target.value=normPin(e.target.value)});
$('loginForm').addEventListener('submit',async e=>{e.preventDefault();if(!sb)return;const btn=$('loginBtn');btn.disabled=true;btn.textContent='যাচাই হচ্ছে…';clearNotice();try{const email=$('email').value.trim().toLowerCase();if(authMode==='forgot'){const pin=normPin($('adminPin').value);const np=$('newPassword').value;const npc=$('newPasswordConfirm').value;if(!/^\d{4}$/.test(pin))throw Error('৪ ডিজিটের ব্যাকআপ পিন দিন।');if(np.length<8)throw Error('নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।');if(np!==npc)throw Error('নতুন পাসওয়ার্ড দুটি মেলেনি।');const {error}=await sb.rpc('reset_admin_password_with_pin',{p_email:email,p_pin:pin,p_new_password:np});if(error)throw error;setAuthMode('login');notice('পাসওয়ার্ড রিসেট সফল! এখন জিমেইল ও নতুন পাসওয়ার্ড দিয়ে লগইন করুন।',true);return}if(authMode==='signup'){const pw=$('password').value;const pwc=$('confirmPassword').value;const pin=normPin($('adminPin').value);if(pw.length<8)throw Error('পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।');if(pw!==pwc)throw Error('পাসওয়ার্ড ও নিশ্চিত পাসওয়ার্ড মেলেনি।');if(!/^\d{4}$/.test(pin))throw Error('৪ ডিজিটের ব্যাকআপ পিন দিন।');const {data,error}=await sb.auth.signUp({email,password:pw,options:{data:{requested_role:'admin',full_name:'Super Admin',backup_pin:pin}}});if(error)throw error;let u=data.user,s=data.session;if(u&&!s){const sr=await sb.auth.signInWithPassword({email,password:pw});if(!sr.error&&sr.data.session){u=sr.data.user;s=sr.data.session}}if(s&&u){await sb.rpc('set_account_backup_pin',{p_pin:pin}).catch(()=>{});const {data:p,error:pe}=await sb.from('profiles').select('id,full_name,phone,role,is_activated,is_banned').eq('id',u.id).maybeSingle();if(pe||!p||p.role!=='admin'){await sb.auth.signOut();throw Error('সাইন আপ সম্পন্ন হলেও Admin অনুমোদন নেই। Supabase SQL Editor-এ CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql রান করুন।')}profile=p;show('login',false);show('app',true);show('nav',true);await loadAll();return}setAuthMode('login');notice('সাইন আপ সম্পন্ন! এখন লগইন করুন।',true);return}const {data,error}=await sb.auth.signInWithPassword({email,password:$('password').value});if(error)throw error;if(!data.user)throw Error('লগইন যাচাই হয়নি');const {data:p,error:pe}=await sb.from('profiles').select('id,full_name,phone,role,is_activated,is_banned').eq('id',data.user.id).maybeSingle();if(pe||!p||p.role!=='admin'){await sb.auth.signOut();throw Error('এই অ্যাকাউন্টে Admin অনুমতি নেই। অনুমোদিত অ্যাডমিন অ্যাকাউন্ট ব্যবহার করুন।')}profile=p;show('login',false);show('app',true);show('nav',true);await loadAll()}catch(err){notice(err?.message||'অনুরোধ সম্পন্ন করা যায়নি। তথ্য ও সার্ভার সেটিংস যাচাই করুন।',true)}finally{btn.disabled=false;btn.textContent=authMode==='login'?'নিরাপদে লগইন':authMode==='signup'?'অ্যাডমিন সাইন আপ':'পাসওয়ার্ড রিসেট করুন'}});
async function rows(table,select='*',opts={}){const q=sb.from(table).select(select);return await q.order(opts.order||'created_at',{ascending:false}).limit(opts.limit||500)}
async function loadAll(){if(!sb)return;clearNotice();$('refresh').disabled=true;try{const [u,dep,a,w,r,att,c,s,bs,ss,wl,pa,pwl]=await Promise.all([rows('profiles','id,full_name,phone,role,is_activated,is_banned,referral_code,created_at'),rows('deposit_requests'),rows('activation_requests'),rows('withdrawal_requests'),rows('referral_relationships'),rows('referral_attributions'),rows('referral_commissions'),rows('support_tickets'),sb.from('app_business_settings').select('*').eq('id','primary').maybeSingle(),sb.from('support_settings').select('*').eq('id','primary').maybeSingle(),rows('wallets','*',{order:'updated_at'}),rows('payment_accounts'),rows('user_point_wallets','*',{order:'updated_at'})]);const criticalErrors=[u,a,w].filter(x=>x.error);users=u.data||[];depositRows=dep.data||[];activationRows=a.data||[];withdrawalRows=w.data||[];referrals=r.data||[];referralAttributions=att.data||[];tickets=s.data||[];walletRows=wl.data||[];pointWalletRows=pwl.data||[];paymentAccountRows=pa.data||[];businessSettings=bs?.data||{};supportSettings=ss?.data||{};if(dep.error){console.error('[StandaloneAdminDepositLoad]',{code:dep.error.code});notice(formatDepositErr(dep.error,'admin_load'));}else if(criticalErrors.length)notice('কিছু টেবিল পড়া যায়নি। Supabase SQL migration চালান।');renderDashboard(c.data||[]);renderUsers();renderDeposits();renderActivations();renderWithdrawals();renderReferrals(c.data||[]);renderFinance(c.data||[]);renderSettings();renderSupport();void checkAdminUpdates(false)}catch(e){notice('ডেটাবেস থেকে তথ্য লোড করা যায়নি। Supabase schema ও RLS পরীক্ষা করুন।')}finally{$('refresh').disabled=false}}
function renderDashboard(commissions){const day=Date.parse(dateStart());const month=Date.parse(monthStart());const active=users.filter(u=>u.is_activated&&!u.is_banned).length;const actFeePaisa=Number(businessSettings.activation_fee_paisa??10000);const refBonusPaisa=Number(businessSettings.referral_commission_paisa??7500);const perActivePaisa=Math.max(0,actFeePaisa-refBonusPaisa);const activeBalancePaisa=active*perActivePaisa;const totalWithCommPaisa=withdrawalRows.reduce((sum,w)=>{if(['rejected','failed','cancelled'].includes(String(w.status||'').toLowerCase()))return sum;const tot=Number(w.tax_deduction??0);const cc=Number(w.cashout_charge_paisa??0);const pc=w.platform_commission_paisa!==undefined&&w.platform_commission_paisa!==null?Number(w.platform_commission_paisa):Math.max(0,tot-cc);return sum+pc},0);const pd=depositRows.filter(x=>x.status==='pending');const pa=activationRows.filter(x=>['pending','submitted','under_review'].includes(x.status));const pw=withdrawalRows.filter(x=>['requested','pending','under_review','approved','processing'].includes(x.status));const actToday=activationRows.filter(x=>Date.parse(x.created_at||0)>=day&&['approved','paid','completed'].includes(x.status));const wdMonth=withdrawalRows.filter(x=>Date.parse(x.created_at||0)>=month);const paid=withdrawalRows.filter(x=>['paid','completed'].includes(x.status));if($('totalWithdrawCommission'))$('totalWithdrawCommission').textContent=money(totalWithCommPaisa);if($('totalActiveUserBalance'))$('totalActiveUserBalance').textContent=money(activeBalancePaisa);if($('activeUsersHint'))$('activeUsersHint').textContent=`অ্যাক্টিভ ইউজার: ${active} জন (জনপ্রতি ${money(perActivePaisa)})`;if($('pendingDeposits'))$('pendingDeposits').textContent=pd.length.toLocaleString('bn-BD');$('totalUsers').textContent=users.length.toLocaleString('bn-BD');$('activeUsers').textContent=active.toLocaleString('bn-BD');$('pendingActivation').textContent=pa.length.toLocaleString('bn-BD');$('pendingWithdrawals').textContent=pw.length.toLocaleString('bn-BD');$('todayActivations').textContent=money(actToday.reduce((n,x)=>n+Number(x.fee_amount??x.amount_paisa??x.amount??0),0));$('monthWithdrawals').textContent=money(wdMonth.reduce((n,x)=>n+Number(x.requested_amount??x.amount??0),0));$('activationIncome').textContent=money(activationRows.filter(x=>['approved','paid','completed'].includes(x.status)).reduce((n,x)=>n+Number(x.fee_amount??x.amount_paisa??x.amount??0),0));$('referralCost').textContent=money(commissions.filter(x=>['credited','paid','approved','completed'].includes(x.status)).reduce((n,x)=>n+Number(x.amount||0),0));$('paidWithdrawals').textContent=money(paid.reduce((n,x)=>n+Number(x.net_amount??x.amount??0),0));}
function renderDeposits(){const counts={all:depositRows.length,pending:depositRows.filter(x=>x.status==='pending').length,approved:depositRows.filter(x=>x.status==='approved').length,rejected:depositRows.filter(x=>x.status==='rejected').length};const labels={all:`সব (${counts.all})`,pending:`Pending (${counts.pending})`,approved:`Approved (${counts.approved})`,rejected:`Rejected (${counts.rejected})`};document.querySelectorAll('[data-dep-filter]').forEach(btn=>{const f=btn.dataset.depFilter;btn.className=f===depositFilter?'btn':'btn secondary';btn.textContent=labels[f]||f});const list=depositRows.filter(d=>depositFilter==='all'?true:d.status===depositFilter);const uMap=new Map(users.map(u=>[u.id,u]));$('depositList').innerHTML=list.map(d=>{const u=uMap.get(d.user_id);const who=u?`${u.full_name||'ইউজার'} (${u.phone||'—'})`:d.user_id;const lbl=d.status==='approved'?'✓ পেইড / সফল (Paid)':d.status==='rejected'?'✕ বাতিলকৃত':'⏳ পেন্ডিং';return `<article class="item"><div class="row"><strong>${money(d.amount_paisa??0)} · ${esc(d.provider||'পেমেন্ট')}</strong><span class="badge ${statusClass(d.status)}">${esc(lbl)}</span></div><p class="muted small">ইউজার: ${esc(who)}</p><p class="muted small">প্রেরক: ${esc(d.sender_number||'—')} · TrxID: ${esc(d.trx_id||'—')} · ${d.created_at?new Date(d.created_at).toLocaleString('bn-BD'):''}</p>${d.admin_note?`<p class="muted small">নোট: ${esc(d.admin_note)}</p>`:''}${d.status==='pending'?`<div class="row"><button class="btn" data-deposit="${esc(d.id)}" data-approve="true">অনুমোদন ও ক্রেডিট (Paid)</button><button class="btn danger" data-deposit="${esc(d.id)}" data-approve="false">বাতিল</button></div>`:''}</article>`}).join('')||'<p class="empty">এই ফিল্টারে কোনো অ্যাড মানি বা ডিপোজিট আবেদন নেই</p>'}
function renderUsers(filter=''){const wMap=new Map(walletRows.map(x=>[x.user_id,x]));const list=users.filter(u=>(u.full_name+' '+u.phone+' '+u.id).toLowerCase().includes(filter.toLowerCase()));$('userList').innerHTML=list.slice(0,100).map(u=>{const wl=wMap.get(u.id);const actB=Number(wl?.active_balance||0);const refB=Number(wl?.refer_balance??wl?.available_balance??0);return `<article class="item"><div class="row"><strong>${esc(u.full_name||'নাম নেই')} · ${esc(u.phone||'ফোন নেই')}</strong><span class="badge ${u.is_banned?'bad':u.is_activated?'good':'pending'}">${u.is_banned?'স্থগিত':u.is_activated?'সক্রিয়':'নিষ্ক্রিয়'}</span></div><p class="muted small">মূল: ${money(actB)} · বোনাস: ${money(refB)} · রেফারেল: ${esc(u.referral_code||'নেই')}</p><div class="row" style="flex-wrap:wrap;gap:6px;margin-top:8px"><button class="btn secondary" data-edit-user="${esc(u.id)}">✎ এডিট / ব্যালেন্স</button>${u.role!=='admin'?`<button class="btn secondary" data-recover-user="${esc(u.id)}">🔑 পাসওয়ার্ড / PIN</button><button class="btn ${u.is_banned?'':'danger'}" data-ban="${esc(u.id)}" data-banned="${!u.is_banned}">${u.is_banned?'চালু করুন':'স্থগিত'}</button>`:''}</div></article>`}).join('')||'<p class="empty">কোনো ব্যবহারকারী পাওয়া যায়নি</p>'; const opts=users.filter(u=>u.referral_code).map(u=>`<option value="${esc(u.referral_code)}">${esc(u.full_name||'সদস্য')} — ${esc(u.referral_code)}</option>`).join('');$('referrerSelect').innerHTML='<option value="">রেফারার নির্বাচন করুন</option>'+opts}
function renderActivations(){$('activationList').innerHTML=activationRows.map(a=>`<article class="item"><div class="row"><strong>${money(a.fee_amount??a.amount_paisa??a.amount??0)} · ${esc(a.provider||a.payment_method||'পেমেন্ট')}</strong><span class="badge ${statusClass(a.status)}">${esc(a.status)}</span></div><p class="muted small">User: ${esc(a.user_id)} · Tx: ${esc(a.trx_id||a.transaction_id||'—')} · ${a.created_at?new Date(a.created_at).toLocaleString('bn-BD'):''}</p>${['pending','submitted','under_review'].includes(a.status)?`<div class="row"><button class="btn" data-activation="${esc(a.id)}" data-approve="true">অনুমোদন</button><button class="btn danger" data-activation="${esc(a.id)}" data-approve="false">প্রত্যাখ্যান</button></div>`:''}</article>`).join('')||'<p class="empty">কোনো অ্যাক্টিভেশন আবেদন নেই</p>'}
function renderWithdrawals(){const uMap=new Map(users.map(u=>[u.id,u]));const wMap=new Map(walletRows.map(x=>[x.user_id,x]));const paMap=new Map(paymentAccountRows.map(x=>[x.user_id,x]));$('withdrawalList').innerHTML=withdrawalRows.map(w=>{const u=uMap.get(w.user_id);const wl=wMap.get(w.user_id);const pa=paMap.get(w.user_id);const totalFee=Number(w.tax_deduction??0);const cashCharge=Number(w.cashout_charge_paisa??0);const comm=w.platform_commission_paisa!==undefined&&w.platform_commission_paisa!==null?Number(w.platform_commission_paisa):Math.max(0,totalFee-cashCharge);const net=Number(w.net_amount??w.amount??0);const rawAmt=Number.isInteger(net/100)?String(net/100):(net/100).toFixed(2);const gross=Number(w.requested_amount??(net+totalFee));const prov=w.provider||pa?.provider||'bKash';const acct=w.account_number||pa?.account_number||'নম্বর পাওয়া যায়নি';const curRef=wl?Number(wl.refer_balance??Math.max(0,Number(wl.available_balance||0)-Number(wl.active_balance||0))):null;const beforeBal=w.balance_before_paisa!==undefined&&w.balance_before_paisa!==null?Number(w.balance_before_paisa):curRef!==null?curRef+gross:null;const afterBal=w.balance_after_paisa!==undefined&&w.balance_after_paisa!==null?Number(w.balance_after_paisa):curRef;const who=u?`${u.full_name||'ইউজার'} (${u.phone||'—'})`:w.user_id;return `<article class="item"><div class="row"><strong>${esc(prov)}</strong><button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px" data-copy-amt="${esc(rawAmt)}" data-copy-prov="${esc(prov)}">পাঠাতে হবে: ${money(net)} 📋</button><span class="badge ${statusClass(w.status)}">${esc(w.status)}</span></div><div class="row" style="margin:6px 0;padding:8px 10px;border-radius:10px;background:rgba(0,229,255,.08);border:1px solid rgba(0,229,255,.28)"><div><div class="muted small">টাকা পাঠানোর ${esc(prov)} নম্বর ${pa?.is_locked?'(লককৃত)':''}:</div><strong style="font-size:15px;color:#fcd34d">${esc(acct)}</strong></div>${acct!=='নম্বর পাওয়া যায়নি'?`<button class="btn secondary" data-copy-num="${esc(acct)}" data-copy-prov="${esc(prov)}">নম্বর কপি</button>`:''}</div><p class="muted small">ইউজার: ${esc(who)}</p>${beforeBal!==null?`<p class="muted small">আগে বোনাস ব্যালেন্স ছিল: ${money(beforeBal)} · কাটা হয়েছে: -${money(gross)}${afterBal!==null?` · কাটার পর বোনাস: ${money(afterBal)}`:''}</p>`:''}<p class="muted small">আবেদন: ${money(gross)} · প্ল্যাটফর্ম চার্জ: -${money(comm)} · ক্যাশআউট চার্জ: -${money(cashCharge)} · নিট: ${money(net)} · ${w.created_at?new Date(w.created_at).toLocaleString('bn-BD'):''}</p>${['requested','pending','under_review','approved','processing'].includes(w.status)?`<div class="row"><button class="btn" data-withdrawal="${esc(w.id)}" data-action="paid">পেমেন্ট যাচাই করে Paid</button><button class="btn danger" data-withdrawal="${esc(w.id)}" data-action="rejected">Reject + ফেরত</button></div><p class="muted small">প্রকৃত পেমেন্ট পাঠিয়ে নিশ্চিত হওয়ার পরেই Paid করুন।</p>`:''}</article>`}).join('')||'<p class="empty">কোনো উত্তোলন আবেদন নেই</p>'}
function renderReferrals(commissions=[]){const uMap=new Map(users.map(u=>[u.id,u]));const cMap=new Map((commissions||[]).filter(c=>['credited','paid','approved','completed'].includes(String(c.status||'').toLowerCase())&&c.referral_relationship_id).map(c=>[c.referral_relationship_id,Number(c.amount||0)]));const refBonusPaisa=Number(businessSettings.referral_commission_paisa??7500);const validRefs=referrals.filter(r=>r.status!=='rejected');const isAct=r=>{const np=uMap.get(r.referred_id);const st=String(r.status||'').toLowerCase();return st==='qualified'||st==='rewarded'||Boolean(np?.is_activated)||cMap.has(r.id)};const regRefs=validRefs.filter(r=>!isAct(r));const actRefs=validRefs.filter(r=>isAct(r));const totalAtt=referralAttributions.length;const claimedAtt=referralAttributions.filter(x=>x.claimed_by).length;const pwaAtt=referralAttributions.filter(x=>x.install_channel==='pwa').length;const apkAtt=referralAttributions.filter(x=>x.install_channel==='apk'||x.install_channel==='deep_link').length;const statsGrid=`<div class="grid" style="margin-bottom:10px"><div class="item" style="text-align:center"><strong style="font-size:20px;color:#67e8f9">${regRefs.length}</strong><div class="muted small">রেজিস্ট্রেশনকৃত (অ্যাক্টিভ বাকি)</div></div><div class="item" style="text-align:center"><strong style="font-size:20px;color:#34d399">${actRefs.length}</strong><div class="muted small">অ্যাক্টিভ ইউজার</div></div><div class="item" style="text-align:center"><strong style="font-size:20px;color:#fff">${validRefs.length}</strong><div class="muted small">টোটাল রেফার</div></div><div class="item" style="text-align:center"><strong style="font-size:20px;color:#fcd34d">${money(refBonusPaisa)}</strong><div class="muted small">প্রতি সফল রেফার বোনাস</div></div></div>`;const summary=`<article class="item"><div class="row"><strong>Deep Link ও Attribution সারাংশ</strong><span class="badge good">${totalAtt} ক্লিক</span></div><p class="muted small" style="margin:6px 0 0">Claimed: ${claimedAtt} · PWA: ${pwaAtt} · APK/Deep Link: ${apkAtt} · মোট সম্পর্ক: ${validRefs.length}</p></article>`;const regHtml=`<div class="muted small" style="margin:10px 0 6px;font-weight:700;color:#67e8f9">১. রেজিস্ট্রেশনকৃত ইউজার (অ্যাক্টিভেশন বাকি: ${regRefs.length})</div>`+(regRefs.map(r=>{const rp=uMap.get(r.referrer_id);const np=uMap.get(r.referred_id);const rName=rp?.full_name||'সদস্য';const nName=np?.full_name||'নতুন সদস্য';return card(`${rName} → ${nName}`,`কোড: ${rp?.referral_code||'—'} · রেজিস্ট্রেশনকৃত (অ্যাক্টিভ বাকি)${r.created_at?' · '+new Date(r.created_at).toLocaleDateString('bn-BD'):''}`,'pending')}).join('')||'<p class="empty">অ্যাক্টিভেশন-বাকি কোনো রেফারেল নেই</p>');const actHtml=`<div class="muted small" style="margin:12px 0 6px;font-weight:700;color:#34d399">২. অ্যাক্টিভ রেফারড ইউজার (বোনাস প্রাপ্ত: ${actRefs.length})</div>`+(actRefs.map(r=>{const rp=uMap.get(r.referrer_id);const np=uMap.get(r.referred_id);const rName=rp?.full_name||'সদস্য';const nName=np?.full_name||'সক্রিয় সদস্য';const bAmt=cMap.has(r.id)?cMap.get(r.id):refBonusPaisa;return card(`${rName} → ${nName}`,`কোড: ${rp?.referral_code||'—'} · অ্যাক্টিভ · বোনাস +${money(bAmt)}${r.created_at?' · '+new Date(r.created_at).toLocaleDateString('bn-BD'):''}`,'good')}).join('')||'<p class="empty">এখনো কোনো রেফার করা ইউজার অ্যাক্টিভ হয়নি</p>');$('referralList').innerHTML=statsGrid+summary+regHtml+actHtml}
function renderFinance(commissions){const totalAct=activationRows.filter(x=>['approved','paid','completed'].includes(x.status)).reduce((n,x)=>n+Number(x.fee_amount??x.amount_paisa??x.amount??0),0);const refCost=commissions.filter(x=>['credited','paid','approved','completed'].includes(x.status)).reduce((n,x)=>n+Number(x.amount||0),0);const paid=withdrawalRows.filter(x=>['paid','completed'].includes(x.status)).reduce((n,x)=>n+Number(x.net_amount??x.amount??0),0);$('financeDetails').innerHTML=[card('অ্যাক্টিভেশন পেমেন্ট রেকর্ড',money(totalAct)),card('প্রদত্ত রেফারেল কমিশন রেকর্ড',money(refCost)),card('সফল উত্তোলন পেমেন্ট',money(paid)),card('আবেদনকৃত উত্তোলন (মাস)',money(withdrawalRows.filter(x=>Date.parse(x.created_at||0)>=Date.parse(monthStart())).reduce((n,x)=>n+Number(x.requested_amount??x.amount??0),0))),card('Pending activation / withdrawal',`${activationRows.filter(x=>['pending','submitted','under_review'].includes(x.status)).length} / ${withdrawalRows.filter(x=>['requested','pending','under_review','approved','processing'].includes(x.status)).length}`),card('লাভের হিসাব','প্রকৃত লাভ নির্ণয়ে ledger, fee, referral payout এবং payment settlement মিলিয়ে দেখতে হবে।')].join('')}
function renderSettings(){
  const actFee = (businessSettings.activation_fee_paisa ?? 10000)/100;
  const refBonus = (businessSettings.referral_commission_paisa ?? 7500)/100;
  const withComm = businessSettings.withdrawal_commission_percent ?? 25;
  const cashCharge = businessSettings.cashout_charge_per_thousand ?? 18.50;
  const apkUrl = supportSettings.apk_download_url || '';
  const bkash = supportSettings.bkash_number || '';
  const nagad = supportSettings.nagad_number || '';
  const rocket = supportSettings.rocket_number || '';
  const depBkash = supportSettings.deposit_bkash_number || bkash;
  const depNagad = supportSettings.deposit_nagad_number || nagad;
  const depRocket = supportSettings.deposit_rocket_number || rocket;
  const maintMode = Boolean(businessSettings.maintenance_mode);
  const inst = supportSettings.activation_instruction_text || 'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।';
  const defaultRefNote = `⚠️ এটি কোনো জুয়া বা গেমিং সাইট নয়।
🇧🇩 হাত খরচ (Pocket Money) একটি পরিশ্রম ও দক্ষতাভিত্তিক অনলাইন প্ল্যাটফর্ম—বাংলাদেশি মানুষের বেকারত্ব দূর করার লক্ষ্যে তৈরি।

⚡ প্রতিটি সফল/অ্যাক্টিভ রেফারে ৳75!
আপনার দক্ষতা ও কাজের ওপরই আয়ের মান নির্ভর করবে।

✨ মূল সুবিধা:
• দক্ষতা ও কাজের মাধ্যমে আয়ের সুযোগ
• অনলাইনে কাজ ও ওয়ার্কার হিসেবে যুক্ত হয়ে আয়ের সুযোগ
• ভিডিও দেখে পয়েন্ট অর্জন
• পয়েন্ট দিয়ে নিজের Facebook ও YouTube ভিডিও প্রমোট ও বুস্ট করা
• প্ল্যাটফর্মের ইউজারদের মাধ্যমেই অর্গানিক ভিউ পাওয়ার সুযোগ
• ধাপে ধাপে লেভেল ও লিডারবোর্ড অগ্রগতি

🔒 অ্যাপটি প্লে স্টোর বা অন্য কোনো সাইটে সার্চ দিলে পাওয়া যাবে না। অবশ্যই কোনো রেফার লিংক থেকেই ইন্সটল করতে হবে।

📲 আরো বিস্তারিত জানতে এখনই এই হাত খরচ (Pocket Money) অ্যাপটা ইন্সটল করুন:`;
  const refShareNote = supportSettings.referral_share_note || defaultRefNote;

  $('settingsInfo').innerHTML = `
    <form id="settingsForm" class="list">
      <div class="item">
        <label><strong>১. Activation Fee (৳)</strong></label>
        <p class="muted small" style="margin:2px 0 6px">নতুন ইউজারের অ্যাকাউন্ট অ্যাক্টিভেশন ফি</p>
        <input id="setActFee" type="number" class="field" value="${esc(actFee)}" required>
      </div>

      <div class="item">
        <label><strong>২. Referral Bonus (৳)</strong></label>
        <p class="muted small" style="margin:2px 0 6px">রেফার করা ইউজার অ্যাকাউন্ট অ্যাক্টিভ করলে রেফারারের প্রাপ্য বোনাস</p>
        <input id="setRefBonus" type="number" class="field" value="${esc(refBonus)}" required>
      </div>

      <div class="item">
        <label><strong>৩. Withdrawal Commission (%) — অ্যাডমিন পরিবর্তনযোগ্য</strong></label>
        <p class="muted small" style="margin:2px 0 6px">উইথড্রয়াল করার সময় কাটা অ্যাডমিন কমিশন শতাংশ (ইচ্ছেমতো পরিবর্তন করতে পারবেন)</p>
        <input id="setWithComm" type="number" step="0.1" min="0" max="100" class="field" value="${esc(withComm)}" required>
      </div>

      <div class="item">
        <label><strong>৩খ. সর্বনিম্ন উত্তোলন (৳)</strong></label>
        <p class="muted small" style="margin:2px 0 6px">ইউজার সর্বনিম্ন কত টাকা উত্তোলন করতে পারবেন</p>
        <input id="setMinWith" type="number" step="1" min="1" class="field" value="${esc((businessSettings.minimum_withdrawal_paisa ?? 10000)/100)}" required>
      </div>

      <div class="item">
        <label><strong>৪. bKash / Nagad / Rocket Cashout Charge (প্রতি হাজারে)</strong></label>
        <p class="muted small" style="margin:2px 0 6px">টাকা উত্তোলনে ক্যাশআউট চার্জ (ডিফল্ট: ৳১৮.৫০, পরিবর্তনযোগ্য)</p>
        <input id="setCashCharge" type="number" step="0.1" min="0" class="field" value="${esc(cashCharge)}" required>
      </div>

      <div class="item">
        <label><strong>৫. User App Download Link (APK / PWA URL)</strong></label>
        <p class="muted small" style="margin:2px 0 6px">ইউজারদের অ্যাপ ডাউনলোড বা শেয়ার লিংক (শুধু Netlify deploy করলে APK auto-update হয় না; APK update-এর জন্য নতুন versionCode-সহ APK build ও লিংক প্রকাশ করতে হবে)</p>
        <input id="setApkUrl" type="url" class="field" value="${esc(apkUrl)}" placeholder="https://example.com/download.apk">
      </div>

      <div class="item">
        <label><strong>৬. User PWA &amp; APK Release Version Control</strong></label>
        <div class="grid" style="margin-top:6px">
          <div><label class="small muted">User PWA Latest:</label><input id="setPwaVer" type="text" class="field" value="${esc(supportSettings.pwa_latest_version || '1.0.0')}"></div>
          <div><label class="small muted">User APK Latest:</label><input id="setApkVer" type="text" class="field" value="${esc(supportSettings.apk_latest_version || '1.0.0')}"></div>
          <div><label class="small muted">APK Version Code:</label><input id="setApkCode" type="number" min="1" class="field" value="${esc(supportSettings.apk_version_code || 1)}"></div>
        </div>
        <label class="small muted">User PWA Update Link (ঐচ্ছিক URL):</label>
        <input id="setPwaUrl" type="url" class="field" value="${esc(supportSettings.pwa_update_url || '')}" placeholder="https://hatkhoroch.netlify.app/">
        <label class="small muted"><input id="setPwaMand" type="checkbox" ${supportSettings.pwa_update_mandatory ? 'checked' : ''}> User PWA Mandatory Update</label><br>
        <label class="small muted"><input id="setPwaPub" type="checkbox" ${supportSettings.pwa_update_published ? 'checked' : ''}> User PWA Publish</label><br>
        <label class="small muted"><input id="setApkMand" type="checkbox" ${supportSettings.apk_update_mandatory ? 'checked' : ''}> User APK Mandatory Update</label><br>
        <label class="small muted"><input id="setApkPub" type="checkbox" ${supportSettings.apk_update_published ? 'checked' : ''}> User APK Publish</label>
      </div>

      <div class="item">
        <label><strong>৭. Admin App Separate Release Control (Current v${ADMIN_APP_VERSION} / APK ${ADMIN_APK_VERSION_CODE})</strong></label>
        <div class="grid" style="margin-top:6px">
          <div><label class="small muted">Admin Latest Version:</label><input id="setAdminVer" type="text" class="field" value="${esc(supportSettings.admin_latest_version || ADMIN_APP_VERSION)}"></div>
          <div><label class="small muted">Admin APK Code:</label><input id="setAdminApkCode" type="number" min="1" class="field" value="${esc(supportSettings.admin_apk_version_code || 1)}"></div>
          <div><label class="small muted">Admin Web/PWA URL:</label><input id="setAdminUrl" type="url" class="field" value="${esc(supportSettings.admin_update_url || '')}" placeholder="https://.../admin"></div>
        </div>
        <label class="small muted">Admin APK Download URL (.apk):</label>
        <input id="setAdminApkUrl" type="url" class="field" value="${esc(supportSettings.admin_apk_download_url || '')}" placeholder="https://example.com/admin-v1.0.1.apk">
        <label class="small muted">Admin Release Notes:</label>
        <input id="setAdminDesc" type="text" class="field" value="${esc(supportSettings.admin_update_description || '')}" placeholder="Admin update বিবরণ">
        <label class="small muted"><input id="setAdminMand" type="checkbox" ${supportSettings.admin_update_mandatory ? 'checked' : ''}> Admin Mandatory Update</label><br>
        <label class="small muted"><input id="setAdminPub" type="checkbox" ${supportSettings.admin_update_published ? 'checked' : ''}> Admin Update Publish</label>
      </div>

      <div class="item">
        <label><strong>৮. অ্যাক্টিভেশন পেমেন্ট রিসিভ নম্বরসমূহ</strong></label>
        <div style="margin-top:6px">
          <label class="small muted">bKash নম্বর:</label>
          <input id="setBkash" type="text" class="field" value="${esc(bkash)}" placeholder="01XXXXXXXXX">
          <label class="small muted">Nagad নম্বর:</label>
          <input id="setNagad" type="text" class="field" value="${esc(nagad)}" placeholder="01XXXXXXXXX">
          <label class="small muted">Rocket নম্বর:</label>
          <input id="setRocket" type="text" class="field" value="${esc(rocket)}" placeholder="01XXXXXXXXX">
        </div>
      </div>

      <div class="item">
        <label><strong>৮খ. অ্যাড মানি / ডিপোজিট রিসিভ নম্বরসমূহ</strong></label>
        <div style="margin-top:6px">
          <label class="small muted">Deposit bKash নম্বর:</label>
          <input id="setDepBkash" type="text" class="field" value="${esc(depBkash)}" placeholder="01XXXXXXXXX">
          <label class="small muted">Deposit Nagad নম্বর:</label>
          <input id="setDepNagad" type="text" class="field" value="${esc(depNagad)}" placeholder="01XXXXXXXXX">
          <label class="small muted">Deposit Rocket নম্বর:</label>
          <input id="setDepRocket" type="text" class="field" value="${esc(depRocket)}" placeholder="01XXXXXXXXX">
        </div>
      </div>

      <div class="item">
        <label><strong>৮গ. সিস্টেম মেইনটেন্যান্স মোড (User App)</strong></label>
        <p class="muted small" style="margin:2px 0 6px">চালু করলে User App-এ সাময়িক রক্ষণাবেক্ষণ স্ক্রিন দেখাবে</p>
        <label class="small muted"><input id="setMaintMode" type="checkbox" ${maintMode ? 'checked' : ''}> Maintenance Mode চালু রাখুন</label>
      </div>

      <div class="item">
        <label><strong>৯. রেফারেল পোস্টার ও অ্যাক্টিভেশন নির্দেশিকা (User App-এ দেখাবে)</strong></label>
        <label class="small muted">রেফারেল পেজ ফুল-স্ক্রিন ব্যানার পোস্টার URL:</label>
        <input id="setRefPoster" type="text" class="field" value="${esc(supportSettings.referral_poster_url || '/icons/referral-banner-hero.jpg')}" placeholder="/icons/referral-banner-hero.jpg">
        <label class="small muted">অ্যাক্টিভেশন নির্দেশিকা:</label>
        <textarea id="setInst" class="field" rows="3">${esc(inst)}</textarea>
        <label class="small muted">রেফারেল শেয়ার নোটিশ (লিংকের উপরে স্বয়ংক্রিয়ভাবে যুক্ত হবে):</label>
        <textarea id="setRefShareNote" class="field" rows="7">${esc(refShareNote)}</textarea>
      </div>

      <div class="item">
        <label><strong>৯খ. অ্যাপ ব্র্যান্ডিং: অ্যাপের নাম ও লোগো পরিবর্তন (User App-এ লাইভ আপডেট)</strong></label>
        <div class="row" style="margin:8px 0;padding:8px 10px;border-radius:10px;background:#041128;border:1px solid #1d4e80">
          <div class="row" style="gap:10px">
            <img id="brandPreviewImg" src="${esc(safeImgSrc(supportSettings.app_logo_url) || ((supportSettings.app_logo_url||'').startsWith('/') ? supportSettings.app_logo_url : '/icons/hat-khoroch-approved-logo.png'))}" alt="Logo Preview" style="width:46px;height:46px;border-radius:12px;object-fit:contain;background:#020a24;padding:2px;border:1px solid #38bdf8">
            <div>
              <strong id="brandPreviewName">${esc(supportSettings.project_name || 'হাত খরচ')}</strong>
              <span id="brandPreviewTag" class="muted small">${esc(supportSettings.app_tagline || 'কাজ করুন, শিখুন, আয় করুন')}</span>
            </div>
          </div>
          <span class="badge good">Live Preview</span>
        </div>
        <div class="grid" style="grid-template-columns:1fr 1fr">
          <div><label class="small muted">অ্যাপের নাম (App Name):</label><input id="setProjectName" type="text" class="field" value="${esc(supportSettings.project_name || 'হাত খরচ')}" placeholder="হাত খরচ"></div>
          <div><label class="small muted">ট্যাগলাইন (Tagline):</label><input id="setAppTagline" type="text" class="field" value="${esc(supportSettings.app_tagline || 'কাজ করুন, শিখুন, আয় করুন')}" placeholder="কাজ করুন, শিখুন, আয় করুন"></div>
        </div>
        <label class="small muted">অ্যাপ লোগো URL:</label>
        <input id="setAppLogoUrl" type="text" class="field" value="${esc(supportSettings.app_logo_url || '/icons/hat-khoroch-approved-logo.png')}" placeholder="/icons/hat-khoroch-approved-logo.png বা https://...">
        <label class="small muted">অথবা ডিভাইস থেকে নতুন লোগো আপলোড করুন:</label>
        <input id="setAppLogoFile" type="file" accept="image/*" class="field" style="padding:8px">
        <p class="muted small" style="margin:0">নোট: এখান থেকে নাম ও লোগো সেভ করলে User App-এর ভেতরের সব স্ক্রিন সাথে সাথে বদলে যাবে। তবে ফোনের হোম-স্ক্রিন APK Launcher আইকন/নাম বদলাতে নতুন APK বিল্ড করতে হয়।</p>
      </div>

      <button type="submit" id="saveSettingsBtn" class="btn" style="width:100%;margin-top:10px">সেটিংস ডাটাবেজে সংরক্ষণ করুন</button>
    </form>
    <form id="adminPinForm" class="item" style="margin-top:12px">
      <label><strong>১০. অ্যাডমিন ৪-ডিজিট ব্যাকআপ পিন সেট / আপডেট</strong></label>
      <p class="muted small" style="margin:2px 0 6px">পাসওয়ার্ড ভুলে গেলে জিমেইল ও এই ৪ সংখ্যার পিন দিয়ে রিসেট করতে পারবেন।</p>
      <div class="row">
        <input id="settingsBackupPin" type="password" inputmode="numeric" maxlength="4" class="field" style="margin:0;flex:1" placeholder="৪ সংখ্যার পিন" required>
        <button type="submit" id="savePinBtn" class="btn secondary">পিন সেভ</button>
      </div>
    </form>
  `;

  $('adminPinForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const p = normPin($('settingsBackupPin').value);
    if (!/^\d{4}$/.test(p)) { notice('সঠিক ৪ ডিজিটের সংখ্যার পিন দিন।'); return; }
    $('savePinBtn').disabled = true;
    try {
      const { error } = await sb.rpc('set_account_backup_pin', { p_pin: p });
      if (error) throw error;
      $('settingsBackupPin').value = '';
      notice('অ্যাডমিন ৪-ডিজিট ব্যাকআপ পিন সংরক্ষিত হয়েছে!');
    } catch (err) {
      notice('পিন সেভ ব্যর্থ: ' + (err?.message || 'পরে চেষ্টা করুন'));
    } finally {
      $('savePinBtn').disabled = false;
    }
  });

  $('setProjectName')?.addEventListener('input', e => {
    if ($('brandPreviewName')) $('brandPreviewName').textContent = e.target.value.trim() || 'হাত খরচ';
  });
  $('setAppTagline')?.addEventListener('input', e => {
    if ($('brandPreviewTag')) $('brandPreviewTag').textContent = e.target.value.trim() || 'কাজ করুন, শিখুন, আয় করুন';
  });
  $('setAppLogoUrl')?.addEventListener('input', e => {
    const v = e.target.value.trim();
    const safe = safeImgSrc(v) || (v.startsWith('/') ? v : '/icons/hat-khoroch-approved-logo.png');
    if ($('brandPreviewImg')) $('brandPreviewImg').src = safe;
  });
  $('setAppLogoFile')?.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = async () => {
        const maxDim = 512;
        let w = img.width, h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
          else { w = Math.round((w * maxDim) / h); h = maxDim; }
        }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        let finalUrl = cv.toDataURL('image/png', 0.92);
        try {
          const blob = await new Promise(res => cv.toBlob(res, 'image/png', 0.92));
          if (blob && sb) {
            const path = `branding/branding_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.png`;
            const { data: up, error: upErr } = await sb.storage.from('app-assets').upload(path, blob, { contentType: 'image/png', upsert: true });
            if (!upErr && up?.path) {
              const { data: pub } = sb.storage.from('app-assets').getPublicUrl(up.path);
              if (pub?.publicUrl) finalUrl = pub.publicUrl;
            }
          }
        } catch {}
        if ($('setAppLogoUrl')) $('setAppLogoUrl').value = finalUrl;
        if ($('brandPreviewImg')) $('brandPreviewImg').src = finalUrl;
        notice('লোগো প্রস্তুত হয়েছে! সংরক্ষণ করতে নিচের "সেটিংস ডাটাবেজে সংরক্ষণ করুন" বাটনে ক্লিক করুন।');
      };
      img.src = ev.target?.result;
    };
    reader.readAsDataURL(file);
  });

  $('settingsForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('saveSettingsBtn');
    btn.disabled = true;
    btn.textContent = 'সংরক্ষণ হচ্ছে…';
    clearNotice();
    try {
      const logoVal = ($('setAppLogoUrl')?.value || '/icons/hat-khoroch-approved-logo.png').trim();
      const payload = {
        activation_fee_paisa: Math.round(Number($('setActFee').value) * 100),
        referral_commission_paisa: Math.round(Number($('setRefBonus').value) * 100),
        withdrawal_commission_percent: Number($('setWithComm').value),
        minimum_withdrawal_paisa: Math.max(100, Math.round((Number($('setMinWith')?.value) || 100) * 100)),
        cashout_charge_per_thousand: Number.isFinite(Number($('setCashCharge').value)) ? Number($('setCashCharge').value) : 18.50,
        apk_download_url: $('setApkUrl').value.trim(),
        pwa_latest_version: $('setPwaVer').value.trim() || '1.0.0',
        pwa_update_url: $('setPwaUrl').value.trim(),
        apk_latest_version: $('setApkVer').value.trim() || '1.0.0',
        apk_version_code: Math.max(1, parseInt($('setApkCode').value, 10) || 1),
        pwa_update_mandatory: Boolean($('setPwaMand').checked),
        pwa_update_published: Boolean($('setPwaPub').checked),
        apk_update_mandatory: Boolean($('setApkMand').checked),
        apk_update_published: Boolean($('setApkPub').checked),
        admin_latest_version: $('setAdminVer').value.trim() || ADMIN_APP_VERSION,
        admin_apk_version_code: Math.max(1, parseInt($('setAdminApkCode').value, 10) || 1),
        admin_update_url: $('setAdminUrl').value.trim(),
        admin_apk_download_url: $('setAdminApkUrl').value.trim(),
        admin_update_description: $('setAdminDesc').value.trim(),
        admin_update_mandatory: Boolean($('setAdminMand').checked),
        admin_update_published: Boolean($('setAdminPub').checked),
        bkash_number: $('setBkash').value.trim(),
        nagad_number: $('setNagad').value.trim(),
        rocket_number: $('setRocket').value.trim(),
        deposit_bkash_number: ($('setDepBkash')?.value || $('setBkash').value).trim(),
        deposit_nagad_number: ($('setDepNagad')?.value || $('setNagad').value).trim(),
        deposit_rocket_number: ($('setDepRocket')?.value || $('setRocket').value).trim(),
        maintenance_mode: Boolean($('setMaintMode')?.checked),
        project_name: ($('setProjectName')?.value || '').trim() || 'হাত খরচ',
        app_tagline: ($('setAppTagline')?.value || '').trim() || 'কাজ করুন, শিখুন, আয় করুন',
        app_logo_url: logoVal,
        app_icon_url: logoVal,
        referral_poster_url: ($('setRefPoster')?.value || '/icons/referral-banner-hero.jpg').trim(),
        referral_share_note: ($('setRefShareNote')?.value || '').trim() || defaultRefNote,
        activation_instruction_text: $('setInst').value.trim()
      };

      const { error: rpcErr } = await sb.rpc('admin_save_all_settings', { p_payload: payload });
      if (!rpcErr) {
        await sb.from('support_settings').update({
          project_name: payload.project_name,
          app_tagline: payload.app_tagline,
          app_logo_url: payload.app_logo_url,
          app_icon_url: payload.app_icon_url,
          referral_share_note: payload.referral_share_note,
          updated_at: new Date().toISOString()
        }).eq('id', 'primary');
      } else {
        await sb.from('app_business_settings').upsert({
          id: 'primary',
          activation_fee_paisa: payload.activation_fee_paisa,
          referral_commission_paisa: payload.referral_commission_paisa,
          withdrawal_commission_percent: payload.withdrawal_commission_percent,
          minimum_withdrawal_paisa: payload.minimum_withdrawal_paisa,
          cashout_charge_per_thousand: payload.cashout_charge_per_thousand,
          maintenance_mode: payload.maintenance_mode
        });
        await sb.from('support_settings').upsert({
          id: 'primary',
          apk_download_url: payload.apk_download_url,
          pwa_latest_version: payload.pwa_latest_version,
          pwa_update_url: payload.pwa_update_url,
          apk_latest_version: payload.apk_latest_version,
          apk_version_code: payload.apk_version_code,
          pwa_update_mandatory: payload.pwa_update_mandatory,
          pwa_update_published: payload.pwa_update_published,
          apk_update_mandatory: payload.apk_update_mandatory,
          apk_update_published: payload.apk_update_published,
          admin_latest_version: payload.admin_latest_version,
          admin_apk_version_code: payload.admin_apk_version_code,
          admin_update_url: payload.admin_update_url,
          admin_apk_download_url: payload.admin_apk_download_url,
          admin_update_description: payload.admin_update_description,
          admin_update_mandatory: payload.admin_update_mandatory,
          admin_update_published: payload.admin_update_published,
          bkash_number: payload.bkash_number,
          nagad_number: payload.nagad_number,
          rocket_number: payload.rocket_number,
          deposit_bkash_number: payload.deposit_bkash_number,
          deposit_nagad_number: payload.deposit_nagad_number,
          deposit_rocket_number: payload.deposit_rocket_number,
          project_name: payload.project_name,
          app_tagline: payload.app_tagline,
          app_logo_url: payload.app_logo_url,
          app_icon_url: payload.app_icon_url,
          referral_poster_url: payload.referral_poster_url,
          referral_share_note: payload.referral_share_note,
          activation_instruction_text: payload.activation_instruction_text
        });
      }
      notice('অ্যাপ ব্র্যান্ডিং ও ব্যবসার সেটিংস সফলভাবে Supabase ডাটাবেজে সংরক্ষিত হয়েছে!');
      await loadAll();
    } catch(err) {
      notice('সেটিংস সংরক্ষণ ব্যর্থ: ' + (err?.message || 'পরে চেষ্টা করুন।'));
    } finally {
      btn.disabled = false;
      btn.textContent = 'সেটিংস ডাটাবেজে সংরক্ষণ করুন';
    }
  });
}
function safeImgSrc(u){const s=String(u||'').trim();return (/^https?:\/\//i.test(s)||/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(s))?s:''}
function openModal(html){const cardEl=$('actionModalCard');if(!cardEl)return;cardEl.innerHTML=html;show('actionModal',true);$('actionModal').onclick=e=>{if(e.target===$('actionModal'))closeModal()}}
function closeModal(){show('actionModal',false);if($('actionModalCard'))$('actionModalCard').innerHTML=''}
function openRecoverModal(uid){const u=users.find(x=>x.id===uid);if(!u)return;openModal(`<div class="row" style="margin-bottom:10px"><strong style="font-size:16px">অ্যাকাউন্ট রিকভারি (লগইন/পাসওয়ার্ড/PIN)</strong><button type="button" class="btn secondary" id="mCloseBtn">✕</button></div><p class="small muted">${esc(u.full_name||'সদস্য')} · ${esc(u.phone||u.id)}</p><form id="mRecoverForm"><label>নতুন পাসওয়ার্ড (ঐচ্ছিক, কমপক্ষে ৮ অক্ষর)</label><input id="mRecPass" class="field" type="text" placeholder="ফাঁকা রাখলে পাসওয়ার্ড বদলাবে না"><label>নতুন ৪-ডিজিট ব্যাকআপ পিন (ঐচ্ছিক)</label><input id="mRecPin" class="field" type="text" inputmode="numeric" maxlength="4" placeholder="৪ সংখ্যার পিন"><label class="small muted"><input id="mRecUnlock" type="checkbox" checked> রিকভারি লক (Lockout) ও লগইন সচল করুন</label><div class="row" style="margin-top:12px"><button type="button" class="btn secondary" id="mRecCancel">বাতিল</button><button type="submit" class="btn" id="mRecSave">রিকভারি সম্পন্ন</button></div></form>`);$('mCloseBtn').onclick=closeModal;$('mRecCancel').onclick=closeModal;$('mRecPin').oninput=e=>{e.target.value=normPin(e.target.value)};$('mRecoverForm').onsubmit=async e=>{e.preventDefault();const pw=$('mRecPass').value.trim();const pin=normPin($('mRecPin').value);const unlock=$('mRecUnlock').checked;if(pw&&pw.length<8){notice('পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।');return}if($('mRecPin').value.trim()&&!/^\d{4}$/.test(pin)){notice('সঠিক ৪ সংখ্যার পিন দিন।');return}$('mRecSave').disabled=true;try{const {error}=await sb.rpc('admin_recover_user_account',{p_user_id:uid,p_new_password:pw||null,p_new_pin:pin||null,p_unlock_lockout:unlock,p_confirm_auth:unlock,p_note:'Standalone Admin App recovery'});if(error)throw error;closeModal();notice('ইউজারের অ্যাকাউন্ট রিকভারি সম্পন্ন হয়েছে!');await loadAll()}catch(err){notice('রিকভারি ব্যর্থ: '+(err?.message||'SQL migration 20261129 রান করুন'))}finally{if($('mRecSave'))$('mRecSave').disabled=false}}}
function openEditModal(uid){const u=users.find(x=>x.id===uid);if(!u)return;const wl=walletRows.find(x=>x.user_id===uid);const pw=pointWalletRows.find(x=>x.user_id===uid);const pa=paymentAccountRows.find(x=>x.user_id===uid);const availPts=Number(pw?.available_points||0);const purchPts=Number(pw?.purchased_points||0);const watchPts=Math.max(0,Number(pw?.lifetime_earned_points||0)-purchPts);const rel=referrals.find(r=>r.referred_id===uid&&r.status!=='rejected');const rProf=rel?users.find(x=>x.id===rel.referrer_id):null;const act=(Number(wl?.active_balance||0)/100).toString();const ref=(Number(wl?.refer_balance??wl?.available_balance??0)/100).toString();const prov=pa?.provider||'bKash';const pNum=pa?.account_number||'';openModal(`<div class="row" style="margin-bottom:10px"><strong style="font-size:16px">ইউজার, ব্যালেন্স ও পেআউট এডিট</strong><button type="button" class="btn secondary" id="mCloseBtn">✕</button></div><form id="mEditForm"><label>পূর্ণ নাম</label><input id="mEdName" class="field" value="${esc(u.full_name||'')}"><label>ফোন নম্বর</label><input id="mEdPhone" class="field" value="${esc(u.phone||'')}"><div class="grid" style="grid-template-columns:1fr 1fr"><div><label>মূল ব্যালেন্স (৳)</label><input id="mEdAct" type="number" step="0.01" class="field" value="${esc(act)}"></div><div><label>বোনাস ব্যালেন্স (৳)</label><input id="mEdRef" type="number" step="0.01" class="field" value="${esc(ref)}"></div></div><div class="grid" style="grid-template-columns:1fr 2fr"><div><label>পেআউট মাধ্যম</label><select id="mEdProv" class="field"><option value="bKash" ${prov==='bKash'?'selected':''}>bKash</option><option value="Nagad" ${prov==='Nagad'?'selected':''}>Nagad</option><option value="Rocket" ${prov==='Rocket'?'selected':''}>Rocket</option></select></div><div><label>পেআউট নম্বর</label><input id="mEdPayNum" class="field" value="${esc(pNum)}" placeholder="01XXXXXXXXX"></div></div><label class="small muted"><input id="mEdActivated" type="checkbox" ${u.is_activated?'checked':''}> অ্যাকাউন্ট সক্রিয় (Activated)</label><br><label class="small muted"><input id="mEdBanned" type="checkbox" ${u.is_banned?'checked':''}> অ্যাকাউন্ট স্থগিত (Banned)</label><div class="item" style="margin:10px 0"><label>পয়েন্ট ওয়ালেট: <strong>${availPts} পয়েন্ট</strong> (ওয়াচ: ${watchPts} · কেনা: ${purchPts})</label><div class="row" style="gap:6px"><input id="mEdPts" type="number" min="1" class="field" style="margin:0;flex:1" placeholder="পয়েন্ট সংখ্যা"><button type="button" class="btn" id="mAddPtsBtn">+ যোগ</button><button type="button" class="btn danger" id="mSubPtsBtn">- বিয়োগ</button></div></div><div class="item" style="margin:10px 0"><label>রেফারেল কোড / রেফারার ফোন (বোনাস সমাধান)</label><div class="row"><input id="mEdRefCode" class="field" style="margin:0;flex:1" value="${esc(rProf?.referral_code||rProf?.phone||'')}" placeholder="HK-1234 বা ফোন"><button type="button" class="btn secondary" id="mFixRefBtn">রেফার সমাধান</button></div></div><div class="row"><button type="button" class="btn secondary" id="mOpenRecBtn">🔑 পাসওয়ার্ড/PIN</button><button type="submit" class="btn" id="mEdSave">সংরক্ষণ করুন</button></div></form>`);$('mCloseBtn').onclick=closeModal;async function adjPts(sign){const q=Math.floor(Number($('mEdPts').value)||0);if(q<=0){notice('সঠিক পয়েন্ট সংখ্যা লিখুন।');return}$('mAddPtsBtn').disabled=true;$('mSubPtsBtn').disabled=true;try{const {error}=await sb.rpc('admin_manage_user_points',{p_user_id:uid,p_delta:sign*q,p_note:'Admin PWA point adjustment'});if(error)throw error;notice((sign>0?'+':'-')+q+' পয়েন্ট লাইভ আপডেট হয়েছে!');await loadAll();openEditModal(uid)}catch(err){notice('পয়েন্ট আপডেট ব্যর্থ: '+(err?.message||'ত্রুটি'))}finally{if($('mAddPtsBtn'))$('mAddPtsBtn').disabled=false;if($('mSubPtsBtn'))$('mSubPtsBtn').disabled=false}}$('mAddPtsBtn').onclick=()=>void adjPts(1);$('mSubPtsBtn').onclick=()=>void adjPts(-1);$('mOpenRecBtn').onclick=()=>{closeModal();openRecoverModal(uid)};$('mFixRefBtn').onclick=async()=>{const code=$('mEdRefCode').value.trim();$('mFixRefBtn').disabled=true;try{const {data,error}=await sb.rpc('admin_resolve_user_referral',{p_referred_user_id:uid,p_referrer_code_or_phone:code||null,p_credit_bonus:true,p_note:'Standalone Admin referral fix'});if(error)throw error;notice(data?.message||'রেফারেল সমাধান হয়েছে!');await loadAll()}catch(err){notice('রেফার সমাধান ব্যর্থ: '+(err?.message||'ত্রুটি'))}finally{if($('mFixRefBtn'))$('mFixRefBtn').disabled=false}};$('mEditForm').onsubmit=async e=>{e.preventDefault();$('mEdSave').disabled=true;try{const payNum=$('mEdPayNum').value.trim();const {error:pErr}=await sb.rpc('admin_update_user_profile',{p_user_id:uid,p_full_name:$('mEdName').value.trim(),p_phone:$('mEdPhone').value.trim(),p_is_activated:$('mEdActivated').checked,p_is_banned:$('mEdBanned').checked,p_payment_provider:payNum?$('mEdProv').value:null,p_payment_number:payNum||null});if(pErr)throw pErr;const actP=Math.max(0,Math.round((Number($('mEdAct').value)||0)*100));const refP=Math.max(0,Math.round((Number($('mEdRef').value)||0)*100));const {error:wErr}=await sb.rpc('admin_adjust_user_wallet',{p_user_id:uid,p_active_balance:actP,p_refer_balance:refP,p_note:'Standalone Admin user edit'});if(wErr)throw wErr;closeModal();notice('ইউজার তথ্য ও ব্যালেন্স সংরক্ষিত হয়েছে!');await loadAll()}catch(err){notice('আপডেট ব্যর্থ: '+(err?.message||'ত্রুটি'))}finally{if($('mEdSave'))$('mEdSave').disabled=false}}}
function renderSupport(){const uMap=new Map(users.map(u=>[u.id,u]));$('supportList').innerHTML=tickets.map(t=>{const u=uMap.get(t.user_id);const img=safeImgSrc(t.attachment_url);const st=String(t.status||'open').toLowerCase();const cls=(st==='resolved'||st==='closed')?'good':st==='replied'?'':'pending';return `<article class="item"><div class="row"><strong>${esc(t.subject||'সাপোর্ট টিকিট')}</strong><span class="badge ${cls}">${esc(t.status||'open')}</span></div><p class="muted small">${esc(u?`${u.full_name||'সদস্য'} (${u.phone||'—'})`:`User ${t.user_id||'—'}`)} · ${t.created_at?new Date(t.created_at).toLocaleString('bn-BD'):''}</p><p style="margin:6px 0;white-space:pre-wrap">${esc(t.message||'')}</p>${img?`<div style="margin:6px 0"><img src="${esc(img)}" alt="Attachment" style="max-height:140px;border-radius:10px;border:1px solid #24517d"></div>`:''}${t.admin_reply?`<p class="small" style="color:#7ce5ff;background:#092140;padding:8px;border-radius:8px;margin:6px 0">পূর্ববর্তী উত্তর: ${esc(t.admin_reply)}</p>`:''}<div class="row" style="flex-wrap:wrap;gap:6px;margin:8px 0">${u?`<button class="btn secondary" data-recover-user="${esc(u.id)}">🔑 পাসওয়ার্ড/PIN</button><button class="btn secondary" data-edit-user="${esc(u.id)}">✎ ব্যালেন্স/পেআউট/রেফার</button>`:''}<button class="btn secondary" data-go="deposits">ডিপোজিট</button><button class="btn secondary" data-go="withdrawals">উত্তোলন</button><button class="btn secondary" data-go="activation">অ্যাক্টিভেশন</button></div><input id="tkReply_${esc(t.id)}" class="field" style="margin:6px 0" value="${esc(t.admin_reply||'')}" placeholder="অ্যাডমিনের উত্তর লিখুন…"><div class="row"><button class="btn secondary" data-ticket-reply="${esc(t.id)}" data-ticket-status="replied">উত্তর পাঠান</button><button class="btn" data-ticket-reply="${esc(t.id)}" data-ticket-status="resolved">সমাধান করুন ✓</button></div></article>`}).join('')||'<p class="empty">সাপোর্ট টিকিট নেই</p>'}
const titles={dashboard:'ড্যাশবোর্ড',users:'ব্যবহারকারী',deposits:'অ্যাড মানি / ডিপোজিট',activation:'অ্যাক্টিভেশন',withdrawals:'উইথড্রয়াল',referrals:'রেফারেল ও অ্যাপ লিংক',finance:'আয়-ব্যয়ের হিসাব',settings:'ব্যবসার সেটিংস',support:'সাপোর্ট',security:'নিরাপত্তা'};function go(name){document.querySelectorAll('.view').forEach(el=>el.classList.add('hidden'));show(name);$('pageTitle').textContent=titles[name]||'ড্যাশবোর্ড';document.querySelectorAll('[data-go]').forEach(b=>b.classList.toggle('active',b.dataset.go===name));window.scrollTo({top:0,behavior:'smooth'})}document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.go)));$('refresh').addEventListener('click',()=>void loadAll());$('userSearch').addEventListener('input',e=>renderUsers(e.target.value));$('referrerSelect').addEventListener('change',e=>{const code=e.target.value.trim().toUpperCase().replace(/^HK-/,'');const url=code?`${publicBaseUrl()}/invite/${encodeURIComponent(code)}`:'';$('referralLink').textContent=code?url:'রেফারার নির্বাচন করলে লিংক তৈরি হবে'});$('copyLink').addEventListener('click',async()=>{const text=$('referralLink').textContent;if(!text.startsWith('http'))return;try{await navigator.clipboard.writeText(text);notice('রেফারেল লিংক কপি হয়েছে।')}catch{notice(text)}});$('exportCsv').addEventListener('click',()=>{const data=[['Metric','Value'],['Total users',users.length],['Active users',users.filter(u=>u.is_activated&&!u.is_banned).length],['Pending activation',activationRows.filter(x=>['pending','submitted','under_review'].includes(x.status)).length],['Pending withdrawals',withdrawalRows.filter(x=>['requested','pending','under_review','approved','processing'].includes(x.status)).length],['Successful withdrawal paisa',withdrawalRows.filter(x=>['paid','completed'].includes(x.status)).reduce((n,x)=>n+Number(x.net_amount??x.amount??0),0)]];const blob=new Blob(['\ufeff'+data.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='hat-khoroch-admin-summary.csv';a.click();URL.revokeObjectURL(a.href)});
function notifyUserWalletSync(uid,kind,status){if(!sb||!uid)return Promise.resolve();return new Promise(resolve=>{let done=false;let cleaned=false;const fin=()=>{if(done)return;done=true;resolve()};const ch=sb.channel(`user-wallet-sync-${uid}`);const cleanup=()=>{if(cleaned)return;cleaned=true;try{void sb.removeChannel(ch)}catch{}};const tm=setTimeout(()=>{cleanup();fin()},1500);ch.subscribe(async st=>{if(st==='SUBSCRIBED'){try{await ch.send({type:'broadcast',event:'wallet-refresh',payload:{kind,status,at:Date.now()}})}catch{}clearTimeout(tm);setTimeout(cleanup,300);fin()}else if(st==='CLOSED'){cleaned=true;clearTimeout(tm);fin()}else if(st==='CHANNEL_ERROR'||st==='TIMED_OUT'){clearTimeout(tm);setTimeout(cleanup,0);fin()}})})}
async function executeDepositReview(depositId,approve,note){if(!sb||depositBusy)return;depositBusy=true;const finalNote=String(note||'').trim()||(approve?'Approved & Paid by Admin':'Rejected by Admin');const targetDepUid=depositRows.find(d=>d.id===depositId)?.user_id||null;try{const {error}=await sb.rpc('admin_review_deposit_request',{p_request_id:depositId,p_approved:approve,p_admin_note:finalNote});if(error){console.error('[StandaloneAdminDepositReview]',{code:error.code});notice(formatDepositErr(error,'admin_review'));if(String(error.message||'').toLowerCase().includes('request_already_processed'))void loadAll();return}depositRows=depositRows.map(d=>d.id===depositId?{...d,status:approve?'approved':'rejected',reviewed_at:new Date().toISOString(),admin_note:finalNote}:d);renderDeposits();notice(approve?'ডিপোজিট পেইড / সফল (Paid) হয়েছে এবং ইউজার ব্যালেন্সে যুক্ত হয়েছে!':'ডিপোজিট বাতিল হয়েছে।');await Promise.allSettled([loadAll(),notifyUserWalletSync(targetDepUid,'deposit',approve?'approved':'rejected')])}catch(err){console.error('[StandaloneAdminDepositReviewException]',{code:err?.code});notice(formatDepositErr(err,'admin_review'))}finally{depositBusy=false}}
function openDepositRejectModal(dep){openModal(`<div class="row" style="margin-bottom:10px"><strong style="font-size:16px">ডিপোজিট অনুরোধ বাতিল</strong><button type="button" class="btn secondary" id="mDepClose">✕</button></div><p class="small muted">${money(dep?.amount_paisa||0)} · ${esc(dep?.provider||'')} · TrxID: ${esc(dep?.trx_id||'—')}</p><form id="mDepRejectForm"><label>বাতিলের কারণ (Admin Note)</label><textarea id="mDepNote" class="field" rows="3">ভুল TrxID বা টাকা পাওয়া যায়নি</textarea><div class="row"><button type="button" class="btn secondary" id="mDepCancel">ফিরে যান</button><button type="submit" class="btn danger" id="mDepSubmit">বাতিল নিশ্চিত করুন</button></div></form>`);$('mDepClose').onclick=closeModal;$('mDepCancel').onclick=closeModal;$('mDepRejectForm').onsubmit=async e=>{e.preventDefault();$('mDepSubmit').disabled=true;const reason=$('mDepNote').value.trim()||'ভুল TrxID বা টাকা পাওয়া যায়নি';closeModal();await executeDepositReview(dep.id,false,reason)}}
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.depFilter){depositFilter=b.dataset.depFilter;renderDeposits();return}if(b.dataset.go&&!b.closest('#nav')){go(b.dataset.go);return}if(b.dataset.copyAmt){try{await navigator.clipboard.writeText(b.dataset.copyAmt);notice(`পাঠানোর টাকা (${b.dataset.copyAmt}) কপি হয়েছে! এখন ${b.dataset.copyProv||''}-এ পেস্ট করুন।`)}catch{notice(b.dataset.copyAmt)}return}if(b.dataset.copyNum){try{await navigator.clipboard.writeText(b.dataset.copyNum);notice(`${b.dataset.copyProv||''} নম্বর (${b.dataset.copyNum}) কপি হয়েছে।`)}catch{notice(b.dataset.copyNum)}return}if(b.dataset.editUser){openEditModal(b.dataset.editUser);return}if(b.dataset.recoverUser){openRecoverModal(b.dataset.recoverUser);return}if(!sb)return;try{if(b.dataset.ticketReply){const tid=b.dataset.ticketReply;const st=b.dataset.ticketStatus||'replied';const inp=$('tkReply_'+tid);const reply=(inp?.value||'').trim();if(st==='replied'&&!reply){notice('উত্তর পাঠাতে টেক্সট লিখুন।');return}b.disabled=true;const {error:rErr}=await sb.rpc('admin_reply_support_ticket',{p_ticket_id:tid,p_status:st,p_admin_reply:reply||null,p_notify_user:true});if(rErr){const em=String(rErr.message||'');const miss=rErr.code==='PGRST202'||rErr.code==='42883'||/could not find the function|does not exist/i.test(em);if(!miss)throw rErr;const upd={status:st,updated_at:new Date().toISOString()};if(reply)upd.admin_reply=reply;const {error:uErr}=await sb.from('support_tickets').update(upd).eq('id',tid);if(uErr)throw uErr;const tk=tickets.find(x=>x.id===tid);if(tk?.user_id){try{await sb.from('notifications').insert({user_id:tk.user_id,title:st==='resolved'?'সাপোর্ট টিকেট সমাধান হয়েছে':'সাপোর্ট টিকেটে উত্তর এসেছে',body:reply||`আপনার "${tk.subject||'সাপোর্ট'}" টিকেটটি সমাধান করা হয়েছে।`})}catch{}}}notice(st==='resolved'?'টিকেট সমাধান হয়েছে ও ইউজারকে নোটিফিকেশন গেছে!':'উত্তর ও নোটিফিকেশন পাঠানো হয়েছে!');await loadAll()}else if(b.dataset.ban){const banned=b.dataset.banned==='true';if(!confirm(`এই অ্যাকাউন্ট ${banned?'স্থগিত':'পুনরায় চালু'} করবেন?`))return;b.disabled=true;const {error}=await sb.rpc('admin_set_user_banned',{p_user_id:b.dataset.ban,p_banned:banned,p_note:'Admin App থেকে অ্যাকাউন্ট নিয়ন্ত্রণ'});if(error)throw error;notice('ব্যবহারকারীর অবস্থা আপডেট হয়েছে।');await loadAll()}else if(b.dataset.deposit){const dep=depositRows.find(d=>d.id===b.dataset.deposit);if(!dep){notice('Deposit Request পাওয়া যায়নি।');return}const approve=b.dataset.approve==='true';if(!approve){openDepositRejectModal(dep);return}if(!confirm('ডিপোজিট অনুমোদন ও ক্রেডিট (Paid) করবেন?'))return;b.disabled=true;await executeDepositReview(b.dataset.deposit,true,'Approved & Paid by Admin')}else if(b.dataset.activation){const approve=b.dataset.approve==='true';if(!confirm(`অ্যাক্টিভেশন ${approve?'অনুমোদন':'প্রত্যাখ্যান'} করবেন?`))return;b.disabled=true;const targetActUid=activationRows.find(a=>a.id===b.dataset.activation)?.user_id||null;const {error}=await sb.rpc('admin_review_activation_request',{p_request_id:b.dataset.activation,p_approve:approve,p_note:approve?'পেমেন্ট যাচাই সম্পন্ন':'পেমেন্ট যাচাই করা যায়নি'});if(error)throw error;notice('অ্যাক্টিভেশন আবেদন আপডেট হয়েছে।');await Promise.allSettled([loadAll(),notifyUserWalletSync(targetActUid,'activation',approve?'approved':'rejected')])}else if(b.dataset.withdrawal){const action=b.dataset.action;if(action==='paid'&&!confirm('প্রোভাইডারে টাকা পাঠিয়ে সফলতা যাচাই করেছেন?'))return;if(!confirm(action==='paid'?'এই উত্তোলন Paid হিসেবে রেকর্ড করবেন?':'এই উত্তোলন বাতিল করে ব্যালেন্স ফেরত দেবেন?'))return;b.disabled=true;const targetWithUid=withdrawalRows.find(w=>w.id===b.dataset.withdrawal)?.user_id||null;const {error}=await sb.rpc('admin_review_withdrawal',{p_request_id:b.dataset.withdrawal,p_action:action,p_note:action==='paid'?'Provider transfer verified':'Payment rejected'});if(error)throw error;notice('উত্তোলনের স্ট্যাটাস আপডেট হয়েছে।');await Promise.allSettled([loadAll(),notifyUserWalletSync(targetWithUid,'withdrawal',action)])}}catch(err){notice(err?.message||'কাজটি সম্পন্ন হয়নি। অ্যাডমিন অনুমতি, RPC ও migrations যাচাই করুন।')}finally{b.disabled=false}});
if(sb){sb.auth.getSession().then(async({data})=>{if(data.session){const {data:p,error:pe}=await sb.from('profiles').select('id,full_name,phone,role').eq('id',data.session.user.id).maybeSingle();if(pe){notice('সেশন যাচাই হচ্ছে… অনুগ্রহ করে রিফ্রেশ করুন।');return}if(p?.role==='admin'){profile=p;show('login',false);show('app',true);show('nav',true);await loadAll()}else await sb.auth.signOut()}})}
async function checkAdminUpdates(manual=false){try{if(swRegistration)await swRegistration.update().catch(()=>{});const res=await fetch(`/version.json?_ts=${Date.now()}`,{cache:'no-store'}).catch(()=>null);let manifest=null;if(res&&res.ok)manifest=await res.json().catch(()=>null);if(manifest&&!baselineBuildId&&manifest.buildId)baselineBuildId=manifest.buildId;const hasBuildNewer=Boolean(manifest&&(cmpVer(manifest.adminAppVersion,ADMIN_APP_VERSION)>0||(baselineBuildId&&manifest.buildId&&manifest.buildId!==baselineBuildId)));const pubVer=supportSettings.admin_latest_version||ADMIN_APP_VERSION;const hasRemoteAdmin=Boolean(supportSettings.admin_update_published&&cmpVer(pubVer,ADMIN_APP_VERSION)>0);const mandatory=Boolean(supportSettings.admin_update_mandatory)&&hasRemoteAdmin;const tag=`admin:${pubVer}:${manifest?.buildId||''}`;if(swHasWaiting||hasBuildNewer||hasRemoteAdmin){if(mandatory||adminDismissedTag!==tag||manual){$('adminUpdateTitle').textContent=supportSettings.admin_update_title||`নতুন Admin আপডেট (v${hasRemoteAdmin?pubVer:(manifest?.adminAppVersion||ADMIN_APP_VERSION)})`;$('adminUpdateDesc').textContent=supportSettings.admin_update_description||'Admin Control Center-এর নতুন সংস্করণ প্রস্তুত আছে।';$('adminUpdateBadge').textContent=mandatory?'Mandatory':'Optional';show('adminUpdateDismiss',!mandatory);const url=supportSettings.admin_update_url||'';if(url){$('adminUpdateLink').href=url;show('adminUpdateLink',true)}else show('adminUpdateLink',false);show('adminUpdateBanner',true);if(mandatory)show('app',false)}}else{show('adminUpdateBanner',false);if(manual)notice(`Admin App সর্বশেষ ভার্সনে আছে (v${ADMIN_APP_VERSION})`)}}catch{}}
$('checkAdminUpdateBtn')?.addEventListener('click',()=>void checkAdminUpdates(true));
$('adminUpdateDismiss')?.addEventListener('click',()=>{adminDismissedTag=`admin:${supportSettings.admin_latest_version||ADMIN_APP_VERSION}:${baselineBuildId}`;show('adminUpdateBanner',false)});
$('adminUpdateNow')?.addEventListener('click',async()=>{if('caches'in window){const ks=await caches.keys();await Promise.all(ks.map(k=>caches.delete(k)));}if(swRegistration?.waiting){swRegistration.waiting.postMessage({type:'SKIP_WAITING'});return;}window.location.reload();});
if('serviceWorker'in navigator){let reloaded=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(reloaded)return;reloaded=true;window.location.reload();});window.addEventListener('load',()=>{navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{swRegistration=reg;if(reg.waiting)swHasWaiting=true;reg.addEventListener('updatefound',()=>{const nw=reg.installing;nw?.addEventListener('statechange',()=>{if(nw.state==='installed'&&navigator.serviceWorker.controller){swHasWaiting=true;void checkAdminUpdates(false);}});});void checkAdminUpdates(false);}).catch(()=>{});});}
window.addEventListener('focus',()=>void checkAdminUpdates(false));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void checkAdminUpdates(false)});
