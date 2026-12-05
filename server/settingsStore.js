/**
 * Settings values, rules and storage (no HTTP here, so auth.js can use it without an import cycle).
 * KV key: app_settings -> { values, updatedAt, updatedBy, history[] }
 */

export const DEFAULTS = {
  distance: { roadFactor: 1.35, ratePerKm: 5, dailyTarget: 3 },
  contacts: { engineersSeeAi: true, engineersSeeHm: true, engineersCanReport: true, engineersCanEdit: true, engineersOtherDistricts: false },
  features: { routePlanner: true, distanceFinder: true, aiContacts: true, hmContacts: true, engineerImport: false },   // engineerImport: Import calls for engineers (the Reporting Head always has it)
  accounts: { allowSignup: false, sessionMinutes: 30, tokenHours: 8, minPasswordLength: 8, maxFailedLogins: 10 },
  oem: { rules: {}, upsBasic: false, upsSteps: "", steps: {} },   // who handles each equipment maker's tickets (none set = our team)
  allocation: { auto: true },   // new tickets of districts shared by several engineers go to the nearest base
  company: { companyName: "KS Smart Solutions", projectName: "Tamil Nadu School Project" },   // heading of the daily report (engineers used to type their own)
};

const bool = (v) => typeof v === "boolean" && (v ? "T" : "F");
const int = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max && v;
const text = (max) => (v) => typeof v === "string" && v.trim().length > 0 && v.trim().length <= max && v.trim();

const RULES = {
  distance: {
    roadFactor: (v) => typeof v === "number" && v >= 1 && v <= 2.5 && Math.round(v * 100) / 100,
    ratePerKm: (v) => typeof v === "number" && v >= 0 && v <= 100 && Math.round(v * 100) / 100,
    dailyTarget: int(1, 50),
  },
  contacts: { engineersSeeAi: bool, engineersSeeHm: bool, engineersCanReport: bool, engineersCanEdit: bool, engineersOtherDistricts: bool },
  features: { routePlanner: bool, distanceFinder: bool, aiContacts: bool, hmContacts: bool, engineerImport: bool },
  accounts: {
    allowSignup: bool,
    sessionMinutes: int(5, 480),       // sign out after this many idle minutes
    tokenHours: int(1, 72),            // longest a login stays valid, however active
    minPasswordLength: int(8, 20),
    maxFailedLogins: int(3, 30),       // wrong passwords allowed per account per 15 minutes
  },
  oem: {
    // { "ACER": "vendor" | "basic" | "team" }
    rules: (v) => !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length <= 60 && Object.entries(v).every(([k, x]) => k.length <= 40 && !/[<>]/.test(k) && ["team", "vendor", "basic"].includes(x)) && v,
    upsBasic: bool,
    upsSteps: (v) => typeof v === "string" && v.length <= 1500 && v,
    // the company's basic tests per equipment type, one step on each line
    steps: (v) => !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length <= 20 && Object.entries(v).every(([k, x]) => /^[a-z]{2,20}$/.test(k) && typeof x === "string" && x.length <= 1500) && v,
  },
  allocation: { auto: bool },
  company: { companyName: text(80), projectName: text(80) },
};

const clone = (o) => JSON.parse(JSON.stringify(o));

/** Current settings = defaults overlaid with what the Reporting Head saved. */
export async function getSettings(env) {
  const out = clone(DEFAULTS);
  try {
    const doc = await env.CALLS_KV.get("app_settings", { type: "json" });
    if (doc && doc.values) for (const g of Object.keys(out)) Object.assign(out[g], doc.values[g] || {});
    return { values: out, updatedAt: (doc && doc.updatedAt) || null, updatedBy: (doc && doc.updatedBy) || null, history: (doc && doc.history) || [] };
  } catch (e) {
    return { values: out, updatedAt: null, updatedBy: null, history: [] };
  }
}

/** Validates a partial change; returns { clean, errors }. */
export function validateChange(change) {
  const clean = {}, errors = [];
  for (const [group, fields] of Object.entries(change || {})) {
    if (!RULES[group] || typeof fields !== "object" || !fields) { errors.push("Unknown group: " + group); continue; }
    for (const [key, val] of Object.entries(fields)) {
      const rule = RULES[group][key];
      if (!rule) { errors.push("Unknown setting: " + group + "." + key); continue; }
      if (rule(val) === false) { errors.push("Invalid value for " + group + "." + key); continue; }
      (clean[group] = clean[group] || {})[key] = typeof val === "string" ? val.replace(/[<>]/g, "").trim() : val;
    }
  }
  return { clean, errors };
}
