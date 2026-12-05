/* cloud.js — name + PIN online progress for the study site.
   Practical, not secure. Add to a page with: <script src="cloud.js"></script> just before </body>. */
(function(){
'use strict';
var PREFIX='kskids';
/* Put the study site's own Firebase Project ID here. Empty = save on this device only. */
var PROJECT='khalid-sara-study';
var BASE=PROJECT?'https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents/':'';
var CLOUD=BASE?BASE+'ks_progress/':'';
/* Copy for the parent dashboard. It is filed under a random ID, so listing it never exposes a child's
   record ID (which is made from the name and PIN). Only the parent account may list it. */
var VIEW=BASE?BASE+'ks_view/':'';
var LIMIT=900000; /* bytes: Arabic letters take 2 bytes each */
var PAGE=(location.pathname.split('/').pop()||'index').replace(/\.html$/,'')||'index';

var mem={};
var S={
  get:function(k){if(k in mem)return JSON.parse(mem[k]);try{var v=localStorage.getItem(k);if(v!=null)return JSON.parse(v);}catch(e){}return null;},
  set:function(k,v){var s=JSON.stringify(v);try{localStorage.setItem(k,s);delete mem[k];}catch(e){mem[k]=s;}},
  del:function(k){delete mem[k];try{localStorage.removeItem(k);}catch(e){}}
};
function slug(n){return n.trim().toLowerCase().replace(/\s+/g,' ');}
function digits(p){return String(p).trim().replace(/[٠-٩]/g,function(d){return d.charCodeAt(0)-1632;}).replace(/[۰-۹]/g,function(d){return d.charCodeAt(0)-1776;});}
function user(){return S.get('ks:user');}
function pKey(id){return 'ks:p:'+id;}
function blank(name){return {name:name,created:Date.now(),subjects:{},extra:{},imported:[]};}
function profile(id,name){return S.get(pKey(id))||blank(name);}
function count(p){return Object.keys(p.subjects||{}).reduce(function(n,k){return n+p.subjects[k].attempts.length;},0);}
function makeId(name,pin){
  return crypto.subtle.digest('SHA-256',new TextEncoder().encode(PREFIX+'|'+slug(name)+'|'+pin)).then(function(b){
    return Array.prototype.map.call(new Uint8Array(b),function(x){return x.toString(16).padStart(2,'0');}).join('').slice(0,40);});
}

/* Parent's list: name + PIN, readable only in the Firebase console. The rules allow "create" only,
   so a repeat sign-in is refused (already listed) and the site can never read the list. */
function register(id,name,pin){
  if(!BASE)return Promise.resolve();
  var send=fetch(BASE+'ks_accounts/'+id,{method:'PATCH',keepalive:true,headers:{'Content-Type':'application/json'},
    body:JSON.stringify({fields:{name:{stringValue:name},pin:{stringValue:pin},t:{integerValue:String(Date.now())}}})}).catch(function(){});
  return Promise.race([send,new Promise(function(r){setTimeout(r,4000);})]);
}

/* ---------- cleaning and merging ---------- */
function txt(x){return String(x==null?'':x).replace(/[<>]/g,function(c){return c==='<'?'‹':'›';});}
function num(x){x=Number(x);return isFinite(x)?x:0;}
function cleanAttempt(a){
  var o={aid:txt(a.aid),ts:num(a.ts),date:txt(a.date),form:txt(a.form).replace(/['"\\]/g,''),label:txt(a.label),total:num(a.total),correct:num(a.correct),
    wrongPct:num(a.wrongPct),sec:num(a.sec!=null?a.sec:a.timeSec)};
  o.timeSec=o.sec;
  if(a.wrong)o.wrong=a.wrong.map(function(w){return {u:txt(w.u),q:txt(w.q),mine:txt(w.mine),right:txt(w.right),exp:txt(w.exp)};});
  if(a.trimmed)o.trimmed=1;
  if(a.partial){o.partial=1;o.answered=num(a.answered);}
  if(a.arch)o.arch=String(a.arch).replace(/[^A-Za-z0-9_-]/g,'');
  return o;
}
/* Two copies of one try: finished beats unfinished, then the one further along, then the one with details. */
function better(o,old){
  if(!old.partial!==!o.partial)return !o.partial;
  if(o.partial&&o.answered!==old.answered)return o.answered>old.answered;
  return !old.wrong&&!!o.wrong;
}
function merge(loc,cl){
  var m=blank(loc.name||cl.name);
  m.created=Math.min(loc.created||Date.now(),cl.created||Date.now());
  var keys=Object.keys(Object.assign({},cl.subjects,loc.subjects));
  keys.forEach(function(k){
    var by={},title='';
    [cl,loc].forEach(function(p){var s=(p.subjects||{})[k];if(!s)return;title=txt(s.title)||title;
      s.attempts.forEach(function(a){var o=cleanAttempt(a),old=by[o.aid],arch=o.arch||(old&&old.arch);if(!old||better(o,old))by[o.aid]=o;if(arch&&!by[o.aid].partial)by[o.aid].arch=arch;});});
    var list=Object.keys(by).map(function(i){return by[i];}).sort(function(a,b){return a.ts-b.ts;});
    var no=0;list.forEach(function(a){if(!a.partial)a.no=++no;});
    m.subjects[k]={title:title,attempts:list};
  });
  var a=(cl.extra||{}).multiply,b=(loc.extra||{}).multiply;
  if(a||b){var r={progress:{},totalStars:0};[a,b].forEach(function(x){if(!x)return;r.totalStars=Math.max(r.totalStars,num(x.totalStars));
    Object.keys(x.progress||{}).forEach(function(t){var o=r.progress[t]||{best:0,attempts:0,stars:0},n=x.progress[t];
      r.progress[t]={best:Math.max(o.best,num(n.best)),attempts:Math.max(o.attempts,num(n.attempts)),stars:Math.max(o.stars,num(n.stars))};});});
    m.extra.multiply=r;}
  var view=cl.view||loc.view;if(view)m.view=String(view).replace(/[^a-f0-9]/g,'');
  m.imported=Array.from(new Set([].concat(cl.imported||[],loc.imported||[])));
  return m;
}
/* Main record too big: the oldest wrong-answer details move to their own records. Nothing is deleted. */
function bytes(x){return new TextEncoder().encode(x).length;}
function slim(p){
  var snap=JSON.parse(JSON.stringify(p));
  Object.keys(snap.subjects).forEach(function(k){snap.subjects[k].attempts.forEach(function(a){if(a.arch)delete a.wrong;});});
  return snap;
}
function overflow(p){
  var snap=slim(p),size=bytes(JSON.stringify(snap)),all=[],out=[];
  if(size<=LIMIT)return out;
  Object.keys(snap.subjects).forEach(function(k){snap.subjects[k].attempts.forEach(function(a){if(!a.partial&&a.wrong&&a.wrong.length)all.push(a);});});
  all.sort(function(a,b){return a.ts-b.ts;});
  for(var i=0;i<all.length&&size>LIMIT;i++){size-=bytes(JSON.stringify(all[i].wrong))-80;out.push(all[i]);}
  return out;
}
function newViewId(){return Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(20)),function(x){return x.toString(16).padStart(2,'0');}).join('');}
function archId(view,aid){return view+'-a-'+String(aid).replace(/[^A-Za-z0-9_-]/g,function(c){return '_'+c.charCodeAt(0).toString(36);});}

/* ---------- cloud ---------- */
function read(url){
  return fetch(url,{cache:'no-store'}).then(function(r){
    if(r.status===404)return null;
    if(!r.ok)throw new Error('pull '+r.status);
    return r.json().then(function(j){var s=j.fields&&j.fields.d&&j.fields.d.stringValue;return s?JSON.parse(s):null;});
  });
}
function pull(id){if(!CLOUD)return Promise.reject(new Error('off'));return read(CLOUD+id);}
function write(url,d){
  return fetch(url,{method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({fields:{d:{stringValue:d},t:{integerValue:String(Date.now())}}})}).then(function(r){if(!r.ok)throw new Error('push '+r.status);});
}
/* A try's details leave the main record only after their own record has been saved. */
function push(id,name){
  var moved={},job=Promise.resolve(),first=profile(id,name);
  if(!first.view){first.view=newViewId();S.set(pKey(id),first);}
  overflow(first).forEach(function(a){
    var doc=archId(first.view,a.aid);
    job=job.then(function(){return write(VIEW+doc,JSON.stringify({wrong:a.wrong}));}).then(function(){moved[a.aid]=doc;});
  });
  return job.then(function(){
    var p=profile(id,name);
    Object.keys(p.subjects).forEach(function(k){p.subjects[k].attempts.forEach(function(a){if(moved[a.aid])a.arch=moved[a.aid];});});
    S.set(pKey(id),p);
    var snap=slim(p),seen={name:snap.name,subjects:snap.subjects};
    return write(CLOUD+id,JSON.stringify(snap)).then(function(){
      /* the child's own save already succeeded; a failed dashboard copy is retried at the next save */
      return write(VIEW+snap.view,JSON.stringify(seen)).catch(function(){viewStale=true;});
    });
  });
}
var chain=Promise.resolve(),timer=null,state='',fails=0,viewStale=false;
/* After a failed upload (offline, bad signal) try again by itself, a little later each time. */
function retry(){fails++;if(fails>8)return;clearTimeout(timer);timer=setTimeout(function(){timer=null;sync();},Math.min(20000*Math.pow(2,fails-1),300000));}
/* Every upload is pull → merge → push, so a failed or empty read can never overwrite the online copy. */
function sync(){
  var u=user();if(!u)return Promise.resolve(false);
  if(!CLOUD){setTimeout(function(){setState('local');});return Promise.resolve(false);}
  var job=chain.then(function(){
    return pull(u.id).then(function(cl){
      if(cl){S.set(pKey(u.id),merge(profile(u.id,u.name),cl));}
      return push(u.id,u.name);
    }).then(function(){setState('ok');if(viewStale){viewStale=false;retry();}else fails=0;return true;},function(){setState('err');retry();return false;});
  });
  chain=job;return job;
}
function schedule(){fails=0;clearTimeout(timer);timer=setTimeout(function(){timer=null;sync();},1500);}
function setState(s){state=s;var el=document.getElementById('ks-sync');if(el)el.textContent=s==='local'?'💾 محفوظ على هذا الجهاز':s==='ok'?'☁ محفوظ أونلاين':s==='err'?'⚠ الحفظ أونلاين غير متاح الآن، تقدّمك محفوظ على هذا الجهاز':'';}

/* ---------- UI ---------- */
function el(tag,attrs){var e=document.createElement(tag);Object.keys(attrs||{}).forEach(function(k){if(k.slice(0,2)==='on')e[k]=attrs[k];else e.setAttribute(k,attrs[k]);});
  for(var i=2;i<arguments.length;i++){var c=arguments[i];if(c==null)continue;e.appendChild(c.nodeType?c:document.createTextNode(c));}return e;}
var CSS='.ks-bar{max-width:860px;margin:0 auto 10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:center;background:#fff;border-radius:14px;padding:8px 12px;box-shadow:0 4px 14px rgba(40,75,109,.14);font:600 .9rem "Segoe UI",Tahoma,sans-serif;color:#233042;direction:rtl}'+
'.ks-btn{font:inherit;border:0;border-radius:10px;padding:7px 14px;background:#284b6d;color:#fff;cursor:pointer;text-decoration:none;display:inline-block}.ks-btn.alt{background:#e8eef4;color:#233042}'+
'#ks-sync{font-weight:400;font-size:.82rem;color:#5b6a80}'+
'.ks-gate{position:fixed;inset:0;z-index:10000;background:#eef2f7;overflow:auto;padding:24px 14px;direction:rtl;font:1rem "Segoe UI",Tahoma,sans-serif;color:#233042;text-align:center}'+
'.ks-card{max-width:420px;margin:6vh auto 0;background:#fff;border-radius:22px;padding:22px;box-shadow:0 12px 34px rgba(40,75,109,.18);line-height:1.8}'+
'.ks-card input{width:100%;box-sizing:border-box;font:inherit;font-size:1.15rem;text-align:center;padding:12px;margin:6px 0;border:2px solid #d4e3f5;border-radius:12px}.ks-card .ks-btn{width:100%;padding:12px;margin-top:8px;font-weight:700}'+
'.ks-toast{position:fixed;z-index:10001;left:50%;bottom:24px;transform:translateX(-50%);background:#233042;color:#fff;border-radius:12px;padding:10px 18px;font:600 .95rem "Segoe UI",Tahoma,sans-serif;direction:rtl;max-width:90vw;text-align:center}'+
'.ks-rec{max-width:760px;margin:0 auto;direction:rtl;font:1rem "Segoe UI",Tahoma,sans-serif;color:#233042;line-height:1.8}.ks-rec section{background:#fff;border-radius:18px;padding:14px 16px;margin:12px 0}.ks-rec details{border-top:1px solid #e7eef7;padding:8px 0}.ks-rec summary{cursor:pointer;font-weight:700}.ks-rec li{margin:10px 0}.ks-rec .m{color:#b23b2a}.ks-rec .r{color:#137333}.ks-rec .x{color:#7a5b00}';
function toast(m){var t=el('div',{'class':'ks-toast'},m);document.body.appendChild(t);setTimeout(function(){t.remove();},3200);}
function firstSync(msg){S.del('ks:msg');if(msg)toast(msg);}

function gate(){
  var name=el('input',{type:'text',maxlength:'40',placeholder:'اسمك',autocomplete:'off','aria-label':'اسمك',id:'ks-name'});
  var pin=el('input',{type:'password',inputmode:'numeric',pattern:'[0-9٠-٩]*',maxlength:'8',placeholder:'الرقم السري (من 4 إلى 8 أرقام)',autocomplete:'off','aria-label':'الرقم السري',id:'ks-pin'});
  var note=el('p',{id:'ks-note'});
  var extra=el('div',{});
  var start=el('button',{'class':'ks-btn',type:'button',id:'ks-start'},'دخول');
  function finish(id,n,msg){start.disabled=true;extra.textContent='';register(id,n,digits(pin.value)).then(function(){S.set('ks:user',{id:id,name:n});if(!S.get(pKey(id)))S.set(pKey(id),blank(n));if(msg)S.set('ks:msg',msg);location.reload();});}
  function go(){
    var n=name.value.trim(),p=digits(pin.value);extra.textContent='';
    if(n.length<2){note.textContent='فضلاً اكتب اسمك';return;}
    /* "mama" in any letter case is the parent: never a student account. */
    if(slug(n)==='mama'){try{sessionStorage.setItem('ks:parent-try',p);}catch(e){}location.href='parent.html';return;}
    if(!/^\d{4,8}$/.test(p)){note.textContent='اختر رقماً سرياً من 4 إلى 8 أرقام';return;}
    note.textContent='جارٍ تحميل تقدّمك...';start.disabled=true;
    makeId(n,p).then(function(id){
      var local=S.get(pKey(id));
      return pull(id).then(function(cl){
        if(cl){var had=local&&count(local);S.set(pKey(id),merge(local||blank(n),cl));finish(id,n,!had&&count(cl)?'أهلاً بعودتك! تم استرجاع تقدّمك.':'');return;}
        if(local){finish(id,n,'');return;}
        ask(id,n,'لا يوجد سجل بهذا الاسم والرقم. إن كان لك سجل سابق فراجع الاسم والرقم. وإن كنت جديداً فأنشئ حساباً.','إنشاء حساب جديد');
      },function(){
        if(local){finish(id,n,'');return;}
        ask(id,n,!CLOUD?'لا يوجد حساب بهذا الاسم والرقم على هذا الجهاز. إن كان لك حساب فراجعهما، وإلا فأنشئ حساباً جديداً.':'تعذّر الاتصال بالحفظ أونلاين. يمكنك المتابعة، وسيُحفظ تقدّمك على هذا الجهاز ثم يُرفع لاحقاً.',CLOUD?'المتابعة':'إنشاء حساب جديد');
      });
    });
  }
  function ask(id,n,msg,label){note.textContent=msg;start.disabled=false;extra.appendChild(el('button',{'class':'ks-btn alt',type:'button',id:'ks-new',onclick:function(){finish(id,n,'');}},label));}
  name.onkeydown=function(e){if(e.key==='Enter')pin.focus();};pin.onkeydown=function(e){if(e.key==='Enter')go();};start.onclick=go;
  var g=el('div',{'class':'ks-gate'},el('div',{'class':'ks-card'},el('h2',{},'👋 أهلاً بك'),el('p',{},(CLOUD?'اكتب اسمك ورقماً سرياً ليُحفظ تقدّمك أونلاين. ':'اكتب اسمك ورقماً سرياً ليُحفظ تقدّمك على هذا الجهاز. ')+'استخدم الاسم والرقم نفسيهما في كل مرة.'),name,pin,start,note,extra,CLOUD?el('p',{id:'ks-owner',style:'font-size:.85rem;color:#5b6a80'},'صاحب الموقع يستطيع رؤية الاسم والرقم السري. استخدم رقماً خاصاً بهذا الموقع فقط.'):null));
  Array.prototype.forEach.call(document.body.children,function(c){c.setAttribute('inert','');});
  document.body.appendChild(g);setTimeout(function(){if(!g.contains(document.activeElement))name.focus();},50);
}
function logout(){
  sync().then(function(ok){
    if(CLOUD&&!ok&&!confirm('لم يُرفع آخر تقدّم أونلاين بعد. هو محفوظ على هذا الجهاز وسيُرفع عند دخولك منه مرة أخرى. هل تريد الخروج؟'))return;
    S.del('ks:user');location.reload();
  });
}
function bar(u){
  var b=el('div',{'class':'ks-bar'},el('span',{},'👤 '+u.name),el('span',{id:'ks-sync'}),el('a',{'class':'ks-btn alt',href:'records.html'},'📒 سجلّي'),el('button',{'class':'ks-btn',type:'button',id:'ks-logout',onclick:logout},'تسجيل الخروج'));
  document.body.insertBefore(b,document.body.firstChild);
}

/* ---------- older progress saved only on this device ---------- */
var LEGACY={"sara_english_u5_8_attempts":["english","English Study & Exam — Grade 4 (Term 2)"],"khalid_english_u5_8_attempts":["khalid-english","English Study & Exam — Grade 6 (Term 2)"],"khalid_lughati_challenge_attempts":["khalid-lughati-challenge","نماذج التحدّي · لغتي — الصف السادس (مستوى أعلى)"],"khalid_lughati_eltahadi_v1":["khalid-lughati-eltahadi","التحدّي الأقصى · لغتي — الصف السادس (الفصل الثاني)"],"khalid_lughati_final_1447_attempts":["khalid-lughati-final-1447","اختبار نهائي ١٤٤٧ · لغتي — الصف السادس (نسخة تفاعلية)"],"khalid_lughati_mock01_attempts":["khalid-lughati-mock-01","نموذج تدريبي (١) · لغتي — الصف السادس (نسخة تفاعلية)"],"khalid_lughati_u2_attempts":["khalid-lughati","مذاكرة واختبار لغتي — الصف السادس (الفصل الثاني)"],"khalid_m1_digital_mid1_attempts":["khalid-m1-digital","المهارات الرقمية — الصف الأول المتوسط (نماذج الفترة الأولى)"],"khalid_m1_english_mid1_attempts":["khalid-m1-english","الإنجليزي — الصف الأول المتوسط (نماذج اختبار الفترة الأولى)"],"khalid_m1_islamic_exams_attempts":["khalid-m1-islamic-exams","الدراسات الإسلامية — الصف الأول المتوسط (نماذج اختبار الفترة الأولى)"],"khalid_m1_islamic_period2_attempts":["khalid-m1-islamic-period2","الدراسات الإسلامية — الصف الأول المتوسط (نماذج اختبار الفترة الثانية)"],"khalid_m1_islamic_teacher_attempts":["khalid-m1-islamic-teacher","الدراسات الإسلامية — الصف الأول المتوسط (نماذج تحديد الأستاذ)"],"khalid_m1_islamic_book_attempts":["khalid-m1-islamic","الدراسات الإسلامية — الصف الأول المتوسط (نماذج شاملة حسب الكتاب)"],"khalid_m1_lifeskills_mid1_attempts":["khalid-m1-lifeskills","المهارات الحياتية والأسرية — الصف الأول المتوسط (نماذج الفترة الأولى)"],"khalid_m1_lughati_period2_attempts":["khalid-m1-lughati-period2","لغتي — الصف الأول المتوسط (نماذج اختبار الفترة الثانية)"],"khalid_m1_lughati_rules_attempts":["khalid-m1-lughati-rules","قواعد لغتي — الصف الأول المتوسط (حفظ ومراجعة)"],"khalid_m1_lughati_mid1_attempts":["khalid-m1-lughati","لغتي — الصف الأول المتوسط (نماذج اختبار الفترة الأولى)"],"khalid_m1_math_hard_markazi_attempts":["khalid-m1-math-hard","🔥 تحدّي الرياضيات الصعب — الصف الأول المتوسط (نمط المركزي)"],"khalid_m1_math_period2_attempts":["khalid-m1-math-period2","الرياضيات — الصف الأول المتوسط (نماذج اختبار الفترة الثانية)"],"khalid_m1_math_rules_attempts":["khalid-m1-math-rules","قوانين الرياضيات — الصف الأول المتوسط (حفظ ومراجعة)"],"khalid_m1_math_mid1_attempts":["khalid-m1-math","الرياضيات — الصف الأول المتوسط (نماذج اختبار الفترة الأولى)"],"khalid_m1_science_hard_markazi_attempts":["khalid-m1-science-hard","🔥 تحدّي العلوم الصعب — الصف الأول المتوسط (نمط المركزي)"],"khalid_m1_science_laws_attempts":["khalid-m1-science-laws","العلوم — القوانين والمعادلات (حفظ ومراجعة)"],"khalid_m1_science_period2_attempts":["khalid-m1-science-period2","العلوم — الصف الأول المتوسط (نماذج اختبار الفترة الثانية)"],"khalid_m1_science_ws_attempts":["khalid-m1-science-ws","📝 علوم — أوراق العمل — الصف الأول المتوسط"],"khalid_m1_science_mid1_attempts":["khalid-m1-science","العلوم — الصف الأول المتوسط (نماذج اختبار الفترة الأولى)"],"khalid_m1_social_period2_attempts":["khalid-m1-social-period2","الدراسات الاجتماعية — الصف الأول المتوسط (نماذج اختبار الفترة الثانية)"],"khalid_m1_social_u2_attempts":["khalid-m1-social-u2","الدراسات الاجتماعية — اختبار الوحدة الثانية (ملف الأستاذ) — الصف الأول المتوسط"],"khalid_m1_social_mid1_attempts":["khalid-m1-social","الدراسات الاجتماعية — الصف الأول المتوسط (نماذج اختبار الفترة الأولى)"],"khalid_math_t2_attempts":["khalid-math","مذاكرة واختبار الرياضيات — الصف السادس (الفصل الثاني)"],"khalid_science_blindspots_attempts":["khalid-science-blindspots","🔭 اختبار النقاط العمياء · علوم خالد — من الكتاب مباشرة"],"khalid_science_challenge_attempts":["khalid-science-challenge","نماذج التحدّي · العلوم — الصف السادس (مستوى أعلى)"],"khalid_science_final_attempts":["khalid-science-final","الاختبار النهائي · العلوم — الصف السادس (نسخة تفاعلية)"],"khalid_science_hard_markazi_attempts":["khalid-science-hard-markazi","🔥 اختبار التحدّي الصعب · علوم خالد — نمط المركزي الحقيقي"],"khalid_science_t2_attempts":["khalid-science","مذاكرة واختبار العلوم — الصف السادس (الفصل الثاني)"],"sara_lughati_u2_attempts":["lughati","مذاكرة واختبار لغتي — الصف الرابع (الفصل الثاني)"],"sara_math_t2_attempts":["math","مذاكرة واختبار الرياضيات — الصف الرابع (الفصل الثاني)"],"sara_lughati_final_review_attempts":["sara-lughati-final-revision","مراجعة الاختبار النهائي · لغتي — الصف الرابع (نسخة تفاعلية)"],"sara_science_challenge_attempts":["sara-science-challenge","نماذج التحدّي · العلوم — الصف الرابع (مستوى أعلى)"],"sara_science_exam_ordered_attempts":["sara-science-exam","الاختبار التفاعلي · مراجعة شاملة — العلوم الصف الرابع"],"sara_science_final_attempts":["sara-science-final","الاختبار النهائي · العلوم — الصف الرابع (نسخة تفاعلية)"],"sara_science_review_attempts":["sara-science-review","مراجعة شاملة · العلوم — الصف الرابع (نماذج المعلّمة)"],"sara5_digital_facts_attempts":["sara5-digital-facts","حفظ المهارات الرقمية — الفترة الثانية"],"sara5_digital_period2_attempts":["sara5-digital-period2","المهارات الرقمية — اختبارات الفترة الثانية (الصف الخامس)"],"sara5_english_period2_attempts":["sara5-english-period2","اللغة الإنجليزية — اختبارات الفترة الثانية (الصف الخامس)"],"sara5_english_rules_attempts":["sara5-english-rules","قواعد ومفردات الإنجليزي — الفترة الثانية"],"sara5_english_mid1_attempts":["sara5-english","الإنجليزي — الصف الخامس (نماذج اختبار الفترة الأولى)"],"sara5_islamic_facts_attempts":["sara5-islamic-facts","مفاهيم وأحكام الدراسات الإسلامية — الصف الخامس الابتدائي (الفترة الثانية)"],"sara5_islamic_period2_attempts":["sara5-islamic-period2","الدراسات الإسلامية — الصف الخامس الابتدائي (نماذج اختبار الفترة الثانية)"],"sara5_lughati_period2_attempts":["sara5-lughati-period2","لغتي — الصف الخامس الابتدائي (نماذج اختبار الفترة الثانية)"],"sara5_lughati_rules_attempts":["sara5-lughati-rules","قواعد لغتي — الصف الخامس الابتدائي (حفظ ومراجعة)"],"sara5_lughati_mid1_attempts":["sara5-lughati","لغتي — الصف الخامس (نماذج اختبار الفترة الأولى)"],"sara5_math_period2_attempts":["sara5-math-period2","الرياضيات — الصف الخامس الابتدائي (اختبارات الفترة الثانية)"],"sara5_math_rules_attempts":["sara5-math-rules","قوانين الرياضيات — الفترة الثانية"],"sara5_math_mid1_attempts":["sara5-math","الرياضيات — الصف الخامس (نماذج اختبار الفترة الأولى)"],"sara5_science_laws_attempts":["sara5-science-laws","مفاهيم وقوانين العلوم — الصف الخامس الابتدائي"],"sara5_science_period2_attempts":["sara5-science-period2","العلوم — الصف الخامس الابتدائي (نماذج اختبار الفترة الثانية)"],"sara5_science_mid1_attempts":["sara5-science","العلوم — الصف الخامس (نماذج اختبار الفترة الأولى)"],"sara5_social_facts_attempts":["sara5-social-facts","مفاهيم وأحداث الدراسات الاجتماعية — الصف الخامس الابتدائي (الفترة الثانية)"],"sara5_social_period2_attempts":["sara5-social-period2","الدراسات الاجتماعية — الصف الخامس الابتدائي (نماذج اختبار الفترة الثانية)"],"sara_science_u4_7_attempts":["science","مذاكرة واختبار العلوم — الصف الرابع (الفصل الثاني)"]};
function legacyList(p){
  var found={};
  Object.keys(LEGACY).forEach(function(key){
    var page=LEGACY[key][0],v=null,k=key+'_v2';
    v=S.get(k);if(!v||!v.attempts){k=key;v=S.get(k);}
    if(!v)return;var list=Array.isArray(v)?v:v.attempts;if(!list||!list.length||p.imported.indexOf(k)>=0)return;
    var who=(v.name||'').trim()||'بدون اسم';(found[who]=found[who]||[]).push({k:k,page:page,title:LEGACY[key][1],list:list});
  });
  return found;
}
function offerImport(u){
  var found=legacyList(profile(u.id,u.name));
  Object.keys(found).forEach(function(who){
    var items=found[who],n=items.reduce(function(s,x){return s+x.list.length;},0);
    var box=el('div',{'class':'ks-bar'},el('span',{},(CLOUD?'احفظ تقدّمك أونلاين':'احفظ تقدّمك')+': على هذا الجهاز '+n+' محاولة سابقة باسم «'+who+'». أضفها فقط إن كانت لك.'),
      el('button',{'class':'ks-btn',type:'button','data-import':who,onclick:function(){
        var p=profile(u.id,u.name);
        items.forEach(function(it){var s=p.subjects[it.page]||(p.subjects[it.page]={title:it.title,attempts:[]});
          it.list.forEach(function(a,i){var o=Object.assign({},a);o.aid='old-'+it.k+'-'+i+'-'+(a.ts||a.date||'');o.ts=a.ts||i+1;o.date=a.date||(a.ts?new Date(a.ts).toLocaleString('ar'):'');s.attempts.push(cleanAttempt(o));});
          p.imported.push(it.k);});
        S.set(pKey(u.id),merge(p,blank(u.name)));sync().then(function(){location.reload();});
      }},'أضفها إلى حسابي'));
    var first=document.querySelector('.ks-bar');first.parentNode.insertBefore(box,first.nextSibling);
  });
}

/* ---------- saving attempts and wrong answers ---------- */
var pending=[],lastPick='';
function plain(h){var d=new DOMParser().parseFromString(String(h==null?'':h).replace(/<svg[\s\S]*?<\/svg>/g,' [رسم] ').replace(/<span class="fn">([\s\S]*?)<\/span><span class="fd">([\s\S]*?)<\/span>/g,'($1 على $2)'),'text/html');return (d.body.textContent||'').replace(/\s+/g,' ').trim();}
function val(id){var e=document.getElementById(id);return e?e.value:'';}
function myAnswer(type){
  if(type==='fill'||type==='spell')return val('fillInp');
  if(type==='reorder')return Array.prototype.map.call(document.querySelectorAll('#ansLine .chip'),function(c){return c.textContent;}).join(' ');
  if(type==='essay')return val('essayInp');
  if(type==='match')return Array.prototype.map.call(document.querySelectorAll('#opts .matchrow'),function(r){var s=r.querySelector('select'),l=r.querySelector('.lft')||r.firstElementChild;return (l?l.textContent:'')+' ⟵ '+(s?s.value:'');}).join(' ، ');
  return lastPick;
}
function addAttempt(rec){
  var u=user(),p=profile(u.id,u.name),s=p.subjects[PAGE]||(p.subjects[PAGE]={title:document.title,attempts:[]});
  s.title=document.title;var o=cleanAttempt(rec);
  s.attempts=s.attempts.filter(function(a){return a.aid!==o.aid;});s.attempts.push(o);
  S.set(pKey(u.id),merge(p,blank(u.name)));schedule();
}
var cur=null; /* the try in progress */
function newAttempt(){return {aid:Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8),ts:Date.now(),date:new Date().toLocaleString('ar')};}
function reset(){cur=null;pending=[];lastPick='';}
function g(name){try{return (0,eval)(name);}catch(e){}}
/* Called after every answer, so a try that is left early is still on record. */
function draft(form,label,correct,answered,total){
  if(!total||!answered)return;
  if(!cur){cur=newAttempt();cur.t0=Date.now();}
  if(!label)try{if(typeof _formLabelAR==='function')label=_formLabelAR(form);}catch(e){}
  addAttempt({aid:cur.aid,ts:cur.ts,date:cur.date,form:form,label:label,total:total,correct:correct,answered:answered,partial:1,
    wrongPct:Math.round((answered-correct)/answered*100),sec:Math.round((Date.now()-cur.t0)/1000),wrong:pending.slice()});
}
function quizDraft(){var q=g('QUESTIONS');if(q&&g('answered'))draft(g('currentForm')||'r','',g('score'),g('i')+1,q.length);}
function stamp(a){
  var c=cur||newAttempt();a.aid=c.aid;a.ts=c.ts;a.date=a.date||c.date;a.wrong=pending.slice();pending=[];cur=null;
  try{if(typeof _formLabelAR==='function')a.label=_formLabelAR(a.form);}catch(e){}
  if(a.wrongPct==null&&a.total)a.wrongPct=Math.round((a.total-a.correct)/a.total*100);
  return a;
}
function wrap(name,before,after){var f=window[name];if(typeof f!=='function')return false;window[name]=function(){if(before)before.apply(this,arguments);var r=f.apply(this,arguments);if(after)after.apply(this,arguments);return r;};return true;}
function fillName(u){var e=document.getElementById('studentName');if(e){e.value=u.name;e.style.display='none';}}
function refreshQuiz(u){
  try{if(typeof renderForms==='function')renderForms();if(typeof renderFormStatus==='function')renderFormStatus();}catch(e){}
  var h=document.getElementById('hasHistory');if(h){var s=profile(u.id,u.name).subjects[PAGE];h.classList.toggle('hide',!(s&&s.attempts.some(function(a){return !a.partial;})));}
  fillName(u);
}
function hookQuiz(u){
  document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('#opts button');if(b)lastPick=b.textContent.trim();},true);
  window.loadProgress=function(){var s=profile(u.id,u.name).subjects[PAGE];return {name:u.name,attempts:s?JSON.parse(JSON.stringify(s.attempts.filter(function(a){return !a.partial;}))):[]};};
  window.saveProgress=function(pr){
    var s=profile(u.id,u.name).subjects[PAGE],known={};((s&&s.attempts)||[]).forEach(function(a){known[a.aid]=1;});
    var list=pr.attempts||[];list.forEach(function(a){if(!a.aid)addAttempt(stamp(a));});
  };
  window.clearHistory=function(){alert('تقدّمك محفوظ في حسابك، ولا يُمسح من هذه الصفحة.');};
  wrap('startQuiz',function(){reset();fillName(u);});
  /* "restart" on the two older pages does not go through startQuiz */
  wrap('confirmReset',null,function(){if(g('i')===0&&!g('answered'))reset();});
  /* main quiz pages */
  wrap('grade',function(ok,right,Q){if(ok===true||ok==='warn')return;pending.push({u:Q.u,q:plain(Q.q),mine:myAnswer(Q.type),right:plain(right),exp:plain(Q.wrong)});});
  wrap('gradeEssay',function(ok){if(ok||typeof answered==='undefined'||answered)return;var Q=QUESTIONS[i];pending.push({u:Q.u,q:plain(Q.q),mine:myAnswer('essay'),right:plain(Q.right),exp:''});});
  var older=typeof window.grade!=='function';
  if(!older){wrap('grade',null,quizDraft);wrap('gradeEssay',null,quizDraft);}
  /* two older "hard" pages */
  if(older)wrap('trackStats',null,function(Q){
    if(wrongItems[wrongItems.length-1]!==Q){quizDraft();return;}
    var right=Q.type==='mcq'?Q.opts[Q.a]:Q.type==='tf'?(Q.a?'صح':'خطأ'):Q.type==='match'?Q.pairs.map(function(x){return x[0]+' ⟵ '+x[1];}).join(' ، '):(Q.accept||[])[0];
    pending.push({u:Q.u,q:plain(Q.q),mine:myAnswer(Q.type),right:plain(right),exp:plain(Q.wrong)});quizDraft();});
  refreshQuiz(u);
}
function hookMultiply(u){
  function read(){return profile(u.id,u.name).extra.multiply||{progress:{},totalStars:0};}
  window.load=function(){var d=read();S0().progress=JSON.parse(JSON.stringify(d.progress));S0().totalStars=d.totalStars;};
  window.save=function(){var p=profile(u.id,u.name);p.extra.multiply={progress:S0().progress,totalStars:S0().totalStars};S.set(pKey(u.id),p);schedule();};
  function S0(){return (0,eval)('S');}
  wrap('pick',function(chosen,right){if(chosen===right)return;var q=document.querySelector('#quizScreen .qtext, #quizScreen .question, #qText, #qtext');var cur=S0().qs[S0().qi];
    pending.push({u:'جداول الضرب',q:cur&&cur.a!=null&&cur.b!=null?cur.a+' × '+cur.b:(q?q.textContent.trim():''),mine:String(chosen),right:String(right),exp:''});});
  wrap('startPractice',reset);wrap('retryTable',reset);
  function tableName(t){return t==='mix'?'تحدٍّ مختلط':'جدول '+t;}
  wrap('pick',null,function(){var s=S0();draft(String(s.table),tableName(s.table),s.score,s.qi+1,s.qs.length);});
  wrap('finishRound',null,function(){var s=S0();addAttempt(stamp({form:String(s.table),label:tableName(s.table),correct:s.score,total:s.qs.length}));});
  window.load();try{if(typeof renderHome==='function')renderHome();}catch(e){}
}
function hookRevision(){
  var started=Date.now();
  wrap('feedback',function(card,ok,msg){if(ok)return;var q=card.querySelector('.fillline')||card.querySelector('.qtext');
    var w=card.querySelector('.opt.wrong'),bk=card.querySelector('#bk'),sl=card.querySelector('#slot'),sp=card.querySelector('input.spell');
    var cur=(0,eval)('Q[i]');
    pending.push({u:cur.sec,q:(cur.q||'')+(cur.type==='fill'&&q?q.textContent:''),mine:w?w.textContent:sp?sp.value:bk?bk.textContent:sl?Array.prototype.map.call(sl.children,function(c){return c.textContent;}).join(' '):'',right:msg,exp:''});});
  wrap('restart',function(){reset();started=Date.now();});
  wrap('feedback',null,function(){draft('r','مراجعة نهائية',g('score'),g('i')+1,g('Q.length'));});
  wrap('end',null,function(){addAttempt(stamp({form:'r',label:'مراجعة نهائية',correct:(0,eval)('score'),total:(0,eval)('Q.length'),sec:Math.round((Date.now()-started)/1000)}));});
}

