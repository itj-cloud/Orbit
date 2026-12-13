-- M2 Onboarding and team (plan 3.5, FR-ONB-02, FR-ONB-03, FR-TEAM-01, FR-TEAM-02)
-- Adds industry templates, business hours, service areas, staff invitations,
-- staff availability and time off. Every new table has business_id and row-level security.

create extension if not exists postgis with schema extensions;

-- Industry templates ------------------------------------------------------------
-- A template suggests services (name, minutes, how often), a job checklist and job status labels.
-- When a business is created its template is COPIED into the business, so later edits to a
-- template never change an existing business.

create or replace function app.default_status_labels() returns jsonb
language sql immutable set search_path = '' as $$
  select '{
    "scheduled": "Scheduled",
    "confirmed": "Confirmed",
    "assigned": "Assigned",
    "en_route": "On the way",
    "in_progress": "In progress",
    "completed": "Done",
    "awaiting_payment": "Waiting for payment",
    "closed": "Closed",
    "cancelled": "Cancelled"
  }'::jsonb;
$$;

update public.industries set template = '{
  "services": [
    {"name": "Weekly pool cleaning", "minutes": 45, "repeat": "weekly"},
    {"name": "Chemical check and balance", "minutes": 20, "repeat": "weekly"},
    {"name": "Filter cleaning", "minutes": 60, "repeat": null},
    {"name": "Pool opening", "minutes": 120, "repeat": null},
    {"name": "Pool closing", "minutes": 120, "repeat": null},
    {"name": "Green pool cleanup", "minutes": 180, "repeat": null}
  ],
  "checklist": [
    {"id": "skim", "label": "Skim the surface", "type": "check", "required": true},
    {"id": "brush", "label": "Brush walls and steps", "type": "check", "required": true},
    {"id": "vacuum", "label": "Vacuum the floor", "type": "check", "required": false},
    {"id": "baskets", "label": "Empty skimmer and pump baskets", "type": "check", "required": true},
    {"id": "chlorine", "label": "Chlorine reading", "type": "number", "required": true},
    {"id": "ph", "label": "pH reading", "type": "number", "required": true},
    {"id": "pressure", "label": "Filter pressure", "type": "number", "required": false},
    {"id": "photo", "label": "Photo of the finished pool", "type": "photo", "required": true}
  ]
}'::jsonb where key = 'pool';

update public.industries set template = '{
  "services": [
    {"name": "Weekly mowing", "minutes": 45, "repeat": "weekly"},
    {"name": "Edging and trimming", "minutes": 30, "repeat": "weekly"},
    {"name": "Leaf cleanup", "minutes": 90, "repeat": null},
    {"name": "Hedge trimming", "minutes": 60, "repeat": null},
    {"name": "Fertilizer application", "minutes": 30, "repeat": null},
    {"name": "Mulch installation", "minutes": 120, "repeat": null}
  ],
  "checklist": [
    {"id": "mow", "label": "Mow the lawn", "type": "check", "required": true},
    {"id": "edge", "label": "Edge walkways and driveway", "type": "check", "required": true},
    {"id": "trim", "label": "Trim around beds and obstacles", "type": "check", "required": false},
    {"id": "blow", "label": "Blow clippings off hard surfaces", "type": "check", "required": true},
    {"id": "gates", "label": "Close and latch gates", "type": "check", "required": true},
    {"id": "photo", "label": "Photo of the finished lawn", "type": "photo", "required": true}
  ]
}'::jsonb where key = 'lawn';

update public.industries set template = '{
  "services": [
    {"name": "Standard home cleaning", "minutes": 120, "repeat": "biweekly"},
    {"name": "Deep cleaning", "minutes": 240, "repeat": null},
    {"name": "Move-out cleaning", "minutes": 300, "repeat": null},
    {"name": "Office cleaning", "minutes": 120, "repeat": "weekly"}
  ],
  "checklist": [
    {"id": "kitchen", "label": "Kitchen counters and sink", "type": "check", "required": true},
    {"id": "baths", "label": "Bathrooms", "type": "check", "required": true},
    {"id": "dust", "label": "Dust surfaces", "type": "check", "required": true},
    {"id": "floors", "label": "Vacuum and mop floors", "type": "check", "required": true},
    {"id": "trash", "label": "Empty the trash", "type": "check", "required": true},
    {"id": "photo", "label": "Photo when finished", "type": "photo", "required": false}
  ]
}'::jsonb where key = 'cleaning';

