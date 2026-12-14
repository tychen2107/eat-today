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
   for(const key of [...url.searchParams.keys()])if(/^(utm_.+|igsh(id)?|fbclid|mibextid|ref|refsrc)$/i.test(key))url.searchParams.delete(key);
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
