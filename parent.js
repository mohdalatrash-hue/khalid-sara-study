/* parent.js — read-only dashboard. The password is checked by Firebase, not by this page.
   Everything shown here was written from a child's browser, so it is only ever inserted as text. */
(function(){
'use strict';
var PROJECT='khalid-sara-study';
/* Web API key from Firebase project settings. It identifies the project; it is not a secret. */
var APIKEY='AIzaSyBz1DDwDcXReY7q2PoP8pfW9IzH_6uZPPI';
var EMAIL='mama@khalid-sara-study.example';
/* Firebase needs 6+ characters, so this fixed text is added to what is typed. It is public and adds no strength. */
var PAD='ks-parent-';
var BASE='https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents/';
var root=document.getElementById('app'),kids=[],token='',filter={kid:'',course:'',when:'all'};

function el(tag,attrs){var e=document.createElement(tag);Object.keys(attrs||{}).forEach(function(k){if(k.slice(0,2)==='on')e[k]=attrs[k];else e.setAttribute(k,attrs[k]);});
  for(var i=2;i<arguments.length;i++){var c=arguments[i];if(c==null)continue;e.appendChild(c.nodeType?c:document.createTextNode(String(c)));}return e;}
function num(x){x=Number(x);return isFinite(x)?x:0;}
function digits(p){return String(p).trim().replace(/[٠-٩]/g,function(d){return d.charCodeAt(0)-1632;}).replace(/[۰-۹]/g,function(d){return d.charCodeAt(0)-1776;});}
function slug(n){return String(n).trim().toLowerCase().replace(/\s+/g,' ');}
function session(k,v){try{if(v===undefined)return sessionStorage.getItem(k);if(v===null)sessionStorage.removeItem(k);else sessionStorage.setItem(k,v);}catch(e){}return null;}

/* ---------- sign-in ---------- */
function signIn(pass){
  if(!APIKEY)return Promise.reject(new Error('setup'));
  return fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+APIKEY,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email:EMAIL,password:PAD+digits(pass),returnSecureToken:true})}).then(function(r){
    return r.json().then(function(j){
      if(r.ok&&j.idToken)return j.idToken;
      var m=(j.error&&j.error.message)||'';throw new Error(/TOO_MANY/.test(m)?'wait':/INVALID|NOT_FOUND|DISABLED/.test(m)?'wrong':'net');});
  });
}
var WHY={setup:'دخول ولي الأمر لم يُفعَّل بعد.',wrong:'الاسم أو الرقم السري غير صحيح.',wait:'محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.',net:'تعذّر الاتصال. تحقق من الإنترنت ثم حاول مرة أخرى.',denied:'هذا الحساب لا يملك صلاحية العرض.'};
function showLogin(msg){
  var name=el('input',{id:'p-name',type:'text',placeholder:'اسم المستخدم',autocapitalize:'none',autocomplete:'username','aria-label':'اسم المستخدم'});
  var pass=el('input',{id:'p-pass',type:'password',inputmode:'numeric',placeholder:'الرقم السري',autocomplete:'current-password','aria-label':'الرقم السري'});
  var note=el('p',{id:'p-note',role:'alert'},msg||'');
  var btn=el('button',{id:'p-go','class':'btn',type:'submit'},'دخول');
  var form=el('form',{'class':'login',onsubmit:function(e){e.preventDefault();
    if(slug(name.value)!=='mama'){note.textContent=WHY.wrong;return;}
    btn.disabled=true;note.textContent='جارٍ الدخول…';enter(pass.value);}},
    el('h1',{},'👩‍👧‍👦 دخول ولي الأمر'),name,pass,btn,note,el('a',{href:'index.html'},'العودة إلى الموقع'));
  root.textContent='';root.appendChild(form);
}
function enter(pass){
  signIn(pass).then(function(t){token=t;session('ks:parent',t);return load();}).catch(function(e){showLogin(WHY[e.message]||WHY.net);});
}
function logout(){token='';kids=[];session('ks:parent',null);showLogin('');}

