-- 0001: Core schema: profiles, permissions, roles, bookings, booking history, settings, audit log, RLS

create or replace function public.super_admin_email()
returns text language sql stable as $$
  select lower(coalesce(nullif(current_setting('app.super_admin_email', true), ''), ''))
$$;
-- Set before the first admin signs in:
--   alter database postgres set app.super_admin_email = 'owner@example.com';

create table if not exists public.permissions (
  code        text primary key,
  category    text not null,
  label_ko    text not null,
  label_en    text not null,
  sort_order  int  not null default 0
);

create table if not exists public.role_permissions (
  role  text not null check (role in ('ADMIN','MANAGER','STAFF')),
  code  text not null references public.permissions(code) on delete cascade,
  primary key (role, code)
);

create table if not exists public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  email          text not null,
  username       text not null,
  display_name   text not null,
  role           text not null default 'STAFF' check (role in ('ADMIN','MANAGER','STAFF')),
  letter_code    text,
  locale         text not null default 'ko',
  is_active      boolean not null default false,
  must_change_pw boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists ux_profiles_username_ci on public.profiles (lower(username));
create unique index if not exists ux_profiles_email_ci    on public.profiles (lower(email));

create table if not exists public.user_permissions (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  code        text not null references public.permissions(code) on delete cascade,
  allow       boolean not null,
  granted_by  uuid references public.profiles(id) on delete set null,
  granted_at  timestamptz not null default now(),
  primary key (user_id, code)
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_app   jsonb   := coalesce(new.raw_app_meta_data->'app', '{}'::jsonb);
  v_usr   jsonb   := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_super boolean := lower(new.email) = public.super_admin_email();
  v_name  text    := coalesce(nullif(v_app->>'username', ''), split_part(new.email, '@', 1));
begin
  if not v_super and jsonb_typeof(new.raw_app_meta_data->'app') is distinct from 'object' then
    return new;
  end if;
  if tg_op = 'UPDATE' and not v_super
     and (old.raw_app_meta_data->'app') is not distinct from (new.raw_app_meta_data->'app') then
    return new;
  end if;
  if exists (select 1 from public.profiles where lower(username) = lower(v_name)) then
    v_name := v_name || '_' || substr(new.id::text, 1, 4);
  end if;

  insert into public.profiles (id, email, username, display_name, role, letter_code, locale, is_active)
  values (
    new.id, new.email, v_name,
    coalesce(nullif(v_app->>'display_name', ''), nullif(v_usr->>'full_name', ''), nullif(v_usr->>'name', ''), v_name),
    case when v_super then 'ADMIN'
         when v_app->>'role' in ('ADMIN','MANAGER','STAFF') then v_app->>'role'
         else 'STAFF' end,
    nullif(v_app->>'letter_code', ''),
    coalesce(nullif(v_app->>'locale', ''), 'ko'),
    v_super or coalesce((v_app->>'invited')::boolean, false)
  )
  on conflict (id) do nothing;
  return new;
exception when others then
  raise warning 'public.handle_new_user skipped for %: %', new.id, sqlerrm;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of raw_app_meta_data on auth.users
  for each row execute function public.handle_new_user();

insert into public.profiles (id, email, username, display_name, role, is_active)
select u.id, u.email, 'admin',
       coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), 'Administrator'), 'ADMIN', true
  from auth.users u
 where lower(u.email) = public.super_admin_email()
on conflict (id) do nothing;

create or replace function public.find_auth_user(p_email text)
returns uuid language sql stable security definer set search_path = '' as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) limit 1;
$$;

create or replace function public.profiles_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if lower(old.email) = public.super_admin_email() then
      raise exception 'super admin cannot be deleted';
    end if;
    return old;
  end if;
  if lower(old.email) = public.super_admin_email() then
    new.role := 'ADMIN';
    new.is_active := true;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists profiles_guard_upd on public.profiles;
create trigger profiles_guard_upd before update on public.profiles
  for each row execute function public.profiles_guard();
