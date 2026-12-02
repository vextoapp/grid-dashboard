// Defaults for public readers. These are typical figures, not anyone's actual bill: the page says
// "typical rates, check your bill" and readers can override the rate in the URL.
// Checked 2 Dec 2026. Sources: AER Default Market Offer 2026–27 final determination (peak/off-peak caps),
// EnergyAustralia ACT standing offer (Evoenergy TOU peak 7–9am, 5–9pm). Windows for the NSW networks are
// typical published windows and still need confirming against each network's 2026–27 tariff schedule.
import type { Appliance, Plan, PlanType, Tou } from './types.ts';

export type Distributor = 'evoenergy' | 'ausgrid' | 'endeavour' | 'essential';

export const DISTRIBUTORS: Record<Distributor, { label: string; flatC: number; networkC: number; tou: Tou }> = {
  evoenergy: { label: 'Evoenergy (ACT)', flatC: 33, networkC: 12, tou: { peakC: 45, shoulderC: 28, offpeakC: 22, peak: [['07:00', '09:00'], ['17:00', '21:00']], shoulder: [] } },
  ausgrid: { label: 'Ausgrid (Sydney, Central Coast, Hunter)', flatC: 34, networkC: 14, tou: { peakC: 60, shoulderC: 30, offpeakC: 24, peak: [['15:00', '21:00']], shoulder: [] } },
  endeavour: { label: 'Endeavour (Western Sydney, Illawarra)', flatC: 38, networkC: 15, tou: { peakC: 55, shoulderC: 12, offpeakC: 28, peak: [['16:00', '21:00']], shoulder: [['11:00', '14:00']] } },
  essential: { label: 'Essential (regional NSW)', flatC: 42, networkC: 18, tou: { peakC: 42, shoulderC: 30, offpeakC: 24, peak: [['17:00', '20:00']], shoulder: [] } },
};

// A typical reader with rooftop solar: 6.6 kW system, 5c feed-in, 0.5 kW base load.
export function readerPlan(type: PlanType, dist: Distributor): Plan {
  const d = DISTRIBUTORS[dist];
  return { type, flatC: d.flatC, fitC: 5, tou: d.tou, networkC: d.networkC, solarKw: 6.6, baseLoadKw: 0.5, home: false };
}

export const APPLIANCES: Appliance[] = [
  { id: 'byd', label: 'EV charging (power point)', kw: 2.3, hours: 3.5, earliest: '00:00', latest: '24:00', kind: 'charge' },
  { id: 'dishwasher', label: 'Dishwasher', kw: 1.8, hours: 2, earliest: '00:00', latest: '24:00', kind: 'delay' },
  { id: 'washer', label: 'Washing machine', kw: 2, hours: 2, earliest: '06:00', latest: '22:00', kind: 'delay' },
  { id: 'cool', label: 'Aircon: pre-cool', kw: 4, hours: 3, earliest: '11:00', latest: '17:00', kind: 'climate' },
  { id: 'heat', label: 'Heating: pre-heat', kw: 4, hours: 3, earliest: '12:00', latest: '18:00', kind: 'climate' },
];
