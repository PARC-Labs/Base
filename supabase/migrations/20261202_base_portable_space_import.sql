-- Space Interchange v1: atomic import, caller-owned and private by construction.
-- Invoker rights preserve the existing membership and Space/material RLS policies.
begin;

create or replace function public.base_import_space(p_document jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
 actor uuid := auth.uid();
 space_data jsonb;
 source_item jsonb;
 new_space uuid;
 imported_name text;
 item_count integer;
begin
 if actor is null or not private.active_member(actor) then
  raise exception 'Active membership required' using errcode='42501';
 end if;

 if p_document is null or jsonb_typeof(p_document) <> 'object'
  or p_document->>'format' is distinct from 'org.base.space'
  or p_document->'version' is distinct from '1'::jsonb
  or jsonb_typeof(p_document->'space') is distinct from 'object'
  or jsonb_typeof(p_document->'materials') is distinct from 'array'
 then
  raise exception 'Unsupported or invalid Space document' using errcode='22023';
 end if;
 if length(p_document::text)>1500000 then
  raise exception 'Space document exceeds the allowed size' using errcode='22023';
 end if;
 item_count:=jsonb_array_length(p_document->'materials');
 if item_count>200 then
  raise exception 'Space has too many materials' using errcode='22023';
 end if;
 space_data:=p_document->'space';
 if space_data ? 'storage_path' or space_data ? 'owner_id'
  or space_data ? 'visibility' or space_data ? 'collaborators' then
  raise exception 'The portable document cannot assign owners or permissions' using errcode='22023';
 end if;

 -- The imported owner and author are derived from the verified JWT / profile.
 -- No supplied identity, source origin, visibility or collaborator fields matter.
 select coalesce(nullif(btrim(p.display_name),''),'Member') into imported_name
 from public.profiles p where p.id=actor;
 imported_name:=coalesce(imported_name,'Member');

 insert into public.spaces(owner_id,title,summary,author_name,cover_url,visibility)
 values(
  actor,space_data->>'title',coalesce(space_data->>'summary',''),
  imported_name,nullif(space_data->>'cover_url',''),'private'
 )
 returning id into new_space;

 for source_item in select value from jsonb_array_elements(p_document->'materials') as t(value)
 loop
  if jsonb_typeof(source_item)<>'object'
   or coalesce(source_item->>'type','') not in ('note','link','image','component','procedure')
   or source_item ? 'storage_path' or source_item ? 'asset_url' or source_item ? 'attachment'
  then
   raise exception 'Native attachments and unsupported materials cannot be imported as JSON' using errcode='22023';
  end if;
  insert into public.materials(space_id,type,title,url,body)
  values(
   new_space,source_item->>'type',source_item->>'title',
   nullif(source_item->>'url',''),source_item->>'body'
  );
 end loop;

 return new_space;
end;
$$;

revoke all on function public.base_import_space(jsonb) from public,anon,authenticated;
grant execute on function public.base_import_space(jsonb) to authenticated;

commit;
