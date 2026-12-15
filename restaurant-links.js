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
function captionDraft(html) {
 const start=/<div\b[^>]*class=["']Caption["'][^>]*>/i.exec(html);
 if(!start)return null;
 const tail=html.slice(start.index+start[0].length);
 const end=tail.search(/<div\b[^>]*class=["']CaptionComments["']|<\/div\s*>/i);
 if(end<0||end>16000)return null;
 const caption=plain(tail.slice(0,end).replace(/<a\b[^>]*class=["']CaptionUsername["'][^>]*>[\s\S]*?<\/a\s*>/i,''));
 const lines=caption.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const names=lines.map(line=>line.match(/^(?:店名|餐廳名稱|店家名稱)\s*[:：]\s*(.{1,80})$/u)?.[1]?.trim()).filter(Boolean);
 const addressPattern=/(?:[\u4e00-\u9fff]{1,4}[縣市])[\u4e00-\u9fff]{1,5}(?:區|鄉|鎮|市)[^\r\n，。！!？?：:]{1,60}?(?:路|街|大道|巷|弄)[^\r\n，。！!？?：:]{0,40}?\d+(?:[-之]\d+)?號(?:之\d+)?(?:\d+樓)?/gu;
 const occurrences=lines.flatMap((line,index)=>[...line.matchAll(addressPattern)].map(hit=>({value:hit[0],index})));
 const addresses=occurrences.map(hit=>hit.value);
 const distinct=values=>[...new Set(values)];
 const address=distinct(addresses);
 const explicit=distinct(names);
 if(explicit.length>1)return null;
 // Mall guides often identify the branch by building and floor rather than street number.
 const building=/(?:新光三越|遠東巨城|遠東百貨|遠百|微風|漢神|京站|百貨|購物中心|商場|購物廣場|美食街|誠品生活|LaLaport|SOGO|Mitsui\s+Outlet)/iu;
 const floor=/(?:B\s*[1-9]\d*\s*F?|[1-9]\d*\s*(?:F|樓)|地下\s*[一二三四五六七八九十\d]+\s*樓)\s*[）)]?$/iu;
 const venueLines=lines.flatMap((line,index)=>{
  const label=line.match(/^(?:📍|📬|地址|地點|位置)\s*[:：]?\s*(.+)$/u)?.[1]?.trim();
  return label&&label.length<=100&&building.test(label)&&floor.test(label)&&!/[,，、;；。!?！？\/／]/u.test(label)?[{label,index}]:[];
 });
 if(!address.length){
  if(distinct(venueLines.map(x=>x.label)).length!==1)return null;
  const names=distinct(venueLines.map(({index})=>{
   const line=lines[index-1]||'';
   const label=line.match(/^(?:(?:\p{Extended_Pictographic}\uFE0F?)[ \t]*[:：]?[ \t]*)?([\p{L}\p{N}][\p{L}\p{M}\p{N}・．·&'’（）() \-－—]{1,69})$/u)?.[1]?.trim();
   if(!label||building.test(label)||floor.test(label))return '';
   return /(?:燒肉|鐵板燒|壽喜燒|涮涮鍋|鍋物|火鍋|餐廳|食堂|咖啡|甜點|拉麵|小館|小吃|餐酒館|居酒屋|牛排|專門店|分店|株式會社|料理|茶屋|冰室)/u.test(label)?label:'';
  }).filter(Boolean));
  const labels=distinct([...explicit,...names]);
  return labels.length===1?{name:labels[0],address:venueLines[0].label}:null;
 }
 if(address.length!==1)return null;
 const head=lines[0]?.match(/^\s*[📍🏠🏪🍽️]*\s*([\p{Script=Han}\p{L}\p{N}・．&' ]{2,38}?(?:壽喜燒|涮涮鍋|鍋物|火鍋|燒肉|餐廳|食堂|咖啡|甜點|拉麵|小館|小吃|餐酒館|居酒屋|牛排|專門店))\s*(?:[-－—｜|]|$)/u)?.[1]?.trim();
 const locationNames=distinct(occurrences.map(({index})=>{
  const line=lines[index-1]||'';
  const label=line.match(/^📍\s*([\p{L}\p{N}・．&'’（）()\s-]{2,50})$/u)?.[1]?.trim();
  // A pin on its own could be a landmark or a category; require a short restaurant/branch label.
  return label&&/(?:鐵板燒|壽喜燒|涮涮鍋|鍋物|火鍋|燒肉|餐廳|食堂|咖啡|甜點|拉麵|小館|小吃|餐酒館|居酒屋|牛排|專門店|分店|[\p{L}\p{N}]{2,}店)(?:$|[\p{L}\p{N} ・．&'’（）()\s-]{1,28}店$)/u.test(label)?label:'';
 }).filter(Boolean));
 // A storefront label may be followed by hours and phone before the address.
 const contactLine=/^(?:[⏰⏱🕐☎📞🕒]\uFE0F*\s*[:：]?\s*\S|(?:營業時間|營業時段|電話|訂位電話|公休)\s*[:：]\s*\S)/u;
 const shopLabel=/^(?:🏠|🏡|🏪|🍽\uFE0F?|📍)\uFE0F*\s*[:：]\s*([\p{L}\p{N}][\p{L}\p{M}\p{N}・．·&'’（）()\s\-－—]{1,69})$/u;
 const contactNames=distinct(occurrences.flatMap(({index})=>{
  const found=[];
  for(let i=index-1;i>=Math.max(0,index-4);i--){
   const match=lines[i].match(shopLabel);
   if(match){found.push(textClean(match[1]));break;}
   if(!contactLine.test(lines[i]))break;
  }
  return found;
 }));
 if(locationNames.length>1||contactNames.length>1)return null;
 const labelled=distinct([...explicit,...locationNames,...contactNames]);
 if(contactNames.length&&labelled.length>1)return null;
 const name=explicit[0]||locationNames[0]||contactNames[0]||head||'';
 return name?{name,address:address[0]}:null;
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
 const draft=captionDraft('<div class="Caption">'+html+'</div>');
 return draft?{status:'found',...draft}:{status:'not_clear'};
}