/* ---------- "my record" page ---------- */
function wrongList(list){
  var ol=el('ol',{});
  list.forEach(function(w){w=cleanAttempt({wrong:[w]}).wrong[0];ol.appendChild(el('li',{},el('div',{dir:'auto'},w.q),el('div',{'class':'m'},'إجابتي: ',el('bdi',{},w.mine||'—')),el('div',{'class':'r'},'الإجابة الصحيحة: ',el('bdi',{},w.right)),w.exp?el('div',{'class':'x'},'💡 ',el('bdi',{},w.exp)):null));});
  return ol;
}
/* Older details live in their own record online; fetch them the first time the try is opened. */
function loadArchived(d,note,doc){
  var busy=false;
  d.addEventListener('toggle',function(){
    if(!d.open||busy||!note.parentNode)return;busy=true;note.textContent='جارٍ تحميل الأخطاء…';
    read(VIEW+doc).then(function(x){if(!x)throw new Error('missing');d.replaceChild(wrongList(x.wrong||[]),note);})
      .catch(function(){busy=false;note.textContent='تعذّر تحميل الأخطاء الآن. أغلق ثم افتح للمحاولة مرة أخرى.';});
  });
}
var tab='';
function mark(a){var pct=a.total?Math.round(a.correct/a.total*100):0;return a.partial?'⏸':pct>=80?'🟢':pct>=60?'🟡':'🔴';}
/* Where the mistakes are: one card per unit, the weakest first. */
function patterns(p){
  var by={},again=0;
  Object.keys(p.subjects).forEach(function(k){var s=p.subjects[k];(s.attempts||[]).forEach(function(a){(a.wrong||[]).forEach(function(w){
    if(!w||!w.q)return;w=cleanAttempt({wrong:[w]}).wrong[0];
    var course=String(s.title||k).split(' — ')[0],key=course+'|'+(w.u||''),x=by[key]||(by[key]={course:course,unit:w.u||'أسئلة متنوّعة',n:0,qs:{}});
    x.n++;var qk=k+'|'+w.q,q=x.qs[qk]||(x.qs[qk]={w:w,c:0,ts:0});q.c++;if(a.ts>=q.ts){q.ts=a.ts;q.w=w;}});});});
  var units=Object.keys(by).map(function(i){var x=by[i];x.list=Object.keys(x.qs).map(function(q){return x.qs[q];}).sort(function(m,n){return n.c-m.c||n.ts-m.ts;});
    x.list.forEach(function(q){if(q.c>1)again++;});return x;}).sort(function(m,n){return n.n-m.n;});
  var box=el('div',{});
  if(!units.length){box.appendChild(el('section',{},'لا توجد أخطاء مسجّلة بعد 🌟 أكمل بعض النماذج وسترى هنا أين تحتاج أن تراجع.'));return box;}
  box.appendChild(el('section',{'class':'ks-hint'},'هذه الوحدات التي فيها أكثر أخطائك. ابدأ بالمراجعة من الأعلى. اضغط على أي وحدة لترى الأسئلة التي أخطأت فيها.'+(again?' 🔁 عندك '+again+' سؤالاً أخطأت فيه أكثر من مرة.':'')));
  var max=units[0].n;
  units.forEach(function(x,i){
    var col=i<3?'#d64535':i<6?'#e0a100':'#a8b2c0',d=el('details',{'class':'ks-unit'},el('summary',{},
      el('span',{'class':'ks-ut'},el('b',{dir:'auto'},x.unit),el('small',{dir:'auto'},x.course),el('span',{'class':'ks-cnt'},x.n+' خطأ')),
      el('span',{'class':'ks-bar2'},el('i',{style:'width:'+Math.max(6,x.n/max*100)+'%;background:'+col})),
      i<3?el('span',{'class':'ks-focus'},'⭐ ركّز عليها'):null));
    var ol=el('ol',{});
    x.list.forEach(function(q){var w=q.w;ol.appendChild(el('li',{},q.c>1?el('span',{'class':'ks-again'},'🔁 أخطأت فيه '+q.c+' مرات'):null,el('div',{dir:'auto'},w.q),el('div',{'class':'m'},'إجابتي: ',el('bdi',{},w.mine||'—')),el('div',{'class':'r'},'الإجابة الصحيحة: ',el('bdi',{},w.right)),w.exp?el('div',{'class':'x'},'💡 ',el('bdi',{},w.exp)):null));});
    d.appendChild(ol);box.appendChild(d);
  });
  var old=false;Object.keys(p.subjects).forEach(function(k){p.subjects[k].attempts.forEach(function(a){if(a.arch)old=true;});});
  if(old)box.appendChild(el('section',{'class':'ks-hint'},'بعض الأخطاء القديمة جداً لا تظهر هنا، لكنها تظهر عند فتح النموذج في تبويب «نماذجي».'));
  return box;
}
/* Every set finished or started, with the questions that were missed. */
function setsView(p){
  var box=el('div',{}),keys=Object.keys(p.subjects).filter(function(k){return p.subjects[k].attempts.length;});
  keys.sort(function(a,b){function last(k){var l=p.subjects[k].attempts;return l[l.length-1].ts;}return last(b)-last(a);});
  if(!keys.length)box.appendChild(el('section',{},'لا توجد محاولات محفوظة بعد.'));
  keys.forEach(function(k){
    var s=p.subjects[k],sec=el('section',{},el('h3',{},s.title||k),el('a',{href:k+'.html'},'فتح الاختبار'));
    s.attempts.slice().reverse().forEach(function(a){
      var pct=a.total?Math.round(a.correct/a.total*100):0;
      var result=a.partial?'⏸ غير مكتملة: أجاب عن '+a.answered+' من '+a.total+'، الصحيح '+a.correct:a.correct+'/'+a.total+' ('+pct+'%)';
      var d=el('details',{},el('summary',{},mark(a)+' '+(a.label||('نموذج '+a.form))+' — '+result+' — '+a.date));
      if(a.wrong&&a.wrong.length)d.appendChild(wrongList(a.wrong));
      else if(a.arch){var note=el('p',{},'افتح لعرض الأخطاء…');d.appendChild(note);loadArchived(d,note,a.arch);}
      else d.appendChild(el('p',{},(a.partial?a.answered===a.correct:a.total===a.correct)?(a.partial?'لا أخطاء في ما أُجيب 🌟':'لا أخطاء 🌟'):'تفاصيل الأخطاء غير متوفرة لهذه المحاولة القديمة.'));
      sec.appendChild(d);
    });
    box.appendChild(sec);
  });
  return box;
}
function records(u){
  var root=document.getElementById('ks-records');if(!root)return;root.textContent='';root.className='ks-rec';
  var p=profile(u.id,u.name);
  if(!tab)tab='where';
  function show(t){tab=t;records(u);}
  root.appendChild(el('div',{'class':'ks-tabs'},
    el('button',{type:'button',id:'ks-tab-where','class':'ks-tab'+(tab==='where'?' on':''),onclick:function(){show('where');}},'📍 أين أخطئ؟'),
    el('button',{type:'button',id:'ks-tab-sets','class':'ks-tab'+(tab==='sets'?' on':''),onclick:function(){show('sets');}},'📒 نماذجي')));
  root.appendChild(tab==='where'?patterns(p):setsView(p));
}

