/* parent.js — read-only dashboard. The password is checked by Firebase, not by this page.
   Everything shown here was written from a child's browser, so it is only ever inserted as text. */
(function(){
'use strict';
var PROJECT='khalid-sara-study';
/* Web API key from Firebase project settings. It identifies the project; it is not a secret. */
var APIKEY='AIzaSyBz1DDwDcXReY7q2PoP8pfW9IzH_6uZPPI';
var EMAIL='mama@khalid-sara-study.example';
/* Firebase needs 6+ characters, so the typed digits are sent twice. This adds no strength. */
var BASE='https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents/';
var root=document.getElementById('app'),kids=[],token='',loadedAt=0,waiting=null,filter={kid:'',course:'',set:'',when:'all'};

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
    body:JSON.stringify({email:EMAIL,password:digits(pass)+digits(pass),returnSecureToken:true})}).then(function(r){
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
      k.tries[id]={id:id,page:page,course:String(s.title||page).split(' — ')[0],set:String(a.label||(form==='r'?'كل الأسئلة':'نموذج '+form)),ts:num(a.ts),date:String(a.date||''),
        total:total,correct:correct,answered:num(a.answered),partial:!!a.partial,sec:num(a.sec),pct:total?Math.round(correct/total*100):0,
        wrong:Array.isArray(a.wrong)?a.wrong:null,arch:a.arch?String(a.arch).replace(/[^A-Za-z0-9_-]/g,''):''};
    });});
  });
  return Object.keys(by).map(function(x){var k=by[x];k.list=Object.keys(k.tries).map(function(i){var t=k.tries[i];t.kid=k;return t;}).sort(function(a,b){return b.ts-a.ts;});
    k.rep={}; /* how many tries each wrong question appears in */
    k.list.forEach(function(t){var once={};(t.wrong||[]).forEach(function(w){if(!w||!w.q)return;var q=t.page+'|'+w.q;if(!once[q]){once[q]=1;k.rep[q]=(k.rep[q]||0)+1;}});});
    return k;})
    .sort(function(a,b){return a.name.localeCompare(b.name,'ar');});
}
function load(){
  root.textContent='';root.appendChild(el('p',{'class':'wait'},'جارٍ تحميل التقدّم…'));
  return list('',[]).then(function(docs){kids=build(docs);loadedAt=Date.now();waiting=null;render();}).catch(function(e){
    if(e.message==='expired'){session('ks:parent',null);showLogin('انتهت الجلسة. ادخل مرة أخرى.');return;}
    if(e.message==='denied'){session('ks:parent',null);}
    showLogin(WHY[e.message]||WHY.net);
  });
}

/* ---------- the page checks for new results by itself ---------- */
function stamp(ks){return ks.map(function(k){return k.key+':'+k.list.length+':'+k.list.reduce(function(s,t){return s+t.ts%100000+t.answered+t.correct;},0);}).join('|');}
function clock(t){return new Date(t).toLocaleTimeString('ar',{hour:'numeric',minute:'2-digit'});}
function poll(){
  if(!token||document.hidden||!kids.length&&!loadedAt)return;
  list('',[]).then(function(docs){
    var nk=build(docs);loadedAt=Date.now();
    if(stamp(nk)===stamp(kids)){var u=document.getElementById('p-upd');if(u)u.textContent='آخر تحديث: '+clock(loadedAt);return;}
    if(document.querySelector('.try[open],.wk[open]')){waiting=nk;newBanner();return;} /* do not close what is being read */
    kids=nk;waiting=null;render();
  }).catch(function(){});
}
function newBanner(){
  if(document.getElementById('p-new')||!waiting)return;
  var b=el('button',{'class':'btn newres',type:'button',id:'p-new',onclick:function(){kids=waiting;waiting=null;render();}},'🔔 توجد نتائج جديدة — اضغط للعرض');
  root.insertBefore(b,root.firstChild);
}
setInterval(poll,30000);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')poll();});

