/* cloud.js — name + PIN online progress for the study site.
   Practical, not secure. Add to a page with: <script src="cloud.js"></script> just before </body>. */
(function(){
'use strict';
var PREFIX='kskids';
/* Put the study site's own Firebase Project ID here. Empty = save on this device only. */
var PROJECT='khalid-sara-study';
var BASE=PROJECT?'https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents/':'';
var CLOUD=BASE?BASE+'ks_progress/':'';
var LIMIT=900000; /* bytes: Arabic letters take 2 bytes each */
var PAGE=(location.pathname.split('/').pop()||'index').replace(/\.html$/,'')||'index';

var mem={};
var S={
  get:function(k){try{var v=localStorage.getItem(k);if(v!=null)return JSON.parse(v);}catch(e){}return k in mem?JSON.parse(mem[k]):null;},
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
  return o;
}
function merge(loc,cl){
  var m=blank(loc.name||cl.name);
  m.created=Math.min(loc.created||Date.now(),cl.created||Date.now());
  var keys=Object.keys(Object.assign({},cl.subjects,loc.subjects));
  keys.forEach(function(k){
    var by={},title='';
    [cl,loc].forEach(function(p){var s=(p.subjects||{})[k];if(!s)return;title=txt(s.title)||title;
      s.attempts.forEach(function(a){var o=cleanAttempt(a),old=by[o.aid];if(!old||(!old.wrong&&o.wrong))by[o.aid]=o;});});
    var list=Object.keys(by).map(function(i){return by[i];}).sort(function(a,b){return a.ts-b.ts;});
    list.forEach(function(a,n){a.no=n+1;});
    m.subjects[k]={title:title,attempts:list};
  });
  var a=(cl.extra||{}).multiply,b=(loc.extra||{}).multiply;
  if(a||b){var r={progress:{},totalStars:0};[a,b].forEach(function(x){if(!x)return;r.totalStars=Math.max(r.totalStars,num(x.totalStars));
    Object.keys(x.progress||{}).forEach(function(t){var o=r.progress[t]||{best:0,attempts:0,stars:0},n=x.progress[t];
      r.progress[t]={best:Math.max(o.best,num(n.best)),attempts:Math.max(o.attempts,num(n.attempts)),stars:Math.max(o.stars,num(n.stars))};});});
    m.extra.multiply=r;}
  m.imported=Array.from(new Set([].concat(cl.imported||[],loc.imported||[])));
  return m;
}
/* Too big for one record: drop the oldest wrong-answer details first, keep every score. */
function payload(p){
  var snap=JSON.parse(JSON.stringify(p)),enc=new TextEncoder(),d=JSON.stringify(snap),size=enc.encode(d).length;
  if(size>LIMIT){
    var all=[];Object.keys(snap.subjects).forEach(function(k){snap.subjects[k].attempts.forEach(function(a){if(a.wrong&&a.wrong.length)all.push(a);});});
    all.sort(function(a,b){return a.ts-b.ts;});
    for(var i=0;i<all.length&&size>LIMIT;i++){var before=enc.encode(JSON.stringify(all[i])).length;delete all[i].wrong;all[i].trimmed=1;size-=before-enc.encode(JSON.stringify(all[i])).length;}
    d=JSON.stringify(snap);
  }
  return d;
}

/* ---------- cloud ---------- */
function pull(id){
  if(!CLOUD)return Promise.reject(new Error('off'));
  return fetch(CLOUD+id,{cache:'no-store'}).then(function(r){
    if(r.status===404)return null;
    if(!r.ok)throw new Error('pull '+r.status);
    return r.json().then(function(j){var s=j.fields&&j.fields.d&&j.fields.d.stringValue;return s?JSON.parse(s):null;});
  });
}
function push(id,p){
  return fetch(CLOUD+id,{method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({fields:{d:{stringValue:payload(p)},t:{integerValue:String(Date.now())}}})}).then(function(r){if(!r.ok)throw new Error('push '+r.status);});
}
var chain=Promise.resolve(),timer=null,state='';
/* Every upload is pull → merge → push, so a failed or empty read can never overwrite the online copy. */
function sync(){
  var u=user();if(!u)return Promise.resolve(false);
  if(!CLOUD){setTimeout(function(){setState('local');});return Promise.resolve(false);}
  var job=chain.then(function(){
    return pull(u.id).then(function(cl){
      if(cl){S.set(pKey(u.id),merge(profile(u.id,u.name),cl));}
      return push(u.id,profile(u.id,u.name));
    }).then(function(){setState('ok');return true;},function(){setState('err');return false;});
  });
  chain=job;return job;
}
function schedule(){clearTimeout(timer);timer=setTimeout(sync,1500);}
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
  s.title=document.title;s.attempts.push(cleanAttempt(rec));S.set(pKey(u.id),merge(p,blank(u.name)));schedule();
}
function stamp(a){
  a.aid=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);a.ts=a.ts||Date.now();a.date=a.date||new Date().toLocaleString('ar');a.wrong=pending.slice();pending=[];
  try{if(typeof _formLabelAR==='function')a.label=_formLabelAR(a.form);}catch(e){}
  if(a.wrongPct==null&&a.total)a.wrongPct=Math.round((a.total-a.correct)/a.total*100);
  return a;
}
function wrap(name,before,after){var f=window[name];if(typeof f!=='function')return false;window[name]=function(){if(before)before.apply(this,arguments);var r=f.apply(this,arguments);if(after)after.apply(this,arguments);return r;};return true;}
function fillName(u){var e=document.getElementById('studentName');if(e){e.value=u.name;e.style.display='none';}}
function refreshQuiz(u){
  try{if(typeof renderForms==='function')renderForms();if(typeof renderFormStatus==='function')renderFormStatus();}catch(e){}
  var h=document.getElementById('hasHistory');if(h){var s=profile(u.id,u.name).subjects[PAGE];h.classList.toggle('hide',!(s&&s.attempts.length));}
  fillName(u);
}
function hookQuiz(u){
  document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('#opts button');if(b)lastPick=b.textContent.trim();},true);
  window.loadProgress=function(){var s=profile(u.id,u.name).subjects[PAGE];return {name:u.name,attempts:s?JSON.parse(JSON.stringify(s.attempts)):[]};};
  window.saveProgress=function(pr){
    var s=profile(u.id,u.name).subjects[PAGE],known={};((s&&s.attempts)||[]).forEach(function(a){known[a.aid]=1;});
    var list=pr.attempts||[];list.forEach(function(a){if(!a.aid)addAttempt(stamp(a));});
  };
  window.clearHistory=function(){alert('تقدّمك محفوظ في حسابك، ولا يُمسح من هذه الصفحة.');};
  wrap('startQuiz',function(){pending=[];lastPick='';fillName(u);});
  /* main quiz pages */
  wrap('grade',function(ok,right,Q){if(ok===true||ok==='warn')return;pending.push({u:Q.u,q:plain(Q.q),mine:myAnswer(Q.type),right:plain(right),exp:plain(Q.wrong)});});
  wrap('gradeEssay',function(ok){if(ok||typeof answered==='undefined'||answered)return;var Q=QUESTIONS[i];pending.push({u:Q.u,q:plain(Q.q),mine:myAnswer('essay'),right:plain(Q.right),exp:''});});
  /* two older "hard" pages */
  if(typeof window.grade!=='function')wrap('trackStats',null,function(Q){
    if(wrongItems[wrongItems.length-1]!==Q)return;
    var right=Q.type==='mcq'?Q.opts[Q.a]:Q.type==='tf'?(Q.a?'صح':'خطأ'):Q.type==='match'?Q.pairs.map(function(x){return x[0]+' ⟵ '+x[1];}).join(' ، '):(Q.accept||[])[0];
    pending.push({u:Q.u,q:plain(Q.q),mine:myAnswer(Q.type),right:plain(right),exp:plain(Q.wrong)});});
  refreshQuiz(u);
}
function hookMultiply(u){
  function read(){return profile(u.id,u.name).extra.multiply||{progress:{},totalStars:0};}
  window.load=function(){var d=read();S0().progress=JSON.parse(JSON.stringify(d.progress));S0().totalStars=d.totalStars;};
  window.save=function(){var p=profile(u.id,u.name);p.extra.multiply={progress:S0().progress,totalStars:S0().totalStars};S.set(pKey(u.id),p);schedule();};
  function S0(){return (0,eval)('S');}
  wrap('pick',function(chosen,right){if(chosen===right)return;var q=document.querySelector('#quizScreen .qtext, #quizScreen .question, #qText, #qtext');var cur=S0().qs[S0().qi];
    pending.push({u:'جداول الضرب',q:cur&&cur.a!=null&&cur.b!=null?cur.a+' × '+cur.b:(q?q.textContent.trim():''),mine:String(chosen),right:String(right),exp:''});});
  wrap('startPractice',function(){pending=[];});wrap('retryTable',function(){pending=[];});
  wrap('finishRound',null,function(){var s=S0();addAttempt(stamp({form:String(s.table),label:s.table==='mix'?'تحدٍّ مختلط':'جدول '+s.table,correct:s.score,total:s.qs.length}));});
  window.load();try{if(typeof renderHome==='function')renderHome();}catch(e){}
}
function hookRevision(){
  var started=Date.now();
  wrap('feedback',function(card,ok,msg){if(ok)return;var q=card.querySelector('.fillline')||card.querySelector('.qtext');
    var w=card.querySelector('.opt.wrong'),bk=card.querySelector('#bk'),sl=card.querySelector('#slot'),sp=card.querySelector('input.spell');
    var cur=(0,eval)('Q[i]');
    pending.push({u:cur.sec,q:(cur.q||'')+(cur.type==='fill'&&q?q.textContent:''),mine:w?w.textContent:sp?sp.value:bk?bk.textContent:sl?Array.prototype.map.call(sl.children,function(c){return c.textContent;}).join(' '):'',right:msg,exp:''});});
  wrap('restart',function(){pending=[];started=Date.now();});
  wrap('end',null,function(){addAttempt(stamp({form:'r',label:'مراجعة نهائية',correct:(0,eval)('score'),total:(0,eval)('Q.length'),sec:Math.round((Date.now()-started)/1000)}));});
}

