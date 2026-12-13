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