drop trigger if exists profiles_guard_del on public.profiles;
create trigger profiles_guard_del before delete on public.profiles
  for each row execute function public.profiles_guard();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                  where id = auth.uid() and is_active and role = 'ADMIN');
$$;

create or replace function public.has_perm(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.is_active
       and ( p.role = 'ADMIN'
          or ( not exists (select 1 from public.user_permissions d
                            where d.user_id = p.id and d.code = p_code and not d.allow)
               and ( exists (select 1 from public.role_permissions r where r.role = p.role and r.code = p_code)
                  or exists (select 1 from public.user_permissions a
                              where a.user_id = p.id and a.code = p_code and a.allow) ) ) )
  );
$$;

create or replace function public.get_my_access()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'email', p.email, 'username', p.username, 'displayName', p.display_name,
    'role', p.role, 'letterCode', p.letter_code, 'locale', p.locale,
    'isActive', p.is_active, 'mustChangePw', p.must_change_pw,
    'perms', coalesce((select jsonb_agg(c.code order by c.code) from (
                select rp.code from public.role_permissions rp where rp.role = p.role
                union
                select up.code from public.user_permissions up where up.user_id = p.id and up.allow
                except
                select up.code from public.user_permissions up where up.user_id = p.id and not up.allow
              ) c), '[]'::jsonb),
    'denies', coalesce((select jsonb_agg(up.code order by up.code) from public.user_permissions up
                         where up.user_id = p.id and not up.allow), '[]'::jsonb)
  )
  from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.login_email(p_login text)
returns text language sql stable security definer set search_path = '' as $$
  select p.email from public.profiles p
   where p.is_active
     and (lower(p.username) = lower(trim(p_login)) or lower(p.email) = lower(trim(p_login)))
   limit 1;
$$;

revoke execute on function public.is_admin(), public.has_perm(text), public.get_my_access() from public, anon;
grant  execute on function public.is_admin(), public.has_perm(text), public.get_my_access() to authenticated;
revoke execute on function public.login_email(text) from public;
grant  execute on function public.login_email(text) to anon, authenticated;
revoke execute on function public.handle_new_user(), public.profiles_guard() from public, anon, authenticated;
revoke execute on function public.find_auth_user(text) from public, anon, authenticated;
grant  execute on function public.find_auth_user(text) to service_role;

alter table public.permissions      enable row level security;
alter table public.role_permissions enable row level security;
alter table public.profiles         enable row level security;
alter table public.user_permissions enable row level security;

drop policy if exists perms_read on public.permissions;
create policy perms_read on public.permissions for select to authenticated using (true);
drop policy if exists role_perms_read on public.role_permissions;
create policy role_perms_read on public.role_permissions for select to authenticated using (true);
drop policy if exists profiles_self_read on public.profiles;
create policy profiles_self_read on public.profiles for select to authenticated using (id = (select auth.uid()));
drop policy if exists user_perms_self_read on public.user_permissions;
create policy user_perms_self_read on public.user_permissions for select to authenticated using (user_id = (select auth.uid()));

-- ═══════════════════════════════════════════════════════════════════════════
-- ═══════════════════════════════════════════════════════════════════════════

