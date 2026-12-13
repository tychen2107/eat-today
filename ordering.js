const linesOf = value => String(value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const split = line => line.split(/[|｜]/).map(value => value.trim());
const sorted = values => [...values].sort();
function invalid(message) { throw Error(message); }

export function menuConfig(items, options, strict = false) {
 const groups = [];
 let current;
 for (const line of linesOf(options)) {
  if (line.startsWith('#')) {
   const [name, min = '1', max = '1', kind = '附餐'] = split(line.slice(1));
   if (!name || !/^\d+$/.test(min) || !/^\d+$/.test(max) || +min > +max || +max > 8 || !+max || groups.some(g => g.name === name)) invalid('請檢查選項組名稱和可選數量。');
   current = {name, min:+min, max:+max, kind:kind === '口味' ? '口味' : '附餐', choices:[]};
   groups.push(current);
  } else {
   if (!current) invalid('請先輸入選項組標題，例如 #飲料｜1｜1。');
   if (!current.choices.includes(line)) current.choices.push(line);
  }
 }
 if (groups.length > 12 || groups.some(group => group.choices.length < group.min || !group.choices.length)) invalid('選項組最多 12 組，每組須有足夠品項。');
 const mains = [];
 for (const line of linesOf(items)) {
  const [name, quantity = '', assigned] = split(line);
  if (!name || name.length > 120 || (strict && quantity && (!/^\d+$/.test(quantity) || +quantity > 10000))) invalid('限量請填 0 到 10000 的整數，或留空。');
  const mainName = !strict && quantity && !/^\d+$/.test(quantity) ? line : name;
  if (mains.some(item => item.name === mainName)) { if (strict) invalid('有重複的主餐名稱：'+mainName);continue; }
  const groupNames = assigned === undefined || assigned === '' ? groups.map(group => group.name) : assigned === '-' ? [] : assigned.split(/[、,，]/).map(x=>x.trim()).filter(Boolean);
  const selected = [...new Set(groupNames)].map(groupName => groups.find(group => group.name === groupName));
  if (selected.some(group => !group)) invalid('找不到主餐「'+mainName+'」指定的選項組。');
  mains.push({name:mainName, limit:quantity && /^\d+$/.test(quantity) ? +quantity : null, groups:selected});
 }
 return mains;
}

export function orderLines(value) {
 try {
  const rows = JSON.parse(value || '[]');
  return Array.isArray(rows) ? rows.filter(row=>row&&typeof row.main==='string'&&Number.isInteger(row.qty)&&row.qty>0&&row.qty<=99&&Array.isArray(row.choices)&&row.choices.every(choice=>choice&&typeof choice.group==='string'&&typeof choice.item==='string'&&['附餐','口味'].includes(choice.kind))) : [];
 } catch { return []; }
}
export function variantKey(line) {
 return JSON.stringify([line.main,sorted(line.choices.map(choice=>JSON.stringify([choice.group,choice.item,choice.kind])))]);
}
export const variantLabel = line => [line.main,...line.choices.map(choice=>choice.item)].join('・');
export function validateLine(line, menu) {
 const main=menu.find(item=>item.name===line.main);
 if (!main) invalid('菜單已更新，請重新選擇「'+line.main+'」。');
 for (const group of main.groups) {
  const selected=line.choices.filter(choice=>choice.group===group.name);
  if (selected.length<group.min||selected.length>group.max||new Set(selected.map(x=>x.item)).size!==selected.length||selected.some(choice=>choice.kind!==group.kind||!group.choices.includes(choice.item))) invalid('請確認「'+group.name+'」的選項。');
 }
 if (line.choices.some(choice=>!main.groups.some(group=>group.name===choice.group))) invalid('菜單選項已更新，請重新選擇。');
}
export function countMains(rows) {
 const counts=new Map();
 for(const row of rows)counts.set(row.main,(counts.get(row.main)||0)+row.qty);
 return counts;
}
export function checkStock(menu, orders, previous, next) {
 const used=countMains(orders.flatMap(order=>orderLines(order.lines)));
 const before=countMains(previous), after=countMains(next);
 for(const item of menu){
  if(item.limit===null)continue;
  const increase=(after.get(item.name)||0)-(before.get(item.name)||0);
  if(increase>0&&(used.get(item.name)||0)+increase>item.limit)invalid(item.name+' 剩 '+Math.max(0,item.limit-(used.get(item.name)||0))+' 份，請調整數量。');
 }
}
export const NO_MEAL='今天不吃';
export const isNoMeal=order=>typeof order?.text==='string'&&order.text.trim()===NO_MEAL&&!orderLines(order.lines).length;
export function totals(orders) {
 const variants=new Map(), mains=new Map(), sides=new Map(), manual=[];
 const add=(map,key,label,order,line)=>{
  if(!map.has(key))map.set(key,{label,qty:0,people:new Map(),line});
  const group=map.get(key);
  group.qty+=line.qty;
  group.people.set(order.nick,(group.people.get(order.nick)||0)+line.qty);
 };
 for(const order of orders){
  if(isNoMeal(order))continue;
  const items=orderLines(order.lines);
  const text=order.lines?order.manual:order.text;
  if(text)manual.push({nick:order.nick,text});
  for(const line of items){
   add(variants,variantKey(line),variantLabel(line),order,line);
   add(mains,line.main,line.main,order,line);
   for(const choice of line.choices.filter(choice=>choice.kind==='附餐')){
    if(!sides.has(choice.group))sides.set(choice.group,new Map());
    add(sides.get(choice.group),choice.item,choice.item,order,line);
   }
  }
 }
 const rank=name=>name==='配餐'?0:name==='飲料'?2:1;
 const groupedSides=new Map([...sides].sort(([a],[b])=>rank(a)-rank(b)));
 return {variants,mains,sides:groupedSides,manual};
}
