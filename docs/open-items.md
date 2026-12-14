# Open items

## Needs the owner

- Supabase account (free plan) for the shared test environment, later Pro ($25/month) at launch.
- Vercel: the connection's sign-in has expired; reconnect before preview links can work.
- Stripe account in test mode (free). M11 card payments are built and checked against Stripe's stand-in; trying a real
  test card needs the owner's test keys (added by the owner in GitHub or the hosting settings, never in chat).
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
- "Bill once a month" is saved on repeating visits. Since M10 a draft invoice for last month's visits is made on
  the 1st (by the hourly database job) for the office to check and send.
- Repeating visits for one-off jobs made from an accepted quote come with quotes (M9).
- Field view (M8): photo checklist items aren't required yet; photos come with M15 and M16.
- Field staff can't see job prices on screen or through the database (done in M10). The services list still shows
  them each service's price, as before (a check in 05_service_catalog expects it). Say if that should be hidden too.
- New columns on jobs or job lines need their own "grant select" line, because field staff can only read the
  columns listed in 20261213001010_m10_hide_job_prices.sql.
- Location isn't saved with "On my way" or "Start job" yet. Say if you want it (it asks the worker's phone for
  permission each time).
- "Let the customer know" when finishing a job is saved; the actual email comes with M13/M14.
- Field employees see the customer's name but not their phone number. Technicians see both.
- My day and job pages are kept on the phone so they open with no signal. They're cleared when someone signs out
  or a different person signs in on the same phone.
- Field roles are kept off invoice and payment screens and tables (checked in M10). Card payment screens
  (M11) are also kept from field roles.
- Quotes (M9): emails are written and queued, and sent through any standard email account (SMTP) set in
  EMAIL_SMTP_URL and EMAIL_FROM. Without those settings they wait in the queue and the office gets a link to share.
  Picking a real email sending service (for example Resend or Postmark, which have free starter levels and charge
  past them) needs the owner's yes after the costs are explained.
- Quotes (M9): queued emails go out when someone answers or sends a quote, and otherwise when /api/worker/email is
  called with the CRON_SECRET password. The hosting setup needs a scheduler to call it every few minutes (for
  example Vercel Cron or the database's own scheduler). Decided at deployment (M19).
- Quotes (M9): "Turn into an invoice" is on approved quotes (M10). Texting quotes comes with SMS in Release 2.
- Quotes (M9): reminders go out at most twice (after 3 and 7 days by default) and only between 9 AM and 6 PM in the
  business's time zone. Each business can change the days or turn them off in Settings.
- Invoices (M10): monthly invoices are made as drafts and are not sent on their own. The office checks and sends
  them. Say if they should go out automatically.
- Invoices (M10): customers can see what they owe from their link but can't pay by card yet. Card payments come
  with Stripe in M11, which needs the owner's yes before any account is set up.
- Invoices (M10): removing a payment (owner or admin only) reopens the invoice but doesn't reopen jobs that were
  closed when it was paid.
- Invoices (M10): invoice emails and reminders use the same email setup and scheduler as quotes (see above).
- Home screen (M5): shows the to-do list, today's jobs, owed and paid-this-month totals, new customers, quotes
  waiting and recent activity. Reviews (M17) and card payments (M11) add their own items when they land; the
  whole screen is checked again at M18.
- Home screen (M5): the activity list is for owners and admins only (it reads the audit log, which needs audit.read).
- Browser tests: the customers test once timed out on the phone run waiting for a new business to be created
  (passed on retry). If it repeats, give that step a longer wait.

## Card payments (M11)

- Each business connects its own Stripe account, set up like a Standard account (its own full Stripe dashboard, pays
  Stripe's card fee itself, handles its own disputes). Money goes straight to the business; Orbit takes no fee
  (FR-FIN-08). Connect is used because the plan requires each business's money to go to its own account.
- Settings needed in each hosted environment: STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET and
  APP_ENV. A server with APP_ENV=production refuses test keys; any other refuses live keys.
- Stripe's webhook must be set up as a Connect webhook pointing at /api/stripe/webhook, sending: account.updated,
  payment_intent.succeeded, payment_intent.processing, payment_intent.payment_failed, payment_intent.canceled,
  refund.created, refund.updated, refund.failed, charge.refund.updated, charge.dispute.created,
  charge.dispute.updated, charge.dispute.closed.
- Apple Pay on the web needs each website address registered with Stripe (payment method domains) when the app is
  hosted. Google Pay and cards work without it.
- Refunds come off the invoice amount first and the tip last, so a partial refund puts money back on what's owed.
  Say if refunds should come off the tip first.
- Disputes are answered in the business's own Stripe dashboard; Orbit shows the state on the payment.
- The card box in the browser (Stripe's own) hasn't been tried with a real test card yet (needs test keys and a test
  business account connected through Stripe's setup pages).