/* ---------- data ---------- */
function list(page,all){
  return fetch(BASE+'ks_view?pageSize=300'+(page?'&pageToken='+encodeURIComponent(page):''),{cache:'no-store',headers:{Authorization:'Bearer '+token}}).then(function(r){
    if(r.status===401){throw new Error('expired');}if(r.status===403)throw new Error('denied');if(!r.ok)throw new Error('net');
    return r.json().then(function(j){all=all.concat(j.documents||[]);return j.nextPageToken?list(j.nextPageToken,all):all;});
  });
}
/* One card per name; the same try seen twice is counted once. */
function build(docs){
  var by={};
  docs.forEach(function(doc){
    var d;try{d=JSON.parse(doc.fields.d.stringValue);}catch(e){return;}
    if(!d||!d.subjects||!d.name)return; /* records of older wrong answers have no name */
    var k=by[slug(d.name)]||(by[slug(d.name)]={key:slug(d.name),name:String(d.name),tries:{}});
    Object.keys(d.subjects).forEach(function(page){var s=d.subjects[page];(s&&Array.isArray(s.attempts)?s.attempts:[]).forEach(function(a){
      var id=page+'|'+a.aid,old=k.tries[id];
      if(old&&!(old.partial&&(!a.partial||num(a.answered)>old.answered)))return;
      var form=String(a.form==null?'':a.form),total=num(a.total),correct=num(a.correct);
      k.tries[id]={page:page,course:String(s.title||page).split(' — ')[0],set:String(a.label||(form==='r'?'كل الأسئلة':'نموذج '+form)),ts:num(a.ts),date:String(a.date||''),
        total:total,correct:correct,answered:num(a.answered),partial:!!a.partial,sec:num(a.sec),pct:total?Math.round(correct/total*100):0,
        wrong:Array.isArray(a.wrong)?a.wrong:null,arch:a.arch?String(a.arch).replace(/[^A-Za-z0-9_-]/g,''):''};
    });});
  });
  return Object.keys(by).map(function(x){var k=by[x];k.list=Object.keys(k.tries).map(function(i){var t=k.tries[i];t.kid=k;return t;}).sort(function(a,b){return b.ts-a.ts;});return k;})
    .sort(function(a,b){return a.name.localeCompare(b.name,'ar');});
}
function load(){
  root.textContent='';root.appendChild(el('p',{'class':'wait'},'جارٍ تحميل التقدّم…'));
  return list('',[]).then(function(docs){kids=build(docs);render();}).catch(function(e){
    if(e.message==='expired'){session('ks:parent',null);showLogin('انتهت الجلسة. ادخل مرة أخرى.');return;}
    if(e.message==='denied'){session('ks:parent',null);}
    showLogin(WHY[e.message]||WHY.net);
  });
}

