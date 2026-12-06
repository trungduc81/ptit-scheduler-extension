const test=require("node:test"), assert=require("node:assert/strict"), C=require("../scheduler-core");
function group(tkb, campus="A", lecturer="Lan") {
  return C.normalizeCourses([{ma_mon:"X",nhom_to:"01",tkb,co_so:campus,sl_cl:2}])[0].groups[0];
}
test("score parts are computed per week, not a merged phase",()=>{
  const g=group("Thứ 2, tiết 1->2, 11/01/27<hr>Thứ 2, tiết 7->8, 18/01/27");
  assert.equal(C.calculateScheduleScore([g],C.defaultConstraints()).parts.gaps.value,0);
});
test("all score criteria and weight changes are represented",()=>{
  const a=group("Thứ 7, tiết 1->2, GV Lan, 16/01/27<hr>Thứ 7, tiết 13->14, GV Lan, 16/01/27","A, B");
  const c=C.defaultConstraints(); c.soft.preferDaysOff=[7]; c.soft.preferLecturers=["Hung"];
  const score=C.calculateScheduleScore([a],c);
  for(const key of Object.keys(score.parts)) assert.ok(score.parts[key].value>0,key);
  const weekday=group("Thứ 2, tiết 1->2, 11/01/27"), weekend=group("Thứ 7, tiết 7->8, 16/01/27");
  c.soft.preferDaysOff=[]; c.soft.preferLecturers=[];
  c.soft.weights.early=0;
  assert.ok(C.calculateScheduleScore([weekday],c).total>C.calculateScheduleScore([weekend],c).total);
  c.soft.weights.early=20; c.soft.weights.weekend=0;
  assert.ok(C.calculateScheduleScore([weekday],c).total<C.calculateScheduleScore([weekend],c).total);
});