update public.industries set template = '{
  "services": [
    {"name": "General pest treatment", "minutes": 45, "repeat": "quarterly"},
    {"name": "Termite inspection", "minutes": 60, "repeat": null},
    {"name": "Rodent control", "minutes": 60, "repeat": null},
    {"name": "Mosquito treatment", "minutes": 45, "repeat": "monthly"}
  ],
  "checklist": [
    {"id": "inside", "label": "Inspect inside", "type": "check", "required": true},
    {"id": "outside", "label": "Inspect the outside perimeter", "type": "check", "required": true},
    {"id": "entry", "label": "Treat entry points", "type": "check", "required": true},
    {"id": "products", "label": "Products used", "type": "text", "required": true},
    {"id": "found", "label": "Pests found", "type": "text", "required": false},
    {"id": "photo", "label": "Photo of problem areas", "type": "photo", "required": false}
  ]
}'::jsonb where key = 'pest';

update public.industries set template = '{
  "services": [
    {"name": "Air conditioning tune-up", "minutes": 60, "repeat": null},
    {"name": "Furnace tune-up", "minutes": 60, "repeat": null},
    {"name": "Repair visit", "minutes": 90, "repeat": null},
    {"name": "Filter replacement", "minutes": 20, "repeat": "quarterly"},
    {"name": "Duct inspection", "minutes": 60, "repeat": null}
  ],
  "checklist": [
    {"id": "thermostat", "label": "Check the thermostat", "type": "check", "required": true},
    {"id": "filter", "label": "Replace or clean the filter", "type": "check", "required": true},
    {"id": "coils", "label": "Clean the coils", "type": "check", "required": false},
    {"id": "run", "label": "Test the system runs", "type": "check", "required": true},
    {"id": "parts", "label": "Parts used", "type": "text", "required": false},
    {"id": "photo", "label": "Photo of the unit", "type": "photo", "required": true}
  ]
}'::jsonb where key = 'hvac';

update public.industries set template = '{
  "services": [
    {"name": "Service visit", "minutes": 60, "repeat": null},
    {"name": "Estimate visit", "minutes": 30, "repeat": null}
  ],
  "checklist": [
    {"id": "notes", "label": "Work done", "type": "text", "required": true},
    {"id": "photo", "label": "Photo when finished", "type": "photo", "required": false}
  ]
}'::jsonb where key = 'other';

-- The copy of the template a business started from. Services and the checklist are turned into
-- their own rows when the service catalog arrives (M3); they read from this copy, not the template.
alter table public.businesses add column template_snapshot jsonb not null default '{}'::jsonb;

-- Onboarding steps ------------------------------------------------------------
-- onboarding_state looks like {"details": "done", "hours": "skipped", ...}
create or replace function app.onboarding_steps() returns text[]
language sql immutable set search_path = '' as $$
  select array['details','hours','areas','services','payments','team','notifications']::text[];
$$;

