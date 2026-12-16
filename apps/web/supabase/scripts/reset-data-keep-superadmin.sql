-- =============================================================================
-- ONE-OFF: Reset app data + delete all auth users except SuperAdmin
-- Run in Supabase Dashboard → SQL Editor (use role: postgres, or owner).
--
-- BEFORE YOU RUN:
-- 1) Set keep_email below to the SAME string as apps/web .env SUPERADMIN_EMAIL.
-- 2) Confirm that user already exists under Authentication → Users (create it if not).
-- 3) Destructive — export or back up first if you need any data.
--
-- AFTER: Organizers/co-organizers/athletes must sign up again. Mobile/web apps may
-- still show an old session until Log out / clear site data.
--
-- Storage: SQL cannot bulk-delete storage.objects in all projects. To clear logos:
-- Dashboard → Storage → your bucket → delete files (or Storage API).
-- =============================================================================

DO $$
DECLARE
  keep_email text := 'REPLACE_WITH_SUPERADMIN_EMAIL';
  keep_id uuid;
BEGIN
  SELECT id INTO keep_id
  FROM auth.users
  WHERE lower(trim(email)) = lower(trim(keep_email));

  IF keep_id IS NULL THEN
    RAISE EXCEPTION 'No auth.users row for email %. Fix keep_email or create that user first.', keep_email;
  END IF;

  -- Break circular payment_request ↔ payment_agreement FKs if present.
  BEGIN
    UPDATE public.payment_requests SET payment_agreement_id = NULL;
  EXCEPTION WHEN undefined_table THEN NULL;
  END;
  BEGIN
    UPDATE public.payment_agreements SET payment_request_id = NULL;
  EXCEPTION WHEN undefined_table THEN NULL;
  END;

  -- Payment collection + fundraising (+ any related) — CASCADE covers dependents.
  TRUNCATE TABLE
    public.payment_campaign_payouts,
    public.program_payments,
    public.program_bill_lines,
    public.program_bills,
    public.payment_campaign_participants,
    public.payment_campaign_members,
    public.payment_campaign_invites,
    public.payment_campaigns,
    public.payment_account_members,
    public.payment_account_invites,
    public.payment_accounts,
    public.payment_account_codes,
    public.payment_requests,
    public.payment_agreements,
    public.fundraiser_payouts,
    public.fundraiser_group_managers,
    public.fundraiser_group_members,
    public.fundraiser_groups,
    public.athlete_contacts,
    public.donations,
    public.athletes,
    public.fundraisers,
    public.fundraiser_codes,
    public.school_requests,
    public.organization_agreements
  RESTART IDENTITY CASCADE;

  DELETE FROM auth.users WHERE id <> keep_id;
END $$;