/* ---------- start ---------- */
var CSS2='.ks-tabs{display:flex;gap:8px;margin:0 0 12px}.ks-tab{flex:1;font:inherit;font-weight:700;font-size:1.05rem;border:0;border-radius:14px;padding:12px;background:#dfe7f0;color:#233042;cursor:pointer}.ks-tab.on{background:#284b6d;color:#fff}'+
'.ks-hint{font-size:.95rem;color:#3a4a5e}.ks-unit{background:#fff;border-radius:18px;margin:10px 0;box-shadow:0 2px 10px rgba(40,75,109,.1);border-top:0!important;padding:0!important}.ks-unit summary{list-style:none;display:block;padding:14px 16px;cursor:pointer}.ks-unit summary::-webkit-details-marker{display:none}'+
'.ks-ut{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.ks-ut b{flex:1 1 55%;font-size:1.08rem}.ks-ut small{flex:1 1 100%;order:3;color:#6b7a90;line-height:1.3}.ks-cnt{font-weight:700;color:#97261a;white-space:nowrap}'+
'.ks-bar2{display:block;height:12px;background:#e8edf3;border-radius:99px;overflow:hidden;margin-top:6px}.ks-bar2 i{display:block;height:100%;border-radius:99px}.ks-focus{display:inline-block;margin-top:6px;background:#fff1c7;color:#6b4e00;border-radius:99px;padding:0 12px;font-size:.88rem;font-weight:700}'+
'.ks-unit ol{margin:0;padding:0 36px 12px 16px}.ks-unit li{margin:14px 0}.ks-again{display:inline-block;background:#fde0dc;color:#97261a;border-radius:8px;padding:0 10px;font-size:.88rem;margin-bottom:3px}';
document.head.appendChild(el('style',{},CSS+CSS2));
var u=user();
if(!u){gate();return;}
bar(u);
var kind=PAGE==='sara-math-multiply'?'multiply':PAGE==='sara-english-final-revision'?'revision':typeof window.startQuiz==='function'?'quiz':'other';
if(kind==='quiz')hookQuiz(u);else if(kind==='multiply')hookMultiply(u);else if(kind==='revision')hookRevision();
records(u);
if(PAGE==='index'||PAGE==='records'||PAGE==='khalid-sara-study')offerImport(u);
var msg=S.get('ks:msg');if(msg)firstSync(msg);
function refreshView(){
  if(kind==='quiz'){var intro=document.getElementById('intro');if(intro&&!intro.classList.contains('hide'))refreshQuiz(u);}
  if(kind==='multiply'){var q=document.getElementById('homeScreen');if(q&&q.classList.contains('active')){window.load();try{renderHome();}catch(e){}}}
  records(u);
}
sync().then(refreshView);
/* Work done on another device: look for it whenever this page comes back to the front, and every minute while it is open.
   Nothing is redrawn unless something new arrived, and never in the middle of a try. */
function mark2(){var p=profile(u.id,u.name),n=0,t=0;Object.keys(p.subjects||{}).forEach(function(k){p.subjects[k].attempts.forEach(function(a){n++;t+=(a.ts%100000)+num(a.answered)+num(a.correct)+(a.partial?1:0)+(a.wrong?a.wrong.length:0);});});return n+':'+t;}
var lastLook=Date.now(); /* the load itself already looked */
function freshen(){
  if(document.visibilityState!=='visible'||cur||Date.now()-lastLook<5000)return;
  lastLook=Date.now();var before=mark2();
  sync().then(function(ok){if(ok&&!cur&&mark2()!==before)refreshView();});
}
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')freshen();});
window.addEventListener('focus',freshen);window.addEventListener('pageshow',function(e){if(e.persisted)freshen();});
setInterval(freshen,60000);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden'&&timer){clearTimeout(timer);timer=null;sync();}});
window.addEventListener('online',function(){if(user()){fails=0;sync();}});
})();
