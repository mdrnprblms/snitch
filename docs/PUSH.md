# Switching on phone notifications

Free, with no keys to copy. Three steps in the Supabase dashboard.

## 1. Database
Run supabase/m11.sql in the SQL editor.

## 2. The sending function
1. Edge Functions, Deploy a new function, Via Editor.
2. Name it exactly `push`.
3. Replace the example with the whole of supabase/functions/push/index.ts, then Deploy.
4. On the function's Details page, turn **Verify JWT** off and save. (The app and the database call it without a
   signed-in token. It can only send what the database has already queued.)

Check: opening https://chcstlftjwhcbqkuohmp.supabase.co/functions/v1/push in a browser shows `{"key":"..."}`.
That key is the public half and is safe to see.

## 3. Sign-in codes, for iPhone
An app added to an iPhone home screen cannot receive the emailed sign-in link, so the email needs a code too.
Authentication, Emails, Templates: in both **Magic Link** and **Confirm signup**, add this line and save:

    <p>Or type this code in SNITCH: {{ .Token }}</p>

## Trying it
1. On the phone, open imgoingtosnit.ch. On iPhone: Share, Add to Home Screen, open it from there, and sign in with
   the code.
2. Account, Alerts: turn on Notifications on this phone.
3. From a second account, post an "I want footage" request inside that account's area.

If nothing arrives, run supabase/check-alerts.sql (the last two rows), and look at the function's Logs.
