-- 0004: Username sign-up and login resolver

begin;

do $$
begin
  if to_regclass('public.access_requests') is null then
    raise exception 'run 20261105000001_access_requests.sql first: stop, nothing changed.';
  end if;
end $$;

alter table public.access_requests add column if not exists username text;
create unique index if not exists access_requests_username_pending_uq
  on public.access_requests (lower(username)) where username is not null and status = 'pending';

create table if not exists public.signup_throttle (
  id         bigint generated always as identity primary key,
  ip_hash    text not null,
  created_at timestamptz not null default now()
);
create index if not exists signup_throttle_ip_idx on public.signup_throttle (ip_hash, created_at);
alter table public.signup_throttle enable row level security;
revoke all on public.signup_throttle from anon, authenticated;

create or replace function public.request_access()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_email text; v_name text; v_username text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active) then return; end if;
  select lower(u.email),
         coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
         nullif(trim(u.raw_user_meta_data->>'username_requested'), '')
    into v_email, v_name, v_username
    from auth.users u where u.id = auth.uid();
  -- the stand-in address is never stored in the queue
  if v_email like '%@users.noemail.invalid' then v_email := null; else v_username := null; end if;
  insert into public.access_requests (user_id, email, full_name, username, requested_at, status, reviewed_by, reviewed_at)
  values (auth.uid(), v_email, v_name, v_username, now(), 'pending', null, null)
  on conflict (user_id) do update
    set email = excluded.email, full_name = excluded.full_name, username = excluded.username,
        requested_at = now(), status = 'pending', reviewed_by = null, reviewed_at = null;
end $$;

drop function if exists public.list_access_requests();
create function public.list_access_requests()
returns table(user_id uuid, email text, full_name text, requested_at timestamptz, profile_state text, username text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_perm('settings.users.manage') then raise exception 'forbidden'; end if;
  return query
    select r.user_id, r.email, r.full_name, r.requested_at,
           case when p.id is null then 'none' else 'inactive' end, r.username
      from public.access_requests r
      left join public.profiles p on p.id = r.user_id
     where r.status = 'pending' and coalesce(p.is_active, false) = false
     order by r.requested_at desc;
end $$;

revoke execute on function public.request_access(), public.list_access_requests() from public, anon, authenticated;
grant  execute on function public.request_access(), public.list_access_requests() to authenticated;

commit;

-- Check (read-only): select user_id, username, email, status from public.access_requests;
