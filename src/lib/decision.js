import { DEVICE_TYPES, CONDITIONS, RESALE_BASE_INR, MATERIAL_INR_PER_KG } from './constants'

/*
 * Transparent triage: every factor that moves a score is returned, so the UI can explain itself.
 * Scores are heuristics, not measurements. Tune them as research comes in.
 */

// Prior odds by device type: [repair, resell, recycle]
const PRIOR = {
  mobile_phone: [0.55, 0.55, 0.3], laptop: [0.6, 0.55, 0.3], tablet: [0.5, 0.5, 0.3],
  desktop: [0.65, 0.45, 0.3], monitor_tv: [0.4, 0.3, 0.4], small_appliance: [0.4, 0.25, 0.4],
  large_appliance: [0.45, 0.3, 0.4], battery: [0, 0, 1], charger_cables: [0.1, 0.15, 0.6],
  printer: [0.3, 0.2, 0.5], lighting: [0.1, 0.05, 0.7], audio: [0.45, 0.35, 0.35],
  telecom: [0.35, 0.25, 0.5], solar: [0.3, 0.3, 0.5], other: [0.25, 0.15, 0.5],
}

const CONDITION_EFFECT = {
  looks_intact: { repair: 0.2, resell: 0.2, recycle: -0.1, text: 'It looks intact, so the fault may be fixable.', value: 0.6 },
  cracked_screen: { repair: 0.25, resell: -0.1, recycle: 0, text: 'A cracked screen is a common, fixable fault.', value: 0.4 },
  physically_damaged: { repair: -0.15, resell: -0.3, recycle: 0.3, text: 'Physical damage lowers repair and resale odds.', value: 0.15 },
  corroded_or_water_damage: { repair: -0.3, resell: -0.4, recycle: 0.35, text: 'Corrosion or water damage is hard to repair reliably.', value: 0.05 },
  swollen_or_leaking: { repair: -0.5, resell: -0.6, recycle: 0.6, text: 'Swelling or leaking is a safety risk.', value: 0 },
  incomplete_missing_parts: { repair: -0.1, resell: -0.3, recycle: 0.2, text: 'Missing parts reduce repair and resale value.', value: 0.1 },
  unknown: { repair: 0, resell: 0, recycle: 0, text: 'Condition is unclear, so there is no adjustment.', value: 0.3 },
}

function ageEffect(age) {
  if (age == null || Number.isNaN(age)) return { repair: 0, resell: 0, recycle: 0, text: 'Age unknown, so there is no age adjustment.', value: 0.5 }
  if (age <= 3) return { repair: 0.1, resell: 0.15, recycle: -0.1, text: 'Under 3 years old: parts and buyers are easy to find.', value: 1 }
  if (age <= 6) return { repair: 0, resell: 0, recycle: 0, text: 'Mid-life device: no age adjustment.', value: 0.6 }
  if (age <= 10) return { repair: -0.1, resell: -0.15, recycle: 0.1, text: 'Over 6 years old: parts and buyers get scarcer.', value: 0.3 }
  return { repair: -0.25, resell: -0.3, recycle: 0.25, text: 'Over 10 years old: repair and resale are unlikely to pay off.', value: 0.1 }
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))
const round10 = (n) => Math.round(n / 10) * 10

export function evaluate({ deviceType = 'other', condition = 'unknown', ageYears = null, hazards = [], weightKg = 0.3, quantity = 1 }) {
  const prior = PRIOR[deviceType] || PRIOR.other
  const c = CONDITION_EFFECT[condition] || CONDITION_EFFECT.unknown
  const a = ageEffect(ageYears)

  const raw = {
    repair: clamp(prior[0] + c.repair + a.repair, 0.02, 1.5),
    resell: clamp(prior[1] + c.resell + a.resell, 0.02, 1.5),
    recycle: clamp(prior[2] + c.recycle + a.recycle, 0.02, 1.5),
  }

  const factors = [
    { label: DEVICE_TYPES[deviceType] || 'Device', text: 'Typical odds for this kind of device are the starting point.' },
    { label: CONDITIONS[condition] || 'Condition', text: c.text },
    { label: ageYears == null ? 'Age' : `About ${ageYears} years old`, text: a.text },
  ]

  const safetyHazard = hazards.includes('swollen_battery') || hazards.includes('crt_lead_glass') || condition === 'swollen_or_leaking'
  let decision = Object.keys(raw).reduce((best, k) => (raw[k] > raw[best] ? k : best), 'recycle')
  if (safetyHazard) {
    decision = 'recycle'
    factors.push({ label: 'Safety override', text: 'This hazard makes repair or resale unsafe. Route it to an authorized recycler.' })
  } else if (hazards.length) {
    factors.push({ label: 'Hazard flagged', text: 'Handle it carefully. It does not change the decision, but it affects how to store and move it.' })
  }

  const total = raw.repair + raw.resell + raw.recycle
  const scores = {
    repair: Math.round((raw.repair / total) * 100),
    resell: Math.round((raw.resell / total) * 100),
    recycle: Math.round((raw.recycle / total) * 100),
  }

  const resaleValue = (RESALE_BASE_INR[deviceType] ?? 0) * c.value * a.value * quantity
  const materialValue = (weightKg || 0) * (MATERIAL_INR_PER_KG[deviceType] ?? 0)
  const estValueInr = round10(decision === 'recycle' ? materialValue : resaleValue)

  return {
    decision,
    scores,
    factors,
    safetyOverride: safetyHazard,
    estValueInr,
    valueKind: decision === 'recycle' ? 'material' : 'resale',
  }
}

export const DECISION_LABEL = { repair: 'Repair', resell: 'Resell', recycle: 'Recycle' }

export const DECISION_NEXT = {
  repair: 'Get a quote from a local repair shop before you decide. If the repair costs more than about half of what a working one sells for, resell it for parts or recycle it.',
  resell: 'List it as used or for parts. Back up your data and factory-reset it, or remove the storage, before it leaves your hands.',
  recycle: 'Pick an authorized recycler below. Back up and wipe any data first.',
}
