-- Restore the server-side FU-ID allocator counter if it is missing or behind
-- IDs already assigned to profiles.
create table if not exists public.facheebook_id_counters (
  registration_year text primary key,
  last_number integer not null check (last_number >= 0)
);

alter table public.facheebook_id_counters enable row level security;
revoke all on public.facheebook_id_counters from anon, authenticated;

do $$
declare
  active_year text := to_char(now() at time zone 'UTC', 'YY');
begin
  if exists (
    select 1
    from public.profiles
    where facheebook_id ~ ('^FU-' || active_year || '[0-9]+$')
      and coalesce(nullif(ltrim(substring(facheebook_id from 6), '0'), ''), '0') = '2147483647'
  ) or exists (
    select 1
    from public.facheebook_id_counters
    where registration_year = active_year
      and last_number = 2147483647
  ) then
    raise exception 'The active-year FU-ID counter is exhausted; restore a lower counter or upgrade the allocator before retrying.'
      using errcode = '22003';
  end if;
end;
$$;

-- Deleted profiles cannot reveal IDs that existed only in those rows.
with profile_suffixes as (
  select
    substring(facheebook_id from 4 for 2) as registration_year,
    coalesce(nullif(ltrim(substring(facheebook_id from 6), '0'), ''), '0') as suffix
  from public.profiles
  where facheebook_id ~ '^FU-[0-9]{2}[0-9]+$'
),
bounded_suffixes as (
  select
    registration_year,
    case
      when length(suffix) < 10
        or (length(suffix) = 10 and suffix <= '2147483647')
      then suffix::integer
    end as last_number
  from profile_suffixes
)
insert into public.facheebook_id_counters (registration_year, last_number)
select
  registration_year,
  max(last_number)
from bounded_suffixes
where last_number is not null
group by registration_year
on conflict (registration_year)
do update set last_number = greatest(
  public.facheebook_id_counters.last_number,
  excluded.last_number
);