/* ---------- which tries the parent has already opened (kept on this device only) ---------- */
var seen={};
try{JSON.parse(localStorage.getItem('ks:seen')||'[]').forEach(function(i){seen[i]=1;});}catch(e){}
function saveSeen(){try{localStorage.setItem('ks:seen',JSON.stringify(Object.keys(seen).slice(-4000)));}catch(e){}}

/* ---------- small helpers ---------- */
var NS='http://www.w3.org/2000/svg';
function sv(tag,attrs){var e=document.createElementNS(NS,tag);Object.keys(attrs||{}).forEach(function(k){e.setAttribute(k,attrs[k]);});
  for(var i=2;i<arguments.length;i++){var c=arguments[i];if(c==null)continue;e.appendChild(c.nodeType?c:document.createTextNode(String(c)));}return e;}
var COL={good:'#2e9e5b',mid:'#e0a100',low:'#d64535',none:'#c7c7cc'};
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
function finished(k){return k.list.filter(function(t){return !t.partial&&t.total;});}
function avgOf(l){return l.length?Math.round(l.reduce(function(s,t){return s+t.pct;},0)/l.length):null;}
function stat(v,label,cls){return el('div',{'class':'stat '+(cls||'')},el('b',{},v),el('small',{},label));}
function unseen(k){return k.list.filter(function(t){return !seen[t.id];}).length;}

/* ---------- charts ---------- */
function ring(p,label){
  var C=2*Math.PI*34,a=p==null?0:p/100*C;
  return sv('svg',{viewBox:'0 0 84 84','class':'ring',role:'img','aria-label':label},
    sv('circle',{cx:42,cy:42,r:34,fill:'none',stroke:'#e8e8ed','stroke-width':9}),
    sv('circle',{cx:42,cy:42,r:34,fill:'none',stroke:COL[p==null?'none':level(p)],'stroke-width':9,'stroke-linecap':'round','stroke-dasharray':a+' '+C,transform:'rotate(-90 42 42)'}),
    sv('text',{x:42,y:49,'text-anchor':'middle','font-size':19,'font-weight':700,fill:'#1d1d1f'},p==null?'—':p+'%'));
}
function activity(k){
  var done=finished(k),N=14,W=520,H=210,step=(W-16)/N,bw=26,days=[],max=1;
  for(var i=0;i<N;i++){var s=startOfDay()-i*864e5,items=done.filter(function(t){return t.ts>=s&&t.ts<s+864e5;});days.push({s:s,n:items.length,avg:avgOf(items)});max=Math.max(max,items.length);}
  var svg=sv('svg',{viewBox:'0 0 '+W+' '+H,'class':'chart',role:'img','aria-label':'عدد النماذج المكتملة في آخر ١٤ يوماً'});
  days.forEach(function(d,i){
    var x=W-8-(i+1)*step+(step-bw)/2,h=d.n?Math.max(10,d.n/max*(H-90)):0,y=H-46-h;
    if(d.n){svg.appendChild(sv('rect',{x:x,y:y,width:bw,height:h,rx:9,fill:COL[level(d.avg)]},sv('title',{},d.n+' نموذج، المتوسط '+d.avg+'%')));
      svg.appendChild(sv('text',{x:x+bw/2,y:y-6,'text-anchor':'middle','font-size':22,'font-weight':700,fill:'#1d1d1f'},d.n));}
    else svg.appendChild(sv('rect',{x:x+bw/2-8,y:H-50,width:16,height:4,rx:2,fill:'#e0e0e5'}));
    svg.appendChild(sv('text',{x:x+bw/2,y:H-16,'text-anchor':'middle','font-size':i===0?19:18,fill:i===0?'#284b6d':'#6e6e73','font-weight':i===0?700:400},i===0?'اليوم':new Date(d.s).toLocaleDateString('ar',{day:'numeric'})));
  });
  return svg;
}
function trend(k){
  var pts=finished(k).slice(0,20).reverse(),W=520,H=260,L=46,R=16,T=16,B=40;
  var svg=sv('svg',{viewBox:'0 0 '+W+' '+H,'class':'chart',role:'img','aria-label':'درجات آخر النماذج المكتملة'});
  if(pts.length<2)return null;
  function Y(p){return T+(100-p)/100*(H-T-B);}
  [[80,'#cfe9d8'],[60,'#f3e2a8'],[0,'#e4e4e9'],[100,'#e4e4e9']].forEach(function(g){svg.appendChild(sv('line',{x1:L,x2:W-R,y1:Y(g[0]),y2:Y(g[0]),stroke:g[1],'stroke-width':2,'stroke-dasharray':'6 6'}));
    svg.appendChild(sv('text',{x:L-8,y:Y(g[0])+5,'text-anchor':'end','font-size':19,fill:'#6e6e73'},g[0]));});
  var n=pts.length,X=function(i){return W-R-10-i*((W-L-R-20)/(n-1));}; /* oldest on the right, newest on the left */
  var line=pts.map(function(t,i){return X(i).toFixed(1)+','+Y(t.pct).toFixed(1);}).join(' ');
  svg.appendChild(sv('polyline',{points:line,fill:'none',stroke:'#284b6d','stroke-width':3,'stroke-linejoin':'round'}));
  pts.forEach(function(t,i){svg.appendChild(sv('circle',{cx:X(i),cy:Y(t.pct),r:9,fill:COL[level(t.pct)],stroke:'#fff','stroke-width':3},sv('title',{},t.course+' — '+t.set+': '+t.pct+'%')));});
  svg.appendChild(sv('text',{x:W-R,y:H-8,'text-anchor':'end','font-size':19,fill:'#6e6e73'},'الأقدم'));
  svg.appendChild(sv('text',{x:L,y:H-8,'text-anchor':'start','font-size':19,fill:'#6e6e73'},'الأحدث'));
  return svg;
}

