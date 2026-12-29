-- Restrict tip reports from suspended community users.
-- Run after 202610240002_community_materials.sql.

drop policy if exists "Students report approved tips" on public.community_tip_reports;
create policy "Students report approved tips" on public.community_tip_reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and not (select public.is_community_suspended())
    and exists (
      select 1 from public.community_tips tip
      where tip.id = tip_id and tip.status = 'approved'
    )
    and not exists (
      select 1 from public.community_tips tip
      where tip.id = tip_id and tip.owner_id = (select auth.uid())
    )
  );
