(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./scheduler-core"));
  } else {
    root.PTITCommandParser = factory(root.PTITSchedulerCore);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Core) {
  "use strict";

  const normalizeText = Core?.normalizeText || function (value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[đĐ]/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  };

  const resolveLecturer = Core?.resolveLecturer || function () { return []; };

  const CLAUSE_STARTERS = /^(khong|ko|k\b|cam|nghi|tranh|uu tien|han che|chi|loai|bo|xoa|toi da|max|it|giam|gon|hoan tac|undo|reset|dat lai|bat buoc|ca lop|lay ca|muon|thich|ngai|hoc\s+it|hoc\s+o|hoc\s+lien)/;

  function splitClauses(text) {
    const rough = String(text || "")
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const clauses = [];
    for (const part of rough) {
      const subs = part.split(/\s*,\s*/);
      let acc = "";
      for (const sub of subs) {
        const trimmed = sub.trim();
        if (!trimmed) continue;
        const norm = normalizeText(trimmed);
        if (acc && CLAUSE_STARTERS.test(norm)) {
          clauses.push(acc);
          acc = trimmed;
        } else {
          acc = acc ? `${acc}, ${trimmed}` : trimmed;
        }
      }
      if (acc) clauses.push(acc);
    }
    return clauses;
  }

  function extractDays(norm) {
    const days = new Set();
    if (/\bcuoi tuan\b/.test(norm)) { days.add(7); days.add(8); }
    if (/\b(chu nhat|cn)\b/.test(norm)) days.add(8);
    const re = /\b(?:thu\s*|t)([2-7])\b/g;
    let m;
    while ((m = re.exec(norm)) !== null) {
      days.add(Number(m[1]));
    }
    // Also handle "thu 2 4 6" or "thu 2 va 4"
    const chain = norm.match(/\bthu\s+([2-7](?:\s+(?:va\s+)?[2-7])+)\b/);
    if (chain) {
      for (const tok of chain[1].split(/\s+/)) {
        const n = Number(tok);
        if (n >= 2 && n <= 7) days.add(n);
      }
    }
    return [...days].sort((a, b) => a - b);
  }

  function isHardMarker(norm) {
    return /\b(nghi han|cam|bat buoc|tuyet doi|khong hoc|ko hoc|k hoc|khong lay|loai|chi hoc|chi lay|chi co so|chi lop)\b/.test(norm);
  }

  function isSoftMarker(norm) {
    return /\b(uu tien|han che|tranh|muon|nen|thich|ngai|it|giam|gon)\b/.test(norm);
  }

  function matchCampus(query, campuses) {
    const q = normalizeText(query);
    if (!q) return { status: "none" };
    if (!Array.isArray(campuses) || !campuses.length) return { status: "exact", value: query.trim() };
    const exact = campuses.filter((c) => normalizeText(c) === q);
    if (exact.length === 1) return { status: "exact", value: exact[0] };
    // Common PTIT abbreviations
    const aliases = { hd: "ha dong", nt: "nguyen trai", hcm: "ho chi minh", q9: "quan 9", q1: "quan 1" };
    const expanded = aliases[q] || q;
    const matched = campuses.filter((c) => {
      const nc = normalizeText(c);
      return nc === expanded || nc.includes(expanded) || expanded.includes(nc);
    });
    if (matched.length === 1) return { status: "exact", value: matched[0] };
    if (matched.length > 1) return { status: "ambiguous", candidates: matched };
    return { status: "none" };
  }

  function matchCourse(query, courses) {
    const q = normalizeText(query);
    if (!q || !Array.isArray(courses) || !courses.length) return { status: "none" };
    const exactCode = courses.filter((c) => normalizeText(c.courseId || c.ma) === q);
    if (exactCode.length === 1) return { status: "exact", value: exactCode[0].courseId || exactCode[0].ma };
    const matched = courses.filter((c) => {
      const code = normalizeText(c.courseId || c.ma);
      const name = normalizeText(c.name || c.ten);
      return code.includes(q) || name.includes(q);
    });
    if (matched.length === 1) return { status: "exact", value: matched[0].courseId || matched[0].ma };
    if (matched.length > 1) {
      return {
        status: "ambiguous",
        candidates: matched.slice(0, 6).map((c) => ({
          value: c.courseId || c.ma,
          label: `${c.courseId || c.ma} - ${c.name || c.ten || ""}`.trim()
        }))
      };
    }
    return { status: "none" };
  }

  function matchLecturer(rawName, lecturers) {
    const clean = rawName.trim();
    if (!clean) return { status: "none" };
    if (!Array.isArray(lecturers) || !lecturers.length) return { status: "exact", value: clean };
    const hits = resolveLecturer(clean, lecturers);
    if (!hits.length) return { status: "none" };
    if (hits.length === 1) return { status: "exact", value: hits[0].name };
    if (hits[0].confidence >= 0.99 && hits[1].confidence < 0.95) return { status: "exact", value: hits[0].name };
    // Multiple plausible lecturers -> ask user instead of guessing
    const topConf = hits[0].confidence;
    const close = hits.filter((h) => topConf - h.confidence <= 0.15).slice(0, 6);
    if (close.length === 1) return { status: "exact", value: close[0].name };
    return { status: "ambiguous", candidates: close.map((h) => h.name) };
  }

  function parseClause(rawClause, context, ops, ambiguous, unknown) {
    const clause = rawClause.trim();
    const norm = normalizeText(clause);
    if (!norm) return;

    // 1. Undo & Reset
    if (/^(hoan tac|undo|quay lai)$/.test(norm)) {
      ops.push({ op: "undo" });
      return;
    }
    if (/^(xoa bo loc|xoa het bo loc|xoa het loc|reset|reset bo loc|dat lai|dat lai bo loc)$/.test(norm)) {
      ops.push({ op: "resetFilters" });
      return;
    }

    // 2. Remove / Bo / Xoa commands
    if (/^(bo|xoa)\s+/.test(norm)) {
      const rest = norm.replace(/^(bo|xoa)\s+/, "");
      if (/(con cho|het cho)/.test(rest)) {
        ops.push({ op: "setHard", key: "onlyAvailable", value: false });
        return;
      }
      if (/(toi da|gioi han).*(lien tiep|lien tuc)|lien tiep/.test(rest)) {
        ops.push({ op: "setHard", key: "maxConsecutivePeriods", value: null });
        return;
      }
      if (/(toi da|gioi han).*tiet/.test(rest)) {
        ops.push({ op: "setHard", key: "maxPeriodsPerDay", value: null });
        return;
      }
      if (/(toi da|gioi han).*ngay/.test(rest)) {
        ops.push({ op: "setHard", key: "maxDaysPerWeek", value: null });
        return;
      }
      if (/co so/.test(rest)) {
        ops.push({ op: "setHard", key: "campuses", value: [] });
        return;
      }
      if (/tiet trong/.test(rest)) { ops.push({ op: "removeSoft", key: "gaps" }); return; }
      if (/it ngay/.test(rest)) { ops.push({ op: "removeSoft", key: "daysOnCampus" }); return; }
      if (/tiet som|sang som/.test(rest)) { ops.push({ op: "removeSoft", key: "early" }); return; }
      if (/tiet muon|hoc toi/.test(rest)) { ops.push({ op: "removeSoft", key: "late" }); return; }
      if (/doi co so/.test(rest)) { ops.push({ op: "removeSoft", key: "campusSwitch" }); return; }
      if (/^mon\s+/.test(rest)) {
        const query = clause.replace(/^\s*(?:bỏ|bo|xóa|xoa)\s+(?:môn|mon)\s+/i, "").trim();
        const m = matchCourse(query, context.courses);
        if (m.status === "exact") { ops.push({ op: "dropCourse", value: m.value }); return; }
        if (m.status === "ambiguous") {
          ambiguous.push({ clause, kind: "course", targetOp: "dropCourse", candidates: m.candidates });
          return;
        }
        unknown.push({ clause, reason: `Không tìm thấy môn "${query}" trong danh sách.` });
        return;
      }
      const days = extractDays(rest);
      if (days.length) {
        for (const d of days) ops.push({ op: "removeHard", key: "forbiddenDays", value: d });
        return;
      }
      unknown.push({ clause, reason: "Không rõ điều kiện cần bỏ." });
      return;
    }

    // 3. Only available / include full classes
    if (/(chi|chi lay|chi lop).*con cho|^con cho$/.test(norm)) {
      ops.push({ op: "setHard", key: "onlyAvailable", value: true });
      return;
    }
    if (/(ca lop het cho|lay ca lop day|khong can con cho|ko can con cho|cho phep lop day)/.test(norm)) {
      ops.push({ op: "setHard", key: "onlyAvailable", value: false });
      return;
    }

    // 4. Max consecutive periods & max periods per day
    const consecMatch = norm.match(/(?:toi da|khong qua|ko qua|max)\s*(\d+)\s*tiet\s*(?:lien tiep|lien tuc)/);
    if (consecMatch) {
      const n = Number(consecMatch[1]);
      if (n >= 1 && n <= 14) { ops.push({ op: "setHard", key: "maxConsecutivePeriods", value: n }); return; }
      unknown.push({ clause, reason: "Số tiết liên tiếp phải từ 1 đến 14." });
      return;
    }
    const perDayMatch = norm.match(/(?:toi da|khong qua|ko qua|max)\s*(\d+)\s*tiet(?:\s*(?:moi|1|mot|\/)?\s*ngay)?/);
    if (perDayMatch) {
      const n = Number(perDayMatch[1]);
      if (n >= 1 && n <= 14) { ops.push({ op: "setHard", key: "maxPeriodsPerDay", value: n }); return; }
      unknown.push({ clause, reason: "Số tiết tối đa/ngày phải từ 1 đến 14." });
      return;
    }
    const daysPerWeekMatch = norm.match(/(?:toi da|khong qua|ko qua|max)\s*(\d+)\s*ngay(?:\s*(?:moi|1|mot|trong|\/)?\s*tuan)?/);
    if (daysPerWeekMatch) {
      const n = Number(daysPerWeekMatch[1]);
      if (n >= 1 && n <= 7) { ops.push({ op: "setHard", key: "maxDaysPerWeek", value: n }); return; }
      unknown.push({ clause, reason: "Số ngày tối đa/tuần phải từ 1 đến 7." });
      return;
    }

    // 5. Lecturers (prefer / exclude / require) — negative lookahead prevents matching "co so" as "co" (lecturer)
    const lecMatch = clause.match(/(?:ưu\s*tiên|uu\s*tien|thích(?:\s+học)?|thich(?:\s+hoc)?|muốn(?:\s+học)?|muon(?:\s+hoc)?|loại|loai|tránh|tranh|không\s+học|khong\s+hoc|ko\s+học|ko\s+hoc|cấm|cam|bắt\s*buộc|bat\s*buoc|chỉ\s+học|chi\s+hoc)\s+(?:gv|giảng\s*viên|giang\s*vien|thầy|thay|(?:cô|co)(?!\s+(?:sở|so)\b))\s+(.+)$/i);
    if (lecMatch) {
      const rawName = lecMatch[1].trim();
      const prefixNorm = normalizeText(clause.slice(0, lecMatch.index + lecMatch[0].length - rawName.length));
      const isRequire = /\b(bat buoc|chi hoc)\b/.test(prefixNorm);
      const isExclude = /\b(loai|tranh|khong hoc|ko hoc|cam)\b/.test(prefixNorm);
      const targetOp = isRequire ? "addHard" : isExclude ? "addHard" : "addSoft";
      const key = isRequire ? "requireLecturers" : isExclude ? "excludeLecturers" : "preferLecturers";

      const m = matchLecturer(rawName, context.lecturers);
      if (m.status === "exact") {
        ops.push({ op: targetOp, key, value: m.value });
        return;
      }
      if (m.status === "ambiguous") {
        ambiguous.push({
          clause,
          kind: "lecturer",
          targetOp,
          key,
          candidates: m.candidates.map((name) => ({ value: name, label: name }))
        });
        return;
      }
      unknown.push({ clause, reason: `Không tìm thấy giảng viên "${rawName}".` });
      return;
    }

    // 6. Campus switch (soft) vs Campus allowlist (hard)
    if (/(khong doi co so|ko doi co so|tranh doi co so|it doi co so)/.test(norm)) {
      ops.push({ op: "enableSoft", key: "campusSwitch" });
      return;
    }
    const campusMatch = clause.match(/(?:chỉ\s*(?:học\s*)?(?:ở\s*)?(?:cơ\s*sở|cs)|chi\s*(?:hoc\s*)?(?:o\s*)?(?:co\s*so|cs)|(?:chỉ\s*)?học\s+(?:ở|o)\s+(?:cơ\s*sở\s*|cs\s*)?)\s*(.+)$/i);
    if (campusMatch) {
      const rawCampus = campusMatch[1].trim();
      const m = matchCampus(rawCampus, context.campuses);
      if (m.status === "exact") {
        ops.push({ op: "addHard", key: "campuses", value: m.value });
        return;
      }
      if (m.status === "ambiguous") {
        ambiguous.push({
          clause,
          kind: "campus",
          targetOp: "addHard",
          key: "campuses",
          candidates: m.candidates.map((c) => ({ value: c, label: c }))
        });
        return;
      }
      unknown.push({ clause, reason: `Không tìm thấy cơ sở "${rawCampus}".` });
      return;
    }

    // 7. Soft structural criteria (gaps, daysOnCampus)
    if (/(it tiet trong|giam tiet trong|tranh tiet trong|han che tiet trong|hoc lien mach)/.test(norm)) {
      ops.push({ op: "enableSoft", key: "gaps" });
      return;
    }
    if (/(hoc it ngay|it ngay|gon ngay|giam so ngay)/.test(norm)) {
      ops.push({ op: "enableSoft", key: "daysOnCampus" });
      return;
    }

    // 8. Period ranges (e.g. "khong hoc tiet 1-2", "cam tiet 1 den 2 thu 3", "tranh tiet 13 14")
    const periodMatch = norm.match(/tiet\s*(\d+)(?:\s*(?:den|toi|-|\s)\s*(\d+))?/);
    if (periodMatch && (isHardMarker(norm) || isSoftMarker(norm))) {
      const from = Number(periodMatch[1]);
      const to = periodMatch[2] ? Number(periodMatch[2]) : from;
      if (from < 1 || to > 14 || to < from) {
        unknown.push({ clause, reason: "Khoảng tiết phải nằm trong 1–14." });
        return;
      }
      const days = extractDays(norm);
      const hard = isHardMarker(norm) || !isSoftMarker(norm);
      if (!hard && !days.length && from <= 2 && to <= 2) {
        ops.push({ op: "enableSoft", key: "early" });
        return;
      }
      if (!hard && !days.length && from >= 13 && to >= 13) {
        ops.push({ op: "enableSoft", key: "late" });
        return;
      }
      if (days.length) {
        for (const d of days) ops.push({ op: "addHard", key: "forbiddenPeriods", value: { day: d, from, to } });
      } else {
        ops.push({ op: "addHard", key: "forbiddenPeriods", value: { day: null, from, to } });
      }
      return;
    }

    // 9. Time-of-day phrases (early / late / morning / afternoon / evening)
    if (/(tiet som|sang som|day som)/.test(norm)) {
      const days = extractDays(norm);
      if (isHardMarker(norm) && !/\b(tranh|uu tien|han che)\b/.test(norm)) {
        if (days.length) {
          for (const d of days) ops.push({ op: "addHard", key: "forbiddenPeriods", value: { day: d, from: 1, to: 2 } });
        } else {
          ops.push({ op: "addHard", key: "forbiddenPeriods", value: { day: null, from: 1, to: 2 } });
        }
      } else {
        ops.push({ op: "enableSoft", key: "early" });
      }
      return;
    }
    if (/(tiet muon|hoc toi|buoi toi|ban dem)/.test(norm)) {
      const days = extractDays(norm);
      if (isHardMarker(norm)) {
        if (days.length) {
          for (const d of days) ops.push({ op: "addHard", key: "forbiddenPeriods", value: { day: d, from: 13, to: 14 } });
        } else {
          ops.push({ op: "addHard", key: "forbiddenPeriods", value: { day: null, from: 13, to: 14 } });
        }
      } else {
        ops.push({ op: "enableSoft", key: "late" });
      }
      return;
    }
    if (/(buoi sang|khong hoc sang|ko hoc sang|cam sang)/.test(norm) && isHardMarker(norm)) {
      const days = extractDays(norm);
      if (days.length) {
        for (const d of days) ops.push({ op: "addHard", key: "forbiddenPeriods", value: { day: d, from: 1, to: 5 } });
      } else {
        ops.push({ op: "addHard", key: "forbiddenPeriods", value: { day: null, from: 1, to: 5 } });
      }
      return;
    }
    if (/(buoi chieu|khong hoc chieu|ko hoc chieu|cam chieu)/.test(norm) && isHardMarker(norm)) {
      const days = extractDays(norm);
      if (days.length) {
        for (const d of days) ops.push({ op: "addHard", key: "forbiddenPeriods", value: { day: d, from: 7, to: 12 } });
      } else {
        ops.push({ op: "addHard", key: "forbiddenPeriods", value: { day: null, from: 7, to: 12 } });
      }
      return;
    }

    // 10. Day-based rules (hard forbiddenDays vs soft preferDaysOff / weekend)
    const days = extractDays(norm);
    if (days.length) {
      const hasHard = isHardMarker(norm) || /\bnghi\b/.test(norm) && !isSoftMarker(norm);
      const hasSoft = isSoftMarker(norm);
      // Explicit hard keywords ("nghi han", "cam", "khong hoc") take precedence over soft markers
      if (isHardMarker(norm) || (hasHard && !hasSoft)) {
        for (const d of days) ops.push({ op: "addHard", key: "forbiddenDays", value: d });
        return;
      }
      if (hasSoft) {
        if (/\bcuoi tuan\b/.test(norm) && days.length === 2 && days[0] === 7 && days[1] === 8) {
          ops.push({ op: "enableSoft", key: "weekend" });
        } else {
          for (const d of days) ops.push({ op: "addSoft", key: "preferDaysOff", value: d });
        }
        return;
      }
    }

    unknown.push({ clause, reason: "Chưa hiểu lệnh này. Thử: \"nghỉ thứ 7, tối đa 6 tiết/ngày, ít tiết trống\"." });
  }

  function parseCommand(text, context = {}) {
    const ops = [];
    const ambiguous = [];
    const unknown = [];
    for (const clause of splitClauses(text)) {
      parseClause(clause, context, ops, ambiguous, unknown);
    }
    return { ops, ambiguous, unknown };
  }

  return { parseCommand };
});
