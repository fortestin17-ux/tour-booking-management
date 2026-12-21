-- 0002: History log date views

create or replace function public.log_dates()
returns text[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(d order by d desc), '{}')
    from (select distinct substring(kv_key from '^log_(\d{8})_') d
            from public.booking_history
           where kv_key like 'log\_%' and entry_type <> 'approval') x
   where d is not null;
$$;
revoke execute on function public.log_dates() from public, anon, authenticated;
grant  execute on function public.log_dates() to service_role;
