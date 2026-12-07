-- Prevent edits to an existing release indirectly via Storage deletion.
-- Native files remain deletable only while they have no live material or
-- historical release reference. This still allows cleaning failed uploads.
create or replace function private.base_media_delete_permitted(target_name text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
 actor uuid := auth.uid();
 v_space_id uuid;
begin
 if actor is null or target_name is null or target_name !~
  '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](webp|pdf)$'
 then
  return false;
 end if;
 v_space_id := split_part(target_name,'/',1)::uuid;
 if not private.can_edit_space(v_space_id,actor) then return false; end if;
 if exists (
  select 1 from public.materials m
  where m.space_id=v_space_id and m.storage_path=target_name
 ) then return false; end if;
 if exists (
  select 1 from public.releases r
  where r.space_id=v_space_id and exists (
   select 1 from jsonb_array_elements(
    case when jsonb_typeof(r.snapshot->'materials')='array'
      then r.snapshot->'materials' else '[]'::jsonb end
   ) as item
   where item->>'storage_path'=target_name
  )
 ) then return false; end if;
 return true;
end;
$$;

revoke all on function private.base_media_delete_permitted(text)
 from public,anon,authenticated,service_role;
grant execute on function private.base_media_delete_permitted(text)
 to authenticated;

drop policy if exists base_media_delete on storage.objects;
create policy base_media_delete on storage.objects
 for delete to authenticated
 using (
  bucket_id='base-media'
  and private.base_media_delete_permitted(name)
 );
