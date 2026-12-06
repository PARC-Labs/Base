-- Execute as the Base project's administrator. All test data are rolled back.
-- This uses two existing distinct active Auth identities but never reveals them,
-- sends mail or changes either member's lasting status.
begin;
select set_config('base.test.owner',
 (select user_id::text from public.memberships where status='active' order by user_id limit 1),true);
select set_config('base.test.guest',
 (select user_id::text from public.memberships where status='active' order by user_id offset 1 limit 1),true);
select set_config('base.test.guest_email',
 (select email from auth.users where id=current_setting('base.test.guest')::uuid),true);
select set_config('request.jwt.claim.sub',current_setting('base.test.owner'),true);
set local role authenticated;
do $$
declare
 owner_id uuid:=current_setting('base.test.owner')::uuid;
 guest_id uuid:=current_setting('base.test.guest')::uuid;
 guest_email text:=current_setting('base.test.guest_email');
 v_space uuid;v_material uuid;v_n integer;v_text text;
begin
 if owner_id=guest_id or guest_email is null then
  raise exception 'Two independent active accounts are required';
 end if;
 if auth.uid()<>owner_id then raise exception 'Owner identity not set';end if;
 insert into public.spaces(owner_id,title,summary,author_name,visibility)
 values(owner_id,'ZZZ__BASE_TWO_ACCOUNT_ROLLBACK','','RLS verification','private')
 returning id into v_space;
 insert into public.materials(space_id,type,title,body)
 values(v_space,'note','Initial finding','Private content')
 returning id into v_material;
 -- Guest has no access before invitation.
 perform set_config('request.jwt.claim.sub',guest_id::text,true);
 select count(*) into v_n from public.spaces where id=v_space;
 if v_n<>0 then raise exception 'Uninvited guest can read private Space';end if;
 select count(*) into v_n from public.materials where id=v_material;
 if v_n<>0 then raise exception 'Uninvited guest can read private materials';end if;
 update public.materials set body='FORBIDDEN' where id=v_material;
 if found then raise exception 'Uninvited guest can update private materials';end if;
 begin
  perform public.invite_space_collaborator(v_space,guest_email);
  raise exception 'Non-owner invited a collaborator';
 exception when sqlstate '42501' then null;
 end;
 -- Owner invites; guest can now read and edit, without gaining ownership.
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.invite_space_collaborator(v_space,guest_email);
 perform set_config('request.jwt.claim.sub',guest_id::text,true);
 select count(*) into v_n from public.spaces where id=v_space;
 if v_n<>1 then raise exception 'Invited guest cannot read shared Space';end if;
 update public.materials set body='Contributor revision' where id=v_material;
 if not found then raise exception 'Invited guest cannot edit shared note';end if;
 select body into v_text from public.materials where id=v_material;
 if v_text<>'Contributor revision' then raise exception 'Collaboration update not persisted';end if;
 -- Guest still cannot change owner-only Space metadata or revoke access.
 update public.spaces set title='FORBIDDEN' where id=v_space;
 if found then raise exception 'Guest changed owner-only Space metadata';end if;
 begin
  perform public.base_revoke_collaborator(v_space,guest_email);
  raise exception 'Guest revoked own access';
 exception when sqlstate '42501' then null;
 end;
 -- Owner immediately revokes. Previously shared content is no longer visible.
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 if not public.base_revoke_collaborator(v_space,guest_email) then
  raise exception 'Owner could not revoke collaborator';
 end if;
 perform set_config('request.jwt.claim.sub',guest_id::text,true);
 select count(*) into v_n from public.spaces where id=v_space;
 if v_n<>0 then raise exception 'Revoked collaborator can still read private Space';end if;
 select count(*) into v_n from public.materials where id=v_material;
 if v_n<>0 then raise exception 'Revoked collaborator can still read private note';end if;
 update public.materials set body='FORBIDDEN' where id=v_material;
 if found then raise exception 'Revoked collaborator still has edit rights';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 select body into v_text from public.materials where id=v_material;
 if v_text<>'Contributor revision' then raise exception 'Owner lost contributor changes';end if;
end $$;
rollback;