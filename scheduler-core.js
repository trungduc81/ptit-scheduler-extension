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
      "X-WR-CALNAME:PTIT Smart Scheduler"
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

        let occurrence = firstMatchingDay(session.startDate, session.thu);
        let weekIndex = 0;
        while (occurrence <= session.endDate) {
          const summary = `[Tiết ${session.startPeriod}-${session.endPeriod}] ${group.ma_mon} - ${group.ten_mon}`;
          const description = `Nhóm ${group.nhom_to}${group.to ? `, tổ ${group.to}` : ""}; GV: ${group.lecturers || "Chưa rõ"}; Cơ sở: ${group.co_so || "Chưa rõ"}`;
          lines.push(
            "BEGIN:VEVENT",
            `UID:${escapeIcs(`${group.ma_mon}-${group.nhom_to}-${group.to || "0"}-${sessionIndex}-${weekIndex}@ptit-smart-scheduler`)}`,
            `DTSTAMP:${stamp}`,
            `DTSTART;VALUE=DATE:${toIcsDate(occurrence)}`,
            `DTEND;VALUE=DATE:${toIcsDate(addDays(occurrence, 1))}`,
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
