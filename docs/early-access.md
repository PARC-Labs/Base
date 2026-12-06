# Base — early-access registration

Public entry point: https://parc-labs.github.io/Base/#early-access

The form is separate from Supabase Auth. An expression of interest does **not**
create an account, promise admission or charge the visitor.

## What is recorded

- Normalised email address (unique).
- Optional practice category and short statement of intended use.
- An optional URL referral code (?ref=are-na, ?ref=reddit, etc.).
- Explicit email opt-in, the consent version and the time of signup.
- Internal status, initially `interested`.

The separate `early_access_privacy_requests` table collects requests to
withdraw, inspect or correct data. Those requests **must be verified by email**
before acting: anyone could type someone else's address into a form.

Neither table grants SELECT/INSERT/UPDATE/DELETE to public browser roles.
The `base-public-form` Edge Function accepts public submissions and invokes a
service-only, rate-limited database procedure. Supabase administrators may
inspect and manage records through SQL Editor/Table Editor. No API secret is
included in the public application.

## Review registrations (admin only)

Run in the dedicated Base project's Supabase SQL Editor:

```sql
select created_at, email, practice, intended_use, source, status
from public.early_access_signups
order by created_at desc;
```

Summary by channel:

```sql
select source, count(*) as registrations
from public.early_access_signups
group by source order by registrations desc;
```

Referral links:

- `https://parc-labs.github.io/Base/?ref=arena#early-access`
- `https://parc-labs.github.io/Base/?ref=reddit#early-access`
- `https://parc-labs.github.io/Base/?ref=outreach#early-access`

Sources are restricted to lowercase letters, digits, hyphens and underscores,
up to 40 characters. Invalid sources are saved as `direct`.

## Invitation process

1. Review submissions. This has **no automated email sender**.
2. Personally contact interesting people using an appropriate private
   sender address. Include a way to reply and opt out of further emails.
3. Apply the private admission function once with an administrator's SQL
   Editor session (never from the public app):

```sql
select private.base_approve_email('invited.person@example.com');
```

   This is idempotent. It returns **PREAPPROVED** if the recipient has not
   signed in yet, **ACTIVE** if a verified pending account was activated, or
   **SUSPENDED** if an existing suspended membership is intentionally left
   untouched. The function is not executable by anonymous, authenticated or
   service-role API clients.

4. Send an individual invitation to
   `https://parc-labs.github.io/Base/#signin`. **This SQL step does not send
   emails** or create an identity. The preapproved recipient must still
   sign in and verify control of their email. An already pending verified
   member can select **CHECK STATUS** without logging out.
5. After actually sending the invitation, optionally update their lead status:

```sql
update public.early_access_signups
set status='invited'
where email=lower('invited.person@example.com');
```

The `private.base_approve_email` function is added by
`supabase/migrations/20261206_base_approval.sql`. It does not revive suspended
members and requires an administrator to review each email individually.

## Data rights and privacy handling

The public `#privacy` page accepts requests without requiring a Base account.

Review pending requests:

```sql
select id,created_at,email,request_type
from public.early_access_privacy_requests
where handled_at is null
order by created_at;
```

Contact the person at the recorded address and **verify** that they control
it before you send them data, change it or delete their registration.

After verifying a withdrawal request:

```sql
delete from public.early_access_signups
where email=lower('verified.person@example.com');

update public.early_access_privacy_requests
set handled_at=now()
where id='<verified-request-uuid>';
```

Periodically review aged registrants, honour requests promptly, and maintain
an accurate privacy notice. Set up a real public contact address before
substantial outreach. Do not publish the founder's private/test address
without explicit approval.

## Operational constraints

- No automatic invitations, marketing emails or payment collection.
- No confirmed double opt-in or email ownership check for a registration.
  Invitations should be sent carefully and should identify the sender.
- The browser honeypot is supplemented by server-side rate limiting (per
  hashed client fingerprint and per email) and validation, enforced through an
  Edge Function and privileged SQL routine. These controls do not stop
  distributed botnets or attackers who rotate client networks. Monitor abuse;
  consider Turnstile and independent gateway throttling for high-volume use.
- GDPR/POPIA compliance is not established by the form alone. Review the
  operator identity, privacy notice, consent records, deletion/retention and
  cross-border data handling before a wider launch.
- On the browser-only preview build, registrations are explicitly unavailable
  rather than silently stored in localStorage.
