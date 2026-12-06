(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.PTITSchedulerCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DAY_NAMES = {
    2: "Thứ 2",
    3: "Thứ 3",
    4: "Thứ 4",
    5: "Thứ 5",
    6: "Thứ 6",
    7: "Thứ 7",
    8: "Chủ nhật"
  };

  // Khung giờ PTIT: Tiết 1 = 7h, ..., Tiết 5 = 11h, Tiết 6 = 12h–13h (nghỉ trưa), Tiết 7 = 13h–14h, ..., Tiết 14 = 20h–21h
  const PERIOD_TIMES = {
    1: { start: [7, 0], end: [7, 50] },
    2: { start: [8, 0], end: [8, 50] },
    3: { start: [9, 0], end: [9, 50] },
    4: { start: [10, 0], end: [10, 50] },
    5: { start: [11, 0], end: [11, 50] },
    6: { start: [12, 0], end: [12, 50] },
    7: { start: [13, 0], end: [13, 50] },
    8: { start: [14, 0], end: [14, 50] },
    9: { start: [15, 0], end: [15, 50] },
    10: { start: [16, 0], end: [16, 50] },
    11: { start: [17, 0], end: [17, 50] },
    12: { start: [18, 0], end: [18, 50] },
    13: { start: [19, 0], end: [19, 50] },
    14: { start: [20, 0], end: [20, 50] }
  };

  function parseVnDate(value) {
    const match = String(value || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/);
    if (!match) return null;
    const year = Number(match[3].length === 2 ? `20${match[3]}` : match[3]);
    const date = new Date(year, Number(match[2]) - 1, Number(match[1]), 12, 0, 0, 0);
    return date.getFullYear() === year && date.getMonth() === Number(match[2]) - 1 &&
      date.getDate() === Number(match[1]) ? date.getTime() : null;
  }

  function formatVnDate(timestamp) {
    if (!Number.isFinite(timestamp)) return "";
    const date = new Date(timestamp);
    return [date.getDate(), date.getMonth() + 1, date.getFullYear()]
      .map((part, index) => String(part).padStart(index === 2 ? 4 : 2, "0"))
      .join("/");
  }

  function stripHtml(value) {
    return String(value || "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isUnscheduledText(text) {
    const norm = normalizeText(text);
    if (!norm) return true;
    if (/^(chua xep lich|chua co lich|chua co lich co dinh|chua xac dinh|khong co lich|tu hoc|theo ke hoach|lien he giang vien|khong xep lich|tbd|n a)$/.test(norm)) {
      return true;
    }
    return /(chua xep lich|chua co lich)/.test(norm) && !/\b(thu|tiet)\b/.test(norm);
  }

  /** @typedef {{thu:number,startPeriod:number,endPeriod:number,startDate:number|null,endDate:number|null,weeks:number[],termStart:number|null,dates:number[],known:boolean}} Session */
  function parseTkbString(tkbStr, termStart = null) {
    if (!tkbStr || !String(tkbStr).trim()) {
      return { sessions: [], lecturers: "Chưa rõ", complete: true, unscheduled: true, unparsedLines: [], reason: "" };
    }

    const parts = String(tkbStr)
      .split(/<hr\b[^>]*>|<br\s*\/?>|\r?\n/i)
      .map(stripHtml)
      .filter(Boolean);
    if (!parts.length) {
      return { sessions: [], lecturers: "Chưa rõ", complete: true, unscheduled: true, unparsedLines: [], reason: "" };
    }

    const sessions = [];
    const lecturerSet = new Set();
    const unparsedLines = [];
    let complete = true;

    for (const part of parts) {
      const dayMatch = part.match(/Thứ\s*(\d+)|Chủ\s*nhật|\bCN\b/i);
      const periodMatch = part.match(/(?:tiết|từ\s+tiết)\s*(\d+)\s*(?:->|→|–|—|-|đến)\s*(\d+)/i);
      const dates = part.match(/\b\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2})\b/g);
      const lecturerMatch = part.match(/(?:GV|Giảng\s*viên)\s+([^,<]+)/i);

      if (lecturerMatch?.[1]?.trim()) lecturerSet.add(lecturerMatch[1].trim());
      if (!dayMatch || !periodMatch) {
        unparsedLines.push(part);
        complete = false;
        continue;
      }

      const day = dayMatch[1] ? Number(dayMatch[1]) : 8;
      const startPeriod = Number(periodMatch[1]);
      const endPeriod = Number(periodMatch[2]);
      if (day < 2 || day > 8 || startPeriod < 1 || endPeriod < startPeriod || endPeriod > 14) {
        unparsedLines.push(part);
        complete = false;
        continue;
      }

      const startDate = dates ? parseVnDate(dates[0]) : null;
      const endDate = dates ? parseVnDate(dates[1] || dates[0]) : null;
      const weekMatch = part.match(/tuần\s*:?\s*([\d,\s\-–]+)/i);
      let badWeek = false;
      const explicitWeeks = weekMatch ? weekMatch[1].trim().split(/\s*,\s*/).flatMap((range) => {
        const [from, to = from] = range.split(/[-–]/).map(Number);
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > 104) {
          badWeek = true;
          complete = false;
          return [];
        }
        return Array.from({ length: to - from + 1 }, (_, i) => from + i - 1);
      }) : null;
      if (badWeek) unparsedLines.push(part);

      sessions.push({
        thu: day,
        startPeriod,
        endPeriod,
        startDate, endDate, explicitWeeks,
        _rawPart: part
      });
    }

    const lecturers = lecturerSet.size ? Array.from(lecturerSet).join(", ") : "Chưa rõ";
    // Empty/explicitly-unscheduled TKB with zero parsed sessions is a valid unscheduled class (mask = 0n)
    if (sessions.length === 0 && unparsedLines.length > 0 && unparsedLines.every(isUnscheduledText)) {
      return { sessions: [], lecturers, complete: true, unscheduled: true, unparsedLines: [], reason: "" };
    }

    const starts = sessions.map(s => s.startDate).filter(Number.isFinite);
    const origin = Number.isFinite(termStart) ? startOfWeek(termStart) : starts.length ? startOfWeek(Math.min(...starts)) : null;
    for (const s of sessions) {
      Object.assign(s, exactSession(s, origin));
      if (!s.known || s.dates.length === 0) {
        if (s._rawPart && !unparsedLines.includes(s._rawPart)) unparsedLines.push(s._rawPart);
      }
      delete s._rawPart;
    }
    const isComplete = complete && unparsedLines.length === 0 && sessions.length > 0 && sessions.every(s => s.known && s.dates.length > 0);
    const reason = isComplete
      ? ""
      : (unparsedLines.length ? `Không đọc được TKB: ${unparsedLines.join(" | ")}` : "Thiếu ngày học hợp lệ trong TKB");
    return {
      sessions,
      complete: isComplete,
      unscheduled: false,
      unparsedLines,
      reason,
      lecturers
    };
  }

  function weekIndex(date, origin) {
    const dayNumber = (time) => { const d = new Date(time); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000; };
    return Math.floor((dayNumber(date) - dayNumber(origin)) / 7);
  }

  function exactSession(session, origin) {
    const known = Number.isFinite(session.startDate) && Number.isFinite(session.endDate) &&
      session.endDate >= session.startDate && session.endDate - session.startDate <= 2 * 366 * 86400000;
    const dates = [];
    if (known) {
      for (let date = firstMatchingDay(session.startDate, session.thu); date <= session.endDate; date = addDays(date, 7)) {
        if (!session.explicitWeeks || session.explicitWeeks.includes(weekIndex(date, origin))) dates.push(date);
      }
    }
    return { known, dates, termStart: origin, weeks: dates.map(d => weekIndex(d, origin)) };
  }

  /** Shared dataset origin is mandatory when OR-ing masks from different groups. */
  function sessionMask(sessions, termStart) {
    let mask = 0n;
    for (const s of sessions) {
      const exact = Array.isArray(s.dates) ? s : { ...s, ...exactSession(s, termStart) };
      for (const date of exact.dates) {
        const week = weekIndex(date, termStart);
        if (week < 0) throw new RangeError("termStart must precede every occurrence");
        for (let p = s.startPeriod; p <= s.endPeriod; p++) {
          if (p < 1 || p > 14) throw new RangeError("Periods must be 1..14");
          mask |= 1n << BigInt(week * 98 + (s.thu - 2) * 14 + p - 1);
        }
      }
    }
    return mask;
  }

  function getSessionConflict(sessionsA, sessionsB) {
    for (const a of sessionsA || []) {
      for (const b of sessionsB || []) {
        if (a.thu !== b.thu) continue;
        if (a.startPeriod > b.endPeriod || b.startPeriod > a.endPeriod) continue;

        const bothHaveDates = Number.isFinite(a.startDate) && Number.isFinite(a.endDate) &&
          Number.isFinite(b.startDate) && Number.isFinite(b.endDate);
        if (bothHaveDates) {
          const origin = startOfWeek(Math.min(a.startDate, b.startDate));
          if ((sessionMask([a], origin) & sessionMask([b], origin)) === 0n) continue;
        }

        return {
          thu: a.thu,
          startPeriod: Math.max(a.startPeriod, b.startPeriod),
          endPeriod: Math.min(a.endPeriod, b.endPeriod),
          startDate: bothHaveDates ? Math.max(a.startDate, b.startDate) : null,
          endDate: bothHaveDates ? Math.min(a.endDate, b.endDate) : null
        };
      }
    }
    return null;
  }

  function isConflict(sessionsA, sessionsB) {
    return Boolean(getSessionConflict(sessionsA, sessionsB));
  }

  /** @typedef {{courseId:string,groupId:string,subGroupId:string,id:string,lecturers:string[],campus:string,seatsLeft:number|null,sessions:Session[],mask:bigint}} Group */
  /** @typedef {{courseId:string,name:string,groups:Group[]}} Course */
  function normalizeText(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[đĐ]/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  }

  function validateCoursePayload(payload) {
    if (!payload || typeof payload !== "object") return false;
    if (!Array.isArray(payload.ds_nhom_to) || payload.ds_nhom_to.length > 20000) return false;
    if (payload.fetchedAt != null && (typeof payload.fetchedAt !== "number" || !Number.isFinite(payload.fetchedAt) || payload.fetchedAt < 0)) return false;
    if (payload.partial != null && typeof payload.partial !== "boolean") return false;
    if (payload.failedPages != null && (!Array.isArray(payload.failedPages) || !payload.failedPages.every(p => Number.isInteger(p) && p >= 0))) return false;
    return payload.ds_nhom_to.every(g =>
      g && typeof g === "object" &&
      typeof g.ma_mon === "string" && g.ma_mon.length <= 64 &&
      typeof g.nhom_to === "string" && g.nhom_to.length <= 32 &&
      typeof g.ten_mon === "string" && g.ten_mon.length <= 256 &&
      typeof g.tkb === "string" && g.tkb.length <= 50000 &&
      (g.to == null || (typeof g.to === "string" && g.to.length <= 32)) &&
      (g.co_so == null || (typeof g.co_so === "string" && g.co_so.length <= 128)) &&
      (g.sl_cl == null || g.sl_cl === "" || (typeof g.sl_cl === "number" && Number.isFinite(g.sl_cl)) || (typeof g.sl_cl === "string" && Number.isFinite(Number(g.sl_cl))))
    );
  }

  function resolveLecturer(query, catalog) {
    const normalizeName = value => normalizeText(value).replace(/^(co|thay|gv|giang vien)\s+/, "");
    const q = normalizeName(query);
    if (!q) return [];
    function distance(a, b) {
      let row = Array.from({ length: b.length + 1 }, (_, i) => i);
      for (let i = 1; i <= a.length; i++) {
        const next = [i];
        for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        row = next;
      }
      return row[b.length];
    }
    return [...new Set(catalog)].map(name => {
      const n = normalizeName(name), tokens = q.split(" ");
      const tokenScore = tokens.filter(t => n.split(" ").includes(t)).length / tokens.length;
      const fuzzy = 1 - distance(q, n) / Math.max(q.length, n.length);
      return { name, confidence: q === n ? 1 : Math.min(0.98, tokenScore * 0.8 + fuzzy * 0.2) };
    }).filter(r => r.confidence >= 0.45).sort((a, b) => b.confidence - a.confidence || a.name.localeCompare(b.name));
  }

  function normalizeCourses(records, meta = {}) {
    const parsed = records.map(row => ({ row, parsed: parseTkbString(row.tkb) }));
    const dates = parsed.flatMap(p => p.parsed.sessions.map(s => s.startDate)).filter(Number.isFinite);
    const termStart = dates.length ? startOfWeek(Math.min(...dates)) : null;
    const courses = new Map();
    for (const { row } of parsed) {
      const result = parseTkbString(row.tkb, termStart);
      const courseId = String(row.ma_mon), groupId = String(row.nhom_to), subGroupId = String(row.to || "");
      const group = {
        ...row, courseId, groupId, subGroupId, id: [courseId, groupId, subGroupId].join("|"),
        lecturers: result.lecturers === "Chưa rõ" ? [] : result.lecturers.split(", "),
        campus: String(row.co_so || ""), seatsLeft: row.sl_cl == null || row.sl_cl === "" ? null : Number(row.sl_cl),
        sessions: result.sessions, parsedSessions: result.sessions,
        mask: sessionMask(result.sessions, termStart), termStart,
        complete: result.complete,
        unscheduled: Boolean(result.unscheduled),
        incompleteReason: result.reason || "",
        sourceIds: [[courseId, groupId, subGroupId].join("|")]
      };
      if (!courses.has(courseId)) courses.set(courseId, { courseId, name: row.ten_mon || courseId, groups: [] });
      const groups = courses.get(courseId).groups;
      const existing = groups.find(g => g.id === group.id);
      if (existing) {
        // Rows can be repeated across administrative classes. Union rather than drop sessions.
        existing.sessions.push(...group.sessions);
        existing.mask |= group.mask;
        existing.complete &&= group.complete;
        existing.unscheduled = existing.unscheduled && group.unscheduled && existing.sessions.length === 0;
        if (!group.complete && group.incompleteReason && !existing.incompleteReason) {
          existing.incompleteReason = group.incompleteReason;
        }
        existing.lecturers = [...new Set([...existing.lecturers, ...group.lecturers])];
      } else groups.push(group);
    }
    const report = {
      excluded: [],
      unscheduled: [],
      partial: Boolean(meta?.partial),
      failedPages: Array.isArray(meta?.failedPages) ? meta.failedPages.slice() : []
    };
    for (const course of courses.values()) {
      const choices = [];
      for (const group of course.groups) {
        const lecture = course.groups.find(g => g.groupId === group.groupId && !g.subGroupId);
        const practices = course.groups.filter(g => g.groupId === group.groupId && g.subGroupId);
        if (!group.subGroupId && practices.length) continue;
        if (group.subGroupId && lecture) {
          const sessions = [...lecture.sessions, ...group.sessions];
          choices.push({ ...group, sessions, parsedSessions: sessions, mask: lecture.mask | group.mask,
            complete: group.complete && lecture.complete,
            unscheduled: Boolean(group.unscheduled && lecture.unscheduled && sessions.length === 0),
            incompleteReason: [lecture.incompleteReason, group.incompleteReason].filter(Boolean).join("; "),
            lecturers: [...new Set([...lecture.lecturers, ...group.lecturers])],
            seatsLeft: group.seatsLeft == null || lecture.seatsLeft == null ? null : Math.min(group.seatsLeft, lecture.seatsLeft),
            sourceIds: [lecture.id, group.id], campus: [...new Set([lecture.campus, group.campus])].filter(Boolean).join(", "),
            components: [lecture, group] });
        } else choices.push(group);
      }
      for (const choice of choices) {
        // Administrative class rows and joint choices can repeat the same lecture.
        choice.sessions = [...new Map(choice.sessions.map(s => [
          [s.thu,s.startPeriod,s.endPeriod,s.startDate,s.endDate,(s.explicitWeeks||[]).join(",")].join("|"), s
        ])).values()];
        choice.parsedSessions = choice.sessions;
      }
      course.groups = choices.sort((a, b) => a.id.localeCompare(b.id));
      for (const g of course.groups) {
        if (!g.complete) {
          report.excluded.push({
            id: g.id,
            courseId: course.courseId,
            courseName: course.name,
            groupId: g.groupId,
            subGroupId: g.subGroupId,
            reason: g.incompleteReason || "Thiếu hoặc lỗi dữ liệu TKB"
          });
        } else if (g.unscheduled) {
          report.unscheduled.push({
            id: g.id,
            courseId: course.courseId,
            courseName: course.name,
            groupId: g.groupId,
            subGroupId: g.subGroupId
          });
        }
      }
    }
    const list = [...courses.values()].sort((a, b) => a.courseId.localeCompare(b.courseId));
    list.report = report;
    return list;
  }


  const WEIGHTS = { avoidPeriods: 2, weekend: 5, gaps: 2, daysOnCampus: 2, preferredLecturer: 5, daysOff: 5 };
  const CRITERION_CAPS = {
    avoidPeriods: 12,
    weekend: 2,
    gaps: 24,
    daysOnCampus: 7,
    daysOff: 7,
    preferredLecturer: 1
  };
  const MONOTONIC_KEYS = ["avoidPeriods", "weekend", "daysOnCampus", "daysOff"];
  const SCORE_EPS = 1e-9;
  /** @typedef {{hard:{onlyAvailable:boolean,campuses:string[],forbiddenDays:number[],forbiddenPeriods:{day:number,from:number,to:number}[],excludeLecturers:string[],requireLecturers:Object,mustInclude:string[],excludeGroups:string[],pinnedGroups:string[],maxPeriodsPerDay?:number,maxConsecutivePeriods?:number,maxDaysPerWeek?:number},soft:{weights:Object,avoidPeriods:number[],preferLecturers:string[],preferDaysOff:number[]}} Constraints */
  function defaultConstraints() {
    return { hard: { onlyAvailable: true, campuses: [], forbiddenDays: [], forbiddenPeriods: [], excludeLecturers: [], requireLecturers: {}, mustInclude: [], excludeGroups: [], pinnedGroups: [] },
      soft: { weights: { ...WEIGHTS }, avoidPeriods: [], preferLecturers: [], preferDaysOff: [] } };
  }
  function migratePreferences(prefs = {}, pins = []) {
    const c = defaultConstraints();
    c.hard.onlyAvailable = prefs.onlyAvailable ?? true;
    c.hard.campuses = prefs.campusFilter && prefs.campusFilter !== "ALL" ? [prefs.campusFilter] : [];
    c.hard.pinnedGroups = pins.map(p => typeof p === "string" ? p : [p.ma_mon,p.nhom_to,p.to || ""].join("|"));
    if (prefs.avoidEarly) c.soft.avoidPeriods = [1, 2];
    c.soft.weights = { ...WEIGHTS, avoidPeriods: prefs.avoidEarly ? 2 : 0, weekend: prefs.avoidWeekend ? 5 : 0,
      gaps: prefs.compactSchedule ? 2 : 0 };
    return c;
  }

  function computeScoringWeeks(coursesOrGroups) {
    const items = coursesOrGroups || [];
    const groups = items.length && items[0]?.groups ? items.flatMap(c => c.groups || []) : items;
    const allDates = [];
    for (const g of groups) {
      for (const s of g.sessions || g.parsedSessions || []) {
        const dates = s.dates || exactSession(s, s.termStart || s.startDate).dates;
        for (const d of dates) allDates.push(d);
      }
    }
    if (!allDates.length) return 1;
    let minD = allDates[0], maxD = allDates[0];
    for (let i = 1; i < allDates.length; i++) {
      if (allDates[i] < minD) minD = allDates[i];
      if (allDates[i] > maxD) maxD = allDates[i];
    }
    return Math.max(1, weekIndex(maxD, startOfWeek(minD)) + 1);
  }

  function calculateScheduleScore(plan, constraints = {}, options = {}) {
    const c = constraints.soft ? constraints : migratePreferences(constraints);
    const weights = { ...WEIGHTS, ...c.soft.weights };
    const sessions = plan.flatMap(g => (g.sessions || g.parsedSessions || []).map(s => ({ s, g })));
    const weeks = new Map();
    let minDate = Infinity, maxDate = -Infinity;
    for (const { s, g } of sessions) {
      const dates = s.dates || exactSession(s, s.termStart || s.startDate).dates;
      for (const date of dates) {
        if (date < minDate) minDate = date;
        if (date > maxDate) maxDate = date;
        const week = startOfWeek(date);
        if (!weeks.has(week)) weeks.set(week, new Map());
        const days = weeks.get(week);
        if (!days.has(s.thu)) days.set(s.thu, { periods: new Set(), campuses: new Set() });
        const day = days.get(s.thu);
        for (let p = s.startPeriod; p <= s.endPeriod; p++) day.periods.add(p);
        for (const campus of String(g.campus || g.co_so || "").split(/,\s*/).filter(Boolean)) day.campuses.add(campus);
      }
    }

    const derivedWeeks = minDate <= maxDate ? Math.max(1, weekIndex(maxDate, startOfWeek(minDate)) + 1) : 1;
    const T = Number.isFinite(options.scoringWeeks) && options.scoringWeeks >= 1
      ? Math.round(options.scoringWeeks)
      : derivedWeeks;

    const sums = { avoidPeriods: 0, weekend: 0, gaps: 0, daysOnCampus: 0, daysOff: 0 };
    const maxs = { avoidPeriods: 0, weekend: 0, gaps: 0, daysOnCampus: 0, daysOff: 0 };
    const avoidPeriodSet = new Set(c.soft.avoidPeriods || []);
    const preferDaysOff = c.soft.preferDaysOff || [];
    for (const days of weeks.values()) {
      let avoidPeriods = 0, weekend = 0, gaps = 0, daysOff = 0;
      const daysOnCampus = days.size;
      for (const [thu, day] of days) {
        const ps = [...day.periods].sort((a, b) => a - b);
        if (avoidPeriodSet.size) {
          for (const p of ps) if (avoidPeriodSet.has(p)) avoidPeriods++;
        }
        if (thu >= 7) weekend++;
        if (ps.length) gaps += ps[ps.length - 1] - ps[0] + 1 - ps.length;
        if (preferDaysOff.includes(thu)) daysOff++;
      }
      const cur = { avoidPeriods, weekend, gaps, daysOnCampus, daysOff };
      for (const key of Object.keys(sums)) {
        sums[key] += cur[key];
        if (cur[key] > maxs[key]) maxs[key] = cur[key];
      }
    }

    const lecturerNames = plan.flatMap(g => Array.isArray(g.lecturers) ? g.lecturers : String(g.lecturers || "").split(", "));
    const preferLecturers = c.soft.preferLecturers || [];
    const missingLecturers = preferLecturers.filter(name => !lecturerNames.includes(name)).length;

    let totalWeight = 0;
    for (const key of Object.keys(WEIGHTS)) totalWeight += Math.max(0, Number(weights[key]) || 0);

    const parts = {};
    let totalPenalty = 0;
    for (const key of Object.keys(WEIGHTS)) {
      const value = key === "preferredLecturer"
        ? missingLecturers
        : 0.75 * (sums[key] / T) + 0.25 * maxs[key];
      const cap = key === "preferredLecturer"
        ? Math.max(1, preferLecturers.length)
        : key === "avoidPeriods"
          ? Math.max(1, avoidPeriodSet.size * 6)
          : CRITERION_CAPS[key];
      const norm = Math.min(1, Math.max(0, value / cap));
      const w = Math.max(0, Number(weights[key]) || 0);
      const penalty = totalWeight > 0 ? 100 * (w / totalWeight) * norm : 0;
      parts[key] = { value, norm, penalty };
      totalPenalty += penalty;
    }

    return { total: 100 - totalPenalty, parts, scoringWeeks: T };
  }

  function canAddGroup(plan, candidate) {
    return !(plan || []).some((chosen) =>
      isConflict(candidate.parsedSessions, chosen.parsedSessions)
    );
  }

  function generateRankedCombinations(subjectGroupsList, prefs = {}, options = {}) {
    const beamWidth = Math.max(20, options.beamWidth || 240);
    const maxResults = Math.max(1, options.maxResults || 120);
    let partials = [{ plan: [], localScore: 100 }];

    for (const subjectGroups of subjectGroupsList || []) {
      const next = [];
      for (const partial of partials) {
        for (const candidate of subjectGroups) {
          if (!canAddGroup(partial.plan, candidate)) continue;
          const plan = partial.plan.concat(candidate);
          next.push({ plan, localScore: calculateScheduleScore(plan, prefs).total });
        }
      }

      if (!next.length) return [];
      next.sort((a, b) => b.localScore - a.localScore);
      partials = next.slice(0, beamWidth);
    }

    return partials
      .sort((a, b) => b.localScore - a.localScore)
      .slice(0, maxResults)
      .map((item, id) => ({
        id,
        plan: item.plan,
        localScore: item.localScore,
        aiScore: null,
        aiReason: ""
      }));
  }

  function groupLabel(group) {
    return `${group.ma_mon || "?"}-N${group.nhom_to || "?"}${group.to ? `-T${group.to}` : ""}`;
  }

  /** @typedef {{status:"ok"|"no_solution"|"timeout",schedules:Object[],stats:{nodes:number,pruned:number,ms:number,exact:boolean,cancelled?:boolean}} SolveResult */
  function planKey(plan) { return plan.map(g => g.id).sort().join("~"); }
  function scoreTotal(plan, constraints, options) {
    const score = calculateScheduleScore(plan, constraints, options);
    return typeof score === "number" ? score : score.total;
  }

  function hardAllows(group, hard = {}) {
    if (hard.onlyAvailable && !(group.seatsLeft > 0)) return false;
    const components = group.components || [group];
    if (hard.campuses?.length && components.some(g => !g.campus.split(/,\s*/).every(c => hard.campuses.includes(c)))) return false;
    if (hard.excludeGroups?.some(id => group.sourceIds?.includes(id) || id === group.id)) return false;
    const pins = (hard.pinnedGroups || []).filter(id => id.split("|")[0] === group.courseId);
    if (pins.some(id => !(group.sourceIds || [group.id]).includes(id))) return false;
    if ((hard.excludeLecturers || []).some(name => group.lecturers.includes(name))) return false;
    if ((hard.requireLecturers?.[group.courseId] || []).some(name => !group.lecturers.includes(name))) return false;
    return group.sessions.every(s => !hard.forbiddenDays?.includes(s.thu) &&
      !(hard.forbiddenPeriods || []).some(p => p.day === s.thu && p.from <= s.endPeriod && s.startPeriod <= p.to));
  }

  function dayLimitsAllow(plan, hard) {
    if (!hard.maxPeriodsPerDay && !hard.maxConsecutivePeriods && !hard.maxDaysPerWeek) return true;
    const days = new Map();
    const weeks = hard.maxDaysPerWeek ? new Map() : null;
    for (const g of plan) for (const s of g.sessions) for (const date of s.dates) {
      if (hard.maxPeriodsPerDay || hard.maxConsecutivePeriods) {
        if (!days.has(date)) days.set(date, new Set());
        for (let p = s.startPeriod; p <= s.endPeriod; p++) days.get(date).add(p);
      }
      if (weeks) {
        const wk = startOfWeek(date);
        if (!weeks.has(wk)) weeks.set(wk, new Set());
        weeks.get(wk).add(s.thu);
      }
    }
    if (weeks) {
      for (const weekDays of weeks.values()) {
        if (weekDays.size > hard.maxDaysPerWeek) return false;
      }
    }
    for (const periods of days.values()) {
      if (hard.maxPeriodsPerDay && periods.size > hard.maxPeriodsPerDay) return false;
      if (hard.maxConsecutivePeriods) {
        let run = 0, previous = -1;
        for (const p of [...periods].sort((a,b) => a-b)) {
          run = p === previous + 1 ? run + 1 : 1; previous = p;
          if (run > hard.maxConsecutivePeriods) return false;
        }
      }
    }
    return true;
  }

  // A worst-first heap holds only retained diverse plans (unrounded score comparison).
  function topPlans(k, minDiff) {
    let heap = [];
    const compare = (a, b) => Math.abs(b.localScore - a.localScore) > SCORE_EPS
      ? b.localScore - a.localScore
      : a.key.localeCompare(b.key);
    const different = (a,b) => a.plan.filter(g => !b.plan.some(other => other.id === g.id)).length;
    function rebuild() {
      for (let i = (heap.length >> 1) - 1; i >= 0; i--) {
        let parent = i;
        while (true) {
          let worst = parent;
          for (const child of [parent * 2 + 1, parent * 2 + 2]) if (child < heap.length && compare(heap[child], heap[worst]) > 0) worst = child;
          if (worst === parent) break;
          [heap[parent],heap[worst]] = [heap[worst],heap[parent]]; parent = worst;
        }
      }
    }
    return {
      add(item) {
        const similar = heap.filter(p => different(item,p) < minDiff || p.key === item.key);
        if (similar.some(p => compare(p,item) <= 0)) return;
        heap = heap.filter(p => !similar.includes(p));
        heap.push(item); rebuild();
        if (heap.length > k) { heap[0] = heap.pop(); rebuild(); }
      },
      bound(upper, key) { return heap.length === k && (upper + SCORE_EPS < heap[0].localScore || (Math.abs(upper - heap[0].localScore) <= SCORE_EPS && key.localeCompare(heap[0].key) >= 0)); },
      worstScore() { return heap.length === k ? heap[0].localScore : -Infinity; },
      sorted() { return heap.slice().sort(compare); }
    };
  }

  /**
   * Admissible upper bound for branch-and-bound:
   * With fixed scoringWeeks T, adding any group can only increase or keep equal
   * the weekly sum and weekly max of the 4 monotonic criteria (avoidPeriods,
   * weekend, daysOnCampus, daysOff). Since clamp(v/cap, 0, 1) is
   * monotonically non-decreasing, their partial penalties are a proven lower
   * bound on final penalties. `gaps` and `preferredLecturer` are excluded
   * because adding a group can fill a gap or supply a preferred lecturer.
   */
  function partialUpperBound(plan, constraints, scoringWeeks) {
    const c = constraints.soft ? constraints : migratePreferences(constraints);
    const weights = { ...WEIGHTS, ...c.soft.weights };
    let totalWeight = 0;
    for (const key of Object.keys(WEIGHTS)) totalWeight += Math.max(0, Number(weights[key]) || 0);
    if (totalWeight <= 0) return 100;

    const weeks = new Map();
    for (const g of plan) {
      for (const s of g.sessions || g.parsedSessions || []) {
        for (const date of s.dates || []) {
          const week = startOfWeek(date);
          if (!weeks.has(week)) weeks.set(week, new Map());
          const days = weeks.get(week);
          if (!days.has(s.thu)) days.set(s.thu, { periods: new Set() });
          const day = days.get(s.thu);
          for (let p = s.startPeriod; p <= s.endPeriod; p++) day.periods.add(p);
        }
      }
    }
    if (!weeks.size) return 100;
    const sums = { avoidPeriods: 0, weekend: 0, daysOnCampus: 0, daysOff: 0 };
    const maxs = { avoidPeriods: 0, weekend: 0, daysOnCampus: 0, daysOff: 0 };
    const avoidPeriodSet = new Set(c.soft.avoidPeriods || []);
    const preferDaysOff = c.soft.preferDaysOff || [];
    for (const days of weeks.values()) {
      let avoidPeriods = 0, weekend = 0, daysOff = 0;
      const daysOnCampus = days.size;
      for (const [thu, day] of days) {
        if (avoidPeriodSet.size) {
          for (const p of day.periods) if (avoidPeriodSet.has(p)) avoidPeriods++;
        }
        if (thu >= 7) weekend++;
        if (preferDaysOff.includes(thu)) daysOff++;
      }
      const cur = { avoidPeriods, weekend, daysOnCampus, daysOff };
      for (const key of MONOTONIC_KEYS) {
        sums[key] += cur[key];
        if (cur[key] > maxs[key]) maxs[key] = cur[key];
      }
    }
    const T = Math.max(1, scoringWeeks);
    let minPenalty = 0;
    for (const key of MONOTONIC_KEYS) {
      const w = Math.max(0, Number(weights[key]) || 0);
      if (w <= 0) continue;
      const value = 0.75 * (sums[key] / T) + 0.25 * maxs[key];
      const cap = key === "avoidPeriods" ? Math.max(1, avoidPeriodSet.size * 6) : CRITERION_CAPS[key];
      const norm = Math.min(1, Math.max(0, value / cap));
      minPenalty += 100 * (w / totalWeight) * norm;
    }
    return 100 - minPenalty;
  }

  function defaultYieldToUI() {
    if (typeof globalThis.scheduler?.yield === "function") return globalThis.scheduler.yield();
    if (typeof MessageChannel !== "undefined") {
      return new Promise((resolve) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => {
          ch.port1.close();
          ch.port2.close();
          resolve();
        };
        ch.port2.postMessage(null);
      });
    }
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function* solveSteps(courses, constraints = {}, options = {}) {
    const now = typeof options.now === "function" ? options.now : () => performance.now();
    let computeMs = 0;
    let sliceStart = now();
    const elapsedCompute = () => computeMs + (now() - sliceStart);

    const stats = { nodes: 0, pruned: 0, ms: 0, exact: true };
    const hard = constraints.hard || {};
    const hasDayLimits = Boolean(hard.maxPeriodsPerDay || hard.maxConsecutivePeriods || hard.maxDaysPerWeek);
    const k = Math.max(1, options.k || 10), minDiff = Math.max(0, options.minDiff ?? 2);
    const countLimit = options.firstOnly ? 1 : (Number.isInteger(options.countCap) && options.countCap > 0 ? options.countCap : 0);
    const feasibilityMode = countLimit > 0;
    let feasibleCount = 0;
    let firstExample = null;
    const top = topPlans(k, minDiff);
    const excludedGroups = courses.reduce((sum, c) => sum + c.groups.filter(g => !g.complete).length, 0);
    const metaPartial = Boolean(options.partial || courses.report?.partial || (courses.report?.failedPages?.length > 0));
    const dataComplete = excludedGroups === 0 && !metaPartial;
    const incomplete = !dataComplete;
    stats.excludedGroups = excludedGroups;
    stats.dataComplete = dataComplete;
    const scoringWeeks = Number.isFinite(options.scoringWeeks) && options.scoringWeeks >= 1
      ? Math.round(options.scoringWeeks)
      : computeScoringWeeks(courses);
    const scoreOpts = { scoringWeeks };
    const filtered = courses.map(c => {
      const scored = c.groups.filter(g => g.complete && hardAllows(g, hard) && (!hasDayLimits || dayLimitsAllow([g], hard)))
        .map(g => ({ g, s: scoreTotal([g], constraints, scoreOpts) }))
        .sort((a, b) => Math.abs(b.s - a.s) > SCORE_EPS ? b.s - a.s : a.g.id.localeCompare(b.g.id))
        .map(x => x.g);
      return { ...c, groups: scored };
    }).sort((a, b) => a.groups.length - b.groups.length || a.courseId.localeCompare(b.courseId));

    const requiredIds = [...(hard.mustInclude || []), ...(hard.pinnedGroups || []).map(id => id.split("|")[0])];
    const mustMissing = requiredIds.some(id => !courses.some(c => c.courseId === id));
    const budget = options.timeBudgetMs ?? 1500;
    const yieldEvery = options.yieldEvery || 5000;
    let stopped = false;

    // Dynamic MRV DFS with pre-filtered domain propagation (BigInt bitmasks)
    function* visit(domains, plan, mask) {
      stats.nodes++;
      if (stats.nodes % 128 === 1) {
        if (options.signal?.aborted || elapsedCompute() >= budget) { stopped = true; return; }
      }
      if (stats.nodes % yieldEvery === 0) {
        computeMs += now() - sliceStart;
        yield;
        sliceStart = now();
      }
      if (options.signal?.aborted) { stopped = true; return; }
      if (domains.length === 0) {
        if (feasibilityMode) {
          feasibleCount++;
          if (!firstExample) firstExample = plan.slice();
          if (feasibleCount >= countLimit) stopped = true;
          return;
        }
        const scored = calculateScheduleScore(plan, constraints, scoreOpts);
        top.add({ plan: plan.slice(), localScore: scored.total, parts: scored.parts, key: planKey(plan), aiScore: null, aiReason: "" });
        return;
      }
      if (!feasibilityMode) {
        const worst = top.worstScore();
        if (worst > -Infinity && plan.length > 0) {
          const upper = partialUpperBound(plan, constraints, scoringWeeks);
          if (upper + SCORE_EPS < worst) { stats.pruned++; return; }
        }
      }

      // Dynamic MRV: pick unassigned course with fewest valid candidates (ties keep static order)
      let pickIdx = 0;
      for (let i = 1; i < domains.length; i++) {
        if (domains[i].length < domains[pickIdx].length) pickIdx = i;
      }
      const chosenDomain = domains[pickIdx];
      if (!chosenDomain.length) { stats.pruned++; return; }

      for (const group of chosenDomain) {
        const nextPlan = plan.concat(group);
        const nextMask = mask | group.mask;

        // Forward checking + domain propagation to child node (reused directly, not recomputed)
        const nextDomains = [];
        let deadEnd = false;
        for (let i = 0; i < domains.length; i++) {
          if (i === pickIdx) continue;
          const kept = [];
          for (const cand of domains[i]) {
            if ((nextMask & cand.mask) !== 0n) continue;
            if (hasDayLimits && !dayLimitsAllow(nextPlan.concat(cand), hard)) continue;
            kept.push(cand);
          }
          if (!kept.length) { deadEnd = true; break; }
          nextDomains.push(kept);
        }
        if (deadEnd) { stats.pruned++; continue; }

        yield* visit(nextDomains, nextPlan, nextMask);
        if (stopped) return;
      }
    }

    if (!mustMissing && filtered.every(c => c.groups.length)) {
      const initialDomains = filtered.map(c => c.groups);
      yield* visit(initialDomains, [], 0n);
    }
    stats.ms = elapsedCompute();
    const hitCap = feasibilityMode && feasibleCount >= countLimit;
    stats.exact = (!stopped || hitCap) && dataComplete;
    stats.cancelled = Boolean(options.signal?.aborted);
    const schedules = feasibilityMode
      ? (firstExample ? [{ id: 0, plan: firstExample, localScore: 0, key: planKey(firstExample) }] : [])
      : top.sorted().map((p, id) => ({ ...p, id }));
    const provenOverIncompleteData = !stopped && schedules.length === 0 && !dataComplete;
    return {
      status: stats.exact ? (schedules.length ? "ok" : "no_solution") : "timeout",
      schedules,
      stats,
      incompleteData: incomplete,
      dataComplete,
      excludedGroups,
      provenOverIncompleteData,
      scoringWeeks,
      feasibleCount: feasibilityMode ? feasibleCount : schedules.length,
      example: firstExample || schedules[0]?.plan || null
    };
  }

  function solve(courses, constraints = {}, options = {}) {
    const steps = solveSteps(courses, constraints, options);
    let step; do { step = steps.next(); } while (!step.done);
    return step.value;
  }
  async function solveAsync(courses, constraints = {}, options = {}) {
    const yieldFn = typeof options.yieldFn === "function" ? options.yieldFn : defaultYieldToUI;
    const steps = solveSteps(courses, constraints, options);
    while (true) {
      const step = steps.next();
      if (step.done) return step.value;
      await yieldFn();
    }
  }
  function solveApprox(courses, constraints = {}, options = {}) {
    const size = courses.reduce((n,c) => n * c.groups.length, 1);
    if (size <= (options.approxThreshold ?? 1e8)) return solve(courses,constraints,options);
    const started = performance.now();
    const groups = courses.map(c => c.groups.filter(g => g.complete && hardAllows(g, constraints.hard)));
    const schedules = generateRankedCombinations(groups, constraints, { maxResults: options.k || 10 })
      .filter(p => dayLimitsAllow(p.plan, constraints.hard || {}));
    return { status: schedules.length ? "ok" : "timeout", schedules, stats: { nodes: 0, pruned: 0, ms: performance.now()-started, exact: false } };
  }

  function cloneConstraints(constraints) {
    const base = defaultConstraints();
    const h = constraints?.hard || {};
    const s = constraints?.soft || {};
    return {
      hard: {
        ...base.hard,
        ...h,
        mustInclude: [...(h.mustInclude || [])],
        pinnedGroups: [...(h.pinnedGroups || [])],
        excludeGroups: [...(h.excludeGroups || [])],
        forbiddenDays: [...(h.forbiddenDays || [])],
        forbiddenPeriods: (h.forbiddenPeriods || []).map(fp => ({ ...fp })),
        campuses: [...(h.campuses || [])],
        excludeLecturers: [...(h.excludeLecturers || [])],
        requireLecturers: Array.isArray(h.requireLecturers) ? [...h.requireLecturers] : { ...(h.requireLecturers || {}) }
      },
      soft: {
        ...base.soft,
        ...s,
        weights: { ...base.soft.weights, ...(s.weights || {}) },
        avoidPeriods: [...(s.avoidPeriods || [])],
        preferDaysOff: [...(s.preferDaysOff || [])],
        preferLecturers: [...(s.preferLecturers || [])]
      }
    };
  }

  function buildRemovableUnits(courses, constraints) {
    const hard = constraints?.hard || {};
    const units = [];
    for (const gid of (hard.pinnedGroups || [])) {
      const [cid, nhom, to] = String(gid).split("|");
      const label = `Bỏ ghim ${cid} (Nhóm ${nhom || "?"}${to ? ` - Tổ ${to}` : ""})`;
      units.push({ type: "unpinGroup", value: gid, label });
    }
    if (hard.onlyAvailable) {
      units.push({ type: "onlyAvailable", value: false, label: "Bỏ lọc \"Chỉ lớp còn chỗ\"" });
    }
    if (Array.isArray(hard.campuses) && hard.campuses.length) {
      units.push({ type: "clearCampuses", value: hard.campuses.slice(), label: `Bỏ giới hạn cơ sở (${hard.campuses.join(", ")})` });
    }
    for (const day of (hard.forbiddenDays || [])) {
      units.push({ type: "forbiddenDay", value: day, label: `Bỏ cấm ${DAY_NAMES[day] || "Thứ " + day}` });
    }
    for (const fp of (hard.forbiddenPeriods || [])) {
      const dayText = fp.day ? (DAY_NAMES[fp.day] || `Thứ ${fp.day}`) : "mọi ngày";
      units.push({ type: "forbiddenPeriod", value: { ...fp }, label: `Bỏ cấm tiết ${fp.from}–${fp.to} (${dayText})` });
    }
    for (const lec of (hard.excludeLecturers || [])) {
      units.push({ type: "excludeLecturer", value: lec, label: `Bỏ loại GV ${lec}` });
    }
    if (Array.isArray(hard.requireLecturers)) {
      for (const lec of hard.requireLecturers) {
        units.push({ type: "requireLecturer", value: lec, label: `Bỏ bắt buộc GV ${lec}` });
      }
    } else if (hard.requireLecturers && typeof hard.requireLecturers === "object") {
      for (const [cid, lec] of Object.entries(hard.requireLecturers)) {
        if (lec) units.push({ type: "requireLecturer", value: { courseId: cid, lecturer: lec }, label: `Bỏ bắt buộc GV ${lec} (${cid})` });
      }
    }
    if (hard.maxPeriodsPerDay) {
      units.push({ type: "maxPeriodsPerDay", value: hard.maxPeriodsPerDay, label: `Bỏ giới hạn tối đa ${hard.maxPeriodsPerDay} tiết/ngày` });
    }
    if (hard.maxConsecutivePeriods) {
      units.push({ type: "maxConsecutivePeriods", value: hard.maxConsecutivePeriods, label: `Bỏ giới hạn ${hard.maxConsecutivePeriods} tiết liên tiếp` });
    }
    if (hard.maxDaysPerWeek) {
      units.push({ type: "maxDaysPerWeek", value: hard.maxDaysPerWeek, label: `Bỏ giới hạn tối đa ${hard.maxDaysPerWeek} ngày/tuần` });
    }
    if (courses.length > 1) {
      for (const c of courses) {
        const namePart = c.name && c.name !== c.courseId ? ` (${c.name})` : "";
        units.push({ type: "dropCourse", value: c.courseId, label: `Bỏ môn ${c.courseId}${namePart}` });
      }
    }
    return units;
  }

  function applyDiagnosisRemovals(courses, constraints, units) {
    const nextConstraints = cloneConstraints(constraints);
    const dropSet = new Set();
    for (const u of units || []) {
      if (u.type === "unpinGroup") {
        nextConstraints.hard.pinnedGroups = nextConstraints.hard.pinnedGroups.filter(id => id !== u.value);
      } else if (u.type === "onlyAvailable") {
        nextConstraints.hard.onlyAvailable = false;
      } else if (u.type === "clearCampuses") {
        nextConstraints.hard.campuses = [];
      } else if (u.type === "forbiddenDay") {
        nextConstraints.hard.forbiddenDays = nextConstraints.hard.forbiddenDays.filter(d => d !== u.value);
      } else if (u.type === "forbiddenPeriod") {
        const key = JSON.stringify(u.value);
        nextConstraints.hard.forbiddenPeriods = nextConstraints.hard.forbiddenPeriods.filter(fp => JSON.stringify(fp) !== key);
      } else if (u.type === "excludeLecturer") {
        nextConstraints.hard.excludeLecturers = nextConstraints.hard.excludeLecturers.filter(l => l !== u.value);
      } else if (u.type === "requireLecturer") {
        if (Array.isArray(nextConstraints.hard.requireLecturers)) {
          nextConstraints.hard.requireLecturers = nextConstraints.hard.requireLecturers.filter(l => l !== u.value);
        } else if (nextConstraints.hard.requireLecturers && typeof nextConstraints.hard.requireLecturers === "object") {
          if (u.value && typeof u.value === "object" && u.value.courseId) {
            delete nextConstraints.hard.requireLecturers[u.value.courseId];
          }
        }
      } else if (u.type === "maxPeriodsPerDay") {
        nextConstraints.hard.maxPeriodsPerDay = null;
      } else if (u.type === "maxConsecutivePeriods") {
        nextConstraints.hard.maxConsecutivePeriods = null;
      } else if (u.type === "maxDaysPerWeek") {
        nextConstraints.hard.maxDaysPerWeek = null;
      } else if (u.type === "dropCourse") {
        dropSet.add(u.value);
        nextConstraints.hard.mustInclude = nextConstraints.hard.mustInclude.filter(id => id !== u.value);
        nextConstraints.hard.pinnedGroups = nextConstraints.hard.pinnedGroups.filter(id => id.split("|")[0] !== u.value);
      }
    }
    const nextCourses = dropSet.size ? courses.filter(c => !dropSet.has(c.courseId)) : courses;
    return { courses: nextCourses, constraints: nextConstraints };
  }

  function collectPinnedConflicts(courses, constraints) {
    const pinnedIds = constraints?.hard?.pinnedGroups || [];
    if (pinnedIds.length < 2) return [];
    const lists = [];
    for (const gid of pinnedIds) {
      const cid = String(gid).split("|")[0];
      const course = courses.find(c => c.courseId === cid);
      const grp = course?.groups.find(g => g.id === gid || g.sourceIds?.includes(gid));
      if (grp) lists.push([grp]);
    }
    return lists.length >= 2 ? explainConflicts(lists, 3) : [];
  }

  function* diagnoseInfeasibleSteps(courses, constraints = {}, options = {}) {
    const now = typeof options.now === "function" ? options.now : () => performance.now();
    const started = now();
    const budget = options.timeBudgetMs ?? 800;
    const countCap = options.countCap ?? 50;
    const limit = options.limit ?? 5;
    const signal = options.signal;

    const pinnedConflicts = collectPinnedConflicts(courses, constraints);
    const units = buildRemovableUnits(courses, constraints);
    const found = [];
    const singleFixes = new Set();
    let timedOut = false;

    const remaining = () => budget - (now() - started);

    // 1-unit removals
    for (let i = 0; i < units.length; i++) {
      if (signal?.aborted || remaining() <= 0) { timedOut = true; break; }
      const { courses: nextCourses, constraints: nextConstraints } = applyDiagnosisRemovals(courses, constraints, [units[i]]);
      const res = solve(nextCourses, nextConstraints, { countCap, timeBudgetMs: Math.min(120, Math.max(10, remaining())), signal });
      if (res.feasibleCount > 0) {
        singleFixes.add(i);
        found.push({ remove: [units[i]], count: res.feasibleCount, example: res.example });
      }
      yield;
    }

    // 2-unit removals (skip pairs where either single unit already fixes infeasibility)
    for (let i = 0; i < units.length && !timedOut; i++) {
      if (singleFixes.has(i)) continue;
      for (let j = i + 1; j < units.length; j++) {
        if (singleFixes.has(j)) continue;
        if (signal?.aborted || remaining() <= 0) { timedOut = true; break; }
        const { courses: nextCourses, constraints: nextConstraints } = applyDiagnosisRemovals(courses, constraints, [units[i], units[j]]);
        const res = solve(nextCourses, nextConstraints, { countCap, timeBudgetMs: Math.min(80, Math.max(10, remaining())), signal });
        if (res.feasibleCount > 0) {
          found.push({ remove: [units[i], units[j]], count: res.feasibleCount, example: res.example });
        }
        yield;
      }
    }

    found.sort((a, b) =>
      a.remove.length - b.remove.length ||
      b.count - a.count ||
      a.remove.map(u => u.label).join("+").localeCompare(b.remove.map(u => u.label).join("+"))
    );

    return {
      suggestions: found.slice(0, limit),
      pinnedConflicts,
      ms: now() - started,
      timedOut
    };
  }

  function diagnoseInfeasible(courses, constraints = {}, options = {}) {
    const steps = diagnoseInfeasibleSteps(courses, constraints, options);
    let step; do { step = steps.next(); } while (!step.done);
    return step.value;
  }

  async function diagnoseInfeasibleAsync(courses, constraints = {}, options = {}) {
    const yieldFn = typeof options.yieldFn === "function" ? options.yieldFn : defaultYieldToUI;
    const steps = diagnoseInfeasibleSteps(courses, constraints, options);
    while (true) {
      const step = steps.next();
      if (step.done) return step.value;
      await yieldFn();
    }
  }

  function explainConflicts(subjectGroupsList, limit = 3) {
    const messages = [];
    const seen = new Set();
    for (let leftIndex = 0; leftIndex < subjectGroupsList.length; leftIndex++) {
      for (let rightIndex = leftIndex + 1; rightIndex < subjectGroupsList.length; rightIndex++) {
        for (const left of subjectGroupsList[leftIndex]) {
          for (const right of subjectGroupsList[rightIndex]) {
            const conflict = getSessionConflict(left.parsedSessions, right.parsedSessions);
            if (!conflict) continue;
            const key = `${groupLabel(left)}|${groupLabel(right)}|${conflict.thu}|${conflict.startPeriod}-${conflict.endPeriod}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const dateText = Number.isFinite(conflict.startDate)
              ? `, giai đoạn ${formatVnDate(conflict.startDate)}–${formatVnDate(conflict.endDate)}`
              : "";
            messages.push(
              `${groupLabel(left)} trùng ${groupLabel(right)} vào ${DAY_NAMES[conflict.thu]}, tiết ${conflict.startPeriod}–${conflict.endPeriod}${dateText}`
            );
            if (messages.length >= limit) return messages;
          }
        }
      }
    }
    return messages;
  }

  function selectCandidatesForAI(schedules, limit = 80) {
    if (schedules.length <= limit) return schedules;
    const topCount = Math.max(1, Math.floor(limit * 0.75));
    const selected = schedules.slice(0, topCount);
    const remainder = schedules.slice(topCount);
    const slots = limit - selected.length;
    for (let index = 0; index < slots; index++) {
      const position = Math.floor(index * remainder.length / slots);
      selected.push(remainder[position]);
    }
    return selected;
  }

  function toIcsDate(timestamp) {
    const date = new Date(timestamp);
    return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  }

  function addDays(timestamp, days) {
    const date = new Date(timestamp);
    date.setDate(date.getDate() + days);
    return date.getTime();
  }

  function startOfWeek(timestamp) {
    const date = new Date(timestamp);
    const mondayOffset = (date.getDay() + 6) % 7;
    date.setDate(date.getDate() - mondayOffset);
    date.setHours(12, 0, 0, 0);
    return date.getTime();
  }

  function getScheduleWeeks(plan) {
    const sessions = (plan || []).flatMap((group) => group.parsedSessions || []);
    const starts = sessions.map((session) => session.startDate).filter(Number.isFinite);
    const ends = sessions.map((session) => session.endDate).filter(Number.isFinite);
    if (!starts.length || !ends.length) return [];

    const firstWeek = startOfWeek(Math.min(...starts));
    const lastWeek = startOfWeek(Math.max(...ends));
    const weeks = [];
    for (let current = firstWeek; current <= lastWeek; current = addDays(current, 7)) {
      weeks.push({ startDate: current, endDate: addDays(current, 6) });
    }
    return weeks;
  }

  function sessionOccursInWeek(session, weekStart) {
    if (!Number.isFinite(weekStart)) return true;
    if (!Number.isFinite(session?.startDate) || !Number.isFinite(session?.endDate)) return true;
    const dayOffset = session.thu === 8 ? 6 : session.thu - 2;
    const occurrenceDate = addDays(weekStart, dayOffset);
    const dates = session.dates || exactSession(session, session.termStart ?? startOfWeek(session.startDate)).dates;
    return dates.some(date => toIcsDate(date) === toIcsDate(occurrenceDate));
  }

  function firstMatchingDay(startTimestamp, thu) {
    const date = new Date(startTimestamp);
    const targetDay = thu === 8 ? 0 : thu - 1;
    const offset = (targetDay - date.getDay() + 7) % 7;
    return addDays(startTimestamp, offset);
  }

  return {
    DAY_NAMES,
    PERIOD_TIMES,
    CRITERION_CAPS,
    MONOTONIC_KEYS,
    computeScoringWeeks,
    partialUpperBound,
    parseVnDate,
    formatVnDate,
    parseTkbString,
    sessionMask,
    startOfWeek,
    normalizeCourses,
    normalizeText,
    validateCoursePayload,
    resolveLecturer,
    solve,
    solveAsync,
    solveApprox,
    diagnoseInfeasible,
    diagnoseInfeasibleAsync,
    applyDiagnosisRemovals,
    defaultConstraints,
    migratePreferences,
    getSessionConflict,
    isConflict,
    calculateScheduleScore,
    generateRankedCombinations,
    explainConflicts,
    selectCandidatesForAI,
    getScheduleWeeks,
    sessionOccursInWeek
  };
});
