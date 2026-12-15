export const studioPlans = {
  starter: { name: 'Starter', monthlyEuro: 30, sampleBytes: 1_000_000_000, libraryItems: 0, presets: false, ai: false, zip: false, untagCredits: 10 },
  pro: { name: 'Pro', monthlyEuro: 100, sampleBytes: 4_000_000_000, libraryItems: 100, presets: true, ai: false, zip: false, untagCredits: 10 },
  studio: { name: 'Studio', monthlyEuro: 200, sampleBytes: 8_000_000_000, libraryItems: 1000, presets: true, ai: true, zip: true, untagCredits: 10 },
} as const;
export type StudioPlan = keyof typeof studioPlans;
export type Decision = 'pending' | 'approved' | 'rejected';
export type Membership = {
  decision: Decision;
  plan: StudioPlan | null;
  subscription: 'none' | 'active' | 'suspended';
  expiresAt: number | null;
};
export const initialMembership: Membership = {decision:'pending',plan:null,subscription:'none',expiresAt:null};
export const isStudioPlan = (value: unknown): value is StudioPlan => typeof value === 'string' && Object.hasOwn(studioPlans,value);

export function subscriptionStatus(m: Membership, now = Date.now()) {
  if (m.decision !== 'approved') return 'none';
  if (m.subscription === 'active' && (m.expiresAt === null || m.expiresAt <= now)) return 'expired';
  return m.subscription;
}

const studioDate = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'});
const utcDate = (ms:number) => new Date(ms).toISOString().slice(0,10);

// Access ends at midnight in Amsterdam immediately following the inclusive date.
export function studioExpiry(day: string): number {
  if (!/^20\d\d-\d\d-\d\d$/.test(day)) throw Error('Vul een geldige einddatum in.');
  const start = Date.parse(day+'T00:00:00Z');
  if (!Number.isFinite(start) || utcDate(start)!==day) throw Error('Vul een geldige einddatum in.');
  const boundary = start + 86_400_000;
  for (const offset of [1,2]) {
    const candidate = boundary - offset*3_600_000;
    if (studioDate.format(candidate)!==day && studioDate.format(candidate-1)===day) return candidate;
  }
  throw Error('De einddatum kan niet worden berekend.');
}
export const inclusiveDate = (value: number | null) => value === null ? '' : studioDate.format(value-1);
export const statusLabel = {none:'Geen abonnement',active:'Actief',suspended:'Gepauzeerd',expired:'Verlopen'} as const;
export const decisionLabel = {pending:'In afwachting',approved:'Goedgekeurd',rejected:'Afgewezen'} as const;

export function validateMembership(m: Membership, now = Date.now()) {
  if (!Object.hasOwn(decisionLabel,m.decision) || !['none','active','suspended'].includes(m.subscription)) throw Error('Ongeldige status.');
  if (m.subscription !== 'none' && (m.decision!=='approved' || !isStudioPlan(m.plan) || m.expiresAt===null || !Number.isFinite(m.expiresAt))) throw Error('Kies een pakket en einddatum voor een goedgekeurde gebruiker.');
  if (m.subscription === 'none' && (m.plan!==null || m.expiresAt!==null)) throw Error('Gebruik geen pakket of einddatum zonder abonnement.');
  if (m.subscription==='active' && subscriptionStatus(m,now)!=='active') throw Error('Kies een einddatum die nog niet verstreken is.');
}