/* ---------- display ---------- */
function startOfDay(){var d=new Date();d.setHours(0,0,0,0);return d.getTime();}
function weekAgo(){return startOfDay()-6*864e5;} /* the last 7 days, today included */
function when(t){
  if(t.ts<1e11)return t.date||'تاريخ غير معروف'; /* old imported tries without a real time */
  var d=new Date(t.ts),time=d.toLocaleTimeString('ar',{hour:'numeric',minute:'2-digit'});
  if(t.ts>=startOfDay())return 'اليوم '+time;
  if(t.ts>=startOfDay()-864e5)return 'أمس '+time;
  return d.toLocaleDateString('ar-u-ca-gregory',{weekday:'long',day:'numeric',month:'long'})+' '+time;
}
function level(p){return p>=80?'good':p>=60?'mid':'low';}
function mins(s){if(!s)return '';var m=Math.floor(s/60);return m?m+' دقيقة':s+' ثانية';}
function badge(t){return t.partial?el('span',{'class':'badge part'},'⏸ غير مكتملة'):el('span',{'class':'badge '+level(t.pct)},t.pct+'%');}
function score(t){return t.partial?'صحيح '+t.correct+' من '+t.answered+' أُجيب (من '+t.total+')':t.correct+' من '+t.total;}
function stat(v,label){return el('div',{'class':'stat'},el('b',{},v),el('small',{},label));}
function card(k){
  var done=k.list.filter(function(t){return !t.partial&&t.total;}),week=done.filter(function(t){return t.ts>=weekAgo();}).length;
  var avg=done.length?Math.round(done.reduce(function(s,t){return s+t.pct;},0)/done.length):null;
  return el('button',{'class':'kid'+(filter.kid===k.key?' on':''),type:'button','data-kid':k.key,'aria-pressed':String(filter.kid===k.key),onclick:function(){filter.kid=filter.kid===k.key?'':k.key;filter.course='';render();}},
    el('h2',{},k.name),el('p',{},'آخر مذاكرة: '+(k.list.length?when(k.list[0]):'لا توجد بعد')),
    el('div',{'class':'stats'},stat(week,'مكتملة في ٧ أيام'),el('div',{'class':'stat '+(avg==null?'':level(avg))},el('b',{},avg==null?'—':avg+'%'),el('small',{},'متوسط الدرجات')),stat(k.list.filter(function(t){return t.partial;}).length,'غير مكتملة')));
}
function mistakes(list){
  if(!list.length)return el('p',{},'لا أخطاء 🌟');
  var ol=el('ol',{});
  list.forEach(function(w){w=w||{};ol.appendChild(el('li',{},el('div',{dir:'auto'},w.q||''),el('div',{'class':'m'},'إجابة الطالب: ',el('bdi',{},w.mine||'—')),el('div',{'class':'r'},'الإجابة الصحيحة: ',el('bdi',{},w.right||'')),w.exp?el('div',{'class':'x'},'💡 ',el('bdi',{},w.exp)):null));});
  return ol;
}
function row(t){
  var body=el('div',{'class':'body'}),filled=false;
  var d=el('details',{'class':'try'},el('summary',{},
    el('span',{'class':'top'},el('b',{},t.kid.name),el('span',{'class':'date'},when(t))),
    el('span',{'class':'course',dir:'auto'},t.course),
    el('span',{'class':'bottom'},el('span',{'class':'set'},t.set),el('span',{},score(t)),badge(t))),body);
  d.addEventListener('toggle',function(){
    if(!d.open||filled)return;filled=true;
    if(t.sec)body.appendChild(el('p',{},'الزمن: '+mins(t.sec)));
    var same=t.kid.list.filter(function(x){return x.page===t.page&&x.set===t.set;}).reverse();
    if(same.length>1){var h=el('p',{'class':'history'},'كل محاولات هذا النموذج (الأقدم أولاً): ');same.forEach(function(x){h.appendChild(el('span',{'class':'badge '+(x.partial?'part':level(x.pct))+(x===t?' now':'')},x.partial?'⏸':x.pct+'%'));});body.appendChild(h);}
    var box=el('div',{});body.appendChild(box);
    if(t.wrong&&(t.wrong.length||t.correct===(t.partial?t.answered:t.total)))box.appendChild(mistakes(t.wrong));
    else if(t.arch){box.textContent='جارٍ تحميل الأخطاء…';
      fetch(BASE+'ks_view/'+t.arch,{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json();}).then(function(j){box.textContent='';box.appendChild(mistakes(JSON.parse(j.fields.d.stringValue).wrong||[]));})
        .catch(function(){filled=false;body.textContent='';body.appendChild(el('p',{},'تعذّر التحميل. أغلق ثم افتح مرة أخرى.'));});}
    else box.appendChild(el('p',{},t.correct===(t.partial?t.answered:t.total)?'لا أخطاء 🌟':'تفاصيل الأخطاء غير متوفرة لهذه المحاولة.'));
  });
  return d;
}
function select(id,label,value,options,set){
  var s=el('select',{id:id,'aria-label':label,onchange:function(){set(s.value);render();}});
  options.forEach(function(o){var e=el('option',{value:o[0]},o[1]);if(o[0]===value)e.selected=true;s.appendChild(e);});return s;
}
var shown=50;
function render(){
  var all=[].concat.apply([],kids.map(function(k){return k.list;})).sort(function(a,b){return b.ts-a.ts;});
  var mine=all.filter(function(t){return !filter.kid||t.kid.key===filter.kid;});
  var courses=[];mine.forEach(function(t){if(courses.indexOf(t.course)<0)courses.push(t.course);});
  var rows=mine.filter(function(t){return (!filter.course||t.course===filter.course)&&(filter.when==='all'||t.ts>=(filter.when==='today'?startOfDay():weekAgo()));});
  root.textContent='';
  root.appendChild(el('header',{},el('h1',{},'📊 متابعة المذاكرة'),el('div',{},el('button',{'class':'btn soft',type:'button',id:'p-refresh',onclick:function(){load();}},'🔄 تحديث'),el('button',{'class':'btn',type:'button',id:'p-out',onclick:logout},'خروج'))));
  if(!kids.length){root.appendChild(el('p',{'class':'wait'},'لا يوجد تقدّم بعد. يظهر كل طالب هنا بعد أن يفتح الموقع وهو مسجّل الدخول.'));return;}
  var cards=el('div',{'class':'kids'});kids.forEach(function(k){cards.appendChild(card(k));});root.appendChild(cards);
  root.appendChild(el('div',{'class':'filters'},
    select('f-kid','الطالب',filter.kid,[['','كل الطلاب']].concat(kids.map(function(k){return [k.key,k.name];})),function(v){filter.kid=v;filter.course='';}),
    select('f-course','المادة',filter.course,[['','كل المواد']].concat(courses.map(function(c){return [c,c];})),function(v){filter.course=v;}),
    select('f-when','الفترة',filter.when,[['all','كل الأوقات'],['today','اليوم'],['week','آخر ٧ أيام']],function(v){filter.when=v;})));
  root.appendChild(el('h3',{},'آخر النشاط ('+rows.length+')'));
  if(!rows.length)root.appendChild(el('p',{'class':'wait'},'لا توجد محاولات بهذا الاختيار.'));
  rows.slice(0,shown).forEach(function(t){root.appendChild(row(t));});
  if(rows.length>shown)root.appendChild(el('button',{'class':'btn soft more',type:'button',onclick:function(){shown+=50;render();}},'عرض المزيد'));
}

/* ---------- start ---------- */
var typed=session('ks:parent-try');
if(typed){session('ks:parent-try',null);showLogin('جارٍ الدخول…');enter(typed);}
else if(session('ks:parent')){token=session('ks:parent');load();}
else showLogin('');
})();
