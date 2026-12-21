-- 0005: Dynamic payment field definitions

create table if not exists public.payment_field_defs (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique,
  label       jsonb not null,
  kind        text not null default 'amount' check (kind in ('amount','number','text')),
  order_no    int not null default 0,
  active      bool not null default true,
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id) on delete set null,
  updated_at  timestamptz not null default now()
);
create index if not exists payment_field_defs_active_idx
  on public.payment_field_defs (order_no) where active;

create or replace function public.payment_field_defs_touch()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke execute on function public.payment_field_defs_touch() from public, anon, authenticated;

drop trigger if exists payment_field_defs_touch on public.payment_field_defs;
create trigger payment_field_defs_touch before update on public.payment_field_defs
  for each row execute function public.payment_field_defs_touch();

alter table public.payment_field_defs enable row level security;
revoke all on public.payment_field_defs from anon;
grant select, insert, update on public.payment_field_defs to authenticated;

-- Read: any active Booking account. Write: same permission the API route requires.
drop policy if exists payment_field_defs_read on public.payment_field_defs;
create policy payment_field_defs_read on public.payment_field_defs for select to authenticated
  using ((select public.has_perm('settings.view')));

drop policy if exists payment_field_defs_write on public.payment_field_defs;
create policy payment_field_defs_write on public.payment_field_defs for all to authenticated
  using ((select public.has_perm('settings.api.manage')))
  with check ((select public.has_perm('settings.api.manage')));

-- One-time copy for the internal deployment (skipped on a fresh project).
do $$
begin
  if to_regclass('public.payment_field_defs_c09') is not null then
    execute 'insert into public.payment_field_defs (key,label,kind,order_no,active)
             select key,label,kind,order_no,active from public.payment_field_defs_c09
             on conflict (key) do nothing';
  elsif to_regclass('calendar.payment_field_defs') is not null then
    execute 'insert into public.payment_field_defs (key,label,kind,order_no,active)
             select key,label,kind,order_no,active from calendar.payment_field_defs
             on conflict (key) do nothing';
  end if;
end $$;

-- Default field so a fresh install has the Agency Fee row the UI expects.
insert into public.payment_field_defs (key, label, kind, order_no)
values ('agency_fee',
        jsonb_build_object('ko','예약대행금','en','Agency Fee','vi','Phí đại lý','zh','代订费','ja','代行料'),
        'amount', 1)
on conflict (key) do nothing;
