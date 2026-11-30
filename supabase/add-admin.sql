-- =============================================================================
-- Approve (activate) a staff account so it can use the admin panel.
--
-- 1. The person opens the staff address (siteConfig.adminPath, e.g.
--    https://your-site/fdh-console), clicks "Create an account" and confirms
--    their email. Their account starts as INACTIVE.
-- 2. Replace the email below with theirs, then run this in the SQL Editor.
--    (Or: Table Editor → admins → set their status to "active".
--     Once you are active yourself, you can also approve people on the
--     panel's Team page.)
-- =============================================================================
update public.admins set status = 'active'
where lower(email) = lower('owner@example.com');

-- Check everyone's access:
select email, full_name, status, created_at from public.admins order by created_at;

-- To REMOVE someone's access, run:
--   update public.admins set status = 'inactive' where lower(email) = lower('person@example.com');
