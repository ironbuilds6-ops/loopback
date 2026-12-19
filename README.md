# Loopback

Photograph a pile of dead electronics and get a decision for each item (repair, resell, or recycle), a way to get it to an authorized recycler without a long trip, and a tamper-evident receipt that proves it arrived.

Built for **Arbiter Hacks V1**, Theme Track: *Rethinking Waste*.

## The problem

India's e-waste is growing faster than it can be processed and traced. Parliament data tabled in March 2026 puts FY26 generation at about 14.15 lakh tonnes, with about 9.79 lakh tonnes recorded as recycled, and analysts warn that what is reported as recycled can differ from what actually is. The Centre for Science and Environment reports an 83% rise in generation over eight years. Figures differ by source and scope (regulated versus all e-waste), so treat them as indicative.

People are stuck at three points:

1. They can't tell whether a device is worth fixing, reselling, or recycling.
2. Authorized recyclers are few and far away. In the MPCB list used here, only one authorized recycler in Nashik district has a listed authorization into 2027, about 30 km from Nashik city. Nobody makes that trip for a charger.
3. They can't prove what they handed over was actually recycled.

**Success metric:** share of scanned items routed to an authorized recycler, and share of those handovers confirmed by the recycler.

## How it works

1. **Identify.** One photo can hold up to 8 kinds of item. A Gemini vision model returns structured JSON per item: type, brand, condition, hazards, quantity, and confidence. Identical items are grouped (four chargers become one entry with a count).
2. **Decide.** A transparent rules engine (`src/lib/decision.js`) scores repair, resell, and recycle and shows every factor behind the call. Safety hazards force a recycle decision. The user can correct anything the AI got wrong, and corrections are stored.
3. **Route, far or near.** `nearest_recyclers` ranks recyclers by distance and accepted category. When the nearest recycler is more than 15 km away, the app suggests a **pooled pickup** instead.
4. **Pool.** A person drops items at a local collection point (a campus, housing society, or shop) and gets a drop code. The collector confirms receipt. When enough has built up, the collector dispatches everything to a recycler under one receipt.
5. **Prove.** Each handover gets a QR receipt hashed together with the previous receipt's hash. `verify_chain` recomputes the whole chain to detect edits. The recycler confirms receipt on its desk.
6. **Measure.** The Impact page shows live aggregates and pooled-pickup progress. The Evaluation page shows how often people kept the AI's answer, and whether higher confidence means fewer mistakes.

## Stack

React + Vite PWA, Supabase (Postgres with row-level security, Auth with guest sessions, Storage, Edge Functions), Google Gemini API for vision, Leaflet + OpenStreetMap.

## Run locally

```bash
npm install
npm run dev
```

The public Supabase URL and publishable key are built in. To use your own project, copy `.env.example` to `.env`.

### Set up your own Supabase project

1. Run the files in `supabase/migrations/` in order (0001 to 0004) in the SQL editor.
2. Deploy `supabase/functions/identify-device` and add the secret `GEMINI_API_KEY` (a free key from Google AI Studio). Optionally add `GEMINI_MODEL`.
3. In Auth settings, enable **Allow anonymous sign-ins** (guests scan with no account) and turn off **Confirm email** for easy demos.
4. Load recyclers with `supabase/seed_recyclers_template.sql`, using the official authorized-recycler list.
5. To give an account a desk, set `owner_id` on a row in `collection_points` or `recyclers` to that user's id.

## Try it without e-waste

The scan page has three built-in sample photos (`public/samples`) so reviewers can try the app without dead devices. They are AI-generated images made for demonstration. Scans made from them are tagged and left out of the accuracy numbers on the Evaluation page.

## Data sources

Recyclers come from the Maharashtra Pollution Control Board's published list of authorized e-waste dismantlers and recyclers. The list gives addresses, not coordinates, so map pins are approximate. It does not say which devices each recycler accepts, so accepted categories are a general assumption and users are told to call ahead. All rows are marked as not independently verified.

## Deploy

Push to GitHub and import into Vercel or Netlify (SPA rewrites are included). Build command `npm run build`, output `dist`.

## Honest limits

- No recycler or collection point has agreed to take part. The demo collection point is a labelled placeholder, and a test account is linked to one recycler for demonstration.
- Value and weight figures are assumption-based placeholders (`src/lib/constants.js`), not measurements.
- The decision engine is a heuristic, not a trained model. Vision accuracy is measured on a small sample and is indicative only.
- Receipt hashing makes edits detectable; it does not replace audits of recyclers. The first leg of a pooled pickup (person to collection point) is a code and a confirmation, not part of the hash chain, and relies on a trusted collection point host.
- On the free Gemini tier, submitted photos may be used by Google to improve its products. A paid tier or an on-device model would avoid this in production.
