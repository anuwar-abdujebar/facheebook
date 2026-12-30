-- Coordinate private attachment cleanup with concurrent study-material writes.
-- Run after 202612300001_personal_material_storage.sql.

create table if not exists public.personal_material_file_deletions (
  user_id uuid not null references auth.users(id) on delete cascade,
  object_path text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, object_path)
);

alter table public.personal_material_file_deletions enable row level security;
revoke all on public.personal_material_file_deletions from anon, authenticated;

create or replace function public.claim_unreferenced_personal_material_files(p_paths text[])
returns setof text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_path text;
begin
  if v_user_id is null then
    raise exception 'Authentication is required to clean up personal study files.' using errcode = '42501';
  end if;

  for v_path in
    select distinct candidate.path
    from unnest(coalesce(p_paths, '{}'::text[])) as candidate(path)
    where candidate.path is not null
      and candidate.path like v_user_id::text || '/%'
    order by candidate.path
  loop
    perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || v_path, 0));

    if exists (
      select 1
      from public.personal_material_file_deletions as deletion
      where deletion.user_id = v_user_id
        and deletion.object_path = v_path
    ) or not exists (
      select 1
      from public.study_materials as material
      where material.user_id = v_user_id
        and material.deleted_at is null
        and material.payload is not null
        and exists (
          select 1
          from jsonb_array_elements(
            case when jsonb_typeof(material.payload->'photos') = 'array' then material.payload->'photos' else '[]'::jsonb end
            || case when jsonb_typeof(material.payload->'shortVideos') = 'array' then material.payload->'shortVideos' else '[]'::jsonb end
            || case when jsonb_typeof(material.payload->'documents') = 'array' then material.payload->'documents' else '[]'::jsonb end
          ) as attachment(value)
          where attachment.value->>'storage_path' = v_path
        )
    ) then
      insert into public.personal_material_file_deletions (user_id, object_path)
      values (v_user_id, v_path)
      on conflict (user_id, object_path) do nothing;
      return next v_path;
    end if;
  end loop;
end;
$$;

create or replace function public.is_personal_material_file_retired(p_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
    and p_path like auth.uid()::text || '/%'
    and exists (
      select 1
      from public.personal_material_file_deletions as deletion
      where deletion.user_id = auth.uid()
        and deletion.object_path = p_path
    );
$$;

create or replace function public.reject_retired_personal_material_file_references()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_path text;
begin
  if new.deleted_at is not null or new.payload is null then
    return new;
  end if;

  for v_path in
    select distinct attachment.value->>'storage_path'
    from jsonb_array_elements(
      case when jsonb_typeof(new.payload->'photos') = 'array' then new.payload->'photos' else '[]'::jsonb end
      || case when jsonb_typeof(new.payload->'shortVideos') = 'array' then new.payload->'shortVideos' else '[]'::jsonb end
      || case when jsonb_typeof(new.payload->'documents') = 'array' then new.payload->'documents' else '[]'::jsonb end
    ) as attachment(value)
    where attachment.value->>'storage_path' is not null
      and attachment.value->>'storage_path' like new.user_id::text || '/%'
    order by attachment.value->>'storage_path'
  loop
    perform pg_advisory_xact_lock(hashtextextended(new.user_id::text || ':' || v_path, 0));
    if exists (
      select 1
      from public.personal_material_file_deletions as deletion
      where deletion.user_id = new.user_id
        and deletion.object_path = v_path
    ) then
      raise exception 'A personal study file scheduled for removal cannot be referenced again.' using errcode = '40001';
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists reject_retired_personal_material_file_references on public.study_materials;
create trigger reject_retired_personal_material_file_references
  before insert or update on public.study_materials
  for each row execute function public.reject_retired_personal_material_file_references();

revoke all on function public.claim_unreferenced_personal_material_files(text[]) from public, anon;
revoke all on function public.is_personal_material_file_retired(text) from public, anon;
grant execute on function public.claim_unreferenced_personal_material_files(text[]) to authenticated;
grant execute on function public.is_personal_material_file_retired(text) to authenticated;
