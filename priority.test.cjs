const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const {schedule,rice,effortUnits}=require("./docs/priority-model.js");
const data=vm.runInNewContext(fs.readFileSync(path.join(__dirname,"docs/priority-data.js"),"utf8")+"\npriorityData");
const items=Array.from(data.items);
const picked=plan=>plan.ranked.filter(r=>r.selected).map(r=>r.id);

test("the six original scores agree with Python, with unique feedback per card",()=>{
  assert.equal(items.length,6);
  assert.equal(items.flatMap(r=>r.feedback).length,10);
  for(const item of items)assert.equal(rice(item),item.score);
  assert.equal(items[0].feedback.length,3);
  assert.equal(items[0].unique,2);
});
test("skip work that cannot fit, never reschedule accepted work",()=>{
  assert.deepEqual(picked(schedule(items,3)),["PM-02"]);
  assert.deepEqual(picked(schedule(items,3.5)),["PM-02","PM-04"]);
  assert.deepEqual(picked(schedule(items,1.5)),["PM-04"]);
  assert.deepEqual(picked(schedule(items,3,true)),["PM-01","PM-02"]);
  assert.equal(schedule(items,100,true).ranked.find(r=>r.id==="PM-05").selected,undefined);
  assert.equal(schedule(items,3.5).remaining,0);
  assert.deepEqual(picked(schedule(items,0)),[]);
  assert.ok(items.every(i=>i.selected===undefined));
});
test("weaker evidence changes the recommendation without altering the baseline",()=>{
  const revised=items.map(item=>item.id==="PM-02"?{...item,confidence:.20}:item);
  assert.deepEqual(picked(schedule(revised,3)),["PM-04"]);
  assert.equal(rice(revised[1]),"19.50");
  assert.equal(rice(items[1]),"78.00");
  assert.deepEqual(picked(schedule([{...items[1],reach:0}],3)),[]);
});
test("exact ties, half-even cents and hundredths of a week",()=>{
  const row={...items[1],reach:1,impact:1,confidence:1,effort:8};
  assert.equal(rice(row),"0.12");
  assert.equal(rice({...row,reach:3}),"0.38");
  assert.deepEqual(picked(schedule([row,{...row,id:"PM-00"}],8)),["PM-00"]);
  const a={...row,effort:0.1},b={...row,id:"PM-00",effort:0.2};
  assert.equal(schedule([a,b],0.3).remaining,0);
});
test("empty and invalid estimates cannot quietly produce a plan",()=>{
  for(const value of ["","3e-1","-2",0,0.001,101,Infinity,NaN])assert.throws(()=>effortUnits(value));
  for(const patch of [{impact:.2},{reach:-1},{reach:1.5},{confidence:1.1},{confidence:0.15+0.001},{effort:0}])
    assert.throws(()=>rice({...items[0],...patch}));
});

test("browser scoring uses the pinned decimal library verbatim",()=>{
  const {createHash}=require("node:crypto");
  const dir=path.join(__dirname,"docs/vendor");
  const pinned=JSON.parse(fs.readFileSync(path.join(dir,"sources.json"),"utf8"))["big.js"];
  assert.equal(pinned.version,"7.0.1");
  for(const [name,{sha256}] of Object.entries(pinned.files)){
    assert.equal(createHash("sha256").update(fs.readFileSync(path.join(dir,name))).digest("hex"),sha256);
  }
  const page=fs.readFileSync(path.join(dir,"../priority-lab.html"),"utf8");
  assert.match(page,/src="vendor\/big\.js"[\s\S]+src="priority-model\.js"/);
});
