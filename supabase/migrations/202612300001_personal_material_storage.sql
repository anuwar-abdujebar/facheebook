-- Private binary storage for each user's personal study material attachments.
-- Run after 202612290001_block_suspended_tip_reports.sql.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('personal-study-files', 'personal-study-files', false, 31457280, null)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users read their personal study files" on storage.objects;
create policy "Users read their personal study files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'personal-study-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users upload their personal study files" on storage.objects;
create policy "Users upload their personal study files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'personal-study-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users update their personal study files" on storage.objects;
create policy "Users update their personal study files"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'personal-study-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'personal-study-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users delete their personal study files" on storage.objects;
create policy "Users delete their personal study files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'personal-study-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
