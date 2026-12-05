import {firebaseConfig} from './firebase-config.js';
import {btn, close, e, editRoom, id, mapURL, maps, modal, notify, refreshRooms, stores, title} from './app.js';

export const configured = Boolean(firebaseConfig?.projectId && firebaseConfig?.apiKey);
const sdk = 'https://www.gstatic.com/firebasejs/11.10.0/';
let setup, subscriptions = [], active = '', roomState, member, inviteInfo, loadError, myUid;
const children = ['options','votes','orders'];
let content = {};
let eatenFilter = 'all', categoryFilter = '';
const sharedStyles=document.createElement('link');
sharedStyles.rel='stylesheet';
sharedStyles.href=new URL('./shared-list.css',import.meta.url).href;
document.head.append(sharedStyles);
document.addEventListener('change',event=>{
 if(event.target.id!=='shared-category-filter')return;
 categoryFilter=event.target.value;
 refreshRooms();
});
const token = /^[0-9a-f]{32}$/;
const roomKey = 'eat-today-rooms-1';
const records = ()=>JSON.parse(localStorage.getItem(roomKey)||'{}');
function register(key,value) {
 localStorage.setItem(roomKey,JSON.stringify({...records(),[key]:value}));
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
 eatenFilter='all';categoryFilter='';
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
   if(!inviteInfo)loadError='找不到這場活動或清單。';
   refreshRooms();return;
  }
  member=own.data();
  const failure=()=>{if(active===key){loadError='無法載入，請確認網路和 Firestore 權限。';refreshRooms();}};
  subscriptions.push(f.onSnapshot(f.doc(db,'rooms',key),snap=>{
   if(active!==key)return;
   roomState=snap.data();
   if(roomState)register(key,{name:roomState.name,type:roomState.type});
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
function legacyField(option,label) {
 const prefix=label+'：';
 return option.note?.split('\n').find(line=>line.startsWith(prefix))?.slice(prefix.length)||'';
}
function eaten(option) {
 return option.eaten ?? option.note?.split('\n').includes('已食') ?? false;
}
function review(option) {
 return option.review ?? legacyField(option,'餐點備註');
}
function listEditor() {
 return roomState?.type==='list' && ['admin','edit'].includes(member?.role);
}
const listFilters=[['all','全部'],['no','未食'],['yes','已食'],['again','可再吃'],['archive','吃過就好']];
function listMatches(option,filter) {
 const disposition=option.disposition||'';
 if(filter==='archive')return disposition==='archive';
 if(disposition==='archive')return false;
 if(filter==='again')return disposition==='again';
 if(filter==='yes'||filter==='no')return eaten(option)===(filter==='yes');
 return true;
}
function optionCard(option, votes, status, isAdmin, type) {
 const shared=type==='list';
 const archived=shared&&option.disposition==='archive';
 const label=archived?'已封存':option.disposition==='again'?'可再吃':eaten(option)?'已食':'未食';
 const recommender=option.recommender??legacyField(option,'推薦人');
 const note=shared?option.note.split('\n').filter(line=>line!=='已食'&&!line.startsWith('分類：')&&!line.startsWith('推薦人：')&&!line.startsWith('餐點備註：')).join('\n'):option.note;
 if(!shared){
  const selected=votes.find(vote=>vote.id===myUid)?.option===option.id;
  const count=votes.filter(vote=>vote.option===option.id).length;
  return `<article class="card"><div class="between"><h3>${e(option.name)}</h3><span>${count} 票</span></div>
  ${note?'<p>'+e(note).replace(/\n/g,'<br>')+'</p>':''}<div class="row">${maps(option)}
  ${status==='voting'?btn(selected?'已投這家':'投這家','vote',option.id,selected?'primary':'light'):''}
  ${isAdmin&&status==='voting'?btn('公布這家','winner',option.id):''}</div></article>`;
 }
 const category=legacyField(option,'分類');
 const map=mapURL(option.map)||'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(option.name);
 return `<article class="card shared-card">
 <div class="shared-heading"><h3>${e(option.name)}</h3><a class="shared-map" href="${e(map)}" target="_blank" rel="noopener noreferrer" aria-label="在 Google Maps 開啟 ${e(option.name)}">地圖</a><span class="tag">${label}</span></div>
 ${category||recommender?`<div class="shared-meta">${category?`<span class="tag">${e(category)}</span>`:''}${recommender?`<small>${e(recommender)} 推薦</small>`:''}</div>`:''}
 ${note?'<p>'+e(note).replace(/\n/g,'<br>')+'</p>':''}
 ${review(option)?'<p><b>評論備註</b><br>'+e(review(option)).replace(/\n/g,'<br>')+'</p>':''}
 ${listEditor()?`<div class="row shared-actions">
 ${!archived?btn(eaten(option)?'標為未食':'標為已食','shared-eaten',option.id):''}
 ${eaten(option)&&!archived?btn(option.disposition==='again'?'取消可再吃':'可再吃','shared-again',option.id):''}
 ${eaten(option)?btn(archived?'移回已食':'封存',archived?'shared-unarchive':'shared-archive',option.id):''}
 ${btn('編輯評論','shared-review-form',option.id)}
 ${!archived?btn('移除','remove-option',option.id,'danger'):''}
 </div>`:''}</article>`;
}
export function roomsView(type,key) {
 if(!configured)return '<div class="card"><h2>'+ (type==='list'?'共享清單':'揪吃')+'</h2><p>Firebase 設定完成後，就能建立並分享給朋友。</p></div>';
 if(!key){
  if(active)release();
  return `<div class="card between"><h2>${type==='list'?'共享清單':'揪吃活動'}</h2>${btn(type==='list'?'＋ 開清單':'＋ 開一場','new-room',type,'primary')}</div><div class="row">${btn('貼邀請連結','join-link')}${btn('管理恢復碼','recover')}</div>`+
  (Object.entries(records()).filter(([,item])=>item.type===type).map(([code,item])=>`<div class="card between"><b>${e(item.name)}</b>${btn('開啟','open-room',code)}</div>`).join('')||'<p class="empty">建立後可以把連結分享到 LINE。</p>');
 }
 if(!token.test(key))return '<div class="card">邀請連結格式不正確。</div>'+btn('返回','room-back');
 void watch(key);
 if(loadError)return `<div class="card">${e(loadError)}</div>${btn('重試','room-retry',key)}${btn('返回','room-back')}`;
 if(!member && inviteInfo) return `<div class="card"><h2>${e(inviteInfo.name)}</h2><form data-form="join-room" data-id="${key}"><label>你的暱稱<input name="nick" required maxlength="30"></label><button class="primary">加入</button></form></div>`;
 if(!roomState)return '<p class="empty">載入中…</p>';
 const r=roomState, isAdmin=r.owner===myUid || member?.role==='admin';
 const options=content.options||[],votes=content.votes||[],orders=content.orders||[];
 const categories=[...new Set(options.map(option=>legacyField(option,'分類')).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-TW'));
 if(r.type==='list'&&categoryFilter&&!categories.includes(categoryFilter))categoryFilter='';
 const visible=r.type==='list'?options.filter(option=>listMatches(option,eatenFilter)&&(!categoryFilter||legacyField(option,'分類')===categoryFilter)):options;
 const picked=options.find(option=>option.id===r.winner);
 const canAdd=r.type==='list'?(isAdmin||member?.role==='edit'):r.status==='voting';
 const tied=options.filter(option=>votes.filter(vote=>vote.option===option.id).length===Math.max(0,...options.map(o=>votes.filter(v=>v.option===o.id).length)));
 return `<div class="card"><div class="between"><h2>${e(r.name)}</h2>${btn('返回','room-back','','plain')}</div>
 <p>${e(r.when||'')}${r.when?'　':''}${e(member.nick)}</p><div class="row">${btn('分享邀請','share',key)}${isAdmin?btn('管理恢復碼','show-recovery',key):''}</div></div>
 ${picked?`<div class="card"><h2>這次吃這家</h2><b>${e(picked.name)}</b>${maps(picked)}</div>`:''}
 ${r.type==='event'&&isAdmin?`<div class="row">${r.status==='voting'&&tied.length>1&&votes.length?btn('平票抽一家','tiebreak',tied.map(x=>x.id).join(',')):''}
 ${r.status==='voting'||r.status==='chosen'?btn('開放點餐','menu-form') : ''}
 ${r.status==='ordering'?btn('截止點餐','finish-orders','','danger'):''}</div>`:''}
 ${r.status==='ordering'||r.status==='closed'?`<section class="card"><h2>${r.status==='closed'?'點餐已截止':'看菜單・填點餐'}</h2><p>${e(r.shop)}</p>${r.menu?`<button class="plain" data-action="zoom-menu" aria-label="放大菜單"><img class="menu-photo" alt="店家菜單" src="${e(r.menu)}"></button>`:''}
 ${r.status==='ordering'?`<form data-form="order-form"><label>你想點什麼？<textarea name="text" maxlength="400" required>${e(orders.find(o=>o.id===myUid)?.text||'')}</textarea></label><button class="primary">儲存點單</button></form>`:''}
 <h3>點餐名單</h3>${orders.map(order=>`<p class="order"><b>${e(order.nick)}</b>　${e(order.text)}</p>`).join('')||'<p>還沒有人點餐。</p>'}</section>`:''}
 ${r.type==='list'?`
 ${canAdd?`<div class="row shared-tools">${btn('＋ 加店','option-form','','primary')}${btn('匯入共同清單','shared-import-form',key)}</div>`:''}
 <div class="shared-filters">
 <label class="shared-category">分類<select id="shared-category-filter"><option value="">所有分類</option>${categories.map(category=>`<option value="${e(category)}"${category===categoryFilter?' selected':''}>${e(category)}</option>`).join('')}</select></label>
 <div class="row" aria-label="用餐狀態">${listFilters.map(([filter,label])=>btn(label,'shared-filter',filter,eatenFilter===filter?'primary':'light')).join('')}</div>
 </div>`:canAdd?btn('＋ 提名店家','option-form','','primary'):''}
 ${visible.map(option=>optionCard(option,votes,r.status,isAdmin,r.type)).join('')||(r.type==='list'?'<p class="empty">這個篩選下沒有店家。</p>':'')}`;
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
 modal(title(type==='list'?'新增共享清單':'建立揪吃活動')+`<form data-form="create-room" data-id="${type}"><label>名稱<input name="name" maxlength="80" required></label><label>你的暱稱<input name="nick" maxlength="30" required></label>${type==='event'?'<label>日期與時間（台灣時間）<input name="when" type="datetime-local"></label>':'<label>邀請者權限<select name="mode"><option value="read">可以查看</option><option value="edit">可以一起新增或移除</option></select></label>'}<button class="primary">建立</button></form>`);
}
function optionForm() {
 modal(title('加入店家')+`<form data-form="add-option"><label>從我的清單挑選<select name="source"><option value="">手動輸入</option>${stores().map(store=>`<option value="${e(store.id)}">${e(store.name)}</option>`).join('')}</select></label><label>店名<input name="name" maxlength="80"></label><label>Google Maps 連結<input type="url" name="map"></label><label>分享備註<textarea name="note" maxlength="350"></textarea></label><button class="primary">加入</button></form>`);
}
function required(value,label) {
 const clean=value?.trim();
 if(!clean)throw Error('請填'+label+'。');
 return clean;
}
export async function roomAction(action,value,fields) {
 if(action==='room-back'){release();editRoom('');return;}
 if(action==='open-room'){editRoom(value);return;}
 if(action==='room-retry'){await watch(value,true);return;}
 if(action==='new-room'){roomForm(value);return;}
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
 if(action==='menu-form'){
  modal(title('開放點餐')+`<form data-form="start-orders"><label>店名<input name="shop" maxlength="80" value="${e(content.options?.find(x=>x.id===roomState.winner)?.name||roomState.shop||'')}" required></label><label>菜單照片<input name="photo" type="file" accept="image/*"></label><button class="primary">開放點餐</button></form>`);return;
 }
 if(action==='zoom-menu'){
  modal(title('菜單')+`<img alt="放大菜單" style="width:100%" src="${e(roomState.menu)}">`);return;
 }
 if(action==='recover'){
  modal(title('接回管理權限')+'<form data-form="claim-room"><label>管理恢復碼<input name="code" required maxlength="32"></label><label>暱稱<input name="nick" required maxlength="30"></label><button class="primary">接回</button></form>');return;
 }
 if(action==='share'){
  const url=new URL('./',location.href);url.searchParams.set('join',value);
  if(navigator.share){try{await navigator.share({title:roomState.name,url:url.href});}catch(error){if(error.name!=='AbortError')throw error;}}
  else {await navigator.clipboard.writeText(url.href);notify('邀請連結已複製');}
  return;
 }
 const ctx=await connect(), account=await user(ctx), {f,db}=ctx, uid=account.uid;
 const root=(key)=>f.doc(db,'rooms',key);
 const recovery=(key)=>f.doc(db,'recovery',key);
 const own=(key)=>f.doc(db,'rooms',key,'members',uid);
 const child=(type,key)=>f.doc(db,'rooms',active,type,key);
 if(action==='create-room'){
  const name=required(fields.name,'名稱'),nick=required(fields.nick,'暱稱');
  const key=id(),code=id(), type=value==='list'?'list':'event',mode=fields.mode==='read'?'read':'edit';
  const batch=f.writeBatch(db);
  batch.set(root(key),{owner:uid,name,when:fields.when?.replace('T',' ')||'',type,status:type==='list'?'list':'voting',winner:'',menu:'',shop:''});
  batch.set(f.doc(db,'invites',key),{name,mode});
  batch.set(own(key),{nick,role:'admin'});
  batch.set(recovery(code),{room:key,owner:uid});
  await batch.commit();
  localStorage.setItem('eat-today-recovery-'+key,code);
  register(key,{name,type});close();editRoom(key);
  modal(title('管理恢復碼')+`<p>換手機時可接回管理權限。請自己保留。</p><input readonly value="${code}" aria-label="管理恢復碼">`);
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
 if(action==='add-option'){
  const store=stores().find(item=>item.id===fields.source);
  const name=required(fields.name||store?.name,'店名');
  const map=fields.map||store?.map||'';
  if(map&&!mapURL(map))throw Error('請貼上 Google Maps 連結。');
  const option={name,map,note:fields.note.trim(),author:uid};
  if(roomState?.type==='list')option.recommender=member.nick;
  await f.setDoc(child('options',id()),option);close();return;
 }
 if(action==='remove-option'){
  if(confirm('從共享清單移除這家店？'))await f.deleteDoc(child('options',value));
  return;
 }
 if(action==='vote'){await f.setDoc(child('votes',uid),{option:value});notify('已投票');return;}
 if(action==='winner'||action==='tiebreak'){
  const choices=value.split(',');
  if(!confirm('公布這次的店家？投票會截止。'))return;
  const chosen=choices[Math.floor(Math.random()*choices.length)];
  await f.updateDoc(root(active),{status:'chosen',winner:chosen});return;
 }
 if(action==='start-orders'){
  const key=active,shop=required(fields.shop,'店名');
  const menu=await menuImage(fields.photo);
  await f.updateDoc(root(key),{status:'ordering',shop,menu});close();return;
 }
 if(action==='finish-orders'){
  if(confirm('截止點餐？'))await f.updateDoc(root(active),{status:'closed'});
  return;
 }
 if(action==='order-form'){
  await f.setDoc(child('orders',uid),{nick:member.nick,text:required(fields.text,'點餐內容')});notify('已儲存點單');return;
 }
}
