# Data assumptions

- The pasted PTIT schedules are rendered UI text, not captured API responses.
  Fixtures transcribe schedule lines verbatim; metadata is included only where visible.
  The first pasted block has no unambiguous course/group heading and is excluded.
- Arrow forms include -> and →. Single dates mean exactly one occurrence.
  Separate ranges are separate sessions; never fill their intervening gaps.
- Week zero is the Monday containing the earliest observed start date, not an
  independently verified official semester week number.
- No explicit week-number syntax was supplied. Support documented synthetic
  'tuần 1,3,5-7' (one-based relative to termStart); test it as synthetic.
- No practice sub-group API example exists. If a lecture row (empty to) and
  nonempty-to rows share ma_mon and nhom_to, pair each practice with the lecture.
  A nonempty-to row without a lecture is a self-contained choice. This must be
  checked against real API JSON before claiming practice registration correctness.
- 'TRANS', multiple campuses and V-prefixed group IDs do not prove practice links.
  Mixed campus strings must not be assigned to individual sessions without evidence.
- Unknown/malformed dates are not silently treated as known full-semester sessions.
  The exact solver must report incomplete input, not prove infeasibility from it.
- Existing period times are unverified inherited defaults; calendar output must
  require a matching campus configuration or use all-day events.
- Unscheduled courses (v3.4.0): No real PTIT API capture of unscheduled courses
  (e.g. capstone project, internship, physical education without fixed slot) was
  provided. We assume that a row whose `tkb` is empty/whitespace/HTML-only or
  contains only explicit unscheduled phrases ("Chưa xếp lịch", "Chưa có lịch",
  "Chưa xác định", "Tự học", "Theo kế hoạch", "Liên hệ giảng viên") with zero
  parsed sessions is a valid unscheduled class (`complete: true`, `unscheduled: true`,
  `mask: 0n`). By contrast, a `tkb` that mixes parsed sessions with an unparsed
  line (e.g. `"Thứ 2, tiết 1->2, 11/01/27<hr>Lịch thực hành chưa xác định"`) or has
  malformed dates/periods remains `complete: false` and is reported in
  `courses.report.excluded`. Must be verified against real PTIT API responses.
