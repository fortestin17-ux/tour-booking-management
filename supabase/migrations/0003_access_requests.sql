-- 0003: Access requests and admin approval

begin;

do $$
begin
  if to_regclass('public.profiles') is null or to_regprocedure('public.has_perm(text)') is null then
    raise exception 'public.profiles / has_perm missing: stop, nothing created.';
  end if;
end $$;

create table if not exists public.access_requests (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  email         text,
  full_name     text,
  requested_at  timestamptz not null default now(),
  status        text not null default 'pending' check (status in ('pending','dismissed')),
  reviewed_by   uuid references auth.users(id) on delete set null,
  reviewed_at   timestamptz
);
alter table public.access_requests enable row level security;
revoke all on public.access_requests from anon, authenticated;

create or replace function public.request_access()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_email text; v_name text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active) then return; end if;
  select lower(u.email),
         coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name')
    into v_email, v_name
    from auth.users u where u.id = auth.uid();
  insert into public.access_requests (user_id, email, full_name, requested_at, status, reviewed_by, reviewed_at)
  values (auth.uid(), v_email, v_name, now(), 'pending', null, null)
  on conflict (user_id) do update
    set email = excluded.email, full_name = excluded.full_name,
        requested_at = now(), status = 'pending', reviewed_by = null, reviewed_at = null;
end $$;

create or replace function public.list_access_requests()
returns table(user_id uuid, email text, full_name text, requested_at timestamptz, profile_state text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_perm('settings.users.manage') then raise exception 'forbidden'; end if;
  return query
    select r.user_id, r.email, r.full_name, r.requested_at,
           case when p.id is null then 'none' else 'inactive' end
      from public.access_requests r
      left join public.profiles p on p.id = r.user_id
     where r.status = 'pending' and coalesce(p.is_active, false) = false
     order by r.requested_at desc;
end $$;

create or replace function public.dismiss_access_request(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_perm('settings.users.manage') then raise exception 'forbidden'; end if;
  update public.access_requests
     set status = 'dismissed', reviewed_by = auth.uid(), reviewed_at = now()
   where user_id = p_user;
end $$;

revoke execute on function public.request_access(), public.list_access_requests(),
  public.dismiss_access_request(uuid) from public, anon, authenticated;
grant  execute on function public.request_access(), public.list_access_requests(),
  public.dismiss_access_request(uuid) to authenticated;

commit;

-- Check (read-only): select * from public.access_requests;
