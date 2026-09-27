-- "Group manager can read groups in same fundraiser" joined fundraiser_groups inside
-- its own policy, so any authenticated read of fundraiser_groups (or of
-- fundraiser_group_members, whose Head Organizer policy joins fundraiser_groups)
-- failed with 42P17 infinite recursion. Use the SECURITY DEFINER scope helper instead.

drop policy if exists "Group manager can read groups in same fundraiser" on public.fundraiser_groups;

create policy "Group manager can read groups in same fundraiser"
  on public.fundraiser_groups for select
  to authenticated
  using (public.user_group_manager_scope(fundraiser_id) is not null);
