const urls=/https?:\/\/[^\s<>「」『』【】]+/gi;
const socialDomains=['instagram.com','threads.net','threads.com','facebook.com','fb.watch'];
const mapsHosts=['maps.app.goo.gl','maps.google.com','maps.google.com.tw','google.com','www.google.com','www.google.com.tw','goo.gl'];
const textClean=value=>String(value||'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
const unique=values=>[...new Set(values.filter(Boolean))];
export function supportedLink(raw){
 try{
  const url=new URL(String(raw).trim().replace(/[),，。！？、；：\]）】]+$/u,''));
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.href.length>1100)return null;
  const h=url.hostname.replace(/\.$/,'').toLowerCase();
  const base=socialDomains.find(domain=>h===domain||h.endsWith('.'+domain));
  if(base){
   if(!url.pathname.replaceAll('/',''))return null;
   url.hash='';
   for(const key of [...url.searchParams.keys()])if(/^(utm_.+|igsh(id)?|fbclid|mibextid|fqnt|ref|refsrc)$/i.test(key))url.searchParams.delete(key);
   return {url:url.href,kind:base.includes('instagram')?'IG':base.includes('threads')?'Threads':'Facebook'};
  }
  if(mapsHosts.includes(h)&&(['maps.app.goo.gl','maps.google.com','maps.google.com.tw'].includes(h)||/^\/maps(?:\/|$)/.test(url.pathname)))return {url:url.href,kind:'Google Maps'};
 }catch{}
 return null;
}
const mapPlace=url=>{
 try {
  const u=new URL(url), slug=u.pathname.match(/\/maps\/place\/([^/]+)/)?.[1];
  if(slug)return textClean(decodeURIComponent(slug.replaceAll('+',' '))).slice(0,80);
  const q=textClean(u.searchParams.get('query')||u.searchParams.get('q'));
  return q&&!/^(place_id:|[-+]?\d+(\.\d+)?\s*,)/i.test(q)&&q.length<=80?q:'';
 }catch{return '';}
};
export function readRestaurantShare(value,extra=''){
 const raw=String(value||'').slice(0,6500)+'\n'+String(extra||'').slice(0,1200);
 const sources=unique((raw.match(urls)||[]).map(s=>supportedLink(s)?.url));
 const links=sources.map(supportedLink);
 const source=links.find(l=>l.kind!=='Google Maps')||links[0];
 const maps=links.filter(l=>l.kind==='Google Maps');
 const lines=raw.replace(urls,'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const names=unique(lines.map(line=>{
  const match=line.match(/^(?:[📍🏠🏪🍽️🔹•\s-])*?(?:店名|餐廳名稱|餐廳|店家名稱|店家|餐點店家)[：:\s]+(.+)$/u);
  const name=textClean(match?.[1]);return name.length<=80?name:'';
 }));
 const addresses=unique(lines.map(line=>{
  const match=line.match(/^(?:[📍🏠🏪🗺️🔹•\s-])*?(?:店家地址|地址|分店地址|位置|地點)[：:\s]+(.+)$/u);
  const value=textClean(match?.[1]||line.replace(/^📍\s*/u,''));
  if(value.length>160||!/[\d０-９一二三四五六七八九十]+\s*(?:號|樓|之)/u.test(value)||!/(?:路|街|大道|段|巷|弄)/u.test(value))return '';
  return value;
 }));
 const ambiguous=names.length>1||addresses.length>1||maps.length>1;
 const name=ambiguous?'':names[0]||(maps.length===1?mapPlace(maps[0].url):'');
 return {source,name,address:ambiguous?'':addresses[0]||'',map:!ambiguous&&maps.length===1?maps[0].url:'',ambiguous};
}
export const searchMap=(name,address)=>'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([textClean(name),textClean(address)].filter(Boolean).join(' '));
export function parseRestaurantNote(value){
 let source=null,address='';
 const note=String(value||'').split('\n').filter(line=>{
  if(!source&&line.startsWith('來源連結：')){source=supportedLink(line.slice(5));if(source)return false;}
  if(!address&&line.startsWith('地址：')){address=line.slice(3);return false;}
  return true;
 }).join('\n').trim();
 return {note,source,address};
}
export function composeRestaurantNote(note,source,address,limit){
 const parts=[String(note||'').trim(),address?'地址：'+textClean(address).slice(0,160):'',source?'來源連結：'+source.url:''].filter(Boolean);
 const out=parts.join('\n');
 if(Array.from(out).length>limit)throw Error('備註、地址和來源連結合計太長，請縮短備註或換較短的分享連結。');
 return out;
}

