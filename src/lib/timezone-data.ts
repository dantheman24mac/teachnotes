import "server-only";

import { collectAllPages, getBusinessSettings, getLessons } from "./data";
import { calculateBillableTotal, isBillable } from "./domain";
import { getWorkspaceDateKey, getWorkspaceDayBounds, getWorkspaceMonthBounds } from "./timezone";

export async function getTimezoneAwareTodayDashboard() {
  const now = new Date();
  const settings = await getBusinessSettings();
  const day = getWorkspaceDayBounds(now, settings.timezone);
  const month = getWorkspaceMonthBounds(getWorkspaceDateKey(now, settings.timezone).slice(0, 7), settings.timezone);
  const period = {
    from: month.start.toISOString(),
    to: new Date(month.end.getTime() - 1).toISOString(),
  };
  const monthLessons = await collectAllPages((offset, limit) =>
    getLessons({ ...period, offset, limit }),
  );

  return {
    agenda: { start: day.start.getTime(), end: day.end.getTime(), fetchedAt: now.getTime() },
    todayLessons: monthLessons.filter((lesson) => {
      const startsAt = new Date(lesson.startsAt);
      return startsAt >= day.start && startsAt < day.end;
    }),
    monthEarnings: calculateBillableTotal(monthLessons),
    completedCount: monthLessons.filter((lesson) => lesson.status === "attended").length,
    billableCount: monthLessons.filter((lesson) => isBillable(lesson.status, lesson.billingOverride)).length,
    timezone: settings.timezone,
  };
}
