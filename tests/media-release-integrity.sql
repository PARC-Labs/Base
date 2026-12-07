-- Run in Base's SQL editor in a transaction. No rows or releases persist.
-- First apply the proposed policy migration in the same BEGIN transaction
-- for pre-deployment verification, or run after the production migration.
do $$
declare
 owner_id uuid;
 foreign_id uuid;
 target_space uuid;
 media_id uuid;
 path text;
 old_role text;
 release_id uuid;
 can_delete boolean;
 policy_text text;
begin
 select user_id into owner_id from public.memberships
 where status='active' order by user_id limit 1;
 select user_id into foreign_id from public.memberships
 where status='active' and user_id<>owner_id order by user_id limit 1;
 if owner_id is null or foreign_id is null then
  raise exception 'Two active identities are required for the media integrity check';
 end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 -- Test writes run as a real authenticated role under RLS.
 perform set_config('role','authenticated',true);
 insert into public.spaces(owner_id,title,summary,author_name,visibility)
 values(owner_id,'ZZZ_BASE_MEDIA_INTEGRITY_ROLLBACK','','Media test','private')
 returning id into target_space;
 path:=target_space::text||'/11111111-1111-4111-8111-111111111111.webp';
 insert into public.materials(space_id,type,title,storage_path)
 values(target_space,'image','Original media',path)
 returning id into media_id;
 if private.base_media_delete_permitted(path) then
  raise exception 'In-use working media was deletable';
 end if;
 if not private.base_media_read_permitted(path) then
  raise exception 'Owner cannot read a material-backed uploaded object';
 end if;
 delete from public.materials where id=media_id;
 if not private.base_media_delete_permitted(path) then
  raise exception 'Unreferenced failed upload could not be cleaned';
 end if;
 if private.base_media_read_permitted(path) then
  raise exception 'Unreferenced upload was readable';
 end if;
 perform set_config('storage.operation','object.list',true);
 if storage.allow_any_operation(array['object.delete','object.delete_many']) then
  raise exception 'Orphan file may be listed using the cleanup policy';
 end if;
 perform set_config('storage.operation','object.delete',true);
 if not storage.allow_any_operation(array['object.delete','object.delete_many']) then
  raise exception 'Single-object orphan cleanup route not recognized';
 end if;
 perform set_config('storage.operation','object.delete_many',true);
 if not storage.allow_any_operation(array['object.delete','object.delete_many']) then
  raise exception 'Batch-object orphan cleanup route not recognized';
 end if;
 perform set_config('storage.operation','object.sign',true);
 if storage.allow_any_operation(array['object.delete','object.delete_many']) then
  raise exception 'Orphan cleanup may sign a download URL';
 end if;
 perform set_config('storage.operation','',true);
 perform set_config('request.jwt.claim.sub',foreign_id::text,true);
 if private.base_media_delete_permitted(path) then
  raise exception 'Non-editor could delete another Space media';
 end if;
 if private.base_media_read_permitted(path) then
  raise exception 'Non-reader could access another private Space';
 end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 insert into public.materials(space_id,type,title,storage_path)
 values(target_space,'image','Published media',path)
 returning id into media_id;
 release_id:=public.release_space(target_space);
 if release_id is null then raise exception 'No release was created';end if;
 delete from public.materials where id=media_id;
 if private.base_media_delete_permitted(path) then
  raise exception 'Released media was deletable after removal from live Space';
 end if;
 if not private.base_media_read_permitted(path) then
  raise exception 'Owner lost access to archived media';
 end if;
 update public.spaces set visibility='public' where id=target_space;
 perform set_config('request.jwt.claim.sub',foreign_id::text,true);
 if not private.base_media_read_permitted(path) then
  raise exception 'Published released media is not publicly readable';
 end if;
 if private.base_media_delete_permitted(path) then
  raise exception 'Non-editor may delete publicly readable media';
 end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 update public.spaces set visibility='private' where id=target_space;
 if private.base_media_delete_permitted('bad-path') then
  raise exception 'Malformed object path was accepted';
 end if;
 if private.base_media_delete_permitted(null) then
  raise exception 'NULL path was accepted';
 end if;
 if has_function_privilege('anon','private.base_media_delete_permitted(text)','EXECUTE') then
  raise exception 'Anonymous direct access to integrity helper';
 end if;
 select qual into policy_text from pg_policies
 where schemaname='storage' and tablename='objects' and policyname='base_media_delete';
 if policy_text is null or position('base_media_delete_permitted' in policy_text)=0 then
  raise exception 'Storage DELETE policy does not call the protection helper';
 end if;
 select qual into policy_text from pg_policies
 where schemaname='storage' and tablename='objects' and policyname='base_media_read';
 if policy_text is null or position('base_media_read_permitted' in policy_text)=0 then
  raise exception 'Storage SELECT policy does not require material references';
 end if;
 select qual into policy_text from pg_policies
 where schemaname='storage' and tablename='objects'
  and policyname='base_media_orphan_cleanup_select';
 if policy_text is null or position('allow_any_operation' in policy_text)=0
  or position('base_media_delete_permitted' in policy_text)=0 then
  raise exception 'Orphan SELECT was not scoped to Storage deletion';
 end if;
 if has_function_privilege('anon','private.base_media_referenced(uuid,text)','EXECUTE') then
  raise exception 'Internal reference lookup callable by anonymous role';
 end if;
end;
$$;
