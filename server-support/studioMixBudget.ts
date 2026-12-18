type Reservation = 'allowed' | 'exhausted' | 'unavailable';
export interface MixBudgetDb {
  prepare(sql: string): { bind(...values: (string | number)[]): {
    run(): Promise<{ success: boolean; meta: { changes: number } }>;
  } };
}

const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit' });
const reserveCents = 10;
const holdbackCents = 100;
export const reserveMixSql = `
INSERT INTO studio_mix_month (month, reserved_cents) VALUES (?1, ?2)
ON CONFLICT(month) DO UPDATE SET reserved_cents = reserved_cents + excluded.reserved_cents
WHERE reserved_cents + excluded.reserved_cents <= ?3
`;

export async function reserveMix(
  db: MixBudgetDb | undefined, configured: string | undefined, now = new Date(),
): Promise<Reservation> {
  if (!db || !configured || !/^\d{1,3}$/.test(configured)) return 'unavailable';
  const limitCents = Number(configured);
  if (limitCents > 500) return 'unavailable';
  const workingCap = limitCents - holdbackCents;
  if (workingCap < reserveCents) return 'exhausted';
  const parts = formatter.formatToParts(now);
  const month = parts.find(p => p.type === 'year')?.value + '-' + parts.find(p => p.type === 'month')?.value;
  try {
    const result = await db.prepare(reserveMixSql).bind(month, reserveCents, workingCap).run();
    if (!result.success) return 'unavailable';
    return result.meta.changes === 1 ? 'allowed' : result.meta.changes === 0 ? 'exhausted' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}
