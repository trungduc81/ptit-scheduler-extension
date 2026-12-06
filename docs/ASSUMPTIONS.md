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
