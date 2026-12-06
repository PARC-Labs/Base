-- Admin-only, idempotent Base founder admission.
-- Run in the dedicated Base SQL Editor as postgres; never expose via REST.
-- There is intentionally no API grant to browser roles or service_role.
create or replace function private.base_approve_email(raw_email text)
returns text language plpgsql security invoker set search_path='' as $$
declare
 normalized text:=lower(btrim(raw_email));
 account record;
 existing_status text;
begin
 if current_user not in ('postgres','supabase_admin') then
  raise exception 'Administrator privileges required' using errcode='42501';
 end if;
 if normalized is null or length(normalized)>254
   or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
  raise exception 'Invalid email address' using errcode='22023';
 end if;
 insert into private.approved_member_emails(email)
 values(normalized) on conflict do nothing;
 select u.id,u.email_confirmed_at into account
 from auth.users u where lower(u.email)=normalized order by u.created_at limit 1;
 if not found then return 'PREAPPROVED: send an invitation to sign in';end if;
 if account.email_confirmed_at is null then
  return 'PREAPPROVED: account email verification still required';
 end if;
 select m.status into existing_status from public.memberships m where m.user_id=account.id;
 if existing_status='suspended' then return 'SUSPENDED: no membership change';end if;
 insert into public.memberships(user_id,status) values(account.id,'active')
 on conflict(user_id) do update set status='active'
  where public.memberships.status='pending';
 return 'ACTIVE: independently send an invitation or confirmation';
end;
$$;
revoke all on function private.base_approve_email(text) from public,anon,authenticated,service_role;
grant execute on function private.base_approve_email(text) to postgres;