insert into public.permissions (code, category, label_ko, label_en, sort_order) values
  ('svc.airport.view',    'sidebar', '1. 공항 (픽업/샌딩)',        '1. Airport',            10),
  ('svc.airport.edit',    'sidebar', '1. 공항 — 작성/수정',        '1. Airport — write',    11),
  ('svc.cartour.view',    'sidebar', '2. 차량투어',                '2. Car Tour',           20),
  ('svc.cartour.edit',    'sidebar', '2. 차량투어 — 작성/수정',    '2. Car Tour — write',   21),
  ('svc.taxi.view',       'sidebar', '3. 택시',                    '3. Taxi',               30),
  ('svc.taxi.edit',       'sidebar', '3. 택시 — 작성/수정',        '3. Taxi — write',       31),
  ('svc.scheduled.view',  'sidebar', '4. 정기투어',                '4. Scheduled Tour',     40),
  ('svc.scheduled.edit',  'sidebar', '4. 정기투어 — 작성/수정',    '4. Scheduled — write',  41),
  ('svc.legacy.view',     'sidebar', '(은퇴) 골프/렌트카/G투어 이력 열람', 'Retired services (history only)', 90),

  ('tab.driver.view',     'detail',  '1. 기사 (견적요청/발송/확정)', '1. Driver',            110),
  ('tab.guest.view',      'detail',  '2. 손님 (견적안내/확정)',      '2. Guest',             120),
  ('tab.calendar.view',   'detail',  'G. 캘린더용',                  'G. Calendar',          130),
  ('tab.calendar.submit', 'detail',  'G. 캘린더 제출',               'G. Calendar submit',   131),

  ('quote.compare.view',  'quote',   '견적비교 조회',                'Quote Comparison',     210),
  ('quote.compare.import','quote',   '견적비교 단가 업로드',          'Rate import',          211),

  ('history.view.own',    'history', '내 이력 조회',                 'History (own)',        310),
  ('history.view.all',    'history', '전체 이력 조회',               'History (all)',        311),
  ('history.edit',        'history', '이력 수정',                    'History edit',         312),
  ('history.delete',      'history', '이력 삭제',                    'History delete',       313),
  ('history.calendar.push','history','캘린더 저장(웹훅 전송)',        'Save to Calendar',     314),

  -- ── AI ──────────────────────────────────────────────────────────
  ('ai.parse.run',        'settings','AI 자동분석 실행',             'AI Auto-Analysis',     410),

  ('settings.view',       'settings','설정 페이지 접근',             'Settings page',        510),
  ('settings.users.manage','settings','직원 계정 생성/수정/삭제',    'User management',      511),
  ('settings.perms.manage','settings','권한 제어',                   'Permission control',   512),
  ('settings.api.manage', 'settings','API/연동 환경변수 관리',       'API integration keys', 513),
  ('settings.audit.view', 'settings','감사 로그 열람',               'Audit log',            514)
on conflict (code) do update set category = excluded.category, label_ko = excluded.label_ko,
  label_en = excluded.label_en, sort_order = excluded.sort_order;

delete from public.role_permissions;

insert into public.role_permissions (role, code) select 'ADMIN', code from public.permissions;

insert into public.role_permissions (role, code)
  select 'MANAGER', code from public.permissions
  WHERE code NOT IN ('settings.perms.manage',
                     'settings.api.manage','settings.audit.view');

insert into public.role_permissions (role, code) values
  ('STAFF','svc.airport.view'),   ('STAFF','svc.airport.edit'),
  ('STAFF','svc.cartour.view'),   ('STAFF','svc.cartour.edit'),
  ('STAFF','svc.taxi.view'),      ('STAFF','svc.taxi.edit'),
  ('STAFF','svc.scheduled.view'), ('STAFF','svc.scheduled.edit'),
  ('STAFF','svc.legacy.view'),
  ('STAFF','tab.driver.view'),    ('STAFF','tab.guest.view'),
  ('STAFF','tab.calendar.view'),  ('STAFF','tab.calendar.submit'),
  ('STAFF','quote.compare.view'),
  ('STAFF','history.view.own'),   ('STAFF','history.edit'),
  ('STAFF','history.calendar.push'),
  ('STAFF','ai.parse.run');

