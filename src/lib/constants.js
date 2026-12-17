export const DEVICE_TYPES = {
  mobile_phone: 'Mobile phone',
  laptop: 'Laptop',
  tablet: 'Tablet',
  desktop: 'Desktop computer',
  monitor_tv: 'Monitor or TV',
  small_appliance: 'Small appliance',
  large_appliance: 'Large appliance',
  battery: 'Battery or power bank',
  charger_cables: 'Charger or cables',
  printer: 'Printer',
  lighting: 'Lamp or lighting',
  audio: 'Audio device',
  telecom: 'Landline, router, or modem',
  solar: 'Solar panel or inverter',
  other: 'Other',
}

export const CONDITIONS = {
  looks_intact: 'Looks intact',
  cracked_screen: 'Cracked screen',
  physically_damaged: 'Physically damaged',
  corroded_or_water_damage: 'Corroded or water damaged',
  swollen_or_leaking: 'Swollen or leaking',
  incomplete_missing_parts: 'Missing parts',
  unknown: 'Not sure',
}

export const HAZARDS = {
  lithium_battery: 'Lithium battery',
  swollen_battery: 'Swollen battery',
  crt_lead_glass: 'CRT or lead glass',
  mercury_lamp: 'Mercury lamp',
  refrigerant: 'Refrigerant',
  toner_ink: 'Toner or ink',
  capacitor: 'Large capacitor',
  broken_glass: 'Broken glass',
}

// Plain safety guidance. Deliberately no disassembly steps.
export const HAZARD_ADVICE = {
  lithium_battery: 'Keep it cool and dry, away from anything flammable. Do not open, crush, or puncture it, and keep it out of household bins.',
  swollen_battery: 'Stop charging and using it. Store it in a metal container away from where people sleep, and hand it to an authorized recycler soon.',
  crt_lead_glass: 'The glass contains lead and is heavy. Do not break it, and carry it with two people.',
  mercury_lamp: 'Keep the lamp intact. If it breaks, ventilate the room and avoid touching the pieces with bare hands.',
  refrigerant: 'Do not cut or puncture any pipes. Only an authorized handler should remove the refrigerant.',
  toner_ink: 'Keep cartridges upright and sealed. Avoid breathing in spilled toner.',
  capacitor: 'Large capacitors can hold a charge. Do not open the device.',
  broken_glass: 'Wrap broken glass in thick paper or cloth before moving it.',
}

export const DEFAULT_LOCATION = { lat: 19.9975, lng: 73.7898, label: 'Nashik' }

/*
 * ASSUMPTION PLACEHOLDERS. Replace with cited figures once researched.
 * The UI labels every value derived from these as a rough, assumption-based estimate.
 */
export const RESALE_BASE_INR = {
  mobile_phone: 4000, laptop: 12000, tablet: 5000, desktop: 6000, monitor_tv: 3000,
  small_appliance: 500, large_appliance: 3000, battery: 0, charger_cables: 100,
  printer: 1000, lighting: 0, audio: 800, telecom: 400, solar: 3000, other: 300,
}

export const MATERIAL_INR_PER_KG = {
  mobile_phone: 300, laptop: 150, tablet: 200, desktop: 60, monitor_tv: 40,
  small_appliance: 30, large_appliance: 25, battery: 50, charger_cables: 120,
  printer: 20, lighting: 10, audio: 60, telecom: 40, solar: 80, other: 20,
}
