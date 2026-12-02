export type PlanType = 'flat-solar' | 'flat' | 'tou' | 'wholesale' | 'green';

export type Tou = {
  peakC: number;
  shoulderC: number; // also used for "solar soak" windows
  offpeakC: number;
  peak: [string, string][]; // Canberra local HH:MM ranges
  shoulder: [string, string][];
};

export type Plan = {
  type: PlanType;
  flatC: number; // c/kWh incl. GST
  fitC: number; // solar feed-in, c/kWh
  tou?: Tou;
  networkC: number; // wholesale plans: network + fees on top of spot, c/kWh
  solarKw: number; // system size for the solar estimate
  baseLoadKw: number; // house load that solar covers first
  home: boolean; // true: Mohammad's plan, use live SolaX output when fresh
};

export type Appliance = {
  id: string;
  label: string;
  kw: number;
  hours: number;
  earliest: string; // Canberra local HH:MM
  latest: string; // finish by, HH:MM ("24:00" = end of day); latest < earliest wraps past midnight
  kind: 'delay' | 'charge' | 'climate';
};

export type Slot = {
  start: number;
  end: number;
  price: number | null; // wholesale $/MWh
  renewShare: number; // 0..1
  gKwh: number; // grid emissions intensity, gCO2/kWh
  solarKw: number; // estimated (or live) home solar output
  typical: boolean; // true: from the last 4 weeks' pattern, not a forecast
};

export type Live = { ts: number; price: number | null; renewShare: number; gKwh: number; mix: Record<string, number> };
export type Window = { start: number; end: number; costC: number | null; gKwh: number; typical: boolean };
export type Verdict = 'good' | 'okay' | 'poor' | 'unknown';

export type Me = {
  plan: Plan;
  byd: { kwhToAdd: number; chargerKw: number; away: number[] }; // away: weekdays 0=Sun..6
  appliances?: Record<string, Partial<Appliance>>;
};
