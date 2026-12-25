import {readRestaurantShare, instagramPost, restaurantDraftIdentity, resolvePublicIG, searchMap, parseRestaurantNote, composeRestaurantNote} from './restaurant-links.js?v=1.0.57';
import {cloud, configured, formatRegion, regionFields, regionLabel, regionParts, roomsView, roomAction} from './cloud.js?v=1.0.58';

const themes = {
 bento:['便當','#536938','#e6ebd7'], dessert:['甜點','#884862','#f3dbe8'],
 snack:['小吃','#a13c27','#f5dfc5'], banquet:['滿漢全席','#9a3529','#f5e4bc'],
 bar:['無酒不歡','#662f4b','#eedce8']
};
const meals = ['早餐','早午餐','午餐','晚餐','下午茶','飲料','宵夜'];
const key = 'eat-today-1';
const defaults = {stores:[], history:[], categories:[], theme:'banquet'};
let data;
try { data = {...defaults,...JSON.parse(localStorage.getItem(key))}; }
catch { data = {...defaults}; }
if(data.theme==='bento'&&!data.themeChosen)data.theme=defaults.theme;
let page = 'home', filter = {}, result = '', tried = false, category = '', search = '', shared = false;
let personalCity='',personalDistrict='',drawing=false,drawSequence=0;
const view = document.querySelector('#view');
const dialog = document.querySelector('#dialog');
const body = document.querySelector('#dialog-body');
const invite = new URL(location.href).searchParams.get('join') || '';
let room = invite;
let pendingInvite = invite && new URL(location.href).searchParams.get('list') !== '1';
if(invite){
 shared=new URL(location.href).searchParams.get('list')==='1';
 page=shared?'list':'rooms';
}
let personalClosed=false;
const icons = ['<path d="M2 11 13 2l10 9M5 10v11h6v-5h4v5h6V10"/>','<rect x="5" y="4" width="15" height="18" rx="3"/><path d="M10 5V2h5v3m-6 6h7m-7 5h7"/>','<path d="m2 10 8 2-2 9H4zm12 2 8-2-2 11h-4zM12 2v4m-5-3 2 3m8-3-2 3"/>'];
let noticeTimer;
export function notify(message) {
 document.querySelector('#notice').textContent = message;
 clearTimeout(noticeTimer);
 noticeTimer = setTimeout(()=>document.querySelector('#notice').textContent='',3500);
}
export function e(value='') {
 return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
export const id = ()=>crypto.randomUUID().replaceAll('-','');
const today = ()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
export const btn = (text,action,value='',style='light')=>`<button type="button" class="${style}" data-action="${action}" data-value="${e(value)}">${e(text)}</button>`;
const backTrail=[];
const backMarker=String(Date.now())+'-'+Math.random();
let clearingBackMarker=false,handling=false,activeDepth=0;
const marker="eatTodayBack58",token=backMarker;
const depth=()=>backTrail.length;
function historyDepth(){const s=history.state;return s?.[marker]===token&&Number.isSafeInteger(s.backDepth)?s.backDepth:0;}
function goDepth(delta){if(delta){clearingBackMarker=true;history.go(delta);}}
function syncBackMarker(){
 if(clearingBackMarker||handling)return;
 const want=depth(),current=historyDepth();activeDepth=current;
 if(want<current){goDepth(want-current);return;}
 for(let level=current+1;level<=want;level++){history.pushState({...history.state,[marker]:token,backDepth:level},'',location.href);activeDepth=level;}
}
function remember() {
 backTrail.push({page,room,shared,scroll:window.scrollY,nodes:dialog.open?[...body.childNodes]:null});
 syncBackMarker();
}
function goBack() {
 const previous=backTrail.pop();
 if(!previous)return false;
 ({page,room,shared}=previous);
 if(previous.nodes){
  body.replaceChildren(...previous.nodes);
  if(!dialog.open)dialog.showModal();
 }else if(dialog.open)dialog.close();
 render();
 window.scrollTo(0,previous.scroll);
 return true;
}
function back() {
 if(!goBack()&&dialog.open)dialog.close();
 syncBackMarker();
}
window.addEventListener('popstate',()=>{
 const landed=historyDepth(),prior=activeDepth;activeDepth=landed;
 if(clearingBackMarker){clearingBackMarker=false;syncBackMarker();return;}
 if(landed>=prior){syncBackMarker();return;}
 handling=true;try{goBack();}finally{handling=false;}
 const want=depth();if(want>landed&&want<=prior){goDepth(want-landed);return;}
 syncBackMarker();
 });
dialog.addEventListener('cancel',event=>{event.preventDefault();back();});
export const title = value=>`<div class="between"><h2>${e(value)}</h2>${btn('上一頁','app-back','','plain')}</div>`;
export function modal(html) {
 const next=document.createElement('template');
 next.innerHTML=html;
 const signature=root=>[root.querySelector('h2')?.textContent,root.querySelector('[data-form]')?.dataset.form,root.querySelector('[data-form]')?.dataset.id].join('|');
 if(!dialog.open||signature(body)!==signature(next.content))remember();
 body.replaceChildren(next.content);
 if(!dialog.open)dialog.showModal();
}
export function close() {
 if(!dialog.open)return;
 dialog.close();
 while(backTrail.length){
  if(!backTrail.pop().nodes)break;
 }
 syncBackMarker();
}
function navigate(next) {
 if(page===next.page&&room===next.room&&shared===next.shared)return;
 remember();
 ({page,room,shared}=next);
 render();
 window.scrollTo(0,0);
}
export const stores = ()=>data.stores;
export function followRoomType(key,type){
 if(room!==key||!['list','event'].includes(type))return;
 pendingInvite=false;
 const nextPage=type==='list'?'list':'rooms', nextShared=type==='list';
 if(page===nextPage&&shared===nextShared)return;
 if(invite===key&&backTrail.length===1&&backTrail[0].room===''){
  Object.assign(backTrail[0],{page:nextPage,shared:nextShared});
 }
 page=nextPage;shared=nextShared;
}
export function editRoom(value) {
 if(value){navigate({page,room:value,shared});return;}
 const previousRoom=room;
 room='';
 // When leaving or deleting a room, drop entries which could reopen it.
 for(let i=backTrail.length-1;i>=0;i--)if(backTrail[i].room===previousRoom)backTrail.splice(i,1);
 if(backTrail.at(-1)?.page===page&&!backTrail.at(-1).room&&backTrail.at(-1).shared===shared)backTrail.pop();
 render();syncBackMarker();
}
export function backFromRoom() {
 if(backTrail.length)back();
 else editRoom('');
}
function save(next=data) {
 localStorage.setItem(key,JSON.stringify(next));
 data=next;
}
export function mapURL(value) {
 try {
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  if(url.protocol==='https:' && ['maps.app.goo.gl','goo.gl','maps.google.com','maps.google.com.tw','www.google.com','www.google.com.tw','google.com'].includes(host)) return url.href;
 } catch {}
 return '';
}
export const maps = (store)=>`<a class="plain" href="${e(mapURL(store.map)||'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(store.name))}" target="_blank" rel="noopener noreferrer">在 Google Maps 開啟</a>`;
const themeImage=theme=>theme+'.webp'+(theme==='banquet'?'?v=1.0.36':'');
function themesUI() {
 return `<div class="themes">${Object.entries(themes).map(([name,[label]])=>`<button data-action="theme" data-value="${name}" class="chip ${name===data.theme?'on':''}"><img alt="" src="${themeImage(name)}">${label}</button>`).join('')}</div>`;
}
function settings() {
 modal(title('設定')+`<h3>外觀風格</h3>${themesUI()}<div class="card"><h3>私人清單備份</h3><div class="row">${btn('匯出 JSON','export')}<label class="light">匯入 JSON<input hidden type="file" data-import accept=".json,application/json"></label></div></div><div class="card"><h3>Google 備份</h3><p class="sub">${configured?'手動備份與還原。':'Firebase 設定完成後即可使用。'}</p><div class="row">${btn('備份到 Google','backup')}${btn('從 Google 還原','restore')}</div>${data.backedUp?'<p>上次備份 '+e(data.backedUp)+'</p>':''}<div class="row">${btn('菜單空間管理','menu-manager')}</div></div>`);
}
function chips(items,selected,action,extra='') {
 return `<div class="chips ${extra||'scroll'}">${items.map(item=>btn(item,action,item,'chip '+(selected===item?'on':''))).join('')}</div>`;
}

// The same private, device-local preference applies to personal or shared draws.
// A shared shop is keyed by its room as well as its ID; never write this preference to Firebase.
const drawPauseKey='eat-today-draw-pauses-1';
const drawPauseId=(scope,store)=>JSON.stringify([scope,String(store)]);
let pauseTimer;
function readDrawPauses(){
 try{
  const list=JSON.parse(localStorage.getItem(drawPauseKey)||'[]');
  return new Map(Array.isArray(list)?list.filter(x=>Array.isArray(x)&&x.length===2&&typeof x[0]==='string'&&Number.isSafeInteger(x[1])):[]);
 }catch{return new Map();}
}
export function nextDrawWeek(now=Date.now()){
 const day=todayAt(now);
 const zoned=new Date(day+'T00:00:00+08:00');
 const weekday=new Date(day+'T00:00:00Z').getUTCDay();
 return zoned.getTime()+((8-weekday)%7||7)*86400000;
}
const todayAt=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date(now));
const pauseDate=until=>new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric'}).format(until);
const drawPauseUntil=(scope,store,pauses=readDrawPauses())=>pauses.get(drawPauseId(scope,store))||0;
export function availableDrawStores(scope,stores){
 const pauses=readDrawPauses(),now=Date.now();
 return stores.filter(store=>drawPauseUntil(scope,store.id,pauses)<=now);
}
function scheduleDrawPause(){
 clearTimeout(pauseTimer);
 const now=Date.now(), next=Math.min(...[...readDrawPauses().values()].filter(x=>x>now));
 if(next!==Infinity)pauseTimer=setTimeout(()=>{scheduleDrawPause();if(!drawing)render();},Math.min(2147483647,next-now+50));
}
function writeDrawPause(scope,store,until){
 const now=Date.now(), pauses=new Map([...readDrawPauses()].filter(([,at])=>at>now)), id=drawPauseId(scope,store);
 if(until)pauses.set(id,until);else pauses.delete(id);
 localStorage.setItem(drawPauseKey,JSON.stringify([...pauses]));
 scheduleDrawPause();
}
addEventListener('storage',event=>{
 if(event.key===drawPauseKey){scheduleDrawPause();if(!drawing)render();}
});
addEventListener('pageshow',scheduleDrawPause);
const pauseItems=(scope,stores)=>{
 const pauses=readDrawPauses(),now=Date.now();
 return stores.map(store=>({store,until:drawPauseUntil(scope,store.id,pauses)})).filter(x=>x.until>now).sort((a,b)=>a.until-b.until);
};
export function drawPauseButton(scope,store,action='pause-draw-store'){
 if(store.closed===true||store.disposition==='archive')return '';
 const until=drawPauseUntil(scope,store.id);
 return btn(until>Date.now()?'暫停至 '+pauseDate(until):'暫時不要抽到這家',action,store.id);
}
export function drawPauseManagerButton(scope,stores,value='',action='draw-pauses'){
 const count=pauseItems(scope,stores).length;
 return count?btn('暫停抽選（'+count+' 家）',action,value):'';
}
export function showDrawPause(scope,store,action='set-draw-pause'){
 const until=drawPauseUntil(scope,store.id),next=nextDrawWeek();
 modal(title(store.name)+`<p class="sub">只影響你在這台裝置的抽選；清單和紀錄不會改動。</p>
 ${until>Date.now()?`<p>暫停至 ${e(pauseDate(until))}，當天起會重新參加抽選。</p>${btn('恢復抽選',action+':undo',store.id,'primary')}`:`<p>到 ${e(pauseDate(next))}（下週一）起會重新參加抽選。</p>${btn('下週再抽到',action,store.id,'primary')}`}`);
}
export function showDrawPauses(scope,stores,action='set-draw-pause'){
 const list=pauseItems(scope,stores);
 modal(title('暫停抽選')+(list.length?list.map(({store,until})=>`<section class="card"><strong>${e(store.name)}</strong><p class="sub">暫停至 ${e(pauseDate(until))}，當天起可以再抽到。</p>${btn('恢復抽選',action+':undo',store.id)}</section>`).join(''):'<p class="empty">目前沒有暫停抽選的店家。</p>'));
}
export function changeDrawPause(scope,store,restore=false){
 if(!store)return;
 if(!restore&&(store.closed===true||store.disposition==='archive'))return;
 writeDrawPause(scope,store.id,restore?0:nextDrawWeek());
 if(scope==='personal')resetDraw();
 close();render();
 notify(restore?'已恢復抽選':'已暫停這家，下週一會恢復抽選');
}
function eligible(includePaused=false) {
 const matches=data.stores.filter(store=>{
  const min = Date.now()-Number(filter.days||0)*86400000;
  const [city,district]=regionParts(store);
  return store.closed!==true && (!filter.category||store.categories.includes(filter.category))
    && (!filter.city||city===filter.city)&&(!filter.district||district===filter.district)
    && (!filter.meal || store.meals.includes(filter.meal))
    && (!filter.budget || (store.price!=='' && Number(store.price)<=Number(filter.budget)))
    && (!filter.mood || [store.name,store.note,...store.categories].some(value=>value.toLowerCase().includes(filter.mood.toLowerCase())))
    && (!filter.days || !data.history.some(entry=>entry.store===store.id && Date.parse(entry.date+'T12:00:00+08:00')>=min));
 });
 return includePaused?matches:availableDrawStores('personal',matches);
}
function pick(pool=eligible()) {
 tried=true;
 const alternatives = pool.filter(store=>store.id!==result);
 const options = alternatives.length?alternatives:pool;
 result=options.length?options[Math.floor(Math.random()*options.length)].id:'';
}
function resetDraw() {
 drawSequence++;drawing=false;result='';tried=false;
}
export async function playDrawReel(pool,reel) {
 if(!reel||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 let frame=0;
 const show=()=>{reel.textContent=pool[frame++%pool.length].name;};
 show();
 const ticker=setInterval(show,105);
 await new Promise(resolve=>setTimeout(resolve,1600));
 clearInterval(ticker);
}
async function animatePick() {
 if(drawing)return;
 const pool=eligible();
 if(!pool.length){pick(pool);render();return;}
 const sequence=++drawSequence;
 drawing=true;render();
 document.querySelector('#draw-result')?.scrollIntoView({block:'nearest'});
 await playDrawReel(pool,document.querySelector('#draw-reel'));
 if(sequence!==drawSequence)return;
 drawing=false;pick(availableDrawStores('personal',pool));
 if(page==='home'){
  render();
  document.querySelector('#draw-result')?.scrollIntoView({block:'nearest'});
 }
}
function storeTags(store) {
 return [...new Set([...store.meals,...store.categories])].map(tag=>`<span class="tag">${e(tag)}</span>`).join('');
}
function home() {
 const selected = data.stores.find(store=>store.id===result);
 const count=eligible().length;
 const empty=!count&&eligible(true).length?'符合條件的店家都暫停抽選了。':!count&&data.stores.length?'目前沒有符合條件的店家。':'';
 const restricted=Object.values(filter).some(Boolean);
 return `${chips(['全部',...meals],filter.meal||'全部','meal','meal-chips')}<div class="center"><img class="hero" src="${themeImage(data.theme)}" alt="${themes[data.theme][0]}插畫"><button class="primary draw" data-action="pick" ${drawing||!count?'disabled':''}><img src="button.webp" alt="幫我決定"></button><p class="sub draw-count" aria-live="polite">符合條件 ${count} 家</p>
 <div>${btn('抽選條件','filters','','plain')}${drawPauseManagerButton('personal',data.stores)}${!count&&restricted?btn('清除條件','reset-draw-conditions'):''}${!data.stores.length?btn('＋ 加店','store'):''}</div>${empty?`<p class="sub" role="status">${e(empty)}</p>`:''}</div>${drawing?'<section class="card center draw-reel" id="draw-result" role="status">抽選中<div id="draw-reel" aria-hidden="true"></div></section>':selected?drawResult(selected):tried?`<div class="card center">${data.stores.length?'目前沒有符合條件的店家。':'先收藏幾家店，就能開始抽。'}${!data.stores.length?btn('＋ 加店','store'):''}</div>`:''}`;
}
function drawResult(store) {
 const latest = data.history.filter(x=>x.store===store.id).sort((a,b)=>b.date.localeCompare(a.date))[0];
 return `<section class="card" id="draw-result"><h2>${e(store.name)}</h2>${latest?`<p>上次吃 ${e(latest.dish||'未填餐點')}${latest.rating?' · '+e(latest.rating)+' ★':''}</p>`:''}${store.note?`<p>${e(store.note)}</p>`:''}<div class="row">${btn('今天吃這家','meal-log',store.id,'primary')}${btn('再抽一次','pick')}${maps(store)}${drawPauseButton('personal',store)}${btn('標為已歇業','personal-toggle-closed',store.id)}</div></section>`;
}
const uniqueSorted=values=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-TW'));
const selectOptions=(values,current)=>values.map(value=>`<option value="${e(value)}"${value===current?' selected':''}>${e(value)}</option>`).join('');
const drawDistrictOptions=(city,current)=>'<option value="">所有行政區</option>'+selectOptions(uniqueSorted(data.stores.map(regionParts).filter(([name])=>!city||city===name).map(([,district])=>district)),current);
function filters() {
 const cities=uniqueSorted(data.stores.map(store=>regionParts(store)[0]));
 modal(title('抽選條件')+`<form data-form="filters">
 <label>分類<select name="category"><option value="">所有分類</option>${selectOptions(data.categories,filter.category)}</select></label>
 <div class="shared-region-line">
 <label>縣市／城市<select name="city"><option value="">所有城市</option>${selectOptions(cities,filter.city)}</select></label>
 <label>行政區<select name="district">${drawDistrictOptions(filter.city,filter.district)}</select></label>
 </div>
 <label>預算上限（元）<input name="budget" type="number" min="1" value="${e(filter.budget)}"></label>
 <label>關鍵字<input name="mood" value="${e(filter.mood)}" placeholder="例如 熱湯"></label>
 <label>避開最近幾天吃過的店<input name="days" type="number" min="1" max="365" value="${e(filter.days)}"></label><button class="primary">套用</button></form>`);
}
function personalRegionFilters() {
 const locations=data.stores.map(regionParts);
 const unique=values=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-TW'));
 const cities=unique(locations.map(([city])=>city));
 if(personalCity&&!cities.includes(personalCity))personalCity='';
 const districts=unique(locations.filter(([city])=>!personalCity||city===personalCity).map(([,district])=>district));
 if(personalDistrict&&!districts.includes(personalDistrict))personalDistrict='';
 if(!cities.length&&!districts.length)return '';
 const choices=(values,current)=>values.map(value=>`<option value="${e(value)}"${value===current?' selected':''}>${e(value)}</option>`).join('');
 return `<div class="shared-region-line personal-region-filter" aria-label="個人清單區域篩選">
 <select id="personal-city-filter" aria-label="縣市或城市"><option value="">所有城市</option>${choices(cities,personalCity)}</select>
 <select id="personal-district-filter" aria-label="行政區"><option value="">所有行政區</option>${choices(districts,personalDistrict)}</select>
 </div>`;
}
function filteredStores() {
 return data.stores.filter(store=>{
  if((store.closed===true)!==personalClosed)return false;
  const [city,district]=regionParts(store);
  return (!category||store.categories.includes(category))&&(!personalCity||city===personalCity)
   &&(!personalDistrict||district===personalDistrict)
   &&(!search||[store.name,store.note,regionLabel(store),...store.categories,...store.meals].some(text=>text.toLowerCase().includes(search.toLowerCase())));
 });
}
function storeCards() {
 return filteredStores().map(store=>`<article class="card"><div class="between"><h3>${e(store.name)}</h3>${btn('詳情','store-detail',store.id)}</div><p>${storeTags(store)}</p><small>${regionLabel(store)?e(regionLabel(store))+'　':''}${store.price!==''?'約 $'+e(store.price)+'　':''}</small></article>`).join('')||'<p class="empty">這裡還沒有符合的店家。</p>';
}
function list() {
 return `<div class="row">${btn('我的清單','list-mode','','chip '+(!shared?'on':''))}${btn('共享清單','list-mode','shared','chip '+(shared?'on':''))}</div>`+
 (shared?roomsView('list',room):`<div class="card"><div class="between"><h2>我的清單</h2>${btn('＋ 加店','store','','primary')}</div><input id="search" placeholder="搜尋店名、分類、區域或備註" aria-label="搜尋店家" value="${e(search)}"><div class="row">${btn('一般清單','personal-closed-filter','open',personalClosed?'light':'primary')}${btn('已歇業','personal-closed-filter','closed',personalClosed?'primary':'light')}</div>${chips(['全部',...data.categories],category||'全部','category')}${personalRegionFilters()}<div class="row">${btn('管理分類','personal-categories')}${category&&!personalClosed?btn('從這個分類抽','category-pick'):''}</div></div><div id="store-cards">${storeCards()}</div>`);
}
const restaurantAddsKey='eat-today-restaurant-additions-1';
let fallbackAdds=null;
function savedSmallRecord(key){
 try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}
}
function todaysRestaurantAdds(){
 const day=today(), record=savedSmallRecord(restaurantAddsKey)||fallbackAdds;
 return record?.day===day&&Number.isSafeInteger(record.count)&&record.count>=0?record.count:0;
}
export function recordTodayRestaurantAddition(){
 fallbackAdds={day:today(),count:todaysRestaurantAdds()+1};
 try{localStorage.setItem(restaurantAddsKey,JSON.stringify(fallbackAdds));}catch{}
}
const linkDraftKey='eat-today-link-drafts-1';
function rawLinkDrafts(){
 try{const list=JSON.parse(localStorage.getItem(linkDraftKey)||'[]');return Array.isArray(list)?list.filter(x=>typeof x?.url==='string'&&typeof x?.raw==='string'):[];}
 catch{return [];}
}
function storeLinkDrafts(list){localStorage.setItem(linkDraftKey,JSON.stringify(list));}
function savedDraftIdentities(storesToCheck){
 return new Set((storesToCheck||[]).map(store=>restaurantDraftIdentity(parseRestaurantNote(store?.note).source?.url)).filter(Boolean));
}
function alreadyInPersonalList(url){
 const identity=restaurantDraftIdentity(url);
 return !!identity&&savedDraftIdentities(data.stores).has(identity);
}
function linkDrafts(){
 const saved=savedDraftIdentities(data.stores), found=new Map();
 for(const item of rawLinkDrafts()){
  const identity=restaurantDraftIdentity(item.url);
  if(!identity||saved.has(identity))continue;
  const existing=found.get(identity);
  if(!existing||item.raw.length>existing.raw.length)found.set(identity,{...item,identity});
 }
 return [...found.values()];
}
function saveLinkDraft(raw){
 const parsed=readRestaurantShare(raw);
 if(!parsed.source)throw Error('請貼 IG、Threads、Facebook 或 Google Maps 連結。');
 const identity=restaurantDraftIdentity(parsed.source.url);
 if(alreadyInPersonalList(parsed.source.url)){clearRestaurantDraft(parsed.source.url);return null;}
 const drafts=linkDrafts();
 const existing=drafts.find(item=>item.identity===identity);
 if(!existing&&drafts.length>=80)throw Error('待整理已有 80 筆，請先處理幾筆再收藏。');
 const item={url:parsed.source.url,raw:raw.slice(0,5000),name:parsed.name,kind:parsed.source.kind,identity};
 if(existing&&existing.raw.length>item.raw.length)item.raw=existing.raw,item.name=existing.name;
 storeLinkDrafts([item,...drafts.filter(x=>x.identity!==identity)]);
 return item;
}
function removeDraftIdentities(ids){
 if(!ids.size)return;
 const drafts=rawLinkDrafts(), next=drafts.filter(item=>!ids.has(restaurantDraftIdentity(item.url)));
 if(next.length!==drafts.length)try{storeLinkDrafts(next);}catch{}
}
export function clearRestaurantDraft(url){
 const identity=restaurantDraftIdentity(url);
 if(identity)removeDraftIdentities(new Set([identity]));
}
const draftChoices=(drafts)=>'<option value="">選一筆待整理的連結</option>'+drafts.map((x,i)=>`<option value="${e(x.identity)}">${e(x.name||x.kind+' 連結 '+(i+1))}</option>`).join('');
function draftSummary(drafts){return '從連結加店'+(drafts.length?' · '+drafts.length+' 筆待整理':'');}
function refreshDraftControls(form,identity=form.elements.linkDraft.value){
 const drafts=linkDrafts(),select=form.elements.linkDraft;
 select.innerHTML=draftChoices(drafts);
 select.value=drafts.some(item=>item.identity===identity)?identity:'';
 select.closest('label').hidden=!drafts.length;
 form.querySelector('.restaurant-link-box summary').textContent=draftSummary(drafts);
}
export function restaurantLinkFields(saved='',knownStores=[]){
 const {source,address}=parseRestaurantNote(saved);
 removeDraftIdentities(savedDraftIdentities(knownStores));
 const drafts=linkDrafts();
 return `<details class="restaurant-link-box"${source||address?' open':''}><summary>${draftSummary(drafts)}</summary>
 <p class="sub">今天已加 <strong data-today-added>${todaysRestaurantAdds()}</strong> 間 <small>（這台裝置）</small></p>
 <p class="sub">無法辨識時，可以手動輸入店名和地址，或先收藏連結。</p>
 <label>連結或分享文字<textarea name="linkText" maxlength="5000" rows="2" placeholder="貼 IG、Threads、Facebook 或 Google Maps 連結。也可一起貼店名、地址。">${e(source?.url||'')}</textarea></label>
 <label data-restaurant-drafts${drafts.length?'':' hidden'}>待整理連結<select name="linkDraft">${draftChoices(drafts)}</select></label>
 <label data-ig-choices hidden>選要加入的店家<select name="igChoice"><option value="">先選一間店</option></select></label>
 <label>地址 <small>選填</small><input name="linkAddress" maxlength="160" value="${e(address)}" placeholder="有地址可以帶入 Google Maps"></label>
 <div class="row">${btn('帶入店家資料','restaurant-fill')}${btn('先收藏連結','restaurant-keep')}${btn('移除這筆暫存','restaurant-forget','','plain')}</div>
 <div data-ig-opt-in hidden><p>用 Microlink 讀公開 IG 介紹，只傳去掉追蹤參數的公開貼文網址，不傳帳號或清單。</p>${btn('允許並帶入 IG','restaurant-ig-enable')}</div>
 <div data-ig-opt-out hidden>${btn('關閉 IG 自動帶入','restaurant-ig-disable','','plain')}</div>
 <p class="sub" data-link-status role="status">只有社群網址也能先收藏，等有空再填店名。</p></details>`;
}
function restaurantFieldNotice(form,message){form.querySelector('[data-link-status]').textContent=message;}
function fillRestaurant(form,forceMap=false,resolved=null,explicitIGChoice=false){
 const fields=form.elements, candidate=readRestaurantShare(fields.linkText.value);
 if(explicitIGChoice&&resolved){candidate.name=resolved.name;candidate.address=resolved.address;candidate.map='';candidate.ambiguous=false;}
 else if(resolved&&!candidate.ambiguous){candidate.name ||= resolved.name;candidate.address ||= resolved.address;}
 const nextSource=candidate.source?.url||'';
 if(form.dataset.restaurantSource!==undefined&&form.dataset.restaurantSource!==nextSource){
  for(const input of [fields.name,fields.linkAddress,fields.map]){
   if(input.value===input.dataset.autoValue){input.value='';delete input.dataset.autoValue;}
  }
 }
 form.dataset.restaurantSource=nextSource;
 const set=(input,value)=>{
  if(value && !(resolved&&input.dataset.manual==='yes') && (!input.value||input.value===input.dataset.autoValue)){
   input.value=value;input.dataset.autoValue=value;
  }
 };
 if(candidate.ambiguous){
  for(const input of [fields.name,fields.linkAddress,fields.map])if(input.value===input.dataset.autoValue){input.value='';delete input.dataset.autoValue;}
 }else{set(fields.name,candidate.name);set(fields.linkAddress,candidate.address);}
 const name=fields.name.value.trim(),address=fields.linkAddress.value.trim();
 const map=candidate.map||(address?searchMap(name,address):'');
 if(forceMap) set(fields.map,map);
 restaurantFieldNotice(form,candidate.ambiguous?'看起來不只一家，請自己確認要存哪家。':(candidate.name||candidate.address||candidate.map)?'有辨認到資料，存之前再確認一下店名和分店。':candidate.source?'原連結會保留；只有網址，沒有足夠的店名或地址。':name||address?'可用已填的店名和地址產生地圖。':'請貼連結或附有店名、地址的分享文字。');
}
const igLookups=new WeakMap();
const igChoices=new WeakMap();
const igConsentKey='eat-today-public-ig-microlink';
// Old single-result guesses must not hide new alternate choices.
const igResultKey='eat-today-ig-public-drafts-2';
const igSessionResults=new Map();
const validIGPair=(pair)=>typeof pair?.name==='string'&&pair.name.length<=80&&typeof pair.address==='string'&&pair.address.length>0&&pair.address.length<=160;
function validIGResult(result){
 return result?.status==='found'&&validIGPair(result)&&!!result.name||
  result?.status==='choices'&&Array.isArray(result.candidates)&&result.candidates.length>0&&result.candidates.length<=20&&result.candidates.every(validIGPair);
}
function saveIGResults(){
 try{localStorage.setItem(igResultKey,JSON.stringify([...igSessionResults]));}catch{}
}
function loadIGResults(){
 try{
  const list=JSON.parse(localStorage.getItem(igResultKey)||'[]');
  for(const pair of list.slice(-25)){
   if(Array.isArray(pair)&&typeof pair[0]==='string'&&pair[1]?.expires>Date.now()&&validIGResult(pair[1]))igSessionResults.set(pair[0],pair[1]);
  }
 }catch{}
}
function clearIGChoices(form){
 const select=form.elements.igChoice;
 if(!select)return;
 select.closest('label').hidden=true;select.value='';
 igChoices.delete(form);
}
function showIGResult(form,result){
 if(result.status==='found'){clearIGChoices(form);fillRestaurant(form,true,result);return;}
 const select=form.elements.igChoice;
 const candidates=result.candidates;
 const prev=candidates.findIndex(x=>x.address===form.elements.linkAddress.value&&x.name===form.elements.name.value);
 select.replaceChildren(new Option('先選要加入的店家',''),...candidates.map((x,i)=>new Option(x.name?x.name+'｜'+x.address:x.address+'（店名待確認）',String(i))));
 select.value=prev<0?'':String(prev);
 select.closest('label').hidden=false;
 igChoices.set(form,{raw:form.elements.linkText.value,candidates});
 restaurantFieldNotice(form,candidates.length>1?'找到多個地點，選一間帶入；不會自動儲存。':'找到地址，但店名不確定。可以先帶入地址，再手動填店名。');
}
function applyIGChoice(form){
 const state=igChoices.get(form), fields=form.elements;
 if(!state||state.raw!==fields.linkText.value||fields.igChoice.value==='')return;
 const pair=state.candidates[Number(fields.igChoice.value)];
 if(!pair)return;
 const desiredMap=searchMap(pair.name,pair.address);
 if([[fields.name,pair.name],[fields.linkAddress,pair.address],[fields.map,desiredMap]].some(([input,value])=>input.value&&input.value!==input.dataset.autoValue&&input.value!==value)){
  fields.igChoice.value='';
  restaurantFieldNotice(form,'保留你手動輸入的資料。要換另一間，可以先清空原本的店名、地址或地圖連結，再選一次。');
  return;
 }
 for(const input of [fields.name,fields.linkAddress,fields.map]){
  if(input.value===input.dataset.autoValue)input.value='';
  if(!input.value){delete input.dataset.autoValue;delete input.dataset.manual;}
 }
 fillRestaurant(form,true,pair,true);
 if(!pair.name)restaurantFieldNotice(form,'已帶入地址，請確認並填寫店名再儲存。');
}
let igConsent=false;
try{igConsent=localStorage.getItem(igConsentKey)==='yes';}catch{}
if(igConsent)loadIGResults();
function setIGConsent(form,allowed){
 igConsent=allowed;
 if(!allowed){clearIGLookup(form);clearIGChoices(form);igSessionResults.clear();saveIGResults();try{localStorage.removeItem('eat-today-ig-public-drafts-1');}catch{}}
 try{if(allowed)localStorage.setItem(igConsentKey,'yes');else localStorage.removeItem(igConsentKey);}catch{}
 fillRestaurant(form,true);
 scheduleIGLookup(form);
 if(!allowed)restaurantFieldNotice(form,'已關閉自動讀取。原連結和你已填的資料仍保留。');
}