create or replace function public.set_onboarding_step(p_business_id uuid, p_step text, p_state text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_state jsonb;
begin
  if not app.has_perm(p_business_id, 'settings.write') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not (p_step = any (app.onboarding_steps())) then
    raise exception 'Unknown step' using errcode = '22023';
  end if;
  if p_state not in ('done', 'skipped', 'todo') then
    raise exception 'Unknown state' using errcode = '22023';
  end if;
  update public.businesses
     set onboarding_state = case when p_state = 'todo' then onboarding_state - p_step
                                 else onboarding_state || jsonb_build_object(p_step, p_state) end
   where id = p_business_id
  returning onboarding_state into v_state;
  return v_state;
end $$;

revoke all on function public.set_onboarding_step(uuid, text, text) from public, anon;
grant execute on function public.set_onboarding_step(uuid, text, text) to authenticated;

-- Business registration now copies the industry template --------------------
create or replace function public.create_business(
  p_name text, p_industry_key text default null, p_timezone text default 'America/Chicago'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_base text;
  v_slug text;
  v_industry uuid;
  v_template jsonb := '{}'::jsonb;
  v_labels jsonb;
  v_business uuid;
  v_owner_role uuid;
  n integer := 0;
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'Business name must be 2 to 100 characters' using errcode = '22023';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  if p_industry_key is not null then
    select id, template into v_industry, v_template from public.industries where key = p_industry_key;
    if v_industry is null then
      raise exception 'Unknown industry' using errcode = '22023';
    end if;
  end if;
  -- Limit runaway creation: at most 10 businesses owned per person.
  if (select count(*) from public.business_memberships m join public.roles r
        on r.business_id = m.business_id and r.id = m.role_id
      where m.user_id = v_uid and r.key = 'owner') >= 10 then
    raise exception 'Business limit reached' using errcode = '54000';
  end if;

  insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;

  v_base := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  if v_base = '' then v_base := 'business'; end if;
  v_base := left(v_base, 40);
  v_slug := v_base;
  while exists (select 1 from public.businesses where slug = v_slug) loop
    n := n + 1;
    v_slug := v_base || '-' || n::text;
  end loop;

  v_template := coalesce(v_template, '{}'::jsonb);
  v_labels := app.default_status_labels() || coalesce(v_template -> 'status_labels', '{}'::jsonb);

  insert into public.businesses (name, slug, industry_id, timezone, template_snapshot, status_labels)
  values (v_name, v_slug, v_industry, p_timezone, v_template || jsonb_build_object('status_labels', v_labels), v_labels)
  returning id into v_business;

  insert into public.roles (business_id, key, name, is_field_role, permissions)
  select v_business, d.key, d.name, d.is_field_role, d.permissions from app.default_roles() d;

  select id into v_owner_role from public.roles where business_id = v_business and key = 'owner';

  insert into public.business_memberships (business_id, user_id, role_id)
  values (v_business, v_uid, v_owner_role);

  perform app.write_audit(v_business, 'business.created', 'business', v_business, null,
                          jsonb_build_object('name', v_name, 'slug', v_slug));
  return v_business;
end $$;

revoke all on function public.create_business(text, text, text) from public, anon;
grant execute on function public.create_business(text, text, text) to authenticated;

-- The signed-in person's businesses, now with their own membership id (added at the end).
create or replace view public.my_businesses with (security_invoker = true) as
  select b.id, b.name, b.slug, b.status, b.timezone, b.onboarding_state,
         r.key as role_key, r.name as role_name, r.permissions, m.is_field_staff,
         m.id as membership_id
  from public.business_memberships m
  join public.businesses b on b.id = m.business_id and b.deleted_at is null
  join public.roles r on r.business_id = m.business_id and r.id = m.role_id
  where m.user_id = (select auth.uid()) and m.status = 'active';
revoke all on public.my_businesses from anon, authenticated;
grant select on public.my_businesses to authenticated;

-- Business hours ----------------------------------------------------------------
-- Times are in the business's own time zone. Weekday 0 is Sunday.
create table public.business_hours (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  opens time not null,
  closes time not null,
  check (closes > opens),
  unique (business_id, weekday, opens)
);

-- Service areas -----------------------------------------------------------------
create or replace function app.valid_zip_list(p text[]) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and cardinality(p) between 1 and 500
     and not exists (select 1 from unnest(p) z where z !~ '^[0-9]{5}$');
$$;

create table public.service_areas (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  kind text not null check (kind in ('zip_list', 'radius')),
  zip_codes text[],
  center extensions.geography(point, 4326),
  radius_m integer,
  created_at timestamptz not null default now(),
  check (
    (kind = 'zip_list' and app.valid_zip_list(zip_codes) and center is null and radius_m is null)
    or (kind = 'radius' and center is not null and radius_m between 100 and 200000 and zip_codes is null)
  )
);
create index service_areas_business_idx on public.service_areas (business_id);

-- Staff invitations -------------------------------------------------------------
-- Only a hash of the invite code is stored. The code itself is shown once, to the person inviting.
create table public.staff_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  role_id uuid not null,
  email extensions.citext,
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  token_hash bytea unique not null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  invited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (email is not null or phone_e164 is not null),
  foreign key (business_id, role_id) references public.roles(business_id, id)
);
create index staff_invitations_business_idx on public.staff_invitations (business_id);

create or replace function app.hash_token(p_token text) returns bytea
language sql immutable set search_path = '' as $$
  select pg_catalog.sha256(pg_catalog.convert_to(coalesce(p_token, ''), 'UTF8'));
$$;

-- Invite someone. Returns the invitation id and the one-time code for the link.
create or replace function public.invite_staff(p_business_id uuid, p_email text, p_role_key text)
returns table (invitation_id uuid, token text)
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_role public.roles%rowtype;
  v_token text;
  v_id uuid;
begin
  if not app.has_perm(p_business_id, 'staff.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  select * into v_role from public.roles where business_id = p_business_id and key = p_role_key;
  if v_role.id is null then
    raise exception 'Unknown role' using errcode = '22023';
  end if;
  if v_role.key = 'owner' then
    raise exception 'Owners cannot be invited' using errcode = '42501';
  end if;
  -- Only an owner can bring in an administrator.
  if v_role.key = 'admin' and not app.has_perm(p_business_id, 'business.billing') then
    raise exception 'Only an owner can invite an administrator' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.business_memberships m join auth.users u on u.id = m.user_id
    where m.business_id = p_business_id and m.status = 'active' and lower(u.email) = v_email
  ) then
    raise exception 'This person is already on your team' using errcode = '23505';
  end if;
  if (select count(*) from public.staff_invitations i
      where i.business_id = p_business_id and i.accepted_at is null and i.revoked_at is null
        and i.expires_at > now()) >= 100 then
    raise exception 'Too many open invitations' using errcode = '54000';
  end if;

  -- Inviting the same address again replaces the earlier invitation.
  update public.staff_invitations i set revoked_at = now()
   where i.business_id = p_business_id and i.email = v_email
     and i.accepted_at is null and i.revoked_at is null;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.staff_invitations (business_id, role_id, email, token_hash, expires_at, invited_by)
  values (p_business_id, v_role.id, v_email, app.hash_token(v_token), now() + interval '7 days', auth.uid())
  returning id into v_id;

  perform app.write_audit(p_business_id, 'staff.invited', 'staff_invitation', v_id, null,
                          jsonb_build_object('email', v_email, 'role', v_role.key));
  return query select v_id, v_token;
end $$;

create or replace function public.revoke_invitation(p_invitation_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
begin
  select business_id into v_business from public.staff_invitations where id = p_invitation_id;
  if v_business is null or not app.has_perm(v_business, 'staff.manage') then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  update public.staff_invitations set revoked_at = now()
   where id = p_invitation_id and accepted_at is null and revoked_at is null;
  perform app.write_audit(v_business, 'staff.invite_revoked', 'staff_invitation', p_invitation_id);
end $$;

-- What someone holding an invite link may see before they accept it.
create or replace function public.invitation_preview(p_token text)
returns table (business_name text, role_name text, email text, state text)
language sql stable security definer set search_path = '' as $$
  select b.name, r.name, i.email::text,
         case when i.accepted_at is not null then 'accepted'
              when i.revoked_at is not null then 'revoked'
              when i.expires_at <= now() then 'expired'
              else 'valid' end
  from public.staff_invitations i
  join public.businesses b on b.id = i.business_id and b.deleted_at is null
  join public.roles r on r.business_id = i.business_id and r.id = i.role_id
  where i.token_hash = app.hash_token(p_token);
$$;

-- Accept an invitation as the signed-in person. Returns the business id.
create or replace function public.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.staff_invitations%rowtype;
  v_role public.roles%rowtype;
  v_user_email text;
  v_membership public.business_memberships%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;
  select * into v_inv from public.staff_invitations where token_hash = app.hash_token(p_token) for update;
  if v_inv.id is null then
    raise exception 'This invitation link is not valid' using errcode = 'P0002';
  end if;
  if v_inv.revoked_at is not null then
    raise exception 'This invitation was cancelled' using errcode = '22023';
  end if;
  if v_inv.accepted_at is not null then
    if v_inv.accepted_by = v_uid then
      return v_inv.business_id;
    end if;
    raise exception 'This invitation was already used' using errcode = '22023';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'This invitation has expired' using errcode = '22023';
  end if;
  select lower(email) into v_user_email from auth.users where id = v_uid;
  if v_inv.email is not null and v_user_email is distinct from lower(v_inv.email::text) then
    raise exception 'This invitation was sent to a different email address' using errcode = '42501';
  end if;

  select * into v_role from public.roles where business_id = v_inv.business_id and id = v_inv.role_id;
  insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;

  select * into v_membership from public.business_memberships
   where business_id = v_inv.business_id and user_id = v_uid;
  if v_membership.id is null then
    insert into public.business_memberships (business_id, user_id, role_id, is_field_staff)
    values (v_inv.business_id, v_uid, v_role.id, v_role.is_field_role);
  else
    -- Someone who was deactivated comes back with the new role; their history stays attached.
    update public.business_memberships
       set status = 'active', deactivated_at = null, role_id = v_role.id, is_field_staff = v_role.is_field_role
     where id = v_membership.id and status = 'deactivated';
  end if;

  update public.staff_invitations set accepted_at = now(), accepted_by = v_uid where id = v_inv.id;
  perform app.write_audit(v_inv.business_id, 'staff.joined', 'staff_invitation', v_inv.id, null,
                          jsonb_build_object('role', v_role.key));
  return v_inv.business_id;
end $$;

-- Deactivate or bring back a team member. Their history is kept either way.
create or replace function public.set_member_active(p_membership_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_m public.business_memberships%rowtype;
  v_role_key text;
begin
  select * into v_m from public.business_memberships where id = p_membership_id;
  if v_m.id is null or not app.has_perm(v_m.business_id, 'staff.manage') then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if v_m.user_id = auth.uid() then
    raise exception 'You cannot change your own access' using errcode = '42501';
  end if;
  select key into v_role_key from public.roles where business_id = v_m.business_id and id = v_m.role_id;
  if v_role_key = 'owner' then
    raise exception 'An owner cannot be deactivated' using errcode = '42501';
  end if;
  if v_role_key = 'admin' and not app.has_perm(v_m.business_id, 'business.billing') then
    raise exception 'Only an owner can change an administrator' using errcode = '42501';
  end if;
  update public.business_memberships
     set status = case when p_active then 'active' else 'deactivated' end,
         deactivated_at = case when p_active then null else now() end
   where id = p_membership_id;
  perform app.write_audit(v_m.business_id,
                          case when p_active then 'staff.reactivated' else 'staff.deactivated' end,
                          'business_membership', p_membership_id);
end $$;

revoke all on function public.invite_staff(uuid, text, text), public.revoke_invitation(uuid),
  public.invitation_preview(text), public.accept_invitation(text), public.set_member_active(uuid, boolean)
  from public, anon;
grant execute on function public.invite_staff(uuid, text, text), public.revoke_invitation(uuid),
  public.accept_invitation(text), public.set_member_active(uuid, boolean) to authenticated;
grant execute on function public.invitation_preview(text) to anon, authenticated;

-- Team list with names and emails, for people in the same business ---------
create or replace function public.team_members(p_business_id uuid)
returns table (membership_id uuid, user_id uuid, full_name text, email text, role_key text, role_name text,
               is_field_staff boolean, status text, created_at timestamptz, deactivated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.id, m.user_id, p.full_name, u.email::text, r.key, r.name, m.is_field_staff, m.status,
         m.created_at, m.deactivated_at
  from public.business_memberships m
  join public.roles r on r.business_id = m.business_id and r.id = m.role_id
  join public.profiles p on p.id = m.user_id
  join auth.users u on u.id = m.user_id
  where m.business_id = p_business_id and app.is_member(p_business_id)
  order by m.status, p.full_name;
$$;
revoke all on function public.team_members(uuid) from public, anon;
grant execute on function public.team_members(uuid) to authenticated;

-- Staff availability and time off ------------------------------------------------
create or replace function app.is_own_membership(p_business_id uuid, p_membership_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_memberships m
    where m.id = p_membership_id and m.business_id = p_business_id
      and m.user_id = (select auth.uid()) and m.status = 'active'
  );
$$;
revoke all on function app.is_own_membership(uuid, uuid) from public;
grant execute on function app.is_own_membership(uuid, uuid) to authenticated, service_role;

create table public.staff_availability (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  membership_id uuid not null,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  check (end_time > start_time),
  unique (membership_id, weekday, start_time),
  foreign key (business_id, membership_id) references public.business_memberships(business_id, id) on delete cascade
);
create index staff_availability_business_idx on public.staff_availability (business_id);

create table public.staff_time_off (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  membership_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text check (reason is null or char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  foreign key (business_id, membership_id) references public.business_memberships(business_id, id) on delete cascade
);
create index staff_time_off_business_idx on public.staff_time_off (business_id, starts_at);

-- Row-level security ------------------------------------------------------------
alter table public.business_hours enable row level security;
alter table public.service_areas enable row level security;
alter table public.staff_invitations enable row level security;
alter table public.staff_availability enable row level security;
alter table public.staff_time_off enable row level security;

create policy business_hours_select on public.business_hours for select to authenticated
  using (app.is_member(business_id));
create policy business_hours_write on public.business_hours for all to authenticated
  using (app.has_perm(business_id, 'settings.write')) with check (app.has_perm(business_id, 'settings.write'));

create policy service_areas_select on public.service_areas for select to authenticated
  using (app.is_member(business_id));
create policy service_areas_write on public.service_areas for all to authenticated
  using (app.has_perm(business_id, 'settings.write')) with check (app.has_perm(business_id, 'settings.write'));

-- Invitations are read by managers only; changes go through the functions above.
create policy staff_invitations_select on public.staff_invitations for select to authenticated
  using (app.has_perm(business_id, 'staff.manage'));

create policy staff_availability_select on public.staff_availability for select to authenticated
  using (app.is_member(business_id));
create policy staff_availability_write on public.staff_availability for all to authenticated
  using (app.has_perm(business_id, 'staff.manage') or app.is_own_membership(business_id, membership_id))
  with check (app.has_perm(business_id, 'staff.manage') or app.is_own_membership(business_id, membership_id));

create policy staff_time_off_select on public.staff_time_off for select to authenticated
  using (app.is_member(business_id));
create policy staff_time_off_write on public.staff_time_off for all to authenticated
  using (app.has_perm(business_id, 'staff.manage') or app.is_own_membership(business_id, membership_id))
  with check (app.has_perm(business_id, 'staff.manage') or app.is_own_membership(business_id, membership_id));

-- Table privileges ----------------------------------------------------------------
revoke all on public.business_hours, public.service_areas, public.staff_invitations,
  public.staff_availability, public.staff_time_off from anon, authenticated;
grant select, insert, update, delete on public.business_hours, public.service_areas,
  public.staff_availability, public.staff_time_off to authenticated;
-- The hash is never sent to the app.
grant select (id, business_id, role_id, email, phone_e164, expires_at, accepted_at, revoked_at, invited_by, created_at)
  on public.staff_invitations to authenticated;
