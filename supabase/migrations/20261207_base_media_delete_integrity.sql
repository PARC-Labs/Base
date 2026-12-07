-- Base media hardening: only referenced media may be read, and working
-- materials or immutable releases prevent direct Storage object deletion.
-- Failed uploads with no references remain eligible for cleanup.
create or replace function private.base_media_referenced(
 v_space_id uuid,target_name text
) returns boolean
language sql stable security definer set search_path = '' as $$
 select
  exists(
   select 1 from public.materials m
   where m.space_id=v_space_id and m.storage_path=target_name
  ) or exists(
   select 1 from public.releases r
   where r.space_id=v_space_id and exists(
    select 1 from jsonb_array_elements(
     case when jsonb_typeof(r.snapshot->'materials')='array'
       then r.snapshot->'materials' else '[]'::jsonb end
    ) as item
    where item->>'storage_path'=target_name
   )
  );
$$;
-- Called only by the controlled, security-definer policy helpers.
revoke all on function private.base_media_referenced(uuid,text)
 from public,anon,authenticated,service_role;

create or replace function private.base_media_read_permitted(target_name text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
 actor uuid := auth.uid();
 v_space_id uuid;
begin
 if target_name is null or target_name !~
  '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](webp|pdf)$'
 then return false; end if;
 v_space_id:=split_part(target_name,'/',1)::uuid;
 return private.can_read_space(v_space_id,actor)
  and private.base_media_referenced(v_space_id,target_name);
end;
$$;
revoke all on function private.base_media_read_permitted(text)
 from public,anon,authenticated,service_role;
grant execute on function private.base_media_read_permitted(text)
 to anon,authenticated;

create or replace function private.base_media_delete_permitted(target_name text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
 actor uuid := auth.uid();
 v_space_id uuid;
begin
 if actor is null or target_name is null or target_name !~
  '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](webp|pdf)$'
 then return false; end if;
 v_space_id:=split_part(target_name,'/',1)::uuid;
 return private.can_edit_space(v_space_id,actor)
  and not private.base_media_referenced(v_space_id,target_name);
end;
$$;
revoke all on function private.base_media_delete_permitted(text)
 from public,anon,authenticated,service_role;
grant execute on function private.base_media_delete_permitted(text)
 to authenticated;

drop policy if exists base_media_read on storage.objects;
create policy base_media_read on storage.objects
 for select to anon,authenticated
 using (
  bucket_id='base-media'
  and private.base_media_read_permitted(name)
 );

-- Supabase Storage's delete route requires SELECT as well as DELETE.
-- This additional SELECT is valid only during Storage DELETE operations, not
-- for browsing, signing, downloading, or listing orphan uploads.
drop policy if exists base_media_orphan_cleanup_select on storage.objects;
create policy base_media_orphan_cleanup_select on storage.objects
 for select to authenticated
 using (
  bucket_id='base-media'
  and storage.allow_any_operation(array['object.delete','object.delete_many'])
  and private.base_media_delete_permitted(name)
 );

drop policy if exists base_media_delete on storage.objects;
create policy base_media_delete on storage.objects
 for delete to authenticated
 using (
  bucket_id='base-media'
  and private.base_media_delete_permitted(name)
 );
