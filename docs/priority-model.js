"use strict";
// Load the exact same pinned library for Node tests and the offline page.
const Decimal = typeof module === "undefined" ? window.Big : require("./vendor/big.js");
function effortUnits(raw, minimum=1) {
  const value=String(raw);
  if(!/^\d{1,3}(\.\d{1,2})?$/.test(value)) throw Error("人周需为非负数，最多两位小数。");
  const units=new Decimal(value).times(100).toNumber();
  if(units<minimum || units>10000) throw Error(minimum?"单项投入需为 0.01 至 100 人周。":"可用工时需为 0 至 100 人周。");
  return units;
}
function rice(item) {
  const {reach,impact,confidence}=item;
  const pct=Math.round(confidence*100);
  if(!Number.isSafeInteger(reach)||reach<0||reach>1000000) throw Error("触达需为 0 至 100 万之间的整数。");
  if(![0.25,0.5,1,2,3].includes(impact)) throw Error("请选择影响档位。");
  if(!Number.isFinite(confidence)||pct/100!==confidence||pct<0||pct>100) throw Error("置信度需为 0 至 100 之间的整数百分比。");
  effortUnits(item.effort);
  return new Decimal(reach).times(impact).times(confidence).div(item.effort)
    .toFixed(2,Decimal.roundHalfEven);
}
function schedule(items,budget,includeTesting=false) {
  const available=effortUnits(budget,0);
  let remaining=available;
  const ranked=items.map(d=>({...d,current:rice(d)}))
    .sort((a,b)=>Number(b.current)-Number(a.current)||(a.id<b.id?-1:a.id>b.id?1:0));
  for(const row of ranked) {
    const units=effortUnits(row.effort);
    if(row.bucket==="已验收") row.reason="已验收";
    else if(row.bucket==="验证中"&&!includeTesting) row.reason="验证中，保留原计划";
    else if(Number(row.current)===0) row.reason="得分为零，先补证据";
    else if(units>remaining) row.reason="还差 "+(units-remaining)/100+" 人周";
    else {
      row.selected=true;
      row.reason="纳入试排";
      remaining-=units;
    }
  }
  return {ranked,available:available/100,used:(available-remaining)/100,remaining:remaining/100};
}
if(typeof module!=="undefined") module.exports={schedule,rice,effortUnits};
