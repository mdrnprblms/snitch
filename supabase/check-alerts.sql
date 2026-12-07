-- Why did no alert email arrive? Run this in the Supabase SQL editor. It only reads, and never shows the key.
-- Brevo's replies are kept for about six hours, so run it soon after a test.
select step, result from (
  select 1 as n, 'Brevo key saved' as step, coalesce((select case
      when decrypted_secret like 'xkeysib-%' then 'yes, an API key (the right kind)'
      when decrypted_secret like 'xsmtpsib-%' then 'NO: this is an SMTP key. An API key is needed'
      else 'a value is saved but it is not a Brevo API key' end
    from vault.decrypted_secrets where name = 'brevo_api_key'), 'NO') as result
  union all select 2, 'Sender address saved', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'alert_email_from'), 'NO')
  union all select 3, 'Part that sends web requests (pg_net)', case when exists (select 1 from pg_extension where extname = 'pg_net') then 'on' else 'NOT ON' end
  union all select 4, 'Alert areas saved', (select count(*) || ' areas, for ' || count(distinct user_id) || ' accounts' from public.alert_areas)
  union all select 5, '"I want footage" requests in the last day', (select count(*)::text from public.posts where kind = 'ask' and created_at > now() - interval '1 day')
  union all select 6, 'Alerts made in the last day', (select count(*) || ', of which ' || count(*) filter (where emailed) || ' handed to email' from public.alerts where created_at > now() - interval '1 day')
  union all select 7, 'Replies to what was sent (Brevo, and the notification sender)', coalesce((select string_agg(line, ' | ') from (
      select coalesce(status_code::text, 'no reply') || ' ' || left(coalesce(content, error_msg, ''), 200) as line
        from net._http_response order by created desc limit 5) latest), 'none: nothing was sent in the last six hours')
  union all select 8, 'Phones and browsers with notifications on', (select count(*) || ', for ' || count(distinct user_id) || ' accounts' from public.push_subs)
) checks order by n;
