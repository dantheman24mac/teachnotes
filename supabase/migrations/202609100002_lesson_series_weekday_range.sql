-- Weekdays feed rrule expansion on every calendar load, so a value outside
-- 0..6 would break the calendar until fixed by hand. Reject it at the door.

alter table public.lesson_series
  add constraint lesson_series_weekdays_range
  check (weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]);
