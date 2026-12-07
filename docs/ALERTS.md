# Switching on alert emails and texts

Alerts appear in the app as soon as supabase/m11.sql is run. Email and text need an account with
[Brevo](https://www.brevo.com), which sends them. Until its key is stored, nothing is sent.

**Never paste the key into a chat, a file in this repository or the app.** It goes only into Supabase's vault.

## 1. Brevo
1. Make a free account.
2. Add the domain imgoingtosnit.ch (Senders, domains) and add the DNS records it shows where the domain is managed.
   Wait until it says the domain is authenticated.
3. Create an API key (SMTP and API, API keys).
4. If Brevo limits the key to known internet addresses (Security, Authorised IPs), turn that off: Supabase's
   address changes, so requests would be refused.

## 2. Email
In the Supabase SQL editor, run these one at a time, putting your key in place of PASTE-KEY-HERE.
Clear the editor afterwards.

    select vault.create_secret('PASTE-KEY-HERE', 'brevo_api_key');
    select vault.create_secret('alerts@imgoingtosnit.ch', 'alert_email_from');

Optional: be emailed when someone sends feedback (use your own address):

    select vault.create_secret('you@example.com', 'feedback_to');

## 3. Texts (costs money)
Texts need credit bought in Brevo (a few pence each; check the UK price there). Then:

    select vault.create_secret('SNITCH', 'sms_sender');

At most 50 texts are sent in a day, of which no more than 20 are confirmation codes, and 5 alert texts go to one
person. Only members who used an invite code (and moderators) can add a number.
To change the daily limit:

    update public.app_settings set sms_daily_cap = 20;

To stop all texts at once: update public.app_settings set sms_daily_cap = 0;

## Checking it works
Set an alert area with one account, then post an "I want footage" request inside it from another.
Brevo shows what it received under Transactional, Logs. If nothing arrives there, this shows what Supabase got back:

    select status_code, content, created from net._http_response order by created desc limit 5;
