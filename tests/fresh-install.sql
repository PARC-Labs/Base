-- DISPOSABLE LOCAL SUPABASE ONLY. Run as postgres after the canonical bootstrap.
-- Requires a new empty database. Never run against a hosted or shared project.
-- Run the two existing SQL fixtures separately. Sequence advances do not roll back.
begin;

do $$
declare
  v_owner uuid := gen_random_uuid();
  v_guest uuid := gen_random_uuid();
  v_pending uuid := gen_random_uuid();
  v_space uuid;
  v_note uuid;
  v_release uuid;
  v_snapshot jsonb;
  v_path text;
  v_role text;
  v_form_rpc text := 'public.base_submit_public_form(text,text,text,text,text,text,text,text)';
begin
  if exists (select 1 from auth.users) then
    raise exception 'Refusing to run: auth.users is not empty';
  end if;

  -- Exercise administrator preapproval and the actual Auth insertion trigger.
  perform private.base_approve_email('owner@example.invalid');
  perform private.base_approve_email('guest@example.invalid');
  insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at)
  values
    (v_owner,'authenticated','authenticated','owner@example.invalid',now(),now(),now()),
    (v_guest,'authenticated','authenticated','guest@example.invalid',now(),now(),now()),
    (v_pending,'authenticated','authenticated','pending@example.invalid',now(),now(),now());

  if (select count(*) from public.profiles) <> 3
     or (select count(*) from public.memberships
         where user_id in (v_owner,v_guest) and status='active') <> 2
     or not exists (select 1 from public.memberships
                    where user_id=v_pending and status='pending') then
    raise exception 'Profile creation or admission failed';
  end if;

  -- Include column grants, which survive a table-level REVOKE.
  foreach v_role in array array['anon','authenticated'] loop
    if has_any_column_privilege(v_role,'public.early_access_signups','INSERT,SELECT')
       or has_any_column_privilege(v_role,'public.early_access_privacy_requests','INSERT,SELECT')
       or has_any_column_privilege(v_role,'private.approved_member_emails','SELECT,INSERT,UPDATE')
       or has_any_column_privilege(v_role,'public.memberships','INSERT,UPDATE')
       or has_any_column_privilege(v_role,'public.releases','INSERT,UPDATE')
       or has_table_privilege(v_role,'public.releases','DELETE')
       or has_table_privilege(v_role,'public.spaces','DELETE')
       or has_column_privilege(v_role,'public.spaces','parent_release_id','INSERT,UPDATE')
       or has_column_privilege(v_role,'public.materials','position','INSERT,UPDATE')
       or has_function_privilege(v_role,'private.base_approve_email(text)','EXECUTE')
       or has_function_privilege(v_role,'private.base_media_referenced(uuid,text)','EXECUTE')
       or has_function_privilege(v_role,v_form_rpc,'EXECUTE') then
      raise exception 'Excessive grants for %',v_role;
    end if;
  end loop;
  if has_any_column_privilege('anon','public.profiles','SELECT')
     or has_function_privilege('anon','public.release_space(uuid)','EXECUTE')
     or has_function_privilege('service_role','private.base_approve_email(text)','EXECUTE')
     or not has_function_privilege('service_role',v_form_rpc,'EXECUTE') then
    raise exception 'Incorrect anonymous or service grants';
  end if;

  perform set_config('role','authenticated',true);
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);
  if current_user <> 'authenticated' or auth.uid() is distinct from v_owner
     or (select count(*) from public.profiles) <> 1
     or not exists (select 1 from public.profiles where id=v_owner)
     or (select count(*) from public.memberships) <> 1 then
    raise exception 'Owner identity or self-only visibility failed';
  end if;
  update public.profiles set display_name='Owner' where id=v_owner;
  if not found then raise exception 'Owner cannot update own profile'; end if;
  update public.profiles set display_name='Forbidden' where id=v_guest;
  if found then raise exception 'Owner updated another profile'; end if;

  insert into public.spaces(owner_id,title,visibility)
  values(v_owner,'Private fixture','private') returning id into v_space;
  insert into public.materials(space_id,type,title,body)
  values(v_space,'note','Original','Before release') returning id into v_note;
  v_path := v_space::text || '/' || gen_random_uuid()::text || '.webp';
  if private.base_media_read_permitted(v_path) is not false
     or private.base_media_delete_permitted(v_path) is not true then
    raise exception 'Incorrect orphan media permissions';
  end if;
  insert into public.materials(space_id,type,title,storage_path)
  values(v_space,'image','Fixture image',v_path);
  if private.base_media_read_permitted(v_path) is not true
     or private.base_media_delete_permitted(v_path) is not false then
    raise exception 'Incorrect working media permissions';
  end if;

  v_release := public.release_space(v_space);
  select snapshot into strict v_snapshot from public.releases
  where id=v_release and space_id=v_space and version=1;
  delete from public.materials where storage_path=v_path;
  if not found or private.base_media_read_permitted(v_path) is not true
     or private.base_media_delete_permitted(v_path) is not false then
    raise exception 'Release did not retain media protection';
  end if;
  begin
    update public.releases set snapshot='{}'::jsonb where id=v_release;
    raise exception 'Direct release update succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.releases where id=v_release;
    raise exception 'Direct release deletion succeeded';
  exception when insufficient_privilege then null;
  end;

  perform set_config('role','anon',true);
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims','{"role":"anon"}',true);
  if current_user <> 'anon' or auth.uid() is not null
     or exists (select 1 from public.spaces)
     or exists (select 1 from public.materials)
     or exists (select 1 from public.releases)
     or private.base_media_read_permitted(v_path) is not false then
    raise exception 'Anonymous private access';
  end if;
  begin
    perform 1 from public.profiles;
    raise exception 'Anonymous profile query succeeded';
  exception when insufficient_privilege then null;
  end;

  perform set_config('role','authenticated',true);
  perform set_config('request.jwt.claim.sub',v_pending::text,true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub',v_pending,'role','authenticated')::text,true);
  if auth.uid() is distinct from v_pending
     or not exists (select 1 from public.memberships where user_id=v_pending and status='pending')
     or exists (select 1 from public.spaces) then
    raise exception 'Pending membership isolation failed';
  end if;
  begin
    insert into public.spaces(owner_id,title) values(v_pending,'Forbidden');
    raise exception 'Pending member created a Space';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',v_guest::text,true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub',v_guest,'role','authenticated')::text,true);
  if auth.uid() is distinct from v_guest or exists (select 1 from public.spaces)
     or exists (select 1 from public.materials) or exists (select 1 from public.releases)
     or exists (select 1 from public.profiles where id<>v_guest) then
    raise exception 'Uninvited guest accessed private data';
  end if;

  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);
  begin
    perform public.invite_space_collaborator(v_space,'pending@example.invalid');
    raise exception 'Pending invitation succeeded';
  exception when invalid_parameter_value then null;
  end;
  perform public.invite_space_collaborator(v_space,'guest@example.invalid');

  perform set_config('request.jwt.claim.sub',v_guest::text,true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub',v_guest,'role','authenticated')::text,true);
  update public.materials set body='After release' where id=v_note;
  if not found or not exists (select 1 from public.spaces where id=v_space)
     or private.base_media_read_permitted(v_path) is not true then
    raise exception 'Collaborator access failed';
  end if;
  begin
    perform public.release_space(v_space);
    raise exception 'Collaborator published a release';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);
  if public.base_revoke_collaborator(v_space,'guest@example.invalid') is not true then
    raise exception 'Owner revocation failed';
  end if;
  perform set_config('request.jwt.claim.sub',v_guest::text,true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub',v_guest,'role','authenticated')::text,true);
  update public.materials set body='Forbidden' where id=v_note;
  if found or exists (select 1 from public.spaces) or exists (select 1 from public.materials)
     or exists (select 1 from public.releases) or private.base_media_read_permitted(v_path) is not false then
    raise exception 'Revoked collaborator retained access';
  end if;

  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);
  update public.spaces set visibility='public' where id=v_space;
  if not found then raise exception 'Owner cannot publish Space'; end if;
  perform set_config('role','anon',true);
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims','{"role":"anon"}',true);
  if not exists (select 1 from public.spaces where id=v_space)
     or not exists (select 1 from public.materials where id=v_note and body='After release')
     or not exists (select 1 from public.releases where id=v_release and snapshot=v_snapshot)
     or private.base_media_read_permitted(v_path) is not true then
    raise exception 'Public visibility or release immutability failed';
  end if;
end;
$$;

rollback;
