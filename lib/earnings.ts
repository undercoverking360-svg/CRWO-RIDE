import type { Ride } from "@/lib/supabase";

export interface EarningsBreakdown {
  todayAmount: number;
  todayRides: number;
  monthAmount: number;
  monthRides: number;
  yearAmount: number;
  yearRides: number;
  allAmount: number;
  allRides: number;
  last7Days: { label: string; amount: number; count: number }[];
}

/**
 * Compute Day (resets to 0 at 00:00 local time), Month, Year, and All-time
 * earnings from completed rides, plus a 7-day daily breakdown.
 */
export function computeRiderEarnings(rides: Ride[]): EarningsBreakdown {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const startOfYear = new Date(now.getFullYear(), 0, 1).getTime();

  let todayAmount = 0;
  let todayRides = 0;
  let monthAmount = 0;
  let monthRides = 0;
  let yearAmount = 0;
  let yearRides = 0;
  let allAmount = 0;
  let allRides = 0;

  const dayBuckets: Record<string, { amount: number; count: number }> = {};
  const last7Days: { label: string; key: string; amount: number; count: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const label = d.toLocaleDateString("en-IN", { weekday: "short" });
    dayBuckets[key] = { amount: 0, count: 0 };
    last7Days.push({ label, key, amount: 0, count: 0 });
  }

  for (const r of rides) {
    if (r.status !== "completed") continue;
    const fare = Number(r.fare_amount || 0);
    const ts = new Date(r.completed_at || r.created_at).getTime();
    allAmount += fare;
    allRides += 1;

    if (!Number.isNaN(ts)) {
      if (ts >= startOfYear) {
        yearAmount += fare;
        yearRides += 1;
      }
      if (ts >= startOfMonth) {
        monthAmount += fare;
        monthRides += 1;
      }
      if (ts >= startOfDay) {
        todayAmount += fare;
        todayRides += 1;
      }
      const d = new Date(ts);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (dayBuckets[key]) {
        dayBuckets[key].amount += fare;
        dayBuckets[key].count += 1;
      }
    }
  }

  return {
    todayAmount,
    todayRides,
    monthAmount,
    monthRides,
    yearAmount,
    yearRides,
    allAmount,
    allRides,
    last7Days: last7Days.map((b) => ({
      label: b.label,
      amount: dayBuckets[b.key].amount,
      count: dayBuckets[b.key].count,
    })),
  };
}
