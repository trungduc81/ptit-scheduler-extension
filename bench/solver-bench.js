const C = require("../scheduler-core");

function makeRng(seed) {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

function buildDataset(seed, courseCount, minGroups, maxGroups, tight = false) {
  const rand = makeRng(seed);
  const campuses = ["HĐ", "NT"];
  const teachers = ["Lan", "Hung", "Thuy", "Minh", "Nam"];
  const records = [];
  for (let i = 0; i < courseCount; i++) {
    const gCount = minGroups + rand(maxGroups - minGroups + 1);
    for (let j = 0; j < gCount; j++) {
      // In tight mode, concentrate sessions on T2..T5 periods 1..8 so conflicts cascade heavily
      const day = tight ? 2 + rand(4) : 2 + rand(6);
      const startP = tight ? 1 + rand(4) * 2 : 1 + rand(6) * 2;
      const endP = Math.min(14, startP + 1);
      const d1 = 11 + rand(2) * 7;
      const d2 = d1 + 13 + rand(4) * 7;
      records.push({
        ma_mon: "M" + String(i).padStart(2, "0"),
        ten_mon: "Mon " + i,
        nhom_to: String(j + 1).padStart(2, "0"),
        to: "",
        sl_cl: 5,
        co_so: campuses[rand(campuses.length)],
        tkb: `Thứ ${day}, tiết ${startP}->${endP}, GV ${teachers[rand(teachers.length)]}, ${String(d1).padStart(2, "0")}/01/27 đến ${String(Math.min(28, d2)).padStart(2, "0")}/03/27`
      });
    }
  }
  return C.normalizeCourses(records);
}

const scenarios = [
  { name: "8x12 normal", courses: buildDataset(101, 8, 10, 14, false), hard: {} },
  { name: "8x15 tight (max 4p/day)", courses: buildDataset(202, 8, 12, 18, true), hard: { maxPeriodsPerDay: 4 } },
  { name: "12x15 normal", courses: buildDataset(303, 12, 12, 18, false), hard: {} },
  { name: "12x20 tight (no T7/CN)", courses: buildDataset(404, 12, 16, 22, true), hard: { forbiddenDays: [7, 8], maxPeriodsPerDay: 6 } },
  { name: "16x20 tight", courses: buildDataset(505, 16, 15, 25, true), hard: { maxPeriodsPerDay: 6 } }
];

console.log("| Scenario | Status | Nodes | Pruned | Time (ms) | Nodes/s | Top1 Score |");
console.log("|---|---:|---:|---:|---:|---:|---:|");
for (const sc of scenarios) {
  const c = C.defaultConstraints();
  Object.assign(c.hard, sc.hard);
  const res = C.solve(sc.courses, c, { k: 10, timeBudgetMs: 1500 });
  const ms = Math.max(0.01, res.stats.ms);
  const nps = Math.round((res.stats.nodes / ms) * 1000);
  const top1 = res.schedules[0] ? res.schedules[0].localScore.toFixed(2) : "-";
  console.log(`| ${sc.name} | ${res.status} | ${res.stats.nodes} | ${res.stats.pruned} | ${ms.toFixed(1)} | ${nps} | ${top1} |`);
}