function clearIGLookup(form){
 const last=igLookups.get(form);
 if(last){clearTimeout(last.timer);last.controller.abort();igLookups.delete(form);}
}
function scheduleIGLookup(form,delay=0){
 const raw=form.elements.linkText.value, parsed=readRestaurantShare(raw);
 if(igChoices.get(form)?.raw!==raw)clearIGChoices(form);
 if(igConsent&&igLookups.get(form)?.raw===raw)return;
 clearIGLookup(form);
 const post=!parsed.ambiguous&&parsed.source?.kind==='IG'&&!(parsed.name&&parsed.address)&&!form.dataset.id?instagramPost(parsed.source.url):null;
 form.querySelector('[data-ig-opt-in]').hidden=!post||igConsent;
 form.querySelector('[data-ig-opt-out]').hidden=!post||!igConsent;
 if(!post||!igConsent)return;
 const key=post.kind+'/'+post.id;
 const cached=igSessionResults.get(key);
 if(cached?.expires>Date.now()){showIGResult(form,cached);return;}
 const state={raw,controller:new AbortController()};
 state.timer=setTimeout(async()=>{
  if(!form.isConnected||form.elements.linkText.value!==raw)return;
  restaurantFieldNotice(form,'正在讀取公開 IG 介紹…');
  const current=()=>form.isConnected&&form.elements.linkText.value===raw&&igLookups.get(form)===state;
  const timeout=setTimeout(()=>state.controller.abort(),8500);
  try{
   const result=await resolvePublicIG(post,state.controller.signal);
   if(!current())return;
   if(validIGResult(result)){
    if(igSessionResults.size>=25)igSessionResults.delete(igSessionResults.keys().next().value);
    igSessionResults.set(key,{...result,expires:Date.now()+7*86400000});saveIGResults();showIGResult(form,result);return;
   }
   restaurantFieldNotice(form,result.status==='limit'?'IG 自動帶入暫時達到服務用量上限。可以先收藏原連結，稍後再試。':result.status==='busy'?'目前有太多查詢在跑，等一下再按「帶入店家資料」。':'這支 IG 貼文讀不到明確店名和地址。原連結可以先收藏，之後再整理。');
  }catch{if(current())restaurantFieldNotice(form,'目前讀不到這支 IG 貼文。可先收藏原連結，或貼上介紹文字。');}
  finally{clearTimeout(timeout);if(igLookups.get(form)===state)igLookups.delete(form);}
 },delay);
 igLookups.set(form,state);
}
export function restaurantFormValues(fields,limit,fallbackSource=null){
 const raw=String(fields.linkText||'').trim(),parsed=readRestaurantShare(raw);
 const source=parsed.source||fallbackSource;
 const address=String(fields.linkAddress||'').trim();
 const map=String(fields.map||'').trim()||parsed.map||(address?searchMap(fields.name,address):'');
 return {map,note:composeRestaurantNote(fields.note,source,address,limit),url:source?.url};
}
export function restaurantNoteDetails(value){
 const {source,address}=parseRestaurantNote(value);
 return `${address?'<p class="sub">地址：'+e(address)+'</p>':''}${source&&source.kind!=='Google Maps'?'<p><a href="'+e(source.url)+'" target="_blank" rel="noopener noreferrer">看原本的 '+e(source.kind)+' 介紹</a></p>':''}`;
}
function storeForm(store={id:'',name:'',map:'',price:'',minutes:'',rating:'',note:'',meals:[],categories:[]}) {
 modal(title(store.id?'編輯店家':'新增店家')+`<form data-form="store" data-id="${e(store.id)}">
 ${restaurantLinkFields(store.note)}
 <label>店名<input name="name" required maxlength="80" value="${e(store.name)}"></label>
 <label>Google Maps 連結<input name="map" type="url" value="${e(store.map)}"></label>
 ${regionFields(store,data.stores)}
 <label>約多少元<input name="price" type="number" min="0" value="${e(store.price)}"></label>
 <label>店家評價（1–5 顆星）<input name="rating" type="number" min="1" max="5" value="${e(store.rating)}"></label>
 <fieldset class="store-checks"><legend>餐別</legend><div class="row">
 <label class="check"><input type="checkbox" data-all-meals ${meals.every(item=>store.meals.includes(item))?'checked':''}>全部</label>
 ${meals.map(item=>`<label class="check"><input type="checkbox" name="meals" value="${item}" ${store.meals.includes(item)?'checked':''}>${item}</label>`).join('')}</div></fieldset>
 <fieldset class="store-checks"><legend>分類</legend><div class="row">${uniqueSorted([...data.categories,...store.categories]).map(item=>`<label class="check"><input type="checkbox" name="categories" value="${e(item)}" ${store.categories.includes(item)?'checked':''}>${e(item)}</label>`).join('')}</div>
 <label>新增分類<input name="newCategory" maxlength="60" placeholder="例如 速食、港式"></label></fieldset>
 <label>私人備註<textarea name="note" maxlength="1000">${e(parseRestaurantNote(store.note).note)}</textarea></label><button class="primary">儲存</button></form>`);
}
function detail(store) {
 const logs = data.history.filter(x=>x.store===store.id).sort((a,b)=>b.date.localeCompare(a.date));
 modal(title(store.name)+`<p>${store.closed===true?'<span class="tag">已歇業</span>':''}${storeTags(store)}</p>${regionLabel(store)?'<p class="sub">'+e(regionLabel(store))+'</p>':''}<p>${e(parseRestaurantNote(store.note).note)}</p>${restaurantNoteDetails(store.note)}${store.rating?`<p>店家評價 ${e(store.rating)} ★</p>`:''}<div class="row">${maps(store)}${btn('編輯','store',store.id)}${btn('記錄用餐','meal-log',store.id)}${drawPauseButton('personal',store)}${btn(store.closed===true?'恢復營業':'標為已歇業','personal-toggle-closed',store.id)}${btn('刪除','delete-store',store.id,'danger')}</div><h3>用餐紀錄</h3>${logs.map(log=>`<div class="card"><div class="between"><b>${e(log.date)}　${e(log.dish)}</b><small>${e(log.rating||'')}${log.rating?' ★':''}</small></div>${log.companions?'<p>同行 '+e(log.companions)+'</p>':''}<p>${e(log.note)}</p><div class="row">${btn('編輯','edit-log',log.id)}${btn('刪除','delete-log',log.id,'danger')}</div></div>`).join('')||'<p class="sub">還沒有紀錄。</p>'}`);
}
function logForm(store,log) {
 modal(title(store.name)+`<form data-form="meal-log" data-id="${e(store.id)}" data-log="${e(log?.id)}"><label>日期<input type="date" name="date" required value="${e(log?.date||today())}"></label><label>跟誰去吃<input name="companions" maxlength="100" value="${e(log?.companions)}"></label><label>點了什麼<input name="dish" maxlength="100" value="${e(log?.dish)}"></label><label>餐點評價（1–5 顆星）<input name="rating" type="number" min="1" max="5" value="${e(log?.rating)}"></label><label>備註<textarea name="note" maxlength="1000">${e(log?.note)}</textarea></label><button class="primary">儲存用餐紀錄</button></form>`);
}
export function render() {
 if(!themes[data.theme])data.theme=defaults.theme;
 const [,accent,wash]=themes[data.theme];
 document.documentElement.style.setProperty('--accent',accent);
 document.documentElement.style.setProperty('--line',accent);
 document.documentElement.style.setProperty('--wash',wash);
 document.querySelector('#nav').innerHTML=['首頁','清單','揪吃'].map((label,i)=>{
  const target=['home','list','rooms'][i], here=page===target&&!(pendingInvite&&room===invite);
  return `<button class="${here?'on':''}" data-action="nav" data-value="${target}" ${here?'aria-current="page"':''}><svg viewBox="0 0 25 24" aria-hidden="true">${icons[i]}</svg>${label}</button>`;
 }).join('');
 view.innerHTML=page==='home'?home():page==='list'?list():roomsView('event',room);
}
function merge(incoming) {
 const known=(value)=>typeof value==='string' && value.length<=2000;
 const textArray=(value)=>Array.isArray(value) && value.every(known);
 const fields=(item,keys)=>item && keys.every(field=>known(item[field]));
 if(!incoming || !Array.isArray(incoming.stores)||!Array.isArray(incoming.history)||!textArray(incoming.categories)
    || !incoming.stores.every(item=>fields(item,['id','name','map','price','minutes','note']) && textArray(item.meals) && textArray(item.categories) && (item.region===undefined || (known(item.region) && item.region.length<=80)))
    || !incoming.history.every(item=>fields(item,['id','store','date','dish','rating','note']) && (item.companions===undefined || (known(item.companions) && item.companions.length<=100)))) throw Error('這個檔案不是有效的備份。');
 if(!confirm(`匯入 ${incoming.stores.length} 家店、${incoming.history.length} 筆用餐紀錄？這台裝置已有的紀錄會保留。`))return;
 const combine=(left,right)=>[...new Map([...left,...right].map(x=>[x.id,x])).values()];
 save({...data,stores:combine(incoming.stores,data.stores),history:combine(incoming.history,data.history),categories:[...new Set([...data.categories,...incoming.categories])]});
 close();render();notify('已匯入');
}
function personalCategories() {
 modal(title('管理分類')+`<div class="row">${btn('＋ 新增分類','new-category','','primary')}</div>${data.categories.map(name=>`<div class="card between"><b>${e(name)}</b><div class="row">${btn('改名','personal-rename-category',name)}${btn('刪除分類','personal-remove-category',name,'danger')}</div></div>`).join('')||'<p class="empty">還沒有分類。</p>'}`);
}
function replacePersonalCategory(oldName,newName) {
 if(!data.categories.includes(oldName)||newName===oldName)return;
 const replace=items=>[...new Set(items.map(name=>name===oldName?newName:name).filter(Boolean))];
 const stores=data.stores.map(store=>store.categories.includes(oldName)?{...store,categories:replace(store.categories)}:store);
 save({...data,categories:replace(data.categories),stores});
 if(category===oldName)category=newName;
 if(filter.category===oldName)filter.category=newName;
 resetDraw();
}
const actions = {
 nav(value){navigate({page:value,room:'',shared});},
 'list-mode'(value){navigate({page:'list',room:'',shared:value==='shared'});},
 settings, close, 'app-back':back, filters,
 theme(value){if(themes[value])save({...data,theme:value,themeChosen:true});render();settings();},
 meal(value){resetDraw();filter.meal=value==='全部'?'':value;render();},
 pick:animatePick,
 'pause-draw-store'(id){const store=data.stores.find(x=>x.id===id);if(store)showDrawPause('personal',store);},
 'draw-pauses'(){showDrawPauses('personal',data.stores);},
 'set-draw-pause'(id){changeDrawPause('personal',data.stores.find(x=>x.id===id));},
 'set-draw-pause:undo'(id){changeDrawPause('personal',data.stores.find(x=>x.id===id),true);},
 'reset-draw-conditions'(){resetDraw();filter={};render();},
 category(value){category=value==='全部'?'':value;render();},
 'personal-categories':personalCategories,
 'personal-rename-category'(value){modal(title('修改分類名稱')+`<form data-form="rename-personal-category" data-id="${e(value)}"><label>分類名稱<input name="name" maxlength="60" value="${e(value)}" required></label><button class="primary">儲存</button></form>`);},
 'personal-remove-category'(value){if(confirm(`刪除「${value}」分類？店家會保留。`)){replacePersonalCategory(value,'');render();personalCategories();}},
 'new-category'(){modal(title('新增分類')+'<form data-form="category"><label>名稱<input name="name" maxlength="60" required></label><button class="primary">新增</button></form>');},
 'category-pick'(){resetDraw();Object.assign(filter,{category,city:personalCity,district:personalDistrict});navigate({page:'home',room:'',shared});return animatePick();},
 'restaurant-fill'(){const form=dialog.querySelector('form');if(form?.elements.linkText){fillRestaurant(form,true);scheduleIGLookup(form);}},
 'restaurant-ig-enable'(){const form=dialog.querySelector('form');if(form?.elements.linkText)setIGConsent(form,true);},
 'restaurant-ig-disable'(){const form=dialog.querySelector('form');if(form?.elements.linkText)setIGConsent(form,false);},
 'restaurant-keep'(){
  const form=dialog.querySelector('form');
  if(!form?.elements.linkText)return;
  const kept=saveLinkDraft(form.elements.linkText.value);
  refreshDraftControls(form,kept?.identity||'');
  restaurantFieldNotice(form,kept?'已先收藏在這台裝置。下次從「＋ 加店」就找得到。':'這筆已存到個人清單，不會再列入待整理。');
  if(kept)notify('連結已收藏');
 },
 'restaurant-forget'(){
  const form=dialog.querySelector('form');if(!form?.elements.linkText)return;
  const url=readRestaurantShare(form.elements.linkText.value).source?.url;
  if(!url||!linkDrafts().some(draft=>draft.identity===restaurantDraftIdentity(url))){restaurantFieldNotice(form,'這個連結還沒有收藏。');return;}
  clearRestaurantDraft(url);
  refreshDraftControls(form,'');
  restaurantFieldNotice(form,'已移除暫存。表單目前填的內容仍保留。');
 },
 store(value){storeForm(data.stores.find(x=>x.id===value));},
 'store-detail'(value){detail(data.stores.find(x=>x.id===value));},
 'personal-closed-filter'(value){personalClosed=value==='closed';render();},
 'personal-toggle-closed'(value){
  const store=data.stores.find(x=>x.id===value);if(!store)return;
  const updated={...store,closed:store.closed!==true};
  if(updated.closed&&!confirm('標為已歇業？店家會移到「已歇業」，不再參與抽選。'))return;
  save({...data,stores:data.stores.map(x=>x.id===value?updated:x)});
  resetDraw();close();render();notify(updated.closed?'已標為歇業，不再抽到這家':'已恢復營業');
 },
 'delete-store'(value){if(confirm('刪除店家與相關用餐紀錄？')){save({...data,stores:data.stores.filter(x=>x.id!==value),history:data.history.filter(x=>x.store!==value)});close();render();}},
 'meal-log'(value){logForm(data.stores.find(x=>x.id===value));},
 'edit-log'(value){const log=data.history.find(x=>x.id===value);logForm(data.stores.find(x=>x.id===log.store),log);},
 'delete-log'(value){if(confirm('刪除這筆用餐紀錄？')){const log=data.history.find(x=>x.id===value);save({...data,history:data.history.filter(x=>x.id!==value)});detail(data.stores.find(x=>x.id===log.store));}},
 export(){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='今天吃什麼_'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);},
 async backup(){if(!configured)throw Error('請先設定 Firebase。');if(await cloud.backup(data)){save({...data,backedUp:new Date().toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})});settings();notify('備份完成');}},
 async restore(){if(!configured)throw Error('請先設定 Firebase。');merge(await cloud.restore());}
};
export function refreshRooms() { if(page==='rooms'||(page==='list'&&shared))render(); }
document.addEventListener('click',async event=>{
 const target=event.target.closest('[data-action]');
 if(!target||target.disabled)return;
 target.disabled=true;
 try {
  const {action,value}=target.dataset;
  if(actions[action])await actions[action](value);
  else await roomAction(action,value);
 }catch(error){notify(error.message||'操作失敗，請再試一次。');}
 finally{target.disabled=false;}
});
document.addEventListener('input',event=>{
 if(event.target.name==='linkText'&&event.target.form){fillRestaurant(event.target.form,true);scheduleIGLookup(event.target.form,500);}
 if(['linkAddress','name','map'].includes(event.target.name)&&event.target.form?.elements.linkText){
  const form=event.target.form,map=form.elements.map;
  delete event.target.dataset.autoValue;event.target.dataset.manual='yes';
  if(event.target.name!=='map'){
   if(map.value&&map.value===map.dataset.autoValue){map.value='';delete map.dataset.autoValue;}
   const {map:direct}=readRestaurantShare(form.elements.linkText.value);
   const address=form.elements.linkAddress.value.trim();
   if(!map.value&&(direct||address)){
    map.value=direct||searchMap(form.elements.name.value,address);map.dataset.autoValue=map.value;
   }
  }
 }
 if(event.target.id==='search'){
  search=event.target.value;document.querySelector('#store-cards').innerHTML=storeCards();
 }
});
document.addEventListener('change',async event=>{
 const target=event.target,form=target.form;
 if(target.name==='igChoice'&&form?.elements.linkText){applyIGChoice(form);return;}
 if(target.name==='linkDraft'&&target.value!==''&&form?.elements.linkText){
  const draft=linkDrafts().find(item=>item.identity===target.value);
  if(draft){form.elements.linkText.value=draft.raw;fillRestaurant(form,true);scheduleIGLookup(form);}return;
 }
 if(form?.dataset.form==='store'&&(target.hasAttribute('data-all-meals')||target.name==='meals')){
  const all=form.querySelector('[data-all-meals]'),inputs=[...form.querySelectorAll('[name=meals]')];
  if(target===all)inputs.forEach(input=>input.checked=all.checked);
  else all.checked=inputs.every(input=>input.checked);
  return;
 }
 if(form?.dataset.form==='filters'&&target.name==='city'){
  form.elements.district.innerHTML=drawDistrictOptions(target.value,'');return;
 }
 if(event.target.id==='personal-city-filter'){personalCity=event.target.value;personalDistrict='';render();return;}
 if(event.target.id==='personal-district-filter'){personalDistrict=event.target.value;render();return;}
 if(!event.target.hasAttribute('data-import'))return;
 try { const file=event.target.files[0];if(file)merge(JSON.parse(await file.text())); }
 catch(error){notify(error.message||'匯入失敗');}
 finally { event.target.value=''; }
});
document.addEventListener('submit',async event=>{
 const form=event.target;
 if(!form.dataset.form)return;
 event.preventDefault();
 const submitter=event.submitter;
 if(submitter?.disabled)return;
 if(submitter)submitter.disabled=true;
 const input=new FormData(form), fields=Object.fromEntries(input);
 try {
 switch(form.dataset.form) {
  case 'filters':resetDraw();filter={meal:filter.meal,...fields};break;
  case 'category': {
   const name=fields.name.trim();if(!name)throw Error('請填分類名稱。');
   save({...data,categories:[...new Set([...data.categories,name])]});break;
  }
  case 'rename-personal-category': {
   const name=fields.name.trim(),original=form.dataset.id;
   if(!name)throw Error('請填分類名稱。');
   if(name!==original&&data.categories.includes(name)&&!confirm(`把「${original}」合併到「${name}」？`))return;
   replacePersonalCategory(original,name);break;
  }
  case 'store': {
   const name=fields.name.trim();
   if(!name)throw Error('請填店名。');
   const link=restaurantFormValues(fields,1000);
   if(link.map && !mapURL(link.map))throw Error('請貼上 Google Maps 連結。');
   const categories=[...new Set([...input.getAll('categories'),fields.newCategory?.trim()].filter(Boolean))];
   const {city,district,price,rating}=fields;
   const old=data.stores.find(x=>x.id===form.dataset.id);
   const store={id:old?.id||id(),...(old?.closed===true?{closed:true}:{}),name,map:link.map,price,rating,note:link.note,minutes:old?.minutes??'',categories,meals:input.getAll('meals'),region:formatRegion({city,district})};
   save({...data,stores:[...data.stores.filter(x=>x.id!==store.id),store],categories:[...new Set([...data.categories,...categories])]});if(!old)recordTodayRestaurantAddition();clearRestaurantDraft(link.url);break;
  }
  case 'meal-log': {
   const log={...fields,id:form.dataset.log||id(),store:form.dataset.id};
   save({...data,history:[...data.history.filter(x=>x.id!==log.id),log]});notify('已儲存用餐紀錄');break;
  }
  default:await roomAction(form.dataset.form,form.dataset.id,fields);return;
 }
 close();render();
 }catch(error){notify(error.message||'儲存失敗，請再試一次。');}
 finally{if(submitter)submitter.disabled=false;}
});
if(invite){
 backTrail.push({page,room:'',shared,scroll:0,nodes:null});
 syncBackMarker();
}
render();
scheduleDrawPause();
const shareParams=new URL(location.href).searchParams;
if(shareParams.has('shareTitle')||shareParams.has('shareText')||shareParams.has('shareUrl')){
 const raw=[shareParams.get('shareTitle'),shareParams.get('shareText'),shareParams.get('shareUrl')].filter(Boolean).join('\n').slice(0,5000);
 navigate({page:'list',room:'',shared:false});
 storeForm();
 const form=dialog.querySelector('form');
 if(form?.elements.linkText){
  form.querySelector('.restaurant-link-box').open=true;
  form.elements.linkText.value=raw;
  fillRestaurant(form,true);
  if(readRestaurantShare(raw).source){
   try{
    const kept=saveLinkDraft(raw);
    refreshDraftControls(form,kept?.identity||'');
    const status=form.querySelector('[data-link-status]');status.textContent+=kept?' 原連結已先收藏。':' 這筆已在個人清單，不會再列入待整理。';
   }catch(error){notify(error.message);}
  }
  scheduleIGLookup(form);
 }
 const clean=new URL(location.href);
 for(const param of ['shareTitle','shareText','shareUrl'])clean.searchParams.delete(param);
 history.replaceState(history.state,'',clean);
}
if ('serviceWorker' in navigator && location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(console.error);
