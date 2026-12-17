-- Template for loading REAL recyclers from the official CPCB authorized list.
-- Replace every placeholder. Keep verified = false until you have checked the authorization yourself.
-- Categories must match: mobile_phone, laptop, tablet, desktop, monitor_tv, small_appliance,
-- large_appliance, battery, charger_cables, printer, lighting, audio, solar, other
insert into public.recyclers
  (name, address, city, state, lat, lng, accepted_categories, authorization_ref, source_url, contact_phone, verified)
values
  ('<Recycler name>', '<Street address>', '<City>', 'Maharashtra', 0.0, 0.0,
   array['mobile_phone','laptop','charger_cables'], '<Authorization number from the official list>', '<URL of the list>', '<phone>', false);
