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

  // Khung giờ chuẩn PTIT Hà Nội (6 kíp chính: 07:00, 09:00, 12:00, 14:00, 16:00, 18:00)
  const PERIOD_TIMES = {
    1: { start: [7, 0], end: [7, 50] },
    2: { start: [8, 0], end: [8, 50] },
    3: { start: [9, 0], end: [9, 50] },
    4: { start: [10, 0], end: [10, 50] },
    5: { start: [12, 0], end: [12, 50] },
    6: { start: [13, 0], end: [13, 50] },
    7: { start: [14, 0], end: [14, 50] },
    8: { start: [15, 0], end: [15, 50] },
    9: { start: [16, 0], end: [16, 50] },
    10: { start: [17, 0], end: [17, 50] },
    11: { start: [18, 0], end: [18, 50] },
    12: { start: [19, 0], end: [19, 50] },
    13: { start: [20, 0], end: [20, 50] },
    14: { start: [21, 0], end: [21, 50] }
  };

  function parseVnDate(value) {
    const match = String(value || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})/);
    if (!match) return null;
    const year = Number(match[3].length === 2 ? `20${match[3]}` : match[3]);
    const date = new Date(year, Number(match[2]) - 1, Number(match[1]), 12, 0, 0, 0);
    return Number.isNaN(date.getTime()) ? null : date.getTime();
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

  function parseTkbString(tkbStr) {
    if (!tkbStr) return { sessions: [], lecturers: "Chưa rõ" };

    const parts = String(tkbStr)
      .split(/<hr\s*\/?>/i)
      .map(stripHtml)
      .filter(Boolean);
    const sessions = [];
    const lecturerSet = new Set();

    for (const part of parts) {
      const dayMatch = part.match(/Thứ\s*(\d+)|Chủ\s*nhật|\bCN\b/i);
      const periodMatch = part.match(/(?:tiết|từ\s+tiết)\s*(\d+)\s*(?:->|–|—|-|đến)\s*(\d+)/i);
      const dates = part.match(/(\d{1,2}\/\d{1,2}\/(?:\d{2}|\d{4}))\s*đến\s*(\d{1,2}\/\d{1,2}\/(?:\d{2}|\d{4}))/i);
      const lecturerMatch = part.match(/(?:GV|Giảng\s*viên)\s+([^,<]+)/i);

      if (lecturerMatch?.[1]?.trim()) lecturerSet.add(lecturerMatch[1].trim());
      if (!dayMatch || !periodMatch) continue;

      const day = dayMatch[1] ? Number(dayMatch[1]) : 8;
      const startPeriod = Number(periodMatch[1]);
      const endPeriod = Number(periodMatch[2]);
      if (day < 2 || day > 8 || startPeriod < 1 || endPeriod < startPeriod) continue;

      sessions.push({
        thu: day,
        startPeriod,
        endPeriod,
        startDate: dates ? parseVnDate(dates[1]) : null,
        endDate: dates ? parseVnDate(dates[2]) : null
      });
    }

    return {
      sessions,
      lecturers: lecturerSet.size ? Array.from(lecturerSet).join(", ") : "Chưa rõ"
    };
  }

  function getSessionConflict(sessionsA, sessionsB) {
    for (const a of sessionsA || []) {
      for (const b of sessionsB || []) {
        if (a.thu !== b.thu) continue;
        if (a.startPeriod > b.endPeriod || b.startPeriod > a.endPeriod) continue;

        const bothHaveDates = Number.isFinite(a.startDate) && Number.isFinite(a.endDate) &&
          Number.isFinite(b.startDate) && Number.isFinite(b.endDate);
        if (bothHaveDates && (a.startDate > b.endDate || b.startDate > a.endDate)) continue;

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

  function calculateScheduleScore(plan, prefs = {}) {
    let score = 100;
    const days = new Map();

    for (const group of plan || []) {
      for (const session of group.parsedSessions || []) {
        if (!days.has(session.thu)) days.set(session.thu, []);
        days.get(session.thu).push({ session, campus: String(group.co_so || "").trim() });

        if (prefs.avoidEarly && session.startPeriod <= 2) score -= 5;
        if (prefs.avoidWeekend && session.thu === 7) score -= 9;
        if (prefs.avoidWeekend && session.thu === 8) score -= 12;
      }
    }

    score -= days.size * 2;

    for (const entries of days.values()) {
      const campuses = new Set(entries.map((entry) => entry.campus).filter(Boolean));
      if (prefs.sameCampus && campuses.size > 1) score -= (campuses.size - 1) * 15;

      if (prefs.compactSchedule) {
        const ordered = entries
          .map((entry) => entry.session)
          .sort((a, b) => a.startPeriod - b.startPeriod);
        for (let index = 1; index < ordered.length; index++) {
          const gap = ordered[index].startPeriod - ordered[index - 1].endPeriod - 1;
          if (gap > 0) score -= gap * 1.5;
        }
      }
    }

    return Math.max(0, Math.round(score * 10) / 10);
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
          next.push({ plan, localScore: calculateScheduleScore(plan, prefs) });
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

  function escapeIcs(value) {
    return String(value ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/\r?\n/g, "\\n")
      .replace(/,/g, "\\,")
      .replace(/;/g, "\\;");
  }

  function toIcsDate(timestamp) {
    const date = new Date(timestamp);
    return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  }

  function toIcsDateTime(timestamp, hour, minute) {
    return `${toIcsDate(timestamp)}T${String(hour).padStart(2, "0")}${String(minute).padStart(2, "0")}00`;
  }

  function getPeriodTimeRange(startPeriod, endPeriod) {
    const startSlot = PERIOD_TIMES[startPeriod];
    const endSlot = PERIOD_TIMES[endPeriod];
    if (!startSlot || !endSlot) return null;
    return { start: startSlot.start, end: endSlot.end };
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
    return occurrenceDate >= session.startDate && occurrenceDate <= session.endDate;
  }

  function firstMatchingDay(startTimestamp, thu) {
    const date = new Date(startTimestamp);
    const targetDay = thu === 8 ? 0 : thu - 1;
    const offset = (targetDay - date.getDay() + 7) % 7;
    return addDays(startTimestamp, offset);
  }

  function buildIcs(plan) {
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//PTIT Smart Scheduler//VI",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:PTIT Smart Scheduler",
      "X-WR-TIMEZONE:Asia/Ho_Chi_Minh",
      "BEGIN:VTIMEZONE",
      "TZID:Asia/Ho_Chi_Minh",
      "BEGIN:STANDARD",
      "TZOFFSETFROM:+0700",
      "TZOFFSETTO:+0700",
      "TZNAME:+07",
      "DTSTART:19700101T000000",
      "END:STANDARD",
      "END:VTIMEZONE"
    ];
    let eventCount = 0;
    let skippedSessions = 0;
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

    for (const group of plan || []) {
      for (let sessionIndex = 0; sessionIndex < (group.parsedSessions || []).length; sessionIndex++) {
        const session = group.parsedSessions[sessionIndex];
        if (!Number.isFinite(session.startDate) || !Number.isFinite(session.endDate)) {
          skippedSessions++;
          continue;
        }

        const timeRange = getPeriodTimeRange(session.startPeriod, session.endPeriod);
        let occurrence = firstMatchingDay(session.startDate, session.thu);
        let weekIndex = 0;
        while (occurrence <= session.endDate) {
          const summary = `[Tiết ${session.startPeriod}-${session.endPeriod}] ${group.ma_mon} - ${group.ten_mon}`;
          const description = `Nhóm ${group.nhom_to}${group.to ? `, tổ ${group.to}` : ""}; GV: ${group.lecturers || "Chưa rõ"}; Cơ sở: ${group.co_so || "Chưa rõ"}`;
          const dtStart = timeRange
            ? `DTSTART;TZID=Asia/Ho_Chi_Minh:${toIcsDateTime(occurrence, timeRange.start[0], timeRange.start[1])}`
            : `DTSTART;VALUE=DATE:${toIcsDate(occurrence)}`;
          const dtEnd = timeRange
            ? `DTEND;TZID=Asia/Ho_Chi_Minh:${toIcsDateTime(occurrence, timeRange.end[0], timeRange.end[1])}`
            : `DTEND;VALUE=DATE:${toIcsDate(addDays(occurrence, 1))}`;
          lines.push(
            "BEGIN:VEVENT",
            `UID:${escapeIcs(`${group.ma_mon}-${group.nhom_to}-${group.to || "0"}-${sessionIndex}-${weekIndex}@ptit-smart-scheduler`)}`,
            `DTSTAMP:${stamp}`,
            dtStart,
            dtEnd,
            `SUMMARY:${escapeIcs(summary)}`,
            `DESCRIPTION:${escapeIcs(description)}`,
            `LOCATION:${escapeIcs(group.phong || group.co_so || "")}`,
            "END:VEVENT"
          );
          eventCount++;
          weekIndex++;
          occurrence = addDays(occurrence, 7);
        }
      }
    }

    lines.push("END:VCALENDAR");
    return { content: lines.join("\r\n"), eventCount, skippedSessions };
  }

  return {
    DAY_NAMES,
    PERIOD_TIMES,
    getPeriodTimeRange,
    parseVnDate,
    formatVnDate,
    parseTkbString,
    getSessionConflict,
    isConflict,
    calculateScheduleScore,
    generateRankedCombinations,
    explainConflicts,
    selectCandidatesForAI,
    getScheduleWeeks,
    sessionOccursInWeek,
    buildIcs
  };
});
