-- Weekdays feed rrule expansion on every calendar load, so a value outside
-- 0..6 would break the calendar until fixed by hand. Reject it at the door.

alter table public.lesson_series
  add constraint lesson_series_weekdays_range
  check (
    cardinality(weekdays) > 0
    and not exists (
      select 1 from unnest(weekdays) as weekday
      where weekday < 0 or weekday > 6
    )
  );