-- ═══════════════════════════════════════════════════════════════════════════
--  supabase/migrations/20260919000003_business_tables.sql
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.bookings (
  id               uuid primary key default gen_random_uuid(),
  booking_no       text not null unique,
  stage            text not null default 'B' check (stage in ('B','T')),
  issued_at_vn     text not null,
  issued_at_utc    text not null,
  service_code     text not null,
  nav_group        text not null default 'legacy',
  nav_sub          text,
  estimator_letter text,
  confirmer_letter text,
  guest_name       text,
  phone            text,
  whatsapp         text,
  zalo             text,
  kakao            text,
  service_date     text,
  fields_json      jsonb not null default '{}',
  contact_json     jsonb not null default '{}',
  vehicle_json     jsonb not null default '{}',
  payment_json     jsonb not null default '{}',
  cal_platform     text,
  cal_title        text,
  status           text not null default 'draft' check (status in ('draft','quoted','confirmed','cancelled')),
  created_by       uuid references public.profiles(id) on delete set null,
  updated_by       uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists ix_bookings_date  on public.bookings(service_date);
create index if not exists ix_bookings_svc   on public.bookings(service_code, status);
create index if not exists ix_bookings_owner on public.bookings(created_by, created_at desc);

create table if not exists public.booking_history (
  id                   uuid primary key default gen_random_uuid(),
  booking_id           uuid references public.bookings(id) on delete cascade,
  booking_no           text not null,
  kv_key               text,
  tpl_slot             int  not null default 0,
  tpl_label            text,
  entry_type           text not null default 'log' check (entry_type in ('log','cal','approval','timestamp')),
  lang                 text not null default 'ko',
  text_output          text,
  state_json           jsonb not null default '{}',
  edit_history_json    jsonb not null default '[]',
  submitted            boolean not null default false,
  submitted_at         timestamptz,
  submitted_by         uuid references public.profiles(id) on delete set null,
  submitted_by_name    text,
  author_name          text,
  edited_after_submit  boolean not null default false,
  calendar_accepted    boolean not null default false,
  calendar_accepted_at timestamptz,
  calendar_accepted_by text,
  calendar_accepted_via text,
  calendar_accepted_as  text,
  calendar_push_at     timestamptz,
  calendar_push_ok     boolean,
  calendar_push_error  text,
  created_by           uuid references public.profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists ix_hist_card on public.booking_history(booking_no, tpl_slot, entry_type);
create index if not exists ix_hist_created on public.booking_history(created_at desc);
create index if not exists ix_hist_owner   on public.booking_history(created_by, created_at desc);
create unique index if not exists ux_hist_kvkey on public.booking_history(kv_key) where kv_key is not null;

create table if not exists public.quote_drivers (
  id           uuid primary key default gen_random_uuid(),
  country      text not null,
  city         text not null,
  slot_index   int  not null,
  driver_label text not null,
  company      text,
  zalo         text,
  note         text,
  is_active    boolean not null default true,
  updated_at   timestamptz not null default now(),
  unique (country, city, slot_index)
);

create table if not exists public.quote_rates (
  id            uuid primary key default gen_random_uuid(),
  country       text not null,
  city          text not null,
  service_type  text not null,
  route_no      text,
  dest_en       text not null,
  dest_kr       text,
  vehicle_class text not null,
  driver_id     uuid references public.quote_drivers(id) on delete cascade,
  price         int,
  currency      text not null default 'JPY',
  price_raw     text,
  source_file   text,
  source_sheet  text,
  imported_at   timestamptz not null default now(),
  unique (country, city, service_type, dest_en, vehicle_class, driver_id)
);
create index if not exists ix_rates_lookup on public.quote_rates(country, city, service_type, dest_en);

create table if not exists public.quote_imports (
  id          uuid primary key default gen_random_uuid(),
  filename    text not null,
  sheet_codes text not null,
  row_count   int  not null default 0,
  imported_by uuid references public.profiles(id) on delete set null,
  imported_at timestamptz not null default now()
);

create table if not exists public.integration_settings (
  key          text primary key,
  scope        text not null default 'global',
  is_secret    boolean not null default true,
  value_plain  text,
  value_cipher text,
  value_iv     text,
  value_hint   text,
  key_version  int  not null default 1,
  updated_by   uuid references public.profiles(id) on delete set null,
  updated_at   timestamptz not null default now()
);

create table if not exists public.integration_health (
  provider   text primary key,
  status     text not null,
  latency_ms int,
  message    text,
  checked_by uuid references public.profiles(id) on delete set null,
  checked_at timestamptz not null default now()
);

create table if not exists public.calendar_push_log (
  id              uuid primary key default gen_random_uuid(),
  history_id      uuid references public.booking_history(id) on delete cascade,
  booking_no      text not null,
  idempotency_key text not null unique,
  endpoint_url    text not null,
  request_json    jsonb not null,
  status_code     int,
  response_body   text,
  attempt         int  not null default 1,
  ok              boolean not null default false,
  error           text,
  pushed_by       uuid references public.profiles(id) on delete set null,
  pushed_at       timestamptz not null default now()
);

create table if not exists public.ai_parse_log (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references public.profiles(id) on delete set null,
  model         text not null,
  raw_input     text not null,
  parsed_json   jsonb,
  service_code  text,
  confidence    real,
  used_fallback boolean not null default false,
  latency_ms    int,
  prompt_tokens int,
  output_tokens int,
  error         text,
  created_at    timestamptz not null default now()
);

create table if not exists public.audit_log (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid references public.profiles(id) on delete set null,
  actor_name  text,
  action      text not null,
  target_type text,
  target_id   text,
  diff_json   jsonb,
  ip          text,
  created_at  timestamptz not null default now()
);
create index if not exists ix_audit_actor on public.audit_log(actor_id, created_at desc);

alter table public.bookings             enable row level security;
alter table public.booking_history      enable row level security;
alter table public.quote_drivers        enable row level security;
alter table public.quote_rates          enable row level security;
alter table public.quote_imports        enable row level security;
alter table public.integration_settings enable row level security;
alter table public.integration_health   enable row level security;
alter table public.calendar_push_log    enable row level security;
alter table public.ai_parse_log         enable row level security;
alter table public.audit_log            enable row level security;

create or replace function public.quote_facets()
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'countries',    coalesce((select jsonb_agg(c order by c) from (select distinct country c from public.quote_rates) x), '[]'),
    'cities',       coalesce((select jsonb_agg(jsonb_build_object('country', country, 'city', city) order by country, city)
                                from (select distinct country, city from public.quote_rates) x), '[]'),
    'serviceTypes', coalesce((select jsonb_agg(s order by s) from (select distinct service_type s from public.quote_rates) x), '[]'),
    'vehicles',     coalesce((select jsonb_agg(v order by v) from (select distinct vehicle_class v from public.quote_rates) x), '[]')
  );
$$;
revoke execute on function public.quote_facets() from public, anon;
grant  execute on function public.quote_facets() to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  supabase/migrations/20260919000004_rls_policies.sql   (Step 5 — RLS)
--
-- ═══════════════════════════════════════════════════════════════════════════

-- ── profiles ────────────────────────────────────────────────────────────
drop policy if exists profiles_self_read on public.profiles;
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using ( id = (select auth.uid())
       or (select public.is_admin())
       or ((select public.has_perm('settings.users.manage')) and role <> 'ADMIN') );

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using ( (select public.is_admin())
       or ((select public.has_perm('settings.users.manage')) and role = 'STAFF') )
  with check ( (select public.is_admin())
            or ((select public.has_perm('settings.users.manage')) and role = 'STAFF') );
drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create or replace function public.profiles_no_self_escalation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and new.id = auth.uid() then
    if new.role is distinct from old.role or new.is_active is distinct from old.is_active then
      raise exception 'cannot change own role or active state';
    end if;
    if not public.is_admin() and (new.username is distinct from old.username
        or new.email is distinct from old.email or new.letter_code is distinct from old.letter_code) then
      raise exception 'only an admin can change username, email or initial';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_no_self_escalation on public.profiles;
create trigger profiles_no_self_escalation before update on public.profiles
  for each row execute function public.profiles_no_self_escalation();

drop policy if exists user_perms_self_read on public.user_permissions;
drop policy if exists user_perms_read on public.user_permissions;
create policy user_perms_read on public.user_permissions for select to authenticated
  using ( user_id = (select auth.uid())
       or (select public.has_perm('settings.users.manage'))
       or (select public.has_perm('settings.perms.manage')) );

drop policy if exists user_perms_write on public.user_permissions;
create policy user_perms_write on public.user_permissions for all to authenticated
  using ( (select public.has_perm('settings.perms.manage')) )
  with check ( (select public.has_perm('settings.perms.manage'))
           and not exists (select 1 from public.profiles p where p.id = user_id and p.role = 'ADMIN') );

drop policy if exists role_perms_write on public.role_permissions;
create policy role_perms_write on public.role_permissions for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists bookings_read on public.bookings;
create policy bookings_read on public.bookings for select to authenticated
  using ( (select public.has_perm('history.edit')) or (select public.has_perm('history.view.all')) );
drop policy if exists bookings_insert on public.bookings;
create policy bookings_insert on public.bookings for insert to authenticated
  with check ( (select public.has_perm('history.edit')) and created_by = (select auth.uid()) );
drop policy if exists bookings_update on public.bookings;
create policy bookings_update on public.bookings for update to authenticated
  using ( (select public.has_perm('history.edit')) )
  with check ( (select public.has_perm('history.edit')) and updated_by = (select auth.uid()) );
drop policy if exists bookings_delete on public.bookings;
create policy bookings_delete on public.bookings for delete to authenticated
  using ( (select public.is_admin()) );

drop policy if exists history_read on public.booking_history;
create policy history_read on public.booking_history for select to authenticated
  using ( (select public.has_perm('history.view.all'))
       or (created_by = (select auth.uid()) and (select public.has_perm('history.view.own'))) );
drop policy if exists history_insert on public.booking_history;
create policy history_insert on public.booking_history for insert to authenticated
  with check ( (select public.has_perm('history.edit')) and created_by = (select auth.uid()) );
drop policy if exists history_update on public.booking_history;
create policy history_update on public.booking_history for update to authenticated
  using ( (select public.has_perm('history.edit'))
      and (created_by = (select auth.uid()) or (select public.has_perm('history.view.all'))) )
  with check ( (select public.has_perm('history.edit')) );
drop policy if exists history_delete on public.booking_history;
create policy history_delete on public.booking_history for delete to authenticated
  using ( (select public.has_perm('history.delete'))
      and (created_by = (select auth.uid()) or (select public.has_perm('history.view.all'))) );

drop policy if exists quote_drivers_read on public.quote_drivers;
create policy quote_drivers_read on public.quote_drivers for select to authenticated
  using ((select public.has_perm('quote.compare.view')));
drop policy if exists quote_drivers_write on public.quote_drivers;
create policy quote_drivers_write on public.quote_drivers for all to authenticated
  using ((select public.has_perm('quote.compare.import'))) with check ((select public.has_perm('quote.compare.import')));

drop policy if exists quote_rates_read on public.quote_rates;
create policy quote_rates_read on public.quote_rates for select to authenticated
  using ((select public.has_perm('quote.compare.view')));
drop policy if exists quote_rates_write on public.quote_rates;
create policy quote_rates_write on public.quote_rates for all to authenticated
  using ((select public.has_perm('quote.compare.import'))) with check ((select public.has_perm('quote.compare.import')));

drop policy if exists quote_imports_read on public.quote_imports;
create policy quote_imports_read on public.quote_imports for select to authenticated
  using ((select public.has_perm('quote.compare.view')));
drop policy if exists quote_imports_insert on public.quote_imports;
create policy quote_imports_insert on public.quote_imports for insert to authenticated
  with check ((select public.has_perm('quote.compare.import')) and imported_by = (select auth.uid()));

drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated
  using ((select public.has_perm('settings.audit.view')));

revoke all on public.permissions,
               public.role_permissions,
               public.profiles,
               public.user_permissions,
               public.bookings,
               public.booking_history,
               public.quote_drivers,
               public.quote_rates,
               public.quote_imports,
               public.integration_settings,
               public.integration_health,
               public.calendar_push_log,
               public.ai_parse_log,
               public.audit_log
  from anon;

create or replace view public.calendar_pending with (security_invoker = true) as
  select * from public.booking_history
   where submitted and not calendar_accepted
     and (entry_type = 'cal' or regexp_replace(coalesce(tpl_label, ''), '[[:space:]]*[(](EN|KR)[)]', '', 'g') = 'G.캘린더용');
revoke all on public.calendar_pending from anon;
