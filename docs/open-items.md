# Open items

## Needs the owner

- Supabase account (free plan) for the shared test environment, later Pro ($25/month) at launch.
- Vercel: the connection's sign-in has expired; reconnect before preview links can work.
- Stripe account in test mode (free) before M11 Payments and M12 Subscriptions.
- Decisions from the plan, each needed only by its milestone: pilot industry and city (templates are built for all six industries, so this only guides marketing), tax handling (M10),
  subscription prices (M12), record retention (M18), product name and domain (M19).

## Technical

- Google sign-in: needs a Google OAuth app; add with the Supabase project.
- Error monitoring (Sentry free plan) to add with the first hosted environment.
- Browser tests run only in GitHub checks (this machine can't download the test browser).
- Email templates: Supabase defaults for now; branded templates with M14 Notifications.
- Team invitations are shared as a copy-and-send link for now; emailed invitations come with M14 Notifications
  (needs an email sending service, which costs money past its free tier).
- Business logo upload comes with M15 Photos and files (needs file storage).
- Service areas by distance from a point are supported in the database; the screen offers ZIP codes only for now.
- Services from the industry template start as "quote needed" because the templates carry no prices; the owner sets
  each price (or keeps quoting) on the Services screen.
- Tax rates: Orbit stores the rate the owner enters; it does not look up local rates (a tax service would cost money).
- Owner two-step sign-in (plan recommends before paid launch): M18.
- Address lookup for map pins (FR-PRP-04) needs a paid lookup service (Mapbox or Google); not added without approval.
  Directions links open the phone's map app with the typed address, which costs nothing.
- Entry codes need the APP_ENCRYPTION_KEY setting (32 random bytes) in each hosted environment. Without it, the screens
  say codes are off. Losing the key means saved codes can't be opened, so it must be stored safely.
- Field staff will see customers, places and entry codes for their own jobs on the job day once jobs exist (M6, M8).
- Spreadsheet import keeps the checked rows in the database until Import is pressed, instead of storing the file
  (file storage comes with M15). Up to 5000 rows or 2 MB per file.
- Jobs can be given to any active team member, not only field staff, so an owner working alone can book
  themselves. Field staff are listed first. Say if only field staff should be choosable.
- "Let the customer know" on a moved or cancelled job is saved with the job's history; the actual emails start with
  M9/M14 once an email sending service is approved.
- Repeating visits: "monthly on the 31st" (or 29th, 30th) falls on the last day of shorter months, instead of
  skipping them. Say if skipping is preferred.
- Repeating visits are booked 60 days ahead when saved, and topped up every hour by a scheduled database job
  (pg_cron). The hosting database needs the pg_cron extension turned on (Supabase includes it at no extra cost).
- "Bill once a month" is saved on repeating visits; the monthly invoice itself comes with invoices (M10, M11).
- Repeating visits for one-off jobs made from an accepted quote come with quotes (M9).
- Field view (M8): photo checklist items aren't required yet; photos come with M15 and M16.
- Field staff can't see prices on screen, but the prices on a job's lines are still readable to them through the
  database. Hiding them there too comes with invoices (M10).
- Location isn't saved with "On my way" or "Start job" yet. Say if you want it (it asks the worker's phone for
  permission each time).
- "Let the customer know" when finishing a job is saved; the actual email comes with M13/M14.
- Field employees see the customer's name but not their phone number. Technicians see both.
- My day and job pages are kept on the phone so they open with no signal. They're cleared when someone signs out
  or a different person signs in on the same phone.
- A check that field roles can't reach money screens comes with invoices and payments (M10).
- Quotes (M9): emails are written and queued, and sent through any standard email account (SMTP) set in
  EMAIL_SMTP_URL and EMAIL_FROM. Without those settings they wait in the queue and the office gets a link to share.
  Picking a real email sending service (for example Resend or Postmark, which have free starter levels and charge
  past them) needs the owner's yes after the costs are explained.
- Quotes (M9): queued emails go out when someone answers or sends a quote, and otherwise when /api/worker/email is
  called with the CRON_SECRET password. The hosting setup needs a scheduler to call it every few minutes (for
  example Vercel Cron or the database's own scheduler). Decided at deployment (M19).
- Quotes (M9): "Turn into an invoice" comes with invoices (M10). Texting quotes comes with SMS in Release 2.
- Quotes (M9): reminders go out at most twice (after 3 and 7 days by default) and only between 9 AM and 6 PM in the
  business's time zone. Each business can change the days or turn them off in Settings.
