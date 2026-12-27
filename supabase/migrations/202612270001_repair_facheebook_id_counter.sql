-- Restore the server-side FU-ID allocator counter if it is missing or behind
-- IDs already assigned to profiles.
create table if not exists public.facheebook_id_counters (
  registration_year text primary key,
  last_number integer not null check (last_number >= 0)
);

alter table public.facheebook_id_counters enable row level security;
revoke all on public.facheebook_id_counters from anon, authenticated;

insert into public.facheebook_id_counters (registration_year, last_number)
select
  substring(facheebook_id from 4 for 2),
  max(substring(facheebook_id from 6)::integer)
from public.profiles
where facheebook_id ~ '^FU-[0-9]{2}[0-9]+$'
group by substring(facheebook_id from 4 for 2)
on conflict (registration_year)
do update set last_number = greatest(
  public.facheebook_id_counters.last_number,
  excluded.last_number
);
