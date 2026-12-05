import {cloud, configured, roomsView, roomAction} from './cloud.js';

const themes = {
 bento:['便當','#536938','#e6ebd7'], dessert:['甜點','#884862','#f3dbe8'],
 snack:['小吃','#a13c27','#f5dfc5'], banquet:['滿漢全席','#9a3529','#f5e4bc'],
 bar:['無酒不歡','#662f4b','#eedce8']
};
const meals = ['早餐','早午餐','午餐','晚餐','下午茶','飲料','宵夜'];
const key = 'eat-today-1';
const defaults = {stores:[], history:[], categories:[], theme:'bento'};
let data;
try { data = {...defaults,...JSON.parse(localStorage.getItem(key))}; }
catch { data = {...defaults}; }
let page = 'home', filter = {}, result = '', tried = false, category = '', search = '', shared = false;
const view = document.querySelector('#view');
const dialog = document.querySelector('#dialog');
const body = document.querySelector('#dialog-body');
const invite = new URL(location.href).searchParams.get('join') || '';
let room = invite;
if (invite) page = 'rooms';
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
export const title = (value)=>`<div class="between"><h2>${e(value)}</h2>${btn('關閉','close','','plain')}</div>`;
export function modal(html) { body.innerHTML=html; if(!dialog.open)dialog.showModal(); }
export function close() { dialog.close(); }
export const stores = ()=>data.stores;
export function editRoom(value) { room=value; render(); }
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
function themesUI() {
 return `<div class="themes">${Object.entries(themes).map(([name,[label]])=>`<button data-action="theme" data-value="${name}" class="chip ${name===data.theme?'on':''}"><img alt="" src="${name}.webp">${label}</button>`).join('')}</div>`;
}
function settings() {
 modal(title('設定')+`<h3>外觀風格</h3>${themesUI()}<div class="card"><h3>私人清單備份</h3><div class="row">${btn('匯出 JSON','export')}<label class="light">匯入 JSON<input hidden type="file" data-import accept=".json,application/json"></label></div></div><div class="card"><h3>Google 備份</h3><p class="sub">${configured?'手動備份與還原。':'Firebase 設定完成後即可使用。'}</p><div class="row">${btn('備份到 Google','backup')}${btn('從 Google 還原','restore')}</div>${data.backedUp?'<p>上次備份 '+e(data.backedUp)+'</p>':''}<div class="row">${btn('菜單空間管理','menu-manager')}</div></div>`);
}
function chips(items,selected,action,extra='') {
 return `<div class="chips ${extra||'scroll'}">${items.map(item=>btn(item,action,item,'chip '+(selected===item?'on':''))).join('')}</div>`;
}
function eligible() {
 return data.stores.filter(store=>{
  const min = Date.now()-Number(filter.days||0)*86400000;
  return (!filter.meal || store.meals.includes(filter.meal))
    && (!filter.budget || (store.price!=='' && Number(store.price)<=Number(filter.budget)))
    && (!filter.minutes || (store.minutes!=='' && Number(store.minutes)<=Number(filter.minutes)))
    && (!filter.mood || [store.name,store.note,...store.categories].some(value=>value.toLowerCase().includes(filter.mood.toLowerCase())))
    && (!filter.days || !data.history.some(entry=>entry.store===store.id && Date.parse(entry.date+'T12:00:00+08:00')>=min));
 });
}
function pick(pool=eligible()) {
 tried=true;
 const alternatives = pool.filter(store=>store.id!==result);
 const options = alternatives.length?alternatives:pool;
 result=options.length?options[Math.floor(Math.random()*options.length)].id:'';
}
function storeTags(store) {
 return [...new Set([...store.meals,...store.categories])].map(tag=>`<span class="tag">${e(tag)}</span>`).join('');
}
function home() {
 const selected = data.stores.find(store=>store.id===result);
 return `${chips(meals,filter.meal,'meal','meal-chips')}<div class="center"><img class="hero" src="${data.theme}.webp" alt="${themes[data.theme][0]}插畫"><button class="primary draw" data-action="pick"><img src="button.webp" alt="幫我決定"></button><div>${btn('抽選條件','filters','','plain')}</div></div>${selected?drawResult(selected):tried?`<div class="card center">${data.stores.length?'目前沒有符合條件的店家。':'先收藏幾家店，就能開始抽。'}${!data.stores.length?btn('＋ 加店','store'):''}</div>`:''}`;
}
function drawResult(store) {
 const latest = data.history.filter(x=>x.store===store.id).sort((a,b)=>b.date.localeCompare(a.date))[0];
 return `<section class="card" id="draw-result"><h2>${e(store.name)}</h2>${latest?`<p>上次吃 ${e(latest.dish||'未填餐點')}${latest.rating?' · '+e(latest.rating)+' ★':''}</p>`:''}${store.note?`<p>${e(store.note)}</p>`:''}<div class="row">${btn('今天吃這家','meal-log',store.id,'primary')}${btn('再抽一次','pick')}${maps(store)}</div></section>`;
}
function filters() {
 modal(title('抽選條件')+`<form data-form="filters"><div class="split"><label>預算上限（元）<input name="budget" type="number" min="1" value="${e(filter.budget)}"></label><label>步行時間上限（分鐘）<input name="minutes" type="number" min="1" value="${e(filter.minutes)}"></label></div><label>想吃的口味或分類<input name="mood" value="${e(filter.mood)}" placeholder="例如 熱湯"></label><label>避開最近幾天吃過的店<input name="days" type="number" min="1" max="365" value="${e(filter.days)}"></label><button class="primary">套用</button></form>`);
}
function filteredStores() {
 return data.stores.filter(store=>(!category || store.categories.includes(category)) &&
  (!search || [store.name,store.note,...store.categories,...store.meals].some(text=>text.toLowerCase().includes(search.toLowerCase()))));
}
function storeCards() {
 return filteredStores().map(store=>`<article class="card"><div class="between"><h3>${e(store.name)}</h3>${btn('詳情','store-detail',store.id)}</div><p>${storeTags(store)}</p><small>${store.price!==''?'約 $'+e(store.price)+'　':''}${store.minutes!==''?'走路 '+e(store.minutes)+' 分':''}</small></article>`).join('')||'<p class="empty">這裡還沒有符合的店家。</p>';
}
function list() {
 return `<div class="row">${btn('我的清單','list-mode','','chip '+(!shared?'on':''))}${btn('共享清單','list-mode','shared','chip '+(shared?'on':''))}</div>`+
 (shared?roomsView('list',room):`<div class="card"><div class="between"><h2>我的清單</h2>${btn('＋ 加店','store','','primary')}</div><input id="search" placeholder="搜尋店名、分類或備註" aria-label="搜尋店家" value="${e(search)}">${chips(['全部',...data.categories],category||'全部','category')}<div class="row">${btn('＋ 分類','new-category')}${category?btn('從這個分類抽','category-pick'):''}</div></div><div id="store-cards">${storeCards()}</div>`);
}
function storeForm(store={id:'',name:'',map:'',price:'',minutes:'',rating:'',note:'',meals:[],categories:[]}) {
 modal(title(store.id?'編輯店家':'新增店家')+`<form data-form="store" data-id="${e(store.id)}">
 <label>店名<input name="name" required maxlength="80" value="${e(store.name)}"></label>
 <label>Google Maps 連結<input name="map" type="url" value="${e(store.map)}"></label>
 <div class="split"><label>約多少元<input name="price" type="number" min="0" value="${e(store.price)}"></label><label>走路幾分鐘<input name="minutes" type="number" min="0" value="${e(store.minutes)}"></label></div>
 <label>店家評價（1–5 顆星）<input name="rating" type="number" min="1" max="5" value="${e(store.rating)}"></label>
 <div class="row">${meals.map(item=>`<label class="check"><input type="checkbox" name="meals" value="${item}" ${store.meals.includes(item)?'checked':''}>${item}</label>`).join('')}</div>
 <label>分類（用逗號隔開）<input name="categories" maxlength="250" placeholder="公司附近、台式小吃" value="${e(store.categories.join('、'))}"></label>
 <label>私人備註<textarea name="note" maxlength="1000">${e(store.note)}</textarea></label><button class="primary">儲存</button></form>`);
}
function detail(store) {
 const logs = data.history.filter(x=>x.store===store.id).sort((a,b)=>b.date.localeCompare(a.date));
 modal(title(store.name)+`<p>${storeTags(store)}</p><p>${e(store.note)}</p>${store.rating?`<p>店家評價 ${e(store.rating)} ★</p>`:''}<div class="row">${maps(store)}${btn('編輯','store',store.id)}${btn('記錄用餐','meal-log',store.id)}${btn('刪除','delete-store',store.id,'danger')}</div><h3>用餐紀錄</h3>${logs.map(log=>`<div class="card"><div class="between"><b>${e(log.date)}　${e(log.dish)}</b><small>${e(log.rating||'')}${log.rating?' ★':''}</small></div>${log.companions?'<p>同行 '+e(log.companions)+'</p>':''}<p>${e(log.note)}</p><div class="row">${btn('編輯','edit-log',log.id)}${btn('刪除','delete-log',log.id,'danger')}</div></div>`).join('')||'<p class="sub">還沒有紀錄。</p>'}`);
}
function logForm(store,log) {
 modal(title(store.name)+`<form data-form="meal-log" data-id="${e(store.id)}" data-log="${e(log?.id)}"><label>日期<input type="date" name="date" required value="${e(log?.date||today())}"></label><label>跟誰去吃<input name="companions" maxlength="100" value="${e(log?.companions)}"></label><label>點了什麼<input name="dish" maxlength="100" value="${e(log?.dish)}"></label><label>餐點評價（1–5 顆星）<input name="rating" type="number" min="1" max="5" value="${e(log?.rating)}"></label><label>備註<textarea name="note" maxlength="1000">${e(log?.note)}</textarea></label><button class="primary">儲存用餐紀錄</button></form>`);
}
export function render() {
 if(!themes[data.theme])data.theme='bento';
 const [,accent,wash]=themes[data.theme];
 document.documentElement.style.setProperty('--accent',accent);
 document.documentElement.style.setProperty('--line',accent);
 document.documentElement.style.setProperty('--wash',wash);
 document.querySelector('#nav').innerHTML=['首頁','清單','揪吃'].map((label,i)=>{
  const target=['home','list','rooms'][i];
  return `<button class="${page===target?'on':''}" data-action="nav" data-value="${target}" ${page===target?'aria-current="page"':''}><svg viewBox="0 0 25 24" aria-hidden="true">${icons[i]}</svg>${label}</button>`;
 }).join('');
 view.innerHTML=page==='home'?home():page==='list'?list():roomsView('event',room);
}
function merge(incoming) {
 const known=(value)=>typeof value==='string' && value.length<=2000;
 const textArray=(value)=>Array.isArray(value) && value.every(known);
 const fields=(item,keys)=>item && keys.every(field=>known(item[field]));
 if(!incoming || !Array.isArray(incoming.stores)||!Array.isArray(incoming.history)||!textArray(incoming.categories)
    || !incoming.stores.every(item=>fields(item,['id','name','map','price','minutes','note']) && textArray(item.meals) && textArray(item.categories))
    || !incoming.history.every(item=>fields(item,['id','store','date','dish','rating','note']) && (item.companions===undefined || (known(item.companions) && item.companions.length<=100)))) throw Error('這個檔案不是有效的備份。');
 if(!confirm(`匯入 ${incoming.stores.length} 家店、${incoming.history.length} 筆用餐紀錄？這台裝置已有的紀錄會保留。`))return;
 const combine=(left,right)=>[...new Map([...left,...right].map(x=>[x.id,x])).values()];
 save({...data,stores:combine(incoming.stores,data.stores),history:combine(incoming.history,data.history),categories:[...new Set([...data.categories,...incoming.categories])]});
 close();render();notify('已匯入');
}
const actions = {
 nav(value){page=value;room='';render();window.scrollTo(0,0);},
 'list-mode'(value){shared=value==='shared';room='';render();},
 settings, close, filters,
 theme(value){if(themes[value])save({...data,theme:value});render();settings();},
 meal(value){filter.meal=filter.meal===value?'':value;result='';tried=false;render();},
 pick(){pick();render();document.querySelector('#draw-result')?.scrollIntoView({block:'nearest'});},
 category(value){category=value==='全部'?'':value;render();},
 'new-category'(){modal(title('新增分類')+'<form data-form="category"><label>名稱<input name="name" maxlength="30" required></label><button class="primary">新增</button></form>');},
 'category-pick'(){pick(filteredStores());page='home';render();document.querySelector('#draw-result')?.scrollIntoView({block:'nearest'});},
 store(value){storeForm(data.stores.find(x=>x.id===value));},
 'store-detail'(value){detail(data.stores.find(x=>x.id===value));},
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
 if(event.target.id==='search'){
  search=event.target.value;document.querySelector('#store-cards').innerHTML=storeCards();
 }
});
document.addEventListener('change',async event=>{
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
  case 'filters':filter={meal:filter.meal,...fields};result='';tried=false;break;
  case 'category': {
   const name=fields.name.trim();if(!name)throw Error('請填分類名稱。');
   save({...data,categories:[...new Set([...data.categories,name])]});break;
  }
  case 'store': {
   const name=fields.name.trim();
   if(!name)throw Error('請填店名。');
   if(fields.map && !mapURL(fields.map))throw Error('請貼上 Google Maps 連結。');
   const categories=[...new Set(fields.categories.split(/[,，、]/).map(x=>x.trim()).filter(Boolean))];
   const store={...fields,id:form.dataset.id||id(),name,categories,meals:input.getAll('meals')};
   save({...data,stores:[...data.stores.filter(x=>x.id!==store.id),store],categories:[...new Set([...data.categories,...categories])]});break;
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
render();
const shareParams=new URL(location.href).searchParams;
if(shareParams.has('shareTitle')||shareParams.has('shareText')||shareParams.has('shareUrl')){
 const shareText=shareParams.get('shareText')||'';
 const shareURL=[shareParams.get('shareUrl'),...(shareText.match(/https:\/\/[^\s]+/g)||[])].map(mapURL).find(Boolean);
 const name=(shareParams.get('shareTitle')||shareText.split(/https:\/\//)[0]).trim().slice(0,80);
 page='list';render();
 storeForm({id:'',name,map:shareURL||'',price:'',minutes:'',rating:'',note:'',meals:[],categories:[]});
 const clean=new URL(location.href);
 for(const param of ['shareTitle','shareText','shareUrl'])clean.searchParams.delete(param);
 history.replaceState(null,'',clean);
}
if ('serviceWorker' in navigator && location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(console.error);