/* ---------- sections ---------- */
function card(k){
  var done=finished(k),week=done.filter(function(t){return t.ts>=weekAgo();}).length,avg=avgOf(done),n=unseen(k),on=filter.kid===k.key;
  return el('button',{'class':'kid'+(on?' on':''),type:'button','data-kid':k.key,'aria-pressed':String(on),onclick:function(){filter.kid=k.key;filter.course='';filter.set='';shown=50;render();}},
    el('div',{'class':'kidtop'},ring(avg,'متوسط الدرجات'),el('div',{},el('h2',{},k.name),el('p',{},'آخر مذاكرة: '+(k.list.length?when(k.list[0]):'لا توجد بعد')))),
    el('div',{'class':'stats'},stat(week,'مكتملة في ٧ أيام'),stat(k.list.filter(function(t){return t.partial;}).length,'غير مكتملة'),stat(n,'جديدة لم تُراجَع',n?'hot':'')));
}
function panel(title,sub,body){return el('section',{'class':'panel'},el('h3',{},title),sub?el('p',{'class':'sub'},sub):null,body);}
function tiles(k){
  var done=finished(k),best=done.length?Math.max.apply(null,done.map(function(t){return t.pct;})):null,days={};
  done.forEach(function(t){if(t.ts>=weekAgo())days[new Date(t.ts).toDateString()]=1;});
  return el('div',{'class':'tiles'},stat(done.length,'نموذج مكتمل'),stat(avgOf(done)==null?'—':avgOf(done)+'%','المتوسط العام',avgOf(done)==null?'':level(avgOf(done))),stat(best==null?'—':best+'%','أعلى درجة'),stat(Object.keys(days).length,'أيام مذاكرة من آخر ٧'));
}
/* Courses and the sets finished in each one. */
function courses(k){
  var by={};k.list.forEach(function(t){(by[t.course]=by[t.course]||[]).push(t);});
  var wrap=el('div',{'class':'courses'});
  Object.keys(by).sort(function(a,b){return by[b][0].ts-by[a][0].ts;}).forEach(function(c){
    var all=by[c],done=all.filter(function(t){return !t.partial&&t.total;}),avg=avgOf(done),sets={};
    all.forEach(function(t){(sets[t.set]=sets[t.set]||[]).push(t);});
    var chips=el('div',{'class':'chips'});
    Object.keys(sets).forEach(function(name){
      var l=sets[name],last=l[0],d=l.filter(function(t){return !t.partial&&t.total;});
      chips.appendChild(el('button',{'class':'chip '+(last.partial&&!d.length?'part':level(d.length?d[0].pct:0)),type:'button',title:'عرض محاولات هذا النموذج',
        onclick:function(){filter.course=c;filter.set=name;filter.when='all';shown=50;render();var e=document.getElementById('p-list');if(e&&e.scrollIntoView)e.scrollIntoView();}},
        el('span',{},name),el('b',{},d.length?d[0].pct+'%':'⏸'),l.length>1?el('small',{},'×'+l.length):null));
    });
    wrap.appendChild(el('div',{'class':'course'},
      el('div',{'class':'ctop'},el('b',{dir:'auto'},c),el('span',{},avg==null?'لم يكتمل نموذج بعد':done.length+' نموذج · المتوسط '+avg+'%')),
      el('div',{'class':'bar'},el('i',{style:'width:'+(avg||0)+'%;background:'+COL[avg==null?'none':level(avg)]})),chips));
  });
  return wrap;
}
/* Weak units: where the wrong answers pile up. */
function weak(k){
  var u={};
  k.list.forEach(function(t){(t.wrong||[]).forEach(function(w){if(!w||!w.q)return;
    var key=t.course+'|'+(w.u||''),x=u[key]||(u[key]={course:t.course,unit:String(w.u||'بدون عنوان وحدة'),n:0,qs:{}});
    x.n++;var qk=t.page+'|'+w.q,q=x.qs[qk]||(x.qs[qk]={q:w.q,right:w.right,mine:w.mine,exp:w.exp,c:0,ts:0});q.c++;if(t.ts>=q.ts){q.ts=t.ts;q.mine=w.mine;}});});
  return Object.keys(u).map(function(i){var x=u[i];x.list=Object.keys(x.qs).map(function(q){return x.qs[q];}).sort(function(a,b){return b.c-a.c||b.ts-a.ts;});
    x.again=x.list.filter(function(q){return q.c>1;}).length;return x;}).sort(function(a,b){return b.n-a.n;});
}
function weakPanel(k){
  var w=weak(k),box=el('div',{'class':'weak'});
  if(!w.length){box.appendChild(el('p',{'class':'wait'},'لا توجد أخطاء مسجّلة بعد 🌟'));return box;}
  var max=w[0].n;
  w.slice(0,10).forEach(function(x,i){
    var d=el('details',{'class':'wk'},el('summary',{},
      el('span',{'class':'wtop'},el('span',{'class':'rank'},i+1),el('span',{'class':'wname',dir:'auto'},el('b',{},x.unit),el('small',{},x.course)),el('span',{'class':'wcount'},x.n+' خطأ')),
      el('span',{'class':'bar'},el('i',{style:'width:'+Math.max(6,x.n/max*100)+'%;background:'+COL[i<3?'low':i<6?'mid':'none']})),
      el('span',{'class':'wsub'},x.list.length+' سؤال مختلف'+(x.again?' · '+x.again+' تكرّر الخطأ فيها':''))));
    var ol=el('ol',{'class':'qs'});
    x.list.slice(0,30).forEach(function(q){ol.appendChild(el('li',{},q.c>1?el('span',{'class':'rep'},'🔁 أخطأ فيه '+q.c+' مرات'):null,el('div',{dir:'auto'},q.q),
      el('div',{'class':'m'},'آخر إجابة للطالب: ',el('bdi',{},q.mine||'—')),el('div',{'class':'r'},'الإجابة الصحيحة: ',el('bdi',{},q.right||'')),q.exp?el('div',{'class':'x'},'💡 ',el('bdi',{},q.exp)):null));});
    d.appendChild(el('div',{'class':'body'},ol,x.list.length>30?el('p',{'class':'sub'},'يُعرض أكثر ٣٠ سؤالاً تكراراً.'):null));
    box.appendChild(d);
  });
  if(k.list.some(function(t){return t.arch;}))box.appendChild(el('p',{'class':'sub'},'ملاحظة: بعض الأخطاء القديمة جداً محفوظة بشكل منفصل، وتظهر عند فتح المحاولة نفسها في القائمة أدناه.'));
  return box;
}
function mistakes(list,k,t){
  if(!list.length)return el('p',{},'لا أخطاء 🌟');
  var ol=el('ol',{});
  list.forEach(function(w){w=w||{};var r=k.rep[t.page+'|'+w.q]||0;
    ol.appendChild(el('li',{},r>1?el('span',{'class':'rep'},'🔁 تكرّر الخطأ في هذا السؤال ('+r+' محاولات)'):null,el('div',{dir:'auto'},w.q||''),el('div',{'class':'m'},'إجابة الطالب: ',el('bdi',{},w.mine||'—')),el('div',{'class':'r'},'الإجابة الصحيحة: ',el('bdi',{},w.right||'')),w.exp?el('div',{'class':'x'},'💡 ',el('bdi',{},w.exp)):null));});
  return ol;
}
function row(t){
  var body=el('div',{'class':'body'}),filled=false,flag=seen[t.id]?null:el('span',{'class':'new'},'جديد');
  var wc=t.wrong?t.wrong.length:null;
  var d=el('details',{'class':'try'},el('summary',{},
    el('span',{'class':'top'},el('b',{},t.kid.name),flag,el('span',{'class':'date'},when(t))),
    el('span',{'class':'course',dir:'auto'},t.course),
    el('span',{'class':'bottom'},el('span',{'class':'set'},t.set),el('span',{},score(t)),badge(t)),
    el('span',{'class':'bar thin'},el('i',{style:'width:'+(t.partial?(t.total?Math.round(t.answered/t.total*100):0):t.pct)+'%;background:'+(t.partial?COL.none:COL[level(t.pct)])}))),body);
  d.addEventListener('toggle',function(){
    if(d.open&&!seen[t.id]){seen[t.id]=1;saveSeen();if(flag&&flag.parentNode)flag.parentNode.removeChild(flag);}
    if(!d.open||filled)return;filled=true;
    if(t.sec)body.appendChild(el('p',{},'الزمن: '+mins(t.sec)));
    var same=t.kid.list.filter(function(x){return x.page===t.page&&x.set===t.set;}).reverse();
    if(same.length>1){var h=el('p',{'class':'history'},'كل محاولات هذا النموذج (الأقدم أولاً): ');same.forEach(function(x){h.appendChild(el('span',{'class':'badge '+(x.partial?'part':level(x.pct))+(x===t?' now':'')},x.partial?'⏸':x.pct+'%'));});body.appendChild(h);}
    var box=el('div',{});body.appendChild(box);
    if(t.wrong&&(t.wrong.length||t.correct===(t.partial?t.answered:t.total)))box.appendChild(mistakes(t.wrong,t.kid,t));
    else if(t.arch){box.textContent='جارٍ تحميل الأخطاء…';
      fetch(BASE+'ks_view/'+t.arch,{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json();}).then(function(j){box.textContent='';box.appendChild(mistakes(JSON.parse(j.fields.d.stringValue).wrong||[],t.kid,t));})
        .catch(function(){filled=false;body.textContent='';body.appendChild(el('p',{},'تعذّر التحميل. أغلق ثم افتح مرة أخرى.'));});}
    else box.appendChild(el('p',{},t.correct===(t.partial?t.answered:t.total)?'لا أخطاء 🌟':'تفاصيل الأخطاء غير متوفرة لهذه المحاولة.'));
  });
  return d;
}
function select(id,label,value,options,set){
  var s=el('select',{id:id,'aria-label':label,onchange:function(){set(s.value);shown=50;render();}});
  options.forEach(function(o){var e=el('option',{value:o[0]},o[1]);if(o[0]===value)e.selected=true;s.appendChild(e);});return s;
}
var shown=50;
function render(){
  if(!kids.some(function(k){return k.key===filter.kid;}))filter.kid=kids.length?kids[0].key:'';
  var k=kids.filter(function(x){return x.key===filter.kid;})[0];
  root.textContent='';
  root.appendChild(el('header',{},el('h1',{},'📊 متابعة المذاكرة',el('small',{id:'p-upd','class':'upd'},loadedAt?'آخر تحديث: '+clock(loadedAt):'')),el('div',{},el('button',{'class':'btn soft',type:'button',id:'p-refresh',onclick:function(){load();}},'🔄 تحديث'),el('button',{'class':'btn',type:'button',id:'p-out',onclick:logout},'خروج'))));
  if(!k){root.appendChild(el('p',{'class':'wait'},'لا يوجد تقدّم بعد. يظهر كل طالب هنا بعد أن يفتح الموقع وهو مسجّل الدخول.'));return;}
  var cards=el('div',{'class':'kids'});kids.forEach(function(x){cards.appendChild(card(x));});root.appendChild(cards);
  if(!k.list.length){root.appendChild(el('p',{'class':'wait'},'لم يبدأ '+k.name+' أي نموذج بعد.'));return;}
  root.appendChild(tiles(k));
  root.appendChild(panel('النشاط في آخر ١٤ يوماً','عدد النماذج المكتملة كل يوم. الأخضر ٨٠٪ فأكثر، الأصفر ٦٠–٧٩٪، الأحمر أقل من ٦٠٪.',activity(k)));
  var tr=trend(k);if(tr)root.appendChild(panel('تطوّر الدرجات','آخر '+Math.min(20,finished(k).length)+' نموذجاً مكتملاً (الأحدث إلى اليسار).',tr));
  root.appendChild(panel('المواد والنماذج','اضغط على أي نموذج لرؤية كل محاولاته وأخطائه. الرقم الكبير هو آخر درجة، و×٢ تعني عدد المحاولات.',courses(k)));
  root.appendChild(panel('نقاط الضعف حسب الوحدة','الوحدات التي فيها أكثر الأخطاء. اضغط على وحدة لرؤية الأسئلة التي أخطأ فيها، والمتكرر منها أولاً.',weakPanel(k)));
  /* the list of tries */
  var mine=k.list,cs=[],ss=[];mine.forEach(function(t){if(cs.indexOf(t.course)<0)cs.push(t.course);if((!filter.course||t.course===filter.course)&&ss.indexOf(t.set)<0)ss.push(t.set);});
  if(filter.course&&cs.indexOf(filter.course)<0){filter.course='';filter.set='';}
  if(filter.set&&ss.indexOf(filter.set)<0)filter.set='';
  var rows=mine.filter(function(t){return (!filter.course||t.course===filter.course)&&(!filter.set||t.set===filter.set)&&(filter.when==='all'||t.ts>=(filter.when==='today'?startOfDay():weekAgo()));});
  var n=rows.filter(function(t){return !seen[t.id];}).length;
  root.appendChild(el('h3',{id:'p-list','class':'lh'},'كل المحاولات ('+rows.length+')'));
  root.appendChild(el('div',{'class':'filters'},
    select('f-course','المادة',filter.course,[['','كل المواد']].concat(cs.map(function(c){return [c,c];})),function(v){filter.course=v;filter.set='';}),
    select('f-set','النموذج',filter.set,[['','كل النماذج']].concat(ss.map(function(c){return [c,c];})),function(v){filter.set=v;}),
    select('f-when','الفترة',filter.when,[['all','كل الأوقات'],['today','اليوم'],['week','آخر ٧ أيام']],function(v){filter.when=v;})));
  if(n)root.appendChild(el('button',{'class':'btn soft more',type:'button',id:'p-seen',onclick:function(){rows.forEach(function(t){seen[t.id]=1;});saveSeen();render();}},'✓ تعليم الكل كمُراجَع ('+n+' جديدة)'));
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
