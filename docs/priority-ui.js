"use strict";
const $=id=>document.getElementById(id);
const piece=(tag,text,cls="")=>{
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;
  n.className=cls;
  return n;
};
let items,editing,plan;
const fields=["reach","impact","confidence","effort"];
const selectedNames=result=>result.ranked.filter(i=>i.selected).map(i=>i.id).join("、")||"暂不排入";
function pick(id,scroll=false) {
  editing=items.find(i=>i.id===id);
  $("picker").value=id;
  $("identity").textContent=id+"　/　"+editing.bucket;
  $("title").textContent=editing.title;
  for(const field of fields)$(field).value=field==="confidence"?Math.round(editing[field]*100):editing[field];
  $("source").textContent=editing.feedback.length+" 条反馈 · "+editing.unique+" 位独立反馈人";
  $("evidence").replaceChildren(...editing.feedback.map(entry=>{
    const li=piece("li",entry.note);
    li.append(piece("small",[entry.id,entry.reporter,entry.channel].join(" · ")));
    return li;
  }));
  $("checks").replaceChildren(...editing.acceptance.map(t=>piece("li",t)));
  update();
  if(scroll && matchMedia("(max-width:900px)").matches)$("editor").scrollIntoView({block:"start"});
}
function update() {
  try {
    for(const key of [...fields,"budget"]){
      if(!$(key).validity.valid)throw Error("请检查「"+$(key).parentNode.firstChild.textContent+"」的数值范围和小数位。");
    }
    const next={...editing,reach:$("reach").valueAsNumber,impact:Number($("impact").value),
      confidence:$("confidence").valueAsNumber/100,effort:$("effort").valueAsNumber};
    const value=rice(next);
    const budget=$("budget").value;
    effortUnits(budget,0);
    Object.assign(editing,next);
    plan=schedule(items,budget,$("testing").checked);
    const original=schedule(priorityData.items,budget,$("testing").checked);
    $("error").textContent="";
    $("weaker").disabled=$("export").disabled=false;
    $("calculation").textContent=next.reach+" × "+next.impact+" × "+Math.round(next.confidence*100)+"% ÷ "+next.effort+" = "+value;
    $("selected").textContent=selectedNames(plan);
    $("capacity").textContent="使用 "+plan.used+" / "+plan.available+" 人周　·　剩余 "+plan.remaining+" 人周";
    const rows=plan.ranked.map((row,i)=>{
      const b=piece("button",undefined,"choice");
      b.id="pick-"+row.id;
      b.setAttribute("aria-pressed",String(editing.id===row.id));
      const label=piece("span",row.title);
      label.append(piece("small",row.id+" · "+row.effort+" 人周 · "+row.reason,row.selected?"chosen":""));
      const score=piece("span",row.current,"score");
      score.append(piece("small","原 "+row.score));
      b.append(piece("span",String(i+1),"rank"),label,score);
      b.onclick=()=>{
        pick(row.id,true);
        if(!matchMedia("(max-width:900px)").matches)$(b.id).focus({preventScroll:true});
      };
      return b;
    });
    $("ranking").replaceChildren(...rows);
    const initial=selectedNames(original),current=selectedNames(plan);
    const delta=plan.ranked.filter(row=>row.score!==row.current).map(row=>row.id+" 从 "+row.score+" 变为 "+row.current);
    const baseline=initial===current?"入选项与相同预算下的初始估算一致。":"同样的工时下，初始估算会选 "+initial+"，现在为 "+current+"。";
    $("explain").textContent=baseline+(delta.length?delta.join("，")+"。":"请指出一条能支持置信度估算的证据，再考虑是否改分。");
  }catch(err){
    plan=null;
    $("selected").textContent="请修正输入";
    $("calculation").textContent="等待有效估算";
    $("error").textContent=err.message;
    $("weaker").disabled=$("export").disabled=true;
    for(const id of ["capacity","ranking","explain"])$(id).replaceChildren();
  }
}
function reset() {
  items=priorityData.items.map(i=>({...i}));
  $("testing").checked=false;
  $("budget").value=3;
  pick("PM-02");
}
function download() {
  if(!plan)return;
  const lines=["会议室预约助手 · 需求排期试算（模拟）",priorityData.goal,priorityData.period,
    "按 RICE 从高到低试排，放不下先跳过。已验收不再排，验证中"+($("testing").checked?"按整项重排。":"维持原计划。"),
    $("selected").textContent,$("capacity").textContent,$("explain").textContent,""];
  for(const row of plan.ranked){
    lines.push(row.id+"　"+row.title+"　"+row.reason,
      "原分 "+row.score+"　当前 "+row.reach+" × "+row.impact+" × "+Math.round(row.confidence*100)+"% ÷ "+row.effort+" = "+row.current,
      row.unique+" 位独立反馈人，反馈编号 "+row.feedback.map(v=>v.id).join("、"),...row.acceptance,"");
  }
  lines.push("需另行核实触达、依赖和风险。模拟反馈无法证明业务收益。");
  const a=piece("a");
  a.href=URL.createObjectURL(new Blob([lines.join("\n")],{type:"text/plain;charset=utf-8"}));
  a.download="会议室助手-模拟排期.txt";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
for(const item of priorityData.items)$("picker").add(new Option(item.id+" "+item.title,item.id));
$("picker").onchange=()=>pick($("picker").value);
for(const key of [...fields,"budget","testing"])$(key).oninput=update;
$("reset").onclick=()=>reset();
$("weaker").onclick=()=>{
  if(!plan)return;
  items.find(row=>row.id==="PM-02").confidence=.20;
  pick("PM-02");
};
$("export").onclick=download;
reset();
