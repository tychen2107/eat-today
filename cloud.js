import {parseRestaurantNote} from './restaurant-links.js?v=1.0.57';
import {menuConfig,orderLines,variantKey,variantLabel,validateLine,countMains,checkStock,totals,NO_MEAL,isNoMeal} from './ordering.js?v=1.0.57';
import {firebaseConfig} from './firebase-config.js';
import {availableDrawStores, changeDrawPause, drawPauseButton, drawPauseManagerButton, showDrawPause, showDrawPauses, followRoomType, clearRestaurantDraft, recordTodayRestaurantAddition, restaurantFormValues, restaurantLinkFields, restaurantNoteDetails, backFromRoom, btn, close, e, editRoom, id, mapURL, maps, modal, notify, playDrawReel, refreshRooms, stores, title} from './app.js?v=1.0.58';

export const configured = Boolean(firebaseConfig?.projectId && firebaseConfig?.apiKey);
const sdk = 'https://www.gstatic.com/firebasejs/11.10.0/';
let setup, subscriptions = [], active = '', roomState, member, inviteInfo, loadError, myUid;
const children = ['options','votes','orders','menus'];
let content = {}, eventIndexLoaded=false, editingMenus=false, sharedDrawBusy=false, lastSharedDraw='';

let votePanelOverride=null;
let ratingsState='idle',ratingsByOption=new Map();
let drawLogOpen=false,drawLogState='idle',drawLog=[],drawShare;
let eatenFilter = 'all', categoryFilter = '', cityFilter = '', districtFilter = '';
const sharedStyles=document.createElement('link');
sharedStyles.rel='stylesheet';
sharedStyles.href=new URL('./shared-list.css?v=1.0.36',import.meta.url).href;
document.head.append(sharedStyles);
document.addEventListener('change',event=>{
 const picker=event.target.closest('[data-star-picker]');
 if(picker&&event.target.name==='score'){
  const score=Number(event.target.value);
  picker.querySelectorAll('[data-star-value]').forEach(star=>{
   star.toggleAttribute('data-filled',Number(star.dataset.starValue)<=score);
  });
  picker.querySelector('[data-star-value-label]').textContent='已選 '+score+' 星';
  return;
 }
 if(event.target.name==='category-choice'&&event.target.form){
  const input=event.target.form.elements.namedItem('new-category');
  if(!input)return;
  const adding=event.target.value==='new';
  input.closest('label').hidden=!adding;
  input.disabled=!adding;
  input.required=adding;
  if(adding)input.focus();
  return;
 }
 if(event.target.id==='shared-category-filter')categoryFilter=event.target.value;
 else if(event.target.id==='shared-city-filter'){cityFilter=event.target.value;districtFilter='';}
 else if(event.target.id==='shared-district-filter')districtFilter=event.target.value;
 else if(event.target.name==='city'&&event.target.form?.querySelector('#district-options')){
  event.target.form.querySelector('#district-options').innerHTML=districtOptions(event.target.value.trim(),event.target.form.dataset.form==='store'?stores():content.options||[]);
  return;
 }
 else return;
 refreshRooms();
});
const token = /^[0-9a-f]{32}$/;
const roomKey = 'eat-today-rooms-1';
const records = ()=>JSON.parse(localStorage.getItem(roomKey)||'{}');
function register(key,value) {
 localStorage.setItem(roomKey,JSON.stringify({...records(),[key]:value}));
}
function forgetRoom(key) {
 const known=records();
 delete known[key];
 localStorage.setItem(roomKey,JSON.stringify(known));
}
async function connect() {
 if(!configured)throw Error('請先設定 Firebase。');
 setup ||= Promise.all([
  import(sdk+'firebase-app.js'),import(sdk+'firebase-auth.js'),import(sdk+'firebase-firestore.js')
 ]).then(([app,a,f])=>{
  const main=app.initializeApp(firebaseConfig);
  const backup=app.initializeApp(firebaseConfig,'personal-backup');
  return {a,f,auth:a.getAuth(main),db:f.getFirestore(main),backupAuth:a.getAuth(backup),backupDb:f.getFirestore(backup)};
 }).catch(error=>{setup=null;throw error;});
 return setup;
}
let signingIn;
async function user(ctx) {
 await ctx.auth.authStateReady();
 if(ctx.auth.currentUser)return ctx.auth.currentUser;
 signingIn ||= ctx.a.signInAnonymously(ctx.auth).then(value=>value.user).finally(()=>signingIn=null);
 return signingIn;
}
async function google(ctx) {
 await ctx.backupAuth.authStateReady();
 return ctx.backupAuth.currentUser ||
  (await ctx.a.signInWithPopup(ctx.backupAuth,new ctx.a.GoogleAuthProvider())).user;
}
export const cloud = {
 async backup(payload) {
  const ctx=await connect(), account=await google(ctx);
  const json=JSON.stringify(payload);
  if(new TextEncoder().encode(json).length>850000)throw Error('備份超過雲端大小限制，請使用 JSON 匯出。');
  if(!confirm(`將目前私人清單備份到 ${account.email||'此 Google 帳號'}？會更新上一次雲端備份。`))return false;
  await ctx.f.setDoc(ctx.f.doc(ctx.backupDb,'backups',account.uid),{json,updated:ctx.f.serverTimestamp()});
  return true;
 },
 async restore() {
  const ctx=await connect(), account=await google(ctx);
  const snap=await ctx.f.getDoc(ctx.f.doc(ctx.backupDb,'backups',account.uid));
  if(!snap.exists())throw Error('這個 Google 帳號還沒有備份。');
  return JSON.parse(snap.data().json);
 }
};
function release() {
 subscriptions.forEach(stop=>stop());
 subscriptions=[];
 eatenFilter='all';categoryFilter='';cityFilter='';districtFilter='';
 editingMenus=false;sharedDrawBusy=false;lastSharedDraw='';votePanelOverride=null;
 drawLogOpen=false;drawLogState='idle';drawLog=[];drawShare=undefined;
 ratingsState='idle';ratingsByOption=new Map();
 active='';roomState=null;member=null;inviteInfo=null;loadError='';content={};
}
async function watch(key,force=false) {
 if(!force && active===key)return;
 release();active=key;
 if(!key || !configured || !token.test(key))return;
 try {
  const ctx=await connect(), account=await user(ctx);
  if(active!==key)return;
  myUid=account.uid;
  const {f,db}=ctx;
  const own=await f.getDoc(f.doc(db,'rooms',key,'members',myUid));
  if(active!==key)return;
  if(!own.exists()) {
   const entry=await f.getDoc(f.doc(db,'invites',key));
   if(active!==key)return;
   inviteInfo=entry.exists()?entry.data():null;
   if(!inviteInfo){forgetRoom(key);loadError='找不到這場活動或清單。';}
   refreshRooms();return;
  }
  member=own.data();
  const failure=()=>{if(active===key){loadError='無法載入，請確認網路和 Firestore 權限。';refreshRooms();}};
  subscriptions.push(f.onSnapshot(f.doc(db,'rooms',key),snap=>{
   if(active!==key)return;
   roomState=snap.data();
   if(roomState){register(key,{name:roomState.name,type:roomState.type,status:roomState.status,when:roomState.when});followRoomType(key,roomState.type);if(roomState.type==='list')watchRatings(key,ctx);}
   else{forgetRoom(key);loadError='這場活動已刪除。';}
   refreshRooms();
  },failure));
  for(const name of children){
   subscriptions.push(f.onSnapshot(f.collection(db,'rooms',key,name),snap=>{
    if(active!==key)return;
    content[name]=snap.docs.map(doc=>({...doc.data(),id:doc.id}));
    refreshRooms();
   },failure));
  }
 }catch(error){if(active===key){loadError=error.message;refreshRooms();}}
}
const ratingID=(option,uid)=>option+'_'+uid;
const validRating=score=>Number.isInteger(score)&&score>=1&&score<=5;
function watchRatings(key,{f,db}){
 if(active!==key||ratingsState!=='idle')return;
 ratingsState='loading';
 subscriptions.push(f.onSnapshot(f.collection(db,'rooms',key,'ratings'),snapshot=>{
  if(active!==key)return;
  const grouped=new Map();
  for(const doc of snapshot.docs){
   const {option,score}=doc.data();if(!token.test(option)||!validRating(score))continue;
   const stats=grouped.get(option)||{total:0,count:0,mine:0};
   stats.total+=score;stats.count++;
   if(doc.id===ratingID(option,myUid))stats.mine=score;
   grouped.set(option,stats);
  }
  ratingsByOption=grouped;ratingsState='ready';refreshRooms();
 },()=>{
  if(active!==key)return;
  ratingsState='unavailable';refreshRooms();
 }));
}
const starPath='M12 2.8l2.8 5.85 6.45.9-4.63 4.58 1.04 6.38L12 17.48l-5.66 3.03 1.04-6.38-4.63-4.58 6.45-.9L12 2.8z';
const starShape=()=>`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${starPath}"/></svg>`;
function averageStars(score){
 return `<span class="average-stars" aria-hidden="true">${[0,1,2,3,4].map(n=>{
  const fill=Math.min(100,Math.max(0,Math.round((score-n)*100)));
  return `<span class="average-star">${starShape()}<span class="average-star-fill" style="clip-path:inset(0 ${100-fill}% 0 0)">${starShape()}</span></span>`;
 }).join('')}</span>`;
}
function sharedRating(option){
 const stats=ratingsByOption.get(option.id);
 const average=stats?.count?(stats.total/stats.count).toFixed(1):'';
 const summary=ratingsState==='unavailable'?'暫時讀不到星等':ratingsState!=='ready'?'讀取星等中…':average?`${averageStars(Number(average))}<span aria-label="平均 ${average} 星，${stats.count} 人評分">${average}（${stats.count} 人）</span>`:'還沒有人評分';
 return `<div class="row shared-rating"><span class="sub shared-score">${summary}</span>${btn(stats?.mine?'我的評分：'+stats.mine+' 星':'評分','edit-shared-rating',option.id)}</div>`;
}
function watchDrawLog(key,ctx){
 if(active!==key||roomState?.type!=='list'||drawLogState!=='idle')return;
 const {f,db}=ctx;
 drawLogState='loading';
 const entries=f.query(f.collection(db,'rooms',key,'drawLog'),f.orderBy('at','desc'),f.limit(20));
 subscriptions.push(f.onSnapshot(entries,snapshot=>{
  if(active!==key)return;
  drawLog=snapshot.docs.map(doc=>({...doc.data(),id:doc.id}));
  drawLogState='ready';if(drawLogOpen)refreshRooms();
 },()=>{
  if(active!==key)return;
  drawLogState='unavailable';if(drawLogOpen)refreshRooms();
 }));
}
const drawTime=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function drawPlanSummary(entry){
 return entry.when||entry.reserved?`<br><small>${entry.when?'約 '+e(entry.when):'未填時間'}${entry.reserved?' · 已訂位':''}</small>`:'';
}
function drawLogPanel(key){
 return `<section class="card" aria-label="共同清單抽選紀錄">${btn(drawLogOpen?'收起最近抽到':'最近抽到','toggle-draw-log',key)}
 ${drawLogOpen?`<div class="draw-log"><p class="sub">最近 20 筆 · 台灣時間</p>${drawLogState==='loading'?'<p class="sub">正在讀取抽選紀錄…</p>':drawLogState==='unavailable'?'<p class="sub">暫時讀不到抽選紀錄。</p>':drawLog.length?`<ul>${drawLog.map(entry=>`<li><strong>${e(entry.name)}</strong><br><small>${e(entry.nick)} 抽的 · ${entry.at?.toDate?e(drawTime.format(entry.at.toDate())):'同步中'}</small>${drawPlanSummary(entry)}<div class="row">${btn('分享卡片','share-draw-plan',entry.id)}${listEditor()?btn('約時間／訂位','edit-draw-plan',entry.id):''}</div></li>`).join('')}</ul>`:'<p class="sub">還沒有抽選紀錄。</p>'}</div>`:''}</section>`;
}
function shareDrawCard(entry){
 const option=content.options?.find(item=>item.id===entry.option);
 const map=mapURL(option?.map)||'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([entry.name,option&&regionLabel(option)].filter(Boolean).join(' '));
 const details=[entry.when?'約 '+entry.when:'',entry.reserved?'已訂位':''].filter(Boolean);
 const canvas=document.createElement('canvas');
 canvas.width=960;
 const ctx=canvas.getContext('2d');
 const font=(size,weight)=>weight+' '+size+'px system-ui, sans-serif';
 ctx.font=font(65,750);
 const lines=[];let line='';
 for(const char of entry.name){
  if(line&&ctx.measureText(line+char).width>730){lines.push(line);line='';}
  line+=char;
 }
 if(line)lines.push(line);
 canvas.height=350+lines.length*82+details.length*53;
 ctx.fillStyle='#f5e5c6';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.fillStyle='#fffaf0';ctx.beginPath();ctx.roundRect(36,36,888,canvas.height-72,42);ctx.fill();
 ctx.lineWidth=3;ctx.strokeStyle='#dcc198';ctx.stroke();
 ctx.fillStyle='#98392e';ctx.font=font(36,700);ctx.fillText('今天抽到',94,130);
 ctx.fillRect(94,153,110,4);
 ctx.fillStyle='#36241a';ctx.font=font(65,750);
 lines.forEach((value,i)=>ctx.fillText(value,94,239+i*82));
 ctx.font=font(34,500);ctx.fillStyle='#624c3b';
 details.forEach((value,i)=>ctx.fillText(value,94,246+lines.length*82+i*53));
 ctx.fillStyle='#98392e';ctx.font=font(28,650);ctx.fillText('今天吃什麼',94,canvas.height-90);
 const photo=new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
 drawShare={photo,map};
 modal(title('分享抽選卡')+`<p class="sub">只分享這家店，不會附上共同清單。</p>
  <div id="draw-card-preview"></div><div class="row">${btn('分享圖片','send-draw-card','','primary')}${btn('複製 Google Maps','copy-draw-map')}</div>
  <label>Google Maps 連結<input id="draw-card-map" readonly value="${e(map)}"></label>`);
 canvas.style.cssText='width:100%;height:auto;display:block;border-radius:14px';
 canvas.setAttribute('role','img');canvas.setAttribute('aria-label',[entry.name,...details].join('，'));
 document.querySelector('#draw-card-preview')?.append(canvas);
}
function eventDate(when) {
 return when?'日期 '+when:'日期未設定';
}
function eventIndex() {
 if(!eventIndexLoaded){
  eventIndexLoaded=true;
  void connect().then(async ctx=>{
   const account=await user(ctx);
   const rooms=Object.entries(records()).filter(([,item])=>item.type==='event');
   await Promise.allSettled(rooms.map(async ([key])=>{
    const own=await ctx.f.getDocFromServer(ctx.f.doc(ctx.db,'rooms',key,'members',account.uid));
    if(!own.exists()){forgetRoom(key);return;}
    const snap=await ctx.f.getDocFromServer(ctx.f.doc(ctx.db,'rooms',key));
    if(snap.exists()){
     const {name,type,status,when}=snap.data();
     register(key,{name,type,status,when});
    }
   }));
   if(!active)refreshRooms();
  }).catch(()=>{eventIndexLoaded=false;});
 }
 const entries=Object.entries(records()).filter(([,item])=>item.type==='event').sort(([,a],[,b])=>(b.when||'').localeCompare(a.when||''));
 const cards=items=>items.map(([key,item])=>`<div class="card between"><div><b>${e(item.name)}</b><br><small>${e(eventDate(item.when))}${item.status==='cancelled'?' · 已取消':''}</small></div>${btn('開啟','open-room',key)}</div>`).join('');
 const ended=item=>['closed','cancelled'].includes(item.status);
 return `${cards(entries.filter(([,item])=>!ended(item)))||'<p class="empty">目前沒有進行中的揪吃。</p>'}<details><summary>已結束的揪吃與點餐名單</summary>${cards(entries.filter(([,item])=>ended(item)))||'<p class="empty">還沒有已結束的揪吃。</p>'}</details>`;
}
function legacyField(option,label) {
 const prefix=label+'：';
 return option.note?.split('\n').find(line=>line.startsWith(prefix))?.slice(prefix.length)||'';
}
const categoryOf=x=>x.category??legacyField(x,'分類');
const regionOf=x=>x.region??legacyField(x,'區域');
export function regionParts(option) {
 const region=regionOf(option).trim();
 if(region.endsWith('｜'))return [region.slice(0,-1),''];
 if(region.startsWith('｜'))return ['',region.slice(1)];
 const parts=region.match(/^(.+?)[｜ ](.+)$/)||region.match(/^(.+?[縣市])(.*)$/);
 return parts?[parts[1],parts[2].trim()]:['',region];
}
export const formatRegion=fields=>{
 const city=fields.city.trim(),district=fields.district.trim();
 return city||district?city+'｜'+district:'';
};
export const regionLabel=option=>regionParts(option).filter(Boolean).join(' ');
const uniqueSorted=values=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-TW'));
const taiwanCities='台北市 新北市 基隆市 桃園市 新竹市 新竹縣 苗栗縣 台中市 彰化縣 南投縣 雲林縣 嘉義市 嘉義縣 台南市 高雄市 屏東縣 宜蘭縣 花蓮縣 台東縣 澎湖縣 金門縣 連江縣'.split(' ');
const taipeiDistricts='中正區 大同區 中山區 松山區 大安區 萬華區 信義區 士林區 北投區 內湖區 南港區 文山區'.split(' ');
const optionsHtml=items=>items.map(item=>'<option value="'+e(item)+'"></option>').join('');
function districtOptions(city,options) {
 const known=options.map(regionParts).filter(([name])=>name===city).map(([,district])=>district);
 return optionsHtml(uniqueSorted([...(city==='台北市'?taipeiDistricts:[]),...known]));
}
const ownsOrder=x=>x.author===myUid||(!x.author&&x.id===myUid);
const menuSlots=['1','2','3','4','5'];
function eaten(option) {
 return option.eaten ?? option.note?.split('\n').includes('已食') ?? false;
}
function review(option) {
 return option.review ?? legacyField(option,'餐點備註');
}
function listEditor() {
 return roomState?.type==='list' && ['admin','edit'].includes(member?.role);
}
const listFilters=[['all','全部'],['no','未食'],['yes','已食'],['again','可再吃'],['archive','吃過就好'],['closed','已歇業']];
function listMatches(option,filter) {
 if(filter==='closed')return option.closed===true;
 if(option.closed===true)return false;
 const disposition=option.disposition||'';
 if(filter==='archive')return disposition==='archive';
 if(disposition==='archive')return false;
 if(filter==='again')return disposition==='again';
 if(filter==='yes'||filter==='no')return eaten(option)===(filter==='yes');
 return true;
}
function filteredSharedOptions(options) {
 return options.filter(option=>{
  const [city,district]=regionParts(option);
  return listMatches(option,eatenFilter)&&(!categoryFilter||categoryOf(option)===categoryFilter)
   &&(!cityFilter||city===cityFilter)&&(!districtFilter||district===districtFilter);
 });
}
function orderSummary(room,orders) {
 const header=[room.name,room.shop,room.when?'日期 '+room.when:'','點餐名單（'+orders.length+' 筆）'].filter(Boolean);
 return [...header,'',...orders.map((order,index)=>`${index+1}. ${order.nick}：${order.text}`)].join('\n');
}
async function copyOrders(byItem=false) {
 const orders=(content.orders||[]).filter(order=>!isNoMeal(order));
 if(roomState?.type!=='event'||!orders.length)return;
 const text=byItem?itemSummary(roomState,orders):orderSummary(roomState,orders);
 try{await navigator.clipboard.writeText(text);notify('已複製點餐名單');}
 catch{
  modal(title('複製點餐名單')+`<textarea id="order-copy-text" readonly aria-label="點餐名單">${e(text)}</textarea>`);
  const field=document.getElementById('order-copy-text');field?.focus();field?.select();
 }
}
async function drawShared(key) {
 if(active!==key||roomState?.type!=='list'||sharedDrawBusy)return;
 const matches=filteredSharedOptions(content.options||[]).filter(option=>option.closed!==true&&option.disposition!=='archive');
 const pool=availableDrawStores(key,matches);
 if(!pool.length){notify(matches.length?'符合條件的店家都暫停抽選了。':'目前沒有符合條件的店家');return;}
 const alternatives=pool.filter(option=>option.id!==lastSharedDraw);
 const choices=alternatives.length?alternatives:pool;
 const winner=choices[Math.floor(Math.random()*choices.length)];
 sharedDrawBusy=true;
 modal(title('共同清單抽選')+'<div class="center draw-reel" role="status">抽選中<div id="draw-reel" aria-hidden="true"></div></div>');
 const reel=document.getElementById('draw-reel');
 try{
  await playDrawReel(pool,reel);
  if(active!==key||!reel||document.getElementById('draw-reel')!==reel||!reel.closest('dialog')?.open)return;
  if(!availableDrawStores(key,[winner]).length){close();notify('這家已暫停抽選，請再抽一次。');return;}
  lastSharedDraw=winner.id;
  const draft=id();
  modal(title('共同清單抽選')+`<h3>${e(winner.name)}</h3>${regionLabel(winner)?'<p>'+e(regionLabel(winner))+'</p>':''}
  <div class="row">${maps(winner)}${btn('再抽一次','draw-shared',key,'primary')}${btn('分享卡片','share-draw-result',winner.id)}${drawPauseButton(key,winner,'pause-shared-draw-store')}${listEditor()?btn('標為已歇業','shared-toggle-closed',winner.id):''}<span data-draw-plan-slot="${draft}"></span></div>`);
  const nick=member?.nick;
  if(nick)void connect().then(({f,db})=>f.setDoc(f.doc(db,'rooms',key,'drawLog',draft),{
   name:winner.name,nick,option:winner.id,at:f.serverTimestamp()
  })).then(()=>{
   if(active!==key||!listEditor())return;
   const slot=document.querySelector('#dialog[open] [data-draw-plan-slot="'+draft+'"]');
   if(slot)slot.innerHTML=btn('約時間／訂位','edit-draw-plan',draft);
  }).catch(()=>notify('抽選已完成，但這次紀錄沒有同步。'));
 }finally{sharedDrawBusy=false;}
}
function optionCard(option, votes, status, isAdmin, type) {
 const shared=type==='list';
 const archived=shared&&option.disposition==='archive';
 const label=shared&&option.closed===true?'已歇業':archived?'吃過就好':option.disposition==='again'?'可再吃':eaten(option)?'已食':'未食';
 const recommender=option.recommender??legacyField(option,'推薦人');
 const parsedNote=parseRestaurantNote(option.note);
 const note=shared?parsedNote.note.split('\n').filter(line=>line!=='已食'&&!line.startsWith('區域：')&&!line.startsWith('分類：')&&!line.startsWith('推薦人：')&&!line.startsWith('餐點備註：')).join('\n'):parsedNote.note;
 if(!shared){
  const selected=votes.find(vote=>vote.id===myUid)?.option===option.id;
  const count=votes.filter(vote=>vote.option===option.id).length;
  return `<article class="card"><div class="between"><h3>${e(option.name)}</h3><span>${count} 票</span></div>
  ${note?'<p>'+e(note).replace(/\n/g,'<br>')+'</p>':''}<div class="row">${maps(option)}
  ${status==='voting'?btn(selected?'已投這家':'投這家','vote',option.id,selected?'primary':'light'):''}
  ${isAdmin&&status==='voting'?btn('公布這家','winner',option.id):''}
  ${status==='voting'&&(isAdmin||option.author===myUid)?btn('編輯','edit-option',option.id)+btn('刪除','remove-option',option.id,'danger'):''}</div></article>`;
 }
 const category=categoryOf(option),region=regionLabel(option);
 const map=mapURL(option.map)||'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(option.name);
 return `<article class="card shared-card">
 <div class="shared-heading"><h3>${e(option.name)}</h3><a class="shared-map" href="${e(map)}" target="_blank" rel="noopener noreferrer" aria-label="在 Google Maps 開啟 ${e(option.name)}">地圖</a><span class="tag">${label}</span></div>
 ${category||recommender||region?`<div class="shared-meta">${category?`<span class="tag">${e(category)}</span>`:''}${recommender?`<small>${e(recommender)} 收藏</small>`:''}${region?'<small>'+e(region)+'</small>':''}</div>`:''}
 ${note?'<p>'+e(note).replace(/\n/g,'<br>')+'</p>':''}
 ${restaurantNoteDetails(option.note)}
 ${sharedRating(option)}
 ${review(option)?'<p><b>評論備註</b><br>'+e(review(option)).replace(/\n/g,'<br>')+'</p>':''}
 ${listEditor()?`<div class="row shared-actions">
 ${!archived?btn(eaten(option)?'標為未食':'標為已食','shared-eaten',option.id):''}
 ${eaten(option)&&!archived?btn(option.disposition==='again'?'取消可再吃':'可再吃','shared-again',option.id):''}
 ${eaten(option)?btn(archived?'移回已食':'吃過就好',archived?'shared-unarchive':'shared-archive',option.id):''}
 ${btn('編輯店家','edit-option',option.id)}
 ${btn(option.closed===true?'恢復營業':'標為已歇業','shared-toggle-closed',option.id)}
 ${btn('編輯評論','shared-review-form',option.id)}
 ${!archived?btn('移除','remove-option',option.id,'danger'):''}
 </div>`:''}</article>`;
}
export function roomsView(type,key) {
 if(!configured)return '<div class="card"><h2>'+ (type==='list'?'共享清單':'揪吃')+'</h2><p>Firebase 設定完成後，就能建立並分享給朋友。</p></div>';
 if(!key){
  if(active)release();
  return `<div class="card between"><h2>${type==='list'?'共享清單':'揪吃活動'}</h2>${btn(type==='list'?'＋ 開清單':'＋ 開一場','new-room',type,'primary')}</div><div class="row">${btn('貼邀請連結','join-link')}${btn('管理恢復碼','recover')}${type==='event'?btn('常用名單','common-rosters'):''}</div>`+
  (type==='event'?eventIndex():Object.entries(records()).filter(([,item])=>item.type===type).map(([code,item])=>`<div class="card between"><b>${e(item.name)}</b>${btn('開啟','open-room',code)}</div>`).join('')||'<p class="empty">建立後可以把連結分享到 LINE。</p>');
 }
 if(!token.test(key))return '<div class="card">邀請連結格式不正確。</div>'+btn('返回','room-back');
 void watch(key);
 if(loadError)return `<div class="card">${e(loadError)}</div>${btn('重試','room-retry',key)}${btn('返回','room-back')}`;
 if(!member && inviteInfo) return `<div class="card"><h2>${e(inviteInfo.name)}</h2><form data-form="join-room" data-id="${key}"><label>你的暱稱<input name="nick" required maxlength="30"></label><button class="primary">加入</button></form></div>`;
 if(!roomState)return '<p class="empty">載入中…</p>';
 const r=roomState, isAdmin=r.owner===myUid || member?.role==='admin';
 if(r.status==='deleting')return `<div class="card"><h2>${e(r.name)}</h2><p>這場活動正在刪除。</p><div class="row">${btn('返回','room-back')}${isAdmin?btn('繼續刪除','delete-event',key,'danger'):''}</div></div>`;
 const options=content.options||[],orders=content.orders||[];
 const eatingOrders=orders.filter(order=>!isNoMeal(order));
 const candidateIds=new Set(options.map(option=>option.id));
 const votes=(content.votes||[]).filter(vote=>candidateIds.has(vote.option));
 const categories=[...new Set(options.map(categoryOf).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-TW'));
 if(r.type==='list'&&categoryFilter&&!categories.includes(categoryFilter))categoryFilter='';
 const locations=options.map(regionParts);
 const cities=uniqueSorted(locations.map(([city])=>city));
 if(r.type==='list'&&cityFilter&&!cities.includes(cityFilter))cityFilter='';
 const districts=uniqueSorted(locations.filter(([city])=>!cityFilter||city===cityFilter).map(([,district])=>district));
 if(r.type==='list'&&districtFilter&&!districts.includes(districtFilter))districtFilter='';
 const visible=r.type==='list'?filteredSharedOptions(options):options;
 const drawCount=r.type==='list'?availableDrawStores(key,visible.filter(option=>option.closed!==true&&option.disposition!=='archive')).length:0;
 const canEditMenus=isAdmin&&['ordering','closed','cancelled'].includes(r.status);
 const menus=eventMenuPhotos(r);
 const picked=options.find(option=>option.id===r.winner);
 const canAdd=r.type==='list'?(isAdmin||member?.role==='edit'):r.status==='voting';
 const tied=options.filter(option=>votes.filter(vote=>vote.option===option.id).length===Math.max(0,...options.map(o=>votes.filter(v=>v.option===o.id).length)));
 return `<div class="card"><div class="between"><h2>${e(r.name)}</h2>${btn('返回','room-back','','plain')}</div>
 <p>${r.type==='event'?e(eventDate(r.when))+'　':''}${e(member.nick)}</p><div class="row">${btn('分享邀請','share',key)}${r.type==='list'?btn('成員名單','list-members',key):''}${isAdmin?btn('管理恢復碼','show-recovery',key):''}${r.type==='list'?btn('退出清單','leave-list',key,'danger'):''}</div></div>
 ${picked&&(!r.shop||r.shop===picked.name)?`<div class="card"><h2>這次吃這家</h2><b>${e(picked.name)}</b>${maps(picked)}</div>`:''}
 ${r.type==='event'&&isAdmin?`<div class="row">${btn('編輯活動','event-info')}${btn('應填名單','edit-event-roster',key)}${btn('刪除活動','delete-event',key,'danger')}${!['closed','cancelled'].includes(r.status)?btn('取消活動','cancel-event','','danger'):''}${r.status==='voting'&&tied.length>1&&votes.length?btn('平票抽一家','tiebreak',tied.map(x=>x.id).join(',')):''}
 ${r.status==='voting'||r.status==='chosen'?btn('開放點餐','menu-form') : ''}
 ${r.status==='closed'&&member?.role==='admin'?btn('重新開放點餐','reopen-orders',key,'primary'):''}
 ${r.status==='ordering'?btn('截止點餐','finish-orders','','danger'):''}</div>`:''}
 ${r.status==='ordering'||r.status==='closed'||r.status==='cancelled'?`<section class="card"><div class="menu-section-heading"><h2>${r.status==='cancelled'?'活動已取消':r.status==='closed'?'點餐已截止':'看菜單・填點餐'}</h2>${canEditMenus?btn(editingMenus?'完成':'編輯','toggle-menu-edit',key):''}</div><p>${e(r.shop)}</p>
 ${menus.length?`<div class="event-menu-strip" aria-label="菜單照片">${menus.map((menu,i)=>`<div class="menu-tile"><button class="plain menu-preview" data-action="zoom-menu" data-value="${e(menu.id)}"><img class="menu-photo" alt="放大菜單第 ${i+1} 張" src="${e(menu.photo)}"></button>
 ${canEditMenus&&editingMenus&&r.status!=='cancelled'?`<div class="row menu-photo-actions">${btn('換照片','edit-menu-photo',menu.id)}${btn('刪除','delete-menu-photo',menu.id,'danger')}</div>`:''}</div>`).join('')}</div>`:textMenuPreview(r)}
 <div class="row menu-room-actions">${canEditMenus&&editingMenus&&r.status!=='cancelled'&&menus.length<5?btn('新增菜單照片','edit-menu-photo'):''}
 ${isAdmin&&['ordering','closed'].includes(r.status)?btn('點餐提醒','edit-order-reminder',key):''}
 ${isAdmin&&['ordering','closed'].includes(r.status)?btn('編輯品項','edit-menu-items',key):''}
 ${r.type==='event'&&r.shop?btn('複製開新團','copy-event-form',key):''}
 ${canEditMenus&&editingMenus&&menus.length&&['closed','cancelled'].includes(r.status)?btn('清除菜單照片','clear-room-menus',key,'danger'):''}
 ${r.status==='ordering'?btn('＋ 新增點餐','edit-order','','primary'):''}</div>
 <div class="menu-section-heading"><h3>點餐名單 · 按人看</h3>${eatingOrders.length?btn('複製點餐名單','copy-orders'):''}</div>${isAdmin?rosterProgress(r,orders):''}${stockWarnings(r,orders,isAdmin)}${eatingOrders.length?btn('按品項看','order-totals',key):''}${orders.map(order=>`<div class="row event-order"><p class="order"><b>${e(order.nick)}</b>　${e(order.text)}</p>${r.status==='ordering'&&ownsOrder(order)?btn('編輯','edit-order',order.id)+btn('移除','delete-order',order.id,'danger'):''}</div>`).join('')||'<p>還沒有人點餐。</p>'}</section>`:''}
 ${r.type==='list'?`
 ${canAdd?`<div class="row shared-tools">${btn('＋ 加店','option-form','','primary')}${btn('匯入共同清單','shared-import-form',key)}${btn('管理分類','manage-categories',key)}</div>`:''}
 <div class="shared-filters">
 <label class="shared-category">分類<select id="shared-category-filter"><option value="">所有分類</option>${categories.map(category=>`<option value="${e(category)}"${category===categoryFilter?' selected':''}>${e(category)}</option>`).join('')}</select></label>
 ${cities.length||districts.length?`<div class="shared-region-line" aria-label="區域篩選">
 <select id="shared-city-filter" aria-label="縣市或城市"><option value="">所有城市</option>${cities.map(city=>`<option value="${e(city)}"${city===cityFilter?' selected':''}>${e(city)}</option>`).join('')}</select>
 <select id="shared-district-filter" aria-label="行政區"><option value="">所有行政區</option>${districts.map(district=>`<option value="${e(district)}"${district===districtFilter?' selected':''}>${e(district)}</option>`).join('')}</select>
 </div>`:''}
 <div class="row" aria-label="用餐狀態">${listFilters.map(([filter,label])=>btn(label,'shared-filter',filter,eatenFilter===filter?'primary':'light')).join('')}</div>
 ${['archive','closed'].includes(eatenFilter)?'':`<div class="row shared-draw-controls"><span class="sub" aria-live="polite">符合條件 ${drawCount} 家</span>${drawCount?btn('從這些店抽','draw-shared',key,'primary'):visible.length?'<span class="sub" role="status">符合條件的店家都暫停抽選了。</span>':(categoryFilter||cityFilter||districtFilter||eatenFilter!=='all')?btn('清除條件','reset-shared-conditions'):''}${drawPauseManagerButton(key,options,key,'shared-draw-pauses')}</div>`}
 </div>
 ${drawLogPanel(key)}
 ${visible.map(option=>optionCard(option,votes,r.status,isAdmin,r.type)).join('')||'<p class="empty">這個篩選下沒有店家。</p>'}`
 :eventVotingPanel(visible,votes,r.status,isAdmin)}`;
}
function eventVotingPanel(options,votes,status,isAdmin){
 const voting=status==='voting';
 if(!voting&&!options.length)return '';
 const mine=options.find(option=>option.id===votes.find(vote=>vote.id===myUid)?.option);
 const expanded=votePanelOverride?.status===status?votePanelOverride.open:voting&&!mine;
 const summary=voting?(mine?'已投：'+mine.name:'尚未投票'):'投票已結束';
 const label=expanded?'收起投票':voting&&mine?'看票數／改票':voting?'展開投票':'看投票結果';
 return `<section class="event-voting" aria-label="店家投票">
  <div class="card event-voting-header">
   <div class="event-voting-title"><h3>店家投票</h3><span class="sub">${e(summary)} · ${options.length} 家候選</span></div>
   <div class="row event-voting-tools">
    ${voting?btn('＋ 提名店家','option-form','','primary'):''}
    ${options.length?`<button type="button" class="light" data-action="toggle-voting" aria-expanded="${expanded}" aria-controls="event-vote-options">${e(label)}</button>`:''}
   </div>
  </div>
  ${options.length?`<div id="event-vote-options"${expanded?'':' hidden'}>${options.map(option=>optionCard(option,votes,status,isAdmin,'event')).join('')}</div>`:''}
 </section>`;
}
async function menuImage(file) {
 if(!(file instanceof File)||!file.size)return '';
 if(!file.type.startsWith('image/')||file.size>20e6)throw Error('請選擇 20 MB 以下的圖片。');
 const bitmap=await createImageBitmap(file);
 try {
  const canvas=document.createElement('canvas'), scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d');
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const url=canvas.toDataURL('image/jpeg',.82);
  if(url.length>720000)throw Error('菜單照片細節太多，請裁切成菜單區域後再試。');
  return url;
 }finally{bitmap.close();}
}
function roomForm(type) {
 modal(title(type==='list'?'新增共享清單':'建立揪吃活動')+`<form data-form="create-room" data-id="${type}"><label>名稱<input name="name" maxlength="80" required></label><label>你的暱稱<input name="nick" maxlength="30" required></label>${type==='event'?'<label>日期與時間（台灣時間）<input name="when" type="datetime-local"></label>':'<label>邀請者權限<select name="mode"><option value="read">可以查看</option><option value="edit">可以一起新增或移除</option></select></label>'}${type==='event'?rosterFields():''}<button class="primary">建立</button></form>`);
}
export function regionFields(option,options) {
 const [city,district]=regionParts(option);
 const cities=uniqueSorted([...taiwanCities,...options.map(x=>regionParts(x)[0])]);
 return `<div class="shared-region-line">
 <label>縣市／城市<input name="city" maxlength="39" list="city-options" value="${e(city)}" placeholder="例如台北市"></label>
 <label>行政區<input name="district" maxlength="40" list="district-options" value="${e(district)}" placeholder="例如中山區"></label>
 </div><datalist id="city-options">${optionsHtml(cities)}</datalist><datalist id="district-options">${districtOptions(city,options)}</datalist>`;
}
function sharedFields(option={}) {
 const options=content.options||[];
 const categories=[...new Set(options.map(categoryOf).filter(Boolean))];
 const current=categoryOf(option);
 return `<label>分類<select name="category-choice"><option value="">未分類</option>${categories.map(category=>`<option value="existing:${e(category)}"${category===current?' selected':''}>${e(category)}</option>`).join('')}<option value="new">＋ 新增分類</option></select></label>
 <label class="new-category-field" hidden>新分類名稱<input name="new-category" maxlength="60" disabled></label>
 ${regionFields(option,options)}`;
}
function categoryChoice(fields) {
 const choice=fields['category-choice'];
 if(choice==='new')return required(fields['new-category'],'分類名稱');
 return choice?.startsWith('existing:')?choice.slice('existing:'.length):'';
}
function categoryManager(key) {
 const counts=new Map();
 for(const option of content.options||[]){
  const category=categoryOf(option);
  if(category)counts.set(category,(counts.get(category)||0)+1);
 }
 const categories=uniqueSorted([...counts.keys()]);
 modal(title('管理分類')+ (categories.map(category=>{
  const target=key+':'+category;
  return `<div class="card between"><div><b>${e(category)}</b><br><small>${counts.get(category)} 家店</small></div>
  <div class="row">${btn('改名','rename-category-form',target)}${btn('刪除分類','remove-category',target,'danger')}</div></div>`;
 }).join('')||'<p class="empty">還沒有分類。新增或編輯店家時可以新增分類。</p>'));
}
function optionForm() {
 modal(title('加入店家')+`<form data-form="add-option" data-id="${e(active)}" >${roomState?.type==='list'?restaurantLinkFields('',(content.options||[]).filter(option=>option.author===myUid)):''}<label>從我的清單挑選<select name="source"><option value="">手動輸入</option>${stores().filter(store=>store.closed!==true).map(store=>`<option value="${e(store.id)}">${e(store.name)}</option>`).join('')}</select></label><label>店名<input name="name" maxlength="80"></label><label>Google Maps 連結<input type="url" name="map"></label>${roomState?.type==='list'?sharedFields():''}<label>分享備註<textarea name="note" maxlength="350"></textarea></label><button class="primary">加入</button></form>`);
}
function required(value,label) {
 const clean=value?.trim();
 if(!clean)throw Error('請填'+label+'。');
 return clean;
}
async function clearMenuPhotos(f,db,key) {
 const roomRef=f.doc(db,'rooms',key);
 const snap=await f.getDocFromServer(roomRef);
 const room=snap.data();
 if(!room||room.type!=='event'||!['closed','cancelled'].includes(room.status))throw Error('只可清除已結束活動的菜單。');
 if(!confirm(`清除「${room.name}」的所有菜單照片？照片無法復原，活動和點餐名單會保留。`))return false;
 const batch=f.writeBatch(db);
 for(const slot of menuSlots)batch.delete(f.doc(db,'rooms',key,'menus',slot));
 if(room.menu)batch.update(roomRef,{menu:''});
 await batch.commit();
 return true;
}
async function menuManager() {
 const ctx=await connect(),account=await google(ctx),{f,backupDb:db}=ctx;
 const permission=await f.getDocFromServer(f.doc(db,'menuManagers',account.uid));
 if(permission.data()?.enabled!==true){
  modal(title('菜單空間管理')+`<p>此 Google 帳號尚未開通菜單管理。你的管理員 UID 如下。</p><input aria-label="管理員 UID" readonly value="${e(account.uid)}">`);
  return;
 }
 const snap=await f.getDocsFromServer(f.query(f.collection(db,'rooms'),f.where('status','in',['closed','cancelled'])));
 const entries=snap.docs.map(doc=>({id:doc.id,...doc.data()})).sort((a,b)=>(b.when||'').localeCompare(a.when||''));
 modal(title('菜單空間管理')+'<p>清理已結束活動的菜單照片。活動日期與點餐名單會保留。</p>'+
  (entries.map(room=>`<div class="card between"><div><b>${e(room.name)}</b><br><small>${e(eventDate(room.when))}</small></div>${btn('清除照片','manager-clear-menus',room.id,'danger')}</div>`).join('')||'<p>目前沒有已結束的活動。</p>'));
}
const rosterKey='eat-today-common-rosters';
const commonRosters=()=>{
 try{return JSON.parse(localStorage.getItem(rosterKey)||'{}');}catch{return {};}
};
function rosterNames(value='') {
 return [...new Set(value.split(/\r?\n/).map(name=>name.trim()).filter(Boolean))];
}
function rosterText(value='') {
 const names=rosterNames(value);
 if(names.length>200||names.some(name=>name.length>30))throw Error('每團最多 200 個名單姓名，每個最多 30 字。');
 return names.join('\n');
}
function rosterFields(current='') {
 return `<details${current?' open':''}><summary>應填名單</summary>
 <label>帶入常用名單<select data-roster-template><option value="">選擇常用名單</option>${Object.entries(commonRosters()).map(([key,list])=>`<option value="${e(key)}">${e(list.name)}</option>`).join('')}</select></label>
 <label>當次名單（每行一人，留空可自由填單）<textarea name="roster" rows="5" maxlength="6200">${e(current)}</textarea></label></details>`;
}
function rosterReply(room,orders) {
 const names=rosterNames(room.roster);
 const diners=new Set(orders.filter(order=>!isNoMeal(order)).map(order=>order.nick.trim()));
 const skipped=new Set(orders.filter(isNoMeal).map(order=>order.nick.trim()));
 return {names,ordered:names.filter(name=>diners.has(name)),notEating:names.filter(name=>!diners.has(name)&&skipped.has(name)),pending:names.filter(name=>!diners.has(name)&&!skipped.has(name))};
}
function rosterProgress(room,orders) {
 const {names,ordered,notEating,pending}=rosterReply(room,orders);
 if(!names.length)return '';
 return `<details open><summary>已回覆 ${ordered.length+notEating.length}／${names.length} 人</summary>
 <p>已點餐：${ordered.length} 人</p><p>今天不吃：${notEating.length} 人${notEating.length?' · '+notEating.map(e).join('、'):''}</p>
 <p>${pending.length?'尚未回覆（'+pending.length+' 人）：'+pending.map(e).join('、'):'名單上的人都已回覆'}</p></details>`;
}
function orderNameInput(nick,order) {
 const names=rosterNames(roomState?.roster);
 if(!names.length)return `<label>用餐人名<input name="nick" maxlength="30" required value="${e(nick)}"></label>`;
 if(order&&!names.includes(nick))names.push(nick);
 return `<label>用餐人名<select name="nick" required><option value="">選擇自己或要代填的同事</option>${names.map(name=>`<option value="${e(name)}"${name===nick?' selected':''}>${e(name)}</option>`).join('')}</select></label>`;
}
function eventMenuPhotos(room) {
 return [...(room?.menu?[{id:'legacy',photo:room.menu}]:[]),...(content.menus||[])];
}
function orderReminderField(value='') {
 return `<label>點餐提醒（選填）<textarea name="orderReminder" maxlength="300" rows="2" placeholder="例如：飲料請填甜度、冰塊；便當請註明飯多或飯少">${e(value)}</textarea></label>`;
}
function orderReminderDisplay(value) {
 return value?`<div class="card" style="white-space:pre-wrap;overflow-wrap:anywhere"><b>點餐提醒</b><br>${e(value)}</div>`:'';
}
function orderMenuPhotos() {
 const photos=eventMenuPhotos(roomState);
 if(!photos.length)return '';
 return `<section aria-label="對照菜單">
 <div class="between"><b>菜單照片</b><small>${photos.length>1?'左右滑動 · 點圖放大':'點圖放大'}</small></div>
 <div class="event-menu-strip">${photos.map((menu,i)=>`<div class="menu-tile" style="flex-basis:${photos.length>1?'87%':'100%'}">
 <button class="plain menu-preview" data-action="zoom-menu" data-value="${e(menu.id)}"><img class="menu-photo" style="height:clamp(150px,32dvh,240px)" alt="放大第 ${i+1} 張菜單" src="${e(menu.photo)}"></button></div>`).join('')}</div></section>`;
}
function menuLines(items='') {
 return [...new Set(items.split(/\r?\n/).map(line=>line.trim()).filter(Boolean))];
}
function currentMenu(room=roomState) {
 try{return menuConfig(room?.menuItems,room?.orderOptions);}
 catch{return [];}
}
const usedMains=()=>countMains((content.orders||[]).flatMap(order=>orderLines(order.lines)));
function textMenuPreview(room) {
 const mains=currentMenu(room);
 if(!mains.length)return '';
 const groups=new Map(mains.flatMap(main=>main.groups).map(group=>[group.name,group]));
 return `<section class="card" aria-label="文字菜單">
 <h3>文字菜單</h3><ul>${mains.map(main=>`<li><b>${e(main.name)}</b>${main.groups.length?`<br><small>${e(main.groups.map(group=>group.name).join('・'))}</small>`:''}</li>`).join('')}</ul>
 ${[...groups.values()].map(group=>`<p><b>${e(group.name)}</b>　${e(group.choices.join('、'))}</p>`).join('')}
 </section>`;
}
function menuPicker() {
 const items=currentMenu(),used=usedMains();
 if(!items.length)return '';
 return `<section><label>搜尋品項<input id="menu-item-search" type="search"></label>
 <div class="menu-item-options" style="max-height:13rem;overflow:auto">${items.map(item=>{
  const left=item.limit===null?null:Math.max(0,item.limit-(used.get(item.name)||0));
  return `<div data-menu-item class="row" style="margin:4px 0">${left===0?`<button class="light" type="button" disabled>${e(item.name)} · 已點滿</button>`:btn('＋ '+item.name,'configure-order-main',item.name)}${left>0?`<small>剩 ${left} 份</small>`:''}</div>`;
 }).join('')}</div><div data-order-config></div></section>`;
}
function peopleLabel(group) {
 return [...group.people].map(([name,qty])=>qty===1?name:name+' ×'+qty).join('、');
}
function stockWarnings(room,orders,isAdmin) {
 if(!isAdmin)return '';
 const used=countMains(orders.flatMap(order=>orderLines(order.lines)));
 return currentMenu(room).filter(item=>item.limit!==null&&(used.get(item.name)||0)>item.limit)
  .map(item=>`<p role="status">${e(item.name)} 超出 ${used.get(item.name)-item.limit} 份，請和點餐人確認。</p>`).join('');
}
function itemSummary(room,orders) {
 const {variants,mains,sides,manual}=totals(orders);
 const rows=(title,groups)=>groups.size?[title,...[...groups.values()].map(group=>group.label+' ×'+group.qty+'｜'+peopleLabel(group)),'']:[];
 return [room.name,room.shop,'',...rows('套餐／口味明細',variants),...rows('主餐統計',mains),...(sides.size?['附餐統計',...[...sides].flatMap(([name,items])=>rows(name,items))]:[]),...(manual.length?['手填點單',...manual.map(x=>x.nick+'：'+x.text)]:[])].filter(x=>x!==undefined).join('\n');
}
function showItemTotals(key) {
 if(active!==key||!roomState)return;
 const orders=content.orders||[],{variants,mains,sides,manual}=totals(orders),used=usedMains();
 const menu=currentMenu();
 const section=(heading,groups,follow=false)=>groups.size?`<section class="card"><h3>${heading}</h3>${[...groups.values()].map(group=>{
  const line=group.line, main=menu.find(item=>item.name===line.main);
  let available=Boolean(main);
  try{validateLine(line,menu);}catch{available=false;}
  const full=main?.limit!==null&&main?.limit!==undefined&&(used.get(line.main)||0)>=main.limit;
  return `<p><b>${e(group.label)} ×${group.qty}</b><br><small>${e(peopleLabel(group))}</small>
  ${follow&&roomState.status==='ordering'&&available?(full?' · 已點滿':btn('跟點＋1','follow-order',variantKey(line))):''}</p>`;
 }).join('')}</section>`:'';
 modal(title('按品項看')+btn('複製統整結果','copy-order-totals')+section('套餐／口味明細',variants,true)+section('主餐統計',mains)+ (sides.size?`<section aria-label="附餐統計"><h3>附餐統計</h3>${[...sides].map(([name,items])=>section(e(name),items)).join('')}</section>`:'')+
  (manual.length?`<section class="card"><h3>手填點單</h3>${manual.map(order=>`<p class="order"><b>${e(order.nick)}</b>　${e(order.text)}</p>`).join('')}</section>`:''));
}
function renderMenuEditor(node,{mains,groups}) {
 node.innerHTML=`<div class="between"><h3>主餐</h3>${btn('＋ 新增主餐','menu-add-main')}</div>
 ${mains.length?'':'<p class="sub">先新增品項，例如雞腿飯或波霸紅茶拿鐵。</p>'}
 ${mains.map((main,i)=>`<fieldset data-editor-main class="store-checks card"><legend>主餐 ${i+1}</legend>
 <label>品項名稱<input data-name maxlength="120" required value="${e(main.name)}"></label>
 <label>限量（留空不限量）<input data-limit type="number" min="0" max="10000" step="1" value="${e(main.limit??'')}"></label>
 ${groups.length?`<details><summary>適用選項 · ${main.groups.length} 組</summary><div class="row">${groups.map((group,g)=>`<label class="check"><input data-group-index="${g}" type="checkbox"${main.groups.includes(g)?' checked':''}><span data-group-label="${g}">${e(group.name||'選項 '+(g+1))}</span></label>`).join('')}</div></details>`:''}
 ${btn('移除主餐','menu-remove-main',i,'danger')}</fieldset>`).join('')}
 <div class="between"><h3>附餐及口味</h3>${btn('＋ 新增選項組','menu-add-group')}</div>
 <div class="row">${btn('＋ 甜度／冰塊','insert-order-group','drink')}${btn('＋ 飯量','insert-order-group','rice')}${btn('＋ 配餐／飲料','insert-order-group','combo')}</div>
 ${groups.map((group,i)=>`<fieldset data-editor-group class="store-checks card"><legend>選項組 ${i+1}</legend>
 <label>選項名稱<input data-name maxlength="50" required value="${e(group.name)}" placeholder="例如飲料"></label>
 <label>類型<select data-kind><option${group.kind==='附餐'?' selected':''}>附餐</option><option${group.kind==='口味'?' selected':''}>口味</option></select></label>
 <div class="split"><label>最少選幾項<input data-min type="number" min="0" max="8" required value="${e(group.min)}"></label>
 <label>最多選幾項<input data-max type="number" min="1" max="8" required value="${e(group.max)}"></label></div>
 <div class="between"><label for="menu-choices-${i}">可點選的內容（每行一個）</label>${btn('清空內容','menu-clear-choices',i)}</div>
 <textarea id="menu-choices-${i}" data-choices rows="3" required placeholder="每行輸入一個選項">${e(group.choices.join('\n'))}</textarea>
 ${btn('移除選項組','menu-remove-group',i,'danger')}</fieldset>`).join('')}`;
}
function readMenuEditor(node) {
 const val=(row,field)=>row.querySelector('[data-'+field+']').value.trim();
 return {
  mains:[...node.querySelectorAll('[data-editor-main]')].map(row=>({name:val(row,'name'),limit:val(row,'limit'),groups:[...row.querySelectorAll('[data-group-index]:checked')].map(input=>Number(input.dataset.groupIndex))})),
  groups:[...node.querySelectorAll('[data-editor-group]')].map(row=>({name:val(row,'name'),kind:val(row,'kind'),min:val(row,'min'),max:val(row,'max'),choices:menuLines(val(row,'choices'))}))
 };
}
function serializeMenuEditor({mains,groups}) {
 if(mains.some(main=>!main.name||/[|｜]/.test(main.name))||groups.some(group=>!group.name||/[|｜、,，]/.test(group.name)||group.choices.some(choice=>choice.startsWith('#'))))throw Error('請填寫名稱，名稱中請勿使用分隔符號。');
 const items=mains.map(main=>[main.name,main.limit,main.groups.map(i=>groups[i].name).join('、')||'-'].join('｜')).join('\n');
 const options=groups.flatMap(group=>['#'+[group.name,group.min,group.max,group.kind].join('｜'),...group.choices]).join('\n');
 if(mains.length>200||items.length>12000||options.length>12000)throw Error('最多 200 個主餐，菜單文字過長請分批整理。');
 menuConfig(items,options,true);
 return {menuItems:items,orderOptions:options};
}
document.addEventListener('input',event=>{
 const group=event.target.closest?.('[data-editor-group]');
 if(!group||!event.target.matches('[data-name]'))return;
 const editor=group.closest('[data-menu-editor]');
 const index=[...editor.querySelectorAll('[data-editor-group]')].indexOf(group);
 for(const label of editor.querySelectorAll('[data-group-label="'+index+'"]'))label.textContent=event.target.value.trim()||'選項 '+(index+1);
});
const activeOrderForm=()=>document.querySelector('form[data-form="order-form"]');
function renderDraft(form,rows) {
 form.elements.lines.value=JSON.stringify(rows);
 form.querySelector('[data-order-draft]').innerHTML=rows.map((line,i)=>`<div class="row" style="margin:5px 0"><b>${e(variantLabel(line))} ×${line.qty}</b>
 ${btn('−','draft-minus',i)}${btn('＋','draft-plus',i)}${btn('改口味／附餐','draft-edit',i)}</div>`).join('');
}
function configureMain(form,item,previous,index=-1) {
 const node=form.querySelector('[data-order-config]');
 if(!node)return;
 node.dataset.main=item.name;node.dataset.index=index;
 node.innerHTML=`<div class="card"><b>${e(item.name)}</b>${item.groups.map((group,i)=>`<fieldset class="order-choice-group" data-choice-group="${i}"><legend>${e(group.name)}（${group.min?group.min===group.max?'選 '+group.min+' 項':'選 '+group.min+'–'+group.max+' 項':'選填，最多 '+group.max+' 項'}）</legend>
 <div class="order-choice-list">${group.choices.map(choice=>`<label class="order-choice"><input type="${group.max===1&&group.min===1?'radio':'checkbox'}" name="choice-${i}" value="${e(choice)}"${previous?.choices.some(x=>x.group===group.name&&x.item===choice)?' checked':''}><span>${e(choice)}</span></label>`).join('')}</div></fieldset>`).join('')}
 ${btn(index<0?'加入點單':'套用更改','apply-order-main','','primary')}${btn('取消','cancel-order-config')}</div>`;
 node.scrollIntoView({block:'nearest'});
}
function showOrder(order,follow) {
 const nick=order?.nick??((content.orders||[]).some(ownsOrder)?'':member.nick);
 const draft=order?orderLines(order.lines):follow?[{...follow,qty:1}]:[];
 const skipping=Boolean(order&&isNoMeal(order));
 modal(title(order?'編輯點餐':'新增點餐')+`<form data-form="order-form" data-id="${e(active+':'+(order?.id||''))}">${orderMenuPhotos()}${orderNameInput(nick,order)}<label class="order-choice"><input type="checkbox" name="optOut" value="1"${skipping?' checked':''}><span>今天不吃</span></label><div data-meal-fields${skipping?' hidden':''}>${menuPicker()}${orderReminderDisplay(roomState.orderReminder)}
 <input type="hidden" name="lines"><div data-order-draft></div><label>手填餐點／備註<textarea name="text" maxlength="400">${e(skipping?'':order?.lines?order.manual||'':order?.text||'')}</textarea></label></div><button class="primary" data-order-save>${skipping?'確認今天不吃':'儲存點單'}</button></form>`);
 const form=activeOrderForm();if(form)renderDraft(form,draft);
}
document.addEventListener('input',event=>{
 if(event.target.name==='optOut'&&event.target.form?.matches('[data-form="order-form"]')){
  const form=event.target.form, skipping=event.target.checked;
  form.querySelector('[data-meal-fields]').hidden=skipping;
  form.querySelector('[data-order-save]').textContent=skipping?'確認今天不吃':'儲存點單';
  return;
 }
 if(event.target.hasAttribute('data-roster-template')){
  const value=commonRosters()[event.target.value]?.names;
  if(value!==undefined){
   const field=event.target.form.elements.roster;
   if(!field.value.trim()||confirm('用這份常用名單取代表單中的當次名單？'))field.value=value;
   event.target.value='';
  }
  return;
 }
 if(event.target.id!=='menu-item-search')return;
 const keyword=event.target.value.trim().toLowerCase();
 for(const row of event.target.form.querySelectorAll('[data-menu-item]')){
  row.hidden=!row.textContent.toLowerCase().includes(keyword);
 }
});
export async function roomAction(action,value,fields) {
 if(action==='toggle-voting'){
  const toggle=document.querySelector('[data-action="toggle-voting"]');
  if(!toggle||roomState?.type!=='event')return;
  votePanelOverride={status:roomState.status,open:toggle.getAttribute('aria-expanded')!=='true'};
  refreshRooms();
  document.querySelector('[data-action="toggle-voting"]')?.focus({preventScroll:true});
  return;
 }
 if(action==='menu-manager'){await menuManager();return;}
 if(action==='manager-clear-menus'){
  const ctx=await connect();
  await google(ctx);
  if(await clearMenuPhotos(ctx.f,ctx.backupDb,value))notify('菜單照片已清除');
  return;
 }
 if(action==='clear-room-menus'){
  if(active!==value||member?.role!=='admin')throw Error('請重新開啟活動。');
  const ctx=await connect();await user(ctx);
  if(await clearMenuPhotos(ctx.f,ctx.db,value))notify('菜單照片已清除');
  return;
 }
 if(action==='room-back'){release();backFromRoom();return;}
 if(action==='open-room'){eventIndexLoaded=false;editRoom(value);return;}
 if(action==='room-retry'){await watch(value,true);return;}
 if(action==='new-room'){roomForm(value);return;}
 if(action==='share-draw-result'){
  const winner=content.options?.find(item=>item.id===value);
  if(roomState?.type==='list'&&winner)shareDrawCard({name:winner.name,option:winner.id});
  return;
 }
 if(action==='share-draw-plan'){
  if(roomState?.type!=='list'||!token.test(value))return;
  const room=active,{f,db}=await connect();
  const snap=await f.getDoc(f.doc(db,'rooms',room,'drawLog',value));
  if(active!==room)return;
  if(!snap.exists())throw Error('找不到這筆抽選紀錄。');
  shareDrawCard(snap.data());return;
 }
 if(action==='copy-draw-map'){
  if(!drawShare)return;
  try{await navigator.clipboard.writeText(drawShare.map);notify('已複製 Google Maps');}
  catch{const field=document.getElementById('draw-card-map');field?.focus();field?.select();notify('請長按複製地圖連結');}
  return;
 }
 if(action==='send-draw-card'){
  if(!drawShare)return;
  const current=drawShare,blob=await current.photo;
  if(!blob||drawShare!==current)return;
  const file=new File([blob],'今天抽到.png',{type:'image/png'});
  const payload={files:[file]};
  if(navigator.canShare?.(payload)){
   try{await navigator.share({...payload,text:current.map});return;}
   catch(error){if(error.name==='AbortError')return;}
  }
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=file.name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);notify('圖片已下載，可在 LINE 傳送');
  return;
 }
 if(action==='edit-shared-rating'){
  const option=content.options?.find(item=>item.id===value);
  if(!member||roomState?.type!=='list'||!option||!token.test(value))return;
  const room=active,uid=myUid,{f,db}=await connect();
  const snap=await f.getDocFromServer(f.doc(db,'rooms',room,'ratings',ratingID(value,uid)));
  if(active!==room||!member)return;
  const score=snap.exists()?snap.data().score:0;
  modal(title('我的店家評分')+`<p><b>${e(option.name)}</b></p>
   <form data-form="save-shared-rating" data-id="${e(room+':'+value)}">
    <fieldset class="shared-stars" data-star-picker><legend>給這家店幾顆星？</legend>
    <div class="rating-stars">${[1,2,3,4,5].map(n=>`<label class="rating-star" data-star-value="${n}"${n<=score?' data-filled':''}><input type="radio" name="score" aria-label="${n} 星" value="${n}"${n===score?' checked':''} required>${starShape()}</label>`).join('')}</div>
    <p class="sub" data-star-value-label aria-live="polite">${score?'已選 '+score+' 星':'點星星選分數'}</p></fieldset>
    <div class="row"><button class="primary">儲存</button>${validRating(score)?btn('移除我的評分','remove-shared-rating',room+':'+value):''}</div>
   </form>`);
  return;
 }
 if(action==='list-members'){
  if(active!==value||roomState?.type!=='list'||!member)return;
  modal(title('成員名單')+'<div id="members-list-content" aria-live="polite">載入中…</div>');
  const panel=document.getElementById('members-list-content');
  const current=()=>active===value&&panel?.isConnected&&panel.closest('dialog')?.open;
  try{
   const {f,db}=await connect();
   const collection=f.collection(db,'rooms',value,'members');
   const rows=[];let after;
   while(current()){
    const snapshot=await f.getDocsFromServer(f.query(collection,f.orderBy(f.documentId()),...(after?[f.startAfter(after)]:[]),f.limit(50)));
    if(!current())return;
    for(const doc of snapshot.docs){
     const nick=doc.data().nick;
     if(typeof nick==='string')rows.push({nick,me:doc.id===myUid});
    }
    if(snapshot.size<50)break;
    after=snapshot.docs.at(-1);
   }
   if(!current())return;
   rows.sort((a,b)=>Number(b.me)-Number(a.me)||a.nick.localeCompare(b.nick,'zh-TW'));
   panel.innerHTML=`<p class="sub">共 ${rows.length} 人</p><ul>${rows.map(item=>`<li>${e(item.nick)}${item.me?'（你）':''}</li>`).join('')}</ul>`;
  }catch{
   if(current())panel.innerHTML='<p>目前讀不到成員名單。</p>'+btn('重試','list-members',value);
  }
  return;
 }
 if(action==='edit-draw-plan'){
  if(!listEditor()||!token.test(value))return;
  const room=active, {f,db}=await connect();
  const snap=await f.getDoc(f.doc(db,'rooms',room,'drawLog',value));
  if(active!==room||!listEditor())return;
  if(!snap.exists())throw Error('找不到這筆抽選紀錄。');
  const entry=snap.data();
  modal(title('約時間／訂位')+`<p><b>${e(entry.name)}</b></p><p class="sub">只更新共同清單的紀錄，不會建立揪吃。</p>
   <form data-form="save-draw-plan" data-id="${e(room+':'+value)}">
    <label>約定時間（台灣時間）<input name="when" type="datetime-local" value="${e(entry.when?.replace(' ','T')||'')}"></label>
    <label class="check"><input name="reserved" type="checkbox" ${entry.reserved?'checked':''}>已訂位</label>
    <button class="primary">儲存</button>
   </form>`);
  return;
 }
 if(action==='toggle-draw-log'){
  if(active!==value||roomState?.type!=='list')return;
  drawLogOpen=!drawLogOpen;
  if(drawLogOpen)watchDrawLog(value,await connect());
  refreshRooms();
  document.querySelector('[data-action="toggle-draw-log"]')?.focus();
  return;
 }
 if(action==='shared-filter'){
  if(roomState?.type==='list'&&listFilters.some(([key])=>key===value)){eatenFilter=value;refreshRooms();}
  return;
 }
 if(action==='shared-review-form'){
  const option=content.options?.find(item=>item.id===value);
  if(!listEditor()||!option)return;
  modal(title(option.name)+`<form data-form="save-shared-review" data-id="${e(active+':'+value)}"><label>評論備註<textarea name="review" maxlength="1000">${e(review(option))}</textarea></label><button class="primary">儲存評論</button></form>`);
  return;
 }
 if(action==='event-info'){
  if(roomState?.type!=='event'||member?.role!=='admin')return;
  modal(title('編輯揪吃')+`<form data-form="save-event-info" data-id="${e(active)}"><label>活動名稱<input name="name" maxlength="80" required value="${e(roomState.name)}"></label>${(['ordering','closed'].includes(roomState.status)||(roomState.status==='cancelled'&&roomState.shop))?`<label>店名<input name="shop" maxlength="80" required value="${e(roomState.shop||'')}"></label>`:''}<label>日期與時間（台灣時間）<input name="when" type="datetime-local" value="${e((roomState.when||'').replace(' ','T'))}"></label><button class="primary">儲存</button></form>`);return;
 }
 if(action==='edit-option'){
  const option=content.options?.find(x=>x.id===value);
  if(!option||!(listEditor()||(roomState?.status==='voting'&&(member?.role==='admin'||option.author===myUid))))return;
  modal(title('編輯店家')+`<form data-form="save-option" data-id="${e(active+':'+value)}"><label>店名<input name="name" required maxlength="80" value="${e(option.name)}"></label><label>Google Maps 連結<input name="map" type="url" maxlength="2000" value="${e(option.map)}"></label>${listEditor()?sharedFields(option):`<label>備註<textarea name="note" maxlength="350">${e(option.note)}</textarea></label>`}<button class="primary">儲存</button></form>`);return;
 }
 if(action==='option-form'){optionForm();return;}
 if(action==='shared-import-form'){
  if(active!==value || roomState?.type!=='list' || !['admin','edit'].includes(member?.role))return;
  modal(title('匯入共同清單')+`<p>將店家加入「${e(roomState.name)}」，這份清單的成員都會看到。</p><form data-form="import-shared" data-id="${e(value)}"><label>共同清單 JSON<input type="file" name="file" accept=".json,application/json" required></label><button class="primary">檢查並匯入</button></form>`);
  return;
 }
 if(action==='join-link'){
  modal(title('貼邀請連結')+'<form data-form="join-from-link"><label>邀請連結<input name="link" required></label><button class="primary">開啟</button></form>');return;
 }
 if(action==='join-from-link'){
  let key;
  try{key=new URL(fields.link.trim()).searchParams.get('join');}catch{}
  if(!token.test(key||''))throw Error('找不到有效的邀請連結。');
  close();editRoom(key);return;
 }
 if(action==='common-rosters'){
  const rows=Object.entries(commonRosters());
  modal(title('常用名單')+btn('＋ 新增名單','common-roster-form','','primary')+rows.map(([key,list])=>`<div class="card between"><b>${e(list.name)} · ${rosterNames(list.names).length} 人</b><div class="row">${btn('編輯','common-roster-form',key)}${btn('刪除','remove-common-roster',key,'danger')}</div></div>`).join(''));return;
 }
 if(action==='common-roster-form'){
  const list=commonRosters()[value];
  modal(title(list?'編輯常用名單':'新增常用名單')+`<form data-form="save-common-roster" data-id="${e(value)}"><label>名單名稱<input name="name" maxlength="40" required value="${e(list?.name||'')}"></label>
  <label>一行一個姓名<textarea name="roster" rows="10" maxlength="6200" required>${e(list?.names||'')}</textarea></label><button class="primary">儲存名單</button></form>`);return;
 }
 if(action==='save-common-roster'||action==='remove-common-roster'){
  const lists=commonRosters();
  if(action==='remove-common-roster'){
   if(!lists[value]||!confirm('刪除這份常用名單？已開團的名單會保留。'))return;
   delete lists[value];
  }else{
   const names=required(rosterText(fields.roster),'姓名');
   lists[value||id()]={name:required(fields.name,'名單名稱'),names};
  }
  localStorage.setItem(rosterKey,JSON.stringify(lists));close();roomAction('common-rosters');return;
 }
 if(action==='edit-event-roster'){
  if(active!==value||roomState?.type!=='event'||member?.role!=='admin')return;
  modal(title('應填名單')+`<form data-form="save-event-roster" data-id="${e(value)}">${rosterFields(roomState.roster)}<button class="primary">儲存當次名單</button></form>`);return;
 }
 if(action==='edit-menu-items'){
  if(active!==value||roomState?.type!=='event'||member?.role!=='admin'||!['ordering','closed'].includes(roomState.status))return;
  const groups=menuConfig('選項預覽',roomState.orderOptions)[0].groups;
  const mains=currentMenu().map(item=>({...item,groups:item.groups.map(group=>groups.findIndex(x=>x.name===group.name))}));
  modal(title('編輯菜單')+`<form data-form="save-menu-items" data-id="${e(value)}"><div data-menu-editor></div><button class="primary">儲存菜單</button></form>`);
  renderMenuEditor(document.querySelector('[data-menu-editor]'),{mains,groups});return;
 }
 if(action==='menu-clear-choices'){
  const field=document.getElementById('menu-choices-'+value);
  if(field?.closest('[data-menu-editor]')){field.value='';field.focus();}
  return;
 }
 if(['menu-add-main','menu-remove-main','menu-add-group','menu-remove-group','insert-order-group'].includes(action)){
  const editor=document.querySelector('[data-menu-editor]');if(!editor)return;
  const draft=readMenuEditor(editor),index=Number(value);
  if(action==='menu-add-main')draft.mains.push({name:'',limit:'',groups:draft.groups.map((_,i)=>i)});
  if(action==='menu-remove-main')draft.mains.splice(index,1);
  if(action==='menu-remove-group'){
   draft.groups.splice(index,1);
   for(const main of draft.mains)main.groups=main.groups.filter(i=>i!==index).map(i=>i>index?i-1:i);
  }
  const append=group=>{
   if(draft.groups.some(x=>x.name===group.name&&group.name))return;
   if(draft.groups.length>=12)throw Error('最多可新增 12 組選項。');
   const index=draft.groups.push(group)-1;
   for(const main of draft.mains)main.groups.push(index);
  };
  if(action==='menu-add-group')append({name:'',kind:'附餐',min:'1',max:'1',choices:[]});
  if(action==='insert-order-group'){
   const presets={drink:[['甜度','口味',['無糖','微糖','半糖','正常糖']],['冰塊','口味',['去冰','微冰','少冰','正常冰']]],rice:[['飯量','口味',['正常','飯少','飯多']]],combo:[['配餐','附餐',['薯條','雞塊']],['飲料','附餐',['可樂','紅茶']]]};
   for(const [name,kind,choices] of presets[value]||[])append({name,kind,choices,min:'1',max:'1'});
  }
  renderMenuEditor(editor,draft);return;
 }
 if(action==='order-totals'){showItemTotals(value);return;}
 if(action==='copy-order-totals'){await copyOrders(true);return;}
 if(action==='follow-order'){
  if(roomState?.status!=='ordering')return;
  const group=totals(content.orders||[]).variants.get(value);
  if(!group)return;
  const menu=currentMenu();validateLine(group.line,menu);
  checkStock(menu,content.orders||[],[],[{...group.line,qty:1}]);
  showOrder(null,group.line);return;
 }
 if(['configure-order-main','apply-order-main','cancel-order-config','draft-minus','draft-plus','draft-edit'].includes(action)){
  const form=activeOrderForm();if(!form||roomState?.status!=='ordering')return;
  const rows=orderLines(form.elements.lines.value),menu=currentMenu();
  const node=form.querySelector('[data-order-config]');
  const selected=rows[Number(value)];
  if(action==='cancel-order-config'){if(node)node.innerHTML='';return;}
  if(action==='configure-order-main'||action==='draft-edit'){
   const item=menu.find(item=>item.name===(action==='draft-edit'?selected?.main:value));
   if(!item)throw Error('這個主餐目前不在菜單。');
   if(action==='configure-order-main'&&!item.groups.length){
    const existing=rows.find(line=>line.main===item.name&&!line.choices.length);
    if(existing){if(existing.qty>=99)throw Error('單一組合最多 99 份。');existing.qty++;}
    else rows.push({main:item.name,qty:1,choices:[]});
    renderDraft(form,rows);return;
   }
   configureMain(form,item,action==='draft-edit'?selected:null,action==='draft-edit'?Number(value):-1);return;
  }
  if(action==='apply-order-main'){
   const item=menu.find(main=>main.name===node?.dataset.main);
   if(!item)throw Error('菜單已更新，請重新選擇。');
   const index=Number(node.dataset.index);
   const line={main:item.name,qty:index<0?1:rows[index]?.qty||1,choices:item.groups.flatMap((group,i)=>[...node.querySelectorAll('[data-choice-group="'+i+'"] input:checked')].map(input=>({group:group.name,item:input.value,kind:group.kind})))};
   validateLine(line,menu);
   if(index>=0)rows.splice(index,1);
   const same=rows.find(current=>variantKey(current)===variantKey(line));
   if(same){if(same.qty+line.qty>99)throw Error('單一組合最多 99 份。');same.qty+=line.qty;}else rows.push(line);
   node.innerHTML='';
  }else if(selected){
   if(action==='draft-plus'&&selected.qty>=99)throw Error('單一組合最多 99 份。');
   selected.qty+=action==='draft-plus'?1:-1;
   if(!selected.qty)rows.splice(Number(value),1);
  }
  renderDraft(form,rows);return;
 }
 if(action==='edit-order-reminder'){
  if(active!==value||roomState?.type!=='event'||member?.role!=='admin'||!['ordering','closed'].includes(roomState.status))return;
  modal(title('點餐提醒')+`<form data-form="save-order-reminder" data-id="${e(value)}">${orderReminderField(roomState.orderReminder)}<button class="primary">儲存提醒</button></form>`);return;
 }
 if(action==='edit-order'){
  if(roomState?.status!=='ordering')return;
  const order=content.orders?.find(x=>x.id===value&&ownsOrder(x));
  if(value&&!order)return;
  showOrder(order);return;
 }
 if(action==='copy-event-form'){
  if(active!==value||roomState?.type!=='event'||!roomState.shop||!member)return;
  modal(title('複製開新團')+`<p>餐廳 ${e(roomState.shop)}。會帶入目前還保留的菜單照片。</p>
  <form data-form="copy-event" data-id="${e(value)}"><label>新活動名稱<input name="name" maxlength="80" value="${e(roomState.name)}" required></label>
  <label>日期與時間（台灣時間）<input name="when" type="datetime-local"></label>
  ${rosterFields(roomState.roster)}${orderReminderField(roomState.orderReminder)}<button class="primary">建立新團並開放點餐</button></form>`);return;
 }
 if(action==='menu-form'){
  modal(title('開放點餐')+`<form data-form="start-orders" data-id="${e(active)}"><label>店名<input name="shop" maxlength="80" value="${e(content.options?.find(x=>x.id===roomState.winner)?.name||roomState.shop||'')}" required></label>${orderReminderField(roomState.orderReminder)}<label>菜單照片 1<input name="photo1" type="file" accept="image/*"></label><details><summary>再加菜單照片（最多 5 張）</summary>${menuSlots.slice(1).map(slot=>'<label>菜單照片 '+slot+'<input name="photo'+slot+'" type="file" accept="image/*"></label>').join('')}</details><button class="primary">開放點餐</button></form>`);return;
 }
 if(action==='edit-menu-photo'){
  if(member?.role!=='admin'||!['ordering','closed'].includes(roomState?.status))return;
  const actionTitle=value?'換菜單照片':'新增菜單照片';
  modal(title(actionTitle)+`<form data-form="save-menu-photo" data-id="${e(active+':'+value)}"><label>菜單照片<input name="photo" type="file" accept="image/*" required></label><button class="primary">儲存</button></form>`);return;
 }
 if(action==='copy-orders'){await copyOrders();return;}
 if(action==='draw-shared'){await drawShared(value);return;}
 if(['pause-shared-draw-store','shared-draw-pauses','set-shared-draw-pause','set-shared-draw-pause:undo'].includes(action)){
  if(!active||roomState?.type!=='list'||!member)return;
  const stores=content.options||[],store=stores.find(item=>item.id===value);
  if(action==='shared-draw-pauses'){if(value===active)showDrawPauses(active,stores,'set-shared-draw-pause');}
  else if(action==='pause-shared-draw-store'){if(store)showDrawPause(active,store,'set-shared-draw-pause');}
  else changeDrawPause(active,store,action.endsWith(':undo'));
  return;
 }
 if(action==='reset-shared-conditions'){
  categoryFilter='';cityFilter='';districtFilter='';eatenFilter='all';refreshRooms();return;
 }
 if(action==='manage-categories'){
  if(active===value&&listEditor())categoryManager(value);
  return;
 }
 if(action==='rename-category-form'){
  const key=value.slice(0,32),category=value.slice(33);
  if(key!==active||!listEditor()||!category)return;
  modal(title('修改分類名稱')+`<form data-form="rename-category" data-id="${e(value)}">
    <label>分類名稱<input name="name" value="${e(category)}" maxlength="60" required></label>
    <button class="primary">儲存新名稱</button></form>`);return;
 }
 if(action==='toggle-menu-edit'){
  if(active!==value||member?.role!=='admin'||!['ordering','closed','cancelled'].includes(roomState?.status))return;
  editingMenus=!editingMenus;refreshRooms();return;
 }
 if(action==='zoom-menu'){
  const menus=eventMenuPhotos(roomState);
  const index=menus.findIndex(menu=>menu.id===value);
  if(index<0)return;
  modal(title('菜單')+`<div class="menu-gallery" id="menu-gallery" tabindex="0" aria-label="菜單照片，可左右滑動">${menus.map((menu,i)=>`<figure><img alt="菜單第 ${i+1} 張" src="${e(menu.photo)}"><figcaption>${i+1} / ${menus.length}</figcaption></figure>`).join('')}</div>
  ${menus.length>1?`<div class="row menu-pager">${btn('上一張','shift-menu','-1')}${btn('下一張','shift-menu','1')}</div>`:''}`);
  const gallery=document.getElementById('menu-gallery');
  if(gallery)gallery.scrollLeft=index*gallery.clientWidth;
  return;
 }
 if(action==='shift-menu'){
  const gallery=document.getElementById('menu-gallery');
  if(gallery)gallery.scrollBy({left:gallery.clientWidth*Number(value),behavior:'smooth'});
  return;
 }
 if(action==='recover'){
  modal(title('接回管理權限')+'<form data-form="claim-room"><label>管理恢復碼<input name="code" required maxlength="32"></label><label>暱稱<input name="nick" required maxlength="30"></label><button class="primary">接回</button></form>');return;
 }
 if(['share','copy-invite-link'].includes(action)){
  if(!roomState||active!==value||!token.test(value))return;
  const url=new URL('./',location.href);url.searchParams.set('join',value);if(roomState.type==='list')url.searchParams.set('list','1');
  if(action==='share'){
   modal(title('分享邀請')+`<div class="card">
   <div class="row invite-preview"><img src="icon-food-large-192.png" width="48" height="48" alt=""><div><strong>${e(roomState.name)}</strong><br><small>今天吃什麼</small></div></div>
   <label>邀請連結<input id="invite-share-link" readonly value="${e(url.href)}"></label>
   <div class="row">${btn('複製邀請連結','copy-invite-link',value,'primary')}</div>
   </div>`);return;
  }
  try{await navigator.clipboard.writeText(url.href);notify('已複製邀請連結');}
  catch{
   const field=document.getElementById('invite-share-link');
   field?.focus();field?.select();notify('請長按邀請連結複製');
  }
  return;
 }
 const ctx=await connect(), account=await user(ctx), {f,db}=ctx, uid=account.uid;
 const root=(key)=>f.doc(db,'rooms',key);
 const recovery=(key)=>f.doc(db,'recovery',key);
 const own=(key)=>f.doc(db,'rooms',key,'members',uid);
 const child=(type,key)=>f.doc(db,'rooms',active,type,key);
 if(action==='leave-list'){
  const key=value;
  if(active!==key||roomState?.type!=='list'||!member)throw Error('請重新開啟共同清單。');
  const recoveryNote=member.role==='admin'?' 請先保留管理恢復碼，之後可以用它接回管理權限。':' 之後仍可透過邀請連結加入。';
  if(!confirm(`退出「${roomState.name}」？店家和其他成員會保留。${recoveryNote}`))return;
  await f.deleteDoc(own(key));
  forgetRoom(key);
  if(active===key){release();close();editRoom('');}
  notify('已退出共同清單');return;
 }
 if(action==='delete-event'){
  const key=value;
  if(active!==key||roomState?.type!=='event'||member?.role!=='admin')throw Error('請以主揪身分開啟活動。');
  if(roomState.status!=='deleting'){
   if(!confirm(`永久刪除「${roomState.name}」？菜單、候選店家、投票和點餐名單都會刪除。`))return;
   await f.updateDoc(root(key),{status:'deleting'});
  }
  // Keep the current administrator until the final batch so an interrupted deletion can resume.
  const paths=children.concat(['claims','members','orderLocks']);
  const collections=await Promise.all(paths.map(name=>f.getDocsFromServer(f.collection(db,'rooms',key,name))));
  for(const [index,snapshot] of collections.entries()){
   const docs=snapshot.docs.filter(doc=>paths[index]!=='members'||doc.id!==uid);
   for(let offset=0;offset<docs.length;offset+=400){
    const batch=f.writeBatch(db);
    for(const doc of docs.slice(offset,offset+400))batch.delete(doc.ref);
    await batch.commit();
   }
  }
  const final=f.writeBatch(db);
  final.delete(f.doc(db,'invites',key));
  const code=localStorage.getItem('eat-today-recovery-'+key);
  if(code&&token.test(code)){
   const savedCode=await f.getDocFromServer(recovery(code));
   if(savedCode.data()?.room===key)final.delete(recovery(code));
  }
  final.delete(own(key));
  final.delete(root(key));
  await final.commit();
  forgetRoom(key);
  localStorage.removeItem('eat-today-recovery-'+key);
  if(active===key){release();close();editRoom('');}
  notify('活動已刪除');return;
 }
 if(action==='save-event-roster'){
  if(active!==value||roomState?.type!=='event'||member?.role!=='admin')throw Error('請以主揪身分開啟活動。');
  const roster=rosterText(fields.roster);
  const removed=rosterNames(roomState.roster).filter(name=>!rosterNames(roster).includes(name)&&(content.orders||[]).some(order=>order.nick===name));
  if(removed.length&&!confirm('這次移出的姓名已有點單，原點單會保留。繼續儲存？'))return;
  await f.updateDoc(root(value),{roster});
  if(active===value)close();notify('當次名單已更新');return;
 }
 if(action==='save-menu-items'){
  if(active!==value||roomState?.type!=='event'||member?.role!=='admin'||!['ordering','closed'].includes(roomState.status))throw Error('請以主揪身分開啟活動。');
  const editor=document.querySelector('[data-menu-editor]');
  if(!editor||editor.closest('form')?.dataset.id!==value)throw Error('請重新開啟菜單。');
  await f.updateDoc(root(value),serializeMenuEditor(readMenuEditor(editor)));
  if(active===value)close();notify('品項已儲存');return;
 }
 if(action==='create-room'||action==='copy-event'){
  const isCopy=action==='copy-event';
  const name=required(fields.name,'名稱'),nick=required(isCopy?member?.nick:fields.nick,'暱稱');
  const key=id(),code=id(),type=!isCopy&&value==='list'?'list':'event',mode=fields.mode==='read'?'read':'edit';
  const when=fields.when?.replace('T',' ')||'';
  let shop='',photos=[],menuItems='',orderOptions='';
  if(isCopy){
   if(active!==value||roomState?.type!=='event')throw Error('請重新開啟原本的活動。');
   const [source,menuDocs]=await Promise.all([
    f.getDocFromServer(root(value)),
    f.getDocsFromServer(f.collection(db,'rooms',value,'menus'))
   ]);
   const original=source.data();
   if(active!==value||original?.type!=='event'||!original.shop)throw Error('找不到原本的餐廳。');
   shop=original.shop;
   menuItems=original.menuItems||'';orderOptions=original.orderOptions||'';
   photos=[original.menu,...menuDocs.docs.map(doc=>doc.data().photo)].filter(Boolean).slice(0,menuSlots.length);
  }
  const status=isCopy?'ordering':type==='list'?'list':'voting';
  const batch=f.writeBatch(db);
  batch.set(root(key),{owner:uid,name,when,type,status,winner:'',menu:'',shop,...(menuItems?{menuItems}:{}),...(orderOptions?{orderOptions}:{}),...(action==='copy-event'&&fields.orderReminder?.trim()?{orderReminder:fields.orderReminder.trim()}:{}),...(type==='event'&&fields.roster?.trim()?{roster:rosterText(fields.roster)}:{})});
  batch.set(f.doc(db,'invites',key),{name,mode});
  batch.set(own(key),{nick,role:'admin'});
  batch.set(recovery(code),{room:key,owner:uid});
  photos.forEach((photo,i)=>batch.set(f.doc(db,'rooms',key,'menus',menuSlots[i]),{photo}));
  await batch.commit();
  localStorage.setItem('eat-today-recovery-'+key,code);
  register(key,{name,type,status,when});close();editRoom(key);
  if(isCopy){
   notify(photos.length?`新團已開放點餐，已帶入 ${photos.length} 張菜單。`:'新團已開放點餐，原活動目前沒有可複製的菜單。');
  }else{
   modal(title('管理恢復碼')+`<p>換手機時可接回管理權限。請自己保留。</p><input readonly value="${code}" aria-label="管理恢復碼">`);
  }
  return;
 }
 if(action==='join-room'){
  const nick=required(fields.nick,'暱稱');
  await f.setDoc(own(value),{nick,role:inviteInfo.mode});
  close();await watch(value,true);return;
 }
 if(action==='show-recovery'){
  const existing=localStorage.getItem('eat-today-recovery-'+value);
  const code=existing||id();
  if(!existing){
   await f.setDoc(recovery(code),{room:value,owner:uid});
   localStorage.setItem('eat-today-recovery-'+value,code);
  }
  modal(title('管理恢復碼')+`<p>請自己保留。</p><input readonly value="${code}" aria-label="管理恢復碼">`);return;
 }
 if(action==='claim-room'){
  const code=fields.code.trim().toLowerCase();
  if(!token.test(code))throw Error('恢復碼格式不正確。');
  const snap=await f.getDoc(recovery(code));
  if(!snap.exists())throw Error('找不到這組恢復碼。');
  const key=snap.data().room,nick=required(fields.nick,'暱稱');
  const batch=f.writeBatch(db);
  batch.set(f.doc(db,'rooms',key,'claims',uid),{code});
  batch.set(own(key),{nick,role:'admin'});
  await batch.commit();
  localStorage.setItem('eat-today-recovery-'+key,code);
  close();await watch(key,true);editRoom(key);return;
 }
 if(['save-shared-rating','remove-shared-rating'].includes(action)){
  const [room,option]=value.split(':');
  if(active!==room||roomState?.type!=='list'||!member||!token.test(option)||!content.options?.some(item=>item.id===option))throw Error('請重新開啟這家店。');
  const ref=f.doc(db,'rooms',room,'ratings',ratingID(option,uid));
  if(action==='remove-shared-rating'){
   await f.deleteDoc(ref);
  }else{
   const score=Number(fields.score);
   if(!validRating(score))throw Error('請選 1～5 星。');
   await f.setDoc(ref,{option,score});
  }
  if(active===room){close();notify(action==='remove-shared-rating'?'已移除你的評分':'評分已儲存');}
  return;
 }
 if(action==='save-draw-plan'){
  const [room,draw]=value.split(':');
  if(active!==room||!listEditor()||!token.test(draw))throw Error('請重新開啟有編輯權限的共同清單。');
  const when=String(fields.when||'').replace('T',' ');
  if(when&&!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(when))throw Error('請填有效的約定日期和時間。');
  await f.updateDoc(f.doc(db,'rooms',room,'drawLog',draw),{when,reserved:fields.reserved==='on'});
  if(active===room){close();notify('約定已更新');}
  return;
 }
 if(action==='shared-toggle-closed'){
  const option=content.options?.find(item=>item.id===value);
  if(!listEditor()||!option)throw Error('請重新開啟有編輯權限的共同清單。');
  const closed=option.closed!==true;
  const room=active;
  if(closed&&!confirm('標為已歇業？店家會移到「已歇業」，不再參與抽選。'))return;
  await f.updateDoc(f.doc(db,'rooms',room,'options',value),{closed});
  if(active===room&&document.querySelector('#dialog[open] [data-action="shared-toggle-closed"]'))close();
  notify(closed?'已標為歇業，不再抽到這家':'已恢復營業');
  return;
 }
 if(['shared-eaten','shared-again','shared-archive','shared-unarchive','save-shared-review'].includes(action)){
  const isReview=action==='save-shared-review';
  const [room,optionId]=isReview?value.split(':'):[active,value];
  const option=content.options?.find(item=>item.id===optionId);
  if(!listEditor()||room!==active||!option)throw Error('請重新開啟共同清單。');
  let patch,message;
  if(isReview){
   patch={review:fields.review.trim()};
   message='評論已儲存';
  }else if(action==='shared-eaten'){
   if(option.disposition==='archive')return;
   patch={eaten:!eaten(option),disposition:''};
   message=patch.eaten?'已標為已食':'已標為未食';
  }else{
   const archived=option.disposition==='archive';
   if(!eaten(option)||archived!==(action==='shared-unarchive'))return;
   const disposition=action==='shared-archive'?'archive':action==='shared-again'&&option.disposition!=='again'?'again':'';
   patch={eaten:true,disposition};
   message=disposition==='archive'?'已移到「吃過就好」':disposition==='again'?'已標為可再吃':archived?'已移回已食':'已取消可再吃';
  }
  await f.updateDoc(child('options',optionId),patch);
  if(isReview&&active===room)close();
  notify(message);
  return;
 }
 if(action==='import-shared'){
  if(active!==value || roomState?.type!=='list' || !['admin','edit'].includes(member?.role))
   throw Error('請重新開啟有編輯權限的共同清單。');
  const roomName=roomState.name, file=fields.file;
  if(!file?.size || file.size>500000)throw Error('請選擇 500 KB 以下的共同清單 JSON。');
  let incoming;
  try{incoming=JSON.parse(await file.text());}catch{throw Error('無法讀取 JSON。');}
  const entries=incoming?.options;
  const validText=(text,max)=>typeof text==='string'&&Array.from(text).length<=max;
  if(incoming?.format!=='eat-today-shared-v1' || !Array.isArray(entries) || !entries.length || entries.length>200
   || !entries.every(x=>x && typeof x.id==='string' && token.test(x.id) && validText(x.name,80) && x.name.trim()
    && validText(x.map,2000) && (!x.map || mapURL(x.map)) && validText(x.note,350))
   || new Set(entries.map(x=>x.id)).size!==entries.length)throw Error('請選擇有效的共同清單匯入檔。');

  const options=f.collection(db,'rooms',value,'options');
  const existing=await f.getDocsFromServer(options);
  const existingIds=new Set(existing.docs.map(doc=>doc.id));
  const pending=entries.filter(entry=>!existingIds.has(entry.id));
  if(!pending.length){close();notify('這份檔案的店家已匯入。');return;}
  if(active!==value)throw Error('共同清單已切換，請重新匯入。');
  if(!confirm(`將 ${pending.length} 筆店家加入「${roomName}」？成員都會看見，原有店家會保留。`))return;
  const batch=f.writeBatch(db);
  for(const {id,name,map,note} of pending){
   batch.set(f.doc(options,id),{name,map,note,author:uid});
  }
  await batch.commit();
  if(active===value)close();
  notify(`已匯入 ${pending.length} 筆店家。`);
  return;
 }
 if(action==='save-event-info'||action==='cancel-event'){
  const room=action==='save-event-info'?value:active;
  if(room!==active||roomState?.type!=='event'||member?.role!=='admin')throw Error('請重新開啟揪吃活動。');
  if(action==='cancel-event'){
   if(!confirm('取消這場揪吃？活動與原有點單會保留在已結束。'))return;
   await f.updateDoc(root(room),{status:'cancelled'});notify('活動已取消');return;
  }
  const name=required(fields.name,'活動名稱'),when=fields.when.replace('T',' ');
  const batch=f.writeBatch(db);
  const shop=fields.shop===undefined?{}:{shop:required(fields.shop,'店名')};
  batch.update(root(room),{name,when,...shop});
  if(name!==roomState.name)batch.update(f.doc(db,'invites',room),{name});
  await batch.commit();if(active===room)close();return;
 }
 if(action==='rename-category'||action==='remove-category'){
  const key=value.slice(0,32),category=value.slice(33);
  if(key!==active||!listEditor()||!token.test(key)||!category)throw Error('請重新開啟共同清單。');
  const removing=action==='remove-category';
  const replacement=removing?'':required(fields.name,'分類名稱');
  if(replacement===category){close();return;}
  const options=await f.getDocsFromServer(f.collection(db,'rooms',key,'options'));
  if(active!==key)throw Error('清單已切換，請重新操作。');
  const matching=options.docs.filter(doc=>categoryOf(doc.data())===category);
  if(!matching.length){close();notify('這個分類已沒有店家。');return;}
  const merging=!removing&&options.docs.some(doc=>categoryOf(doc.data())===replacement);
  const message=removing?`刪除「${category}」分類？${matching.length} 家店會改為未分類，店家資料會保留。`
   :merging?`將「${category}」的 ${matching.length} 家店合併到「${replacement}」？`
   :`將「${category}」的 ${matching.length} 家店改到「${replacement}」？`;
  if(!confirm(message))return;
  for(let offset=0;offset<matching.length;offset+=400){
   const refs=matching.slice(offset,offset+400).map(doc=>doc.ref);
   await f.runTransaction(db,async tx=>{
    const fresh=await Promise.all(refs.map(ref=>tx.get(ref)));
    for(const doc of fresh){
     if(doc.exists()&&categoryOf(doc.data())===category)tx.update(doc.ref,{category:replacement});
    }
   });
  }
  if(active===key){
   if(categoryFilter===category)categoryFilter=replacement;
   close();refreshRooms();
  }
  notify(removing?'分類已刪除，店家已保留。':'分類已更新');return;
 }
 if(action==='save-option'){
  const [room,optionId]=value.split(':');
  const option=content.options?.find(x=>x.id===optionId);
  if(room!==active||!option||!(listEditor()||(roomState?.status==='voting'&&(member?.role==='admin'||option.author===uid))))throw Error('這家店目前無法編輯。');
  const name=required(fields.name,'店名'),map=fields.map.trim();
  if(map&&!mapURL(map))throw Error('請貼上 Google Maps 連結。');
  const data=listEditor()?{name,map,category:categoryChoice(fields),region:formatRegion(fields)}:{name,map,note:fields.note.trim()};
  await f.updateDoc(child('options',optionId),data);
  if(active===room)close();notify('店家已更新');return;
 }
 if(action==='add-option'){
  const store=stores().find(item=>item.id===fields.source&&item.closed!==true);
  const name=required(fields.name||store?.name,'店名');
  if(value!==active)throw Error('清單已切換，請重新開啟加店。');
  const sharedList=roomState?.type==='list';
  const input={...fields,name,map:fields.map||store?.map||''};
  const linked=sharedList?restaurantFormValues(input,350,parseRestaurantNote(store?.note).source):{map:input.map,note:fields.note.trim()};
  if(linked.map&&!mapURL(linked.map))throw Error('請貼上 Google Maps 連結。');
  const option={name,map:linked.map,note:linked.note,author:uid};
  if(sharedList)Object.assign(option,{recommender:member.nick,category:categoryChoice(fields),region:formatRegion(fields)});
  if(!sharedList&&roomState?.status!=='voting')throw Error('投票已截止，不能提名。');
  await f.setDoc(child('options',id()),option);
  if(sharedList)recordTodayRestaurantAddition();
  clearRestaurantDraft(linked.url);
  if(active===value)close();return;
 }
 if(action==='remove-option'){
  if(confirm(roomState?.type==='event'?'移除這家候選店？原本投這家的成員可以重新投票。':'從共同清單移除這家店？'))await f.deleteDoc(child('options',value));
  return;
 }
 if(action==='vote'){
  const key=active;
  await f.setDoc(child('votes',uid),{option:value});
  if(active===key&&roomState?.status==='voting'){
   votePanelOverride={status:'voting',open:false};
   refreshRooms();
   document.querySelector('[data-action="toggle-voting"]')?.focus();
   notify('已投票');
  }
  return;
 }
 if(action==='winner'||action==='tiebreak'){
  const choices=value.split(',');
  if(!confirm('公布這次的店家？投票會截止。'))return;
  const chosen=choices[Math.floor(Math.random()*choices.length)];
  await f.updateDoc(root(active),{status:'chosen',winner:chosen});return;
 }
 if(action==='save-menu-photo'||action==='delete-menu-photo'){
  const deleting=action==='delete-menu-photo';
  const [key,slot]=deleting?[active,value]:value.split(':');
  if(key!==active||member?.role!=='admin'||!['ordering','closed'].includes(roomState?.status)
   ||(slot&&slot!=='legacy'&&!menuSlots.includes(slot))||(deleting&&!slot))throw Error('請重新開啟揪吃活動。');
  if(deleting){
   if(!confirm('只刪除這一張菜單照片？'))return;
   if(slot==='legacy')await f.updateDoc(root(key),{menu:''});
   else await f.deleteDoc(f.doc(db,'rooms',key,'menus',slot));
   notify('菜單照片已刪除');return;
  }
  const photo=await menuImage(fields.photo);
  if(!photo)throw Error('請選擇菜單照片。');
  if(slot==='legacy')await f.updateDoc(root(key),{menu:photo});
  else if(slot)await f.updateDoc(f.doc(db,'rooms',key,'menus',slot),{photo});
  else await f.runTransaction(db,async tx=>{
   const room=await tx.get(root(key));
   const refs=menuSlots.slice(0,room.data()?.menu?4:5).map(pos=>f.doc(db,'rooms',key,'menus',pos));
   const existing=await Promise.all(refs.map(ref=>tx.get(ref)));
   const available=existing.findIndex(snap=>!snap.exists());
   if(available<0)throw Error('菜單最多 5 張。');
   tx.set(refs[available],{photo});
  });
  if(active===key)close();notify('菜單照片已儲存');return;
 }
 if(action==='save-order-reminder'){
  if(active!==value||roomState?.type!=='event'||member?.role!=='admin'||!['ordering','closed'].includes(roomState.status))throw Error('請以主揪身分開啟活動。');
  await f.updateDoc(root(value),{orderReminder:fields.orderReminder.trim()});
  if(active===value)close();notify('點餐提醒已儲存');return;
 }
 if(action==='start-orders'){
  const key=value,shop=required(fields.shop,'店名');
  if(key!==active||roomState?.type!=='event'||member?.role!=='admin'||!['voting','chosen'].includes(roomState.status))throw Error('請重新開啟揪吃活動。');
  const photos=[];
  for(const slot of menuSlots){
   const photo=await menuImage(fields['photo'+slot]);
   if(photo)photos.push({slot,photo});
  }
  if(active!==key)throw Error('活動已切換，請重新開放點餐。');
  const batch=f.writeBatch(db);
  batch.update(root(key),{status:'ordering',shop,orderReminder:(fields.orderReminder||'').trim()});
  for(const {slot,photo} of photos)batch.set(f.doc(db,'rooms',key,'menus',slot),{photo});
  await batch.commit();if(active===key)close();return;
 }
 if(action==='reopen-orders'){
  const key=value;
  if(active!==key||roomState?.type!=='event'||roomState.status!=='closed'||member?.role!=='admin')return;
  if(!confirm('重新開放這一場的點餐？原本的訂單、名單和菜單都會保留。'))return;
  try {
   await f.runTransaction(db,async tx=>{
    const ref=root(key), snap=await tx.get(ref), current=snap.data();
    if(current?.type!=='event'||current.status!=='closed')throw Error('活動狀態已變更，請回到活動確認。');
    tx.update(ref,{status:'ordering'});
   });
  }catch(error){
   if(error.code==='permission-denied')throw Error('無法重開點餐，請確認主揪身分與 Firestore 規則。');
   throw error;
  }
  if(active===key)notify('已重新開放這場點餐');
  return;
 }
 if(action==='finish-orders'){
  const key=active;
  if(roomState?.type!=='event'||roomState.status!=='ordering'||!(roomState.owner===myUid||member?.role==='admin'))return;
  const snapshot=await f.getDocsFromServer(f.collection(db,'rooms',key,'orders'));
  if(active!==key||roomState?.status!=='ordering')throw Error('活動已切換或已截止。');
  const {pending}=rosterReply(roomState,snapshot.docs.map(doc=>doc.data()));
  const message=pending.length?`仍有 ${pending.length} 人尚未回覆：${pending.slice(0,12).join('、')}${pending.length>12?' 等':''}。
仍要截止點餐嗎？`:'截止點餐？';
  if(confirm(message))await f.updateDoc(root(key),{status:'closed'});
  return;
 }
 if(action==='order-form'||action==='delete-order'){
  const [room,orderId]=action==='order-form'?value.split(':'):[active,value];
  if(room!==active||roomState?.status!=='ordering')throw Error('活動已切換或點餐已截止。');
  const order=content.orders?.find(x=>x.id===orderId&&ownsOrder(x));
  if(orderId&&!order)throw Error('找不到你可以編輯的點單。');
  const orderKey=orderId||id(),ref=child('orders',orderKey);
  const deleting=action==='delete-order';
  if(deleting&&!confirm('移除這筆點單？'))return;
  const skipping=!deleting&&fields.optOut==='1';
  if(!deleting&&!skipping&&activeOrderForm()?.querySelector('[data-order-config]')?.firstElementChild)throw Error('有一個品項還在選附餐，請先加入點單或取消。');
  const draft=deleting?[]:orderLines(fields.lines);
  const nick=deleting?'':required(fields.nick,'用餐人名');
  const entered=deleting?'':(fields.text||'').trim();
  if(skipping&&(draft.length||(entered&&entered!==NO_MEAL)||order&&!isNoMeal(order))&&!confirm('改成「今天不吃」？這筆點餐的品項和備註將移除。'))return;
  const next=skipping?[]:draft;
  const manual=skipping?NO_MEAL:entered;
  if(!deleting&&!next.length&&!manual)throw Error('請選擇品項或填寫餐點。');
  const structured=Boolean(order?.lines)||next.length>0;
  if(!structured){
   if(deleting)await f.deleteDoc(ref);
   else{
    const expected=rosterNames(roomState.roster);
    if(expected.length&&!expected.includes(nick)&&order?.nick!==nick)throw Error('名單已更新，請重新選擇姓名。');
    const data={nick,text:manual};
    if(!order||order.author)data.author=uid;
    await f.setDoc(ref,data);
   }
  }else{
   const lines=JSON.stringify(next);
   const text=[...next.map(line=>variantLabel(line)+' ×'+line.qty),manual].filter(Boolean).join('\n');
   if(lines.length>12000||text.length>5000||next.length>60)throw Error('這筆點單太長，請拆成兩筆。');
   const lock=f.doc(db,'rooms',room,'orderLocks','current');
   await f.runTransaction(db,async tx=>{
    const [roomSnap,,oldSnap]=await Promise.all([tx.get(root(room)),tx.get(lock),tx.get(ref)]);
    const current=roomSnap.data(), prior=oldSnap.data();
    if(current?.status!=='ordering')throw Error('點餐已截止。');
    if(orderId&&!prior)throw Error('找不到原本的點單。');
    if(!deleting){
     const expected=rosterNames(current.roster);
     if(expected.length&&!expected.includes(nick)&&prior?.nick!==nick)throw Error('名單已更新，請重新選擇姓名。');
     const menu=currentMenu(current),previous=orderLines(prior?.lines);
     for(const line of next){
      if(!previous.some(old=>variantKey(old)===variantKey(line)&&old.qty>=line.qty))validateLine(line,menu);
     }
     // Every structured change advances the same lock; Firebase retries if a concurrent submit commits first.
     const all=await f.getDocsFromServer(f.collection(db,'rooms',room,'orders'));
     checkStock(menu,all.docs.map(doc=>doc.data()),previous,next);
    }
    tx.set(lock,{nonce:id(),order:orderKey,author:uid});
    if(deleting)tx.delete(ref);
    else tx.set(ref,{nick,text,manual,lines,author:uid});
   });
  }
  if(!deleting&&active===room)close();
  notify(deleting?'已移除回覆':skipping?'已標記今天不吃':'已儲存點單');return;
 }
}