export function instagramPost(raw){
 try{
  const u=new URL(raw);
  if(u.protocol!=='https:'||!['www.instagram.com','instagram.com','m.instagram.com'].includes(u.hostname)||u.username||u.password||u.port)return null;
  const match=u.pathname.match(/^\/(reel|reels|p)\/([A-Za-z0-9_-]{5,24})\/?$/);
  return match?{kind:match[1]==='p'?'p':'reel',id:match[2]}:null;
 }catch{return null;}
}

export function restaurantDraftIdentity(raw){
 const link=supportedLink(raw);
 if(!link)return '';
 const post=link.kind==='IG'&&instagramPost(link.url);
 // The shortcode identifies the post even across /p/, /reel/, signed share queries or trailing slash.
 return post?'ig:'+post.id:link.url;
}
const entity = /&(#(?:x[0-9a-f]+|[0-9]+)|amp|lt|gt|quot|apos|nbsp);/gi;
function plain(html) {
 const names={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
 return html.replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]*>/g,'').replace(entity,(_,part)=>{
  if(part[0]!=='#')return names[part.toLowerCase()]||'';
  const hex=part[1]?.toLowerCase()==='x';
  const n=Number.parseInt(part.slice(hex?2:1),hex?16:10);
  return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'';
 });
}
// Find locations first; pick a name from the same block, not from the whole post.
const streetAddress=/(?:台北市|臺北市|新北市|基隆市|桃園市|新竹市|新竹縣|苗栗縣|台中市|臺中市|彰化縣|南投縣|雲林縣|嘉義市|嘉義縣|台南市|臺南市|高雄市|屏東縣|宜蘭縣|花蓮縣|台東縣|臺東縣|澎湖縣|金門縣|連江縣)\s*[\p{Script=Han}]{1,7}(?:區|鄉|鎮|市)\s*[^\r\n，。！!？?：:｜|；;]{1,55}?(?:大道|路|街|巷|弄)[^\r\n，。！!？?：:｜|；;]{0,35}?[0-9０-９]+(?:\s*[-－之]\s*[0-9０-９]+)?\s*號(?:之[0-9０-９]+)?(?:\s*[0-9０-９]+\s*樓)?/gu;
const venueBuilding=/(?:新光三越|遠東巨城|遠東百貨|遠百|微風|漢神|京站|百貨|購物中心|商場|購物廣場|美食街|誠品生活|LaLaport|SOGO|Mitsui\s+Outlet)/iu;
const venueFloor=/(?:B\s*[1-9]\d*\s*F?|[1-9]\d*\s*(?:F|樓)|地下\s*[一二三四五六七八九十\d]+\s*樓)\s*[）)]?$/iu;
const labelBreak=/^[\p{P}\p{S}\p{Z}\t]+/u;
const addressLabel=/^(?:店家地址|分店地址|地址|地點|位置)(?=[\p{P}\p{S}\p{Z}\t]|$)/u;
const shopLabel=/^(?:店名|店家名稱|餐廳名稱|店家|餐廳)(?=[\p{P}\p{S}\p{Z}\t]|$)/u;
const contact=/^(?:(?:營業時間|營業時段|週[一二三四五六日天]|時間|公休|電話|訂位電話|交通|營業|價位|低消)(?=[\p{P}\p{S}\p{Z}\t\d]|$)|[⏰⏱🕐☎📞🕒]|\d{1,2}[:：]\d{2})/u;
const foodWord=/(?:鐵板燒|燒肉|壽喜燒|涮涮鍋|鍋物|火鍋|餐廳|食堂|咖啡|甜點|拉麵|小館|小吃|餐酒館|居酒屋|牛排|專門店|分店|株式會社|料理|茶屋|冰室|店$)/u;
function shopLine(line,{plainOK=false}={}){
 const original=line.trim();
 const marker=/^(?:\p{Extended_Pictographic}\uFE0F?\s*|\d{1,2}[.、．)）]\s*|[•●◆▪]\s*)/u;
 const marked=marker.test(original);
 const body=original.replace(marker,'').replace(labelBreak,'').trim();
 if(!body||addressLabel.test(body)||contact.test(body)||venueFloor.test(body)&&venueBuilding.test(body))return '';
 const explicit=shopLabel.test(body);
 const name=(explicit?body.replace(shopLabel,'').replace(labelBreak,''):body).trim();
 if(name.length<2||name.length>80||!/[\p{L}]/u.test(name)||/^https?:|^[@#＃]/iu.test(name))return '';
 // Strong labels can contain any interior punctuation, including slashes and branch separators.
 if(!explicit&&/[。！？!?；;＃#]|(?:推薦|必吃|吃到飽|好吃|我覺得|大家|這家|今天|套餐|CP值|平價).{0,20}/iu.test(name))return '';
 if(explicit||((marked||foodWord.test(name)||plainOK)&&name.length<=54))return name;
 return '';
}
function captionCandidates(html){
 const caption=plain(html.replace(/<a\b[^>]*class=["']CaptionUsername["'][^>]*>[\s\S]*?<\/a\s*>/i,'')
  .replace(/<\/(?:p|li|div)\s*>/gi,'\n'));
 const lines=caption.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const anchors=[];
 for(let index=0;index<lines.length;index++){
  const line=lines[index];
  const streets=[...line.matchAll(streetAddress)];
  if(streets.length){
   for(const hit of streets)anchors.push({index,address:textClean(hit[0]),prefix:streets.length===1?line.slice(0,hit.index):''});
   continue;
  }
  const unmarked=line.replace(/^(?:📍|📬|🗺️?)\s*/u,'');
  const label=unmarked.replace(addressLabel,'').replace(labelBreak,'').trim();
  if(label.length<=100&&venueBuilding.test(label)&&venueFloor.test(label)&&!/[,，。!?！？]/u.test(label))anchors.push({index,address:label,prefix:''});
 }
 const counts=new Map();
 for(const {index} of anchors)counts.set(index,(counts.get(index)||0)+1);
 const out=[];
 let previous=-1;
 for(const {index,address,prefix} of anchors){
  let name=shopLine(prefix.replace(/(?:店家地址|分店地址|地址|地點|位置)?[\p{P}\p{S}\p{Z}\s]+$/u,''));
  // When a line holds more than one address, don't guess which name belongs to each.
  if(!name&&previous!==index&&counts.get(index)===1){
   for(let i=index-1;i>previous&&i>=index-4;i--){
    if(contact.test(lines[i]))continue;
    const sectionStart=i===0||i===previous+1;
    const labelledAddress=addressLabel.test(lines[index].replace(/^📍\s*/u,''));
    name=shopLine(lines[i],{plainOK:(sectionStart||labelledAddress)&&i===index-1&&lines[i].length<=30});
    break;
   }
   if(!name&&anchors.length===1){
    const heading=lines[0]?.match(/^(.{2,55}?)\s+[-－—|｜]\s+/u)?.[1]||lines[0]||'';
    const reviewHeading=heading.match(/^(.{2,50}?)[-－—|｜:：](?:\s*)(?:要收|值得|必吃|好吃|推薦|超推|再訪|回訪|我的|我覺得|這家).*/u)?.[1]||heading;
    if(index>0&&foodWord.test(reviewHeading))name=shopLine(reviewHeading);
   }
  }
  previous=index;
  if(!out.some(item=>item.name===name&&item.address===address))out.push({name,address});
 }
 // Prefer a matched pair over an address-only duplicate in the same post.
 return out.filter(item=>item.name||!out.some(other=>other.name&&other.address===item.address)).slice(0,20);
}

// Only a canonical public post URL is sent. No IG account, sharing parameters, or app data.
export async function resolvePublicIG(post,signal,network=fetch){
 if(!post||!['p','reel'].includes(post.kind)||!/^[A-Za-z0-9_-]{5,24}$/.test(post.id))return {status:'not_clear'};
 const url=new URL('https://api.microlink.io/');
 url.searchParams.set('url','https://www.instagram.com/'+post.kind+'/'+post.id+'/embed/captioned/');
 url.searchParams.set('data.caption.selector','.Caption');
 url.searchParams.set('data.caption.attr','html');
 const res=await network(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
 if(res.status===429){
  const body=await res.json().catch(()=>null);
  return {status:body?.code==='ECONCURRENCY'?'busy':'limit'};
 }
 if(!res.ok)throw Error('unavailable');
 const result=await res.json(), html=result?.data?.caption;
 if(result.status!=='success'||typeof html!=='string'||html.length>16000)return {status:'not_clear'};
 const candidates=captionCandidates(html);
 if(candidates.length===1&&candidates[0].name)return {status:'found',...candidates[0]};
 return candidates.length?{status:'choices',candidates}:{status:'not_clear'};
}
