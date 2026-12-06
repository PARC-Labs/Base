-- Atomic, permission-checked reordering. Material IDs, native media paths,
-- release snapshots and neighboring Spaces are never altered.
create function private.base_move_material_internal(
 target_space_id uuid, target_material_id uuid, move_direction text
) returns boolean language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 ordered_ids uuid[] := array[]::uuid[];
 item record;
 current_index int;
 adjacent_index int;
 adjacent_id uuid;
 original_position bigint;
 adjacent_position bigint;
begin
 if actor is null or move_direction is null
    or move_direction not in ('up','down')
    or not private.can_edit_space(target_space_id,actor)
 then
  raise exception 'Not authorised to reorder materials' using errcode='42501';
 end if;
 -- Lock the owning Space to serialize concurrent reorder requests. Recheck
 -- membership after acquiring the lock so revocations remain authoritative.
 perform 1 from public.spaces where id=target_space_id for update;
 if not found or not private.can_edit_space(target_space_id,actor) then
  raise exception 'Space not editable' using errcode='42501';
 end if;
 for item in
  select id from public.materials
   where space_id=target_space_id
   order by position,id for update
 loop
  ordered_ids:=array_append(ordered_ids,item.id);
 end loop;
 current_index:=array_position(ordered_ids,target_material_id);
 if current_index is null then
  raise exception 'Material unavailable in this Space' using errcode='22023';
 end if;
 adjacent_index:=current_index+case when move_direction='up' then -1 else 1 end;
 if adjacent_index < 1 or adjacent_index > array_length(ordered_ids,1) then
  return false;
 end if;
 adjacent_id:=ordered_ids[adjacent_index];
 select position into original_position from public.materials
  where id=target_material_id and space_id=target_space_id;
 select position into adjacent_position from public.materials
  where id=adjacent_id and space_id=target_space_id;
 if original_position=adjacent_position then
  raise exception 'Ambiguous material ordering' using errcode='22023';
 end if;
 update public.materials
  set position=case when id=target_material_id then adjacent_position
                    else original_position end
  where space_id=target_space_id and id in (target_material_id,adjacent_id);
 return true;
end;
$$;

create function public.base_move_material(
 target_space_id uuid,target_material_id uuid,move_direction text
) returns boolean language sql security invoker set search_path='' as $$
 select private.base_move_material_internal(target_space_id,target_material_id,move_direction);
$$;
revoke all on function private.base_move_material_internal(uuid,uuid,text),
 public.base_move_material(uuid,uuid,text) from public,anon,authenticated;
grant execute on function private.base_move_material_internal(uuid,uuid,text),
 public.base_move_material(uuid,uuid,text) to authenticated;