/* ---------- "my record" page ---------- */
function records(u){
  var root=document.getElementById('ks-records');if(!root)return;root.textContent='';root.className='ks-rec';
  var p=profile(u.id,u.name),keys=Object.keys(p.subjects).filter(function(k){return p.subjects[k].attempts.length;});
  keys.sort(function(a,b){function last(k){var l=p.subjects[k].attempts;return l[l.length-1].ts;}return last(b)-last(a);});
  if(!keys.length)root.appendChild(el('section',{},'لا توجد محاولات محفوظة بعد.'));
  keys.forEach(function(k){
    var s=p.subjects[k],sec=el('section',{},el('h3',{},s.title||k),el('a',{href:k+'.html'},'فتح الاختبار'));
    s.attempts.slice().reverse().forEach(function(a){
      var pct=a.total?Math.round(a.correct/a.total*100):0;
      var d=el('details',{},el('summary',{},(a.label||('نموذج '+a.form))+' — '+a.correct+'/'+a.total+' ('+pct+'%) — '+a.date));
      if(a.wrong&&a.wrong.length){var ol=el('ol',{});a.wrong.forEach(function(w){ol.appendChild(el('li',{},el('div',{dir:'auto'},w.q),el('div',{'class':'m'},'إجابتي: ',el('bdi',{},w.mine||'—')),el('div',{'class':'r'},'الإجابة الصحيحة: ',el('bdi',{},w.right)),w.exp?el('div',{'class':'x'},'💡 ',el('bdi',{},w.exp)):null));});d.appendChild(ol);}
      else d.appendChild(el('p',{},a.total===a.correct?'لا أخطاء 🌟':a.trimmed?'حُذفت تفاصيل هذه المحاولة القديمة لتوفير المساحة، والدرجة محفوظة.':'تفاصيل الأخطاء غير متوفرة لهذه المحاولة القديمة.'));
      sec.appendChild(d);
    });
    root.appendChild(sec);
  });
}

/* ---------- start ---------- */
document.head.appendChild(el('style',{},CSS));
var u=user();
if(!u){gate();return;}
bar(u);
var kind=PAGE==='sara-math-multiply'?'multiply':PAGE==='sara-english-final-revision'?'revision':typeof window.startQuiz==='function'?'quiz':'other';
if(kind==='quiz')hookQuiz(u);else if(kind==='multiply')hookMultiply(u);else if(kind==='revision')hookRevision();
records(u);
if(PAGE==='index'||PAGE==='records'||PAGE==='khalid-sara-study')offerImport(u);
var msg=S.get('ks:msg');if(msg)firstSync(msg);
sync().then(function(){
  if(kind==='quiz'){var intro=document.getElementById('intro');if(intro&&!intro.classList.contains('hide'))refreshQuiz(u);}
  if(kind==='multiply'){var q=document.getElementById('homeScreen');if(q&&q.classList.contains('active')){window.load();try{renderHome();}catch(e){}}}
  records(u);
});
window.addEventListener('online',sync);
})();
