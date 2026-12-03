-- Run after the Supabase shim and migrations in a disposable database.
begin;
insert into auth.users(id) values ('af8e5a4c-fcca-4904-aa79-873c37a4f22c');
set local role authenticated;
set local request.jwt.claim.sub = 'af8e5a4c-fcca-4904-aa79-873c37a4f22c';
select public.hw_stairs_submit('Public harbour stairs', '', null, 179.999, 2) as new_id \gset
do $$
begin
  if has_table_privilege('public.hw_shared_stairs','select') then
    raise exception 'Submitter records are directly visible';
  end if;
  if (select count(*) from public.hw_stairs_mine() where status = 'pending') <> 1 then
    raise exception 'Missing pending status';
  end if;
  if exists (select 1 from public.hw_stairs_visible(179,1,-179,3)) then
    raise exception 'Pending submission is public';
  end if;
  begin
    perform public.hw_stairs_submit('Duplicate staircase', '', 20, 179.99901, 2);
    raise exception 'Duplicate was accepted';
  exception when raise_exception then
    if sqlerrm <> 'A staircase within 12 metres is already submitted.' then raise; end if;
  end;
end;
$$;
reset role;
update public.hw_shared_stairs set status = 'approved' where id = :'new_id';
set local role anon;
do $$
begin
  if (select count(*) from public.hw_stairs_visible(179,1,-179,3) where steps is null) <> 1 then
    raise exception 'Approved stop with unknown step count missing across the antimeridian';
  end if;
  if exists (select 1 from public.hw_stairs_visible(100,1,-100,3)) then
    raise exception 'Broad viewport was accepted';
  end if;
  if has_function_privilege('public.hw_stairs_report(uuid,text)','execute') then
    raise exception 'Anonymous report is permitted';
  end if;
end;
$$;
reset role;
set local role authenticated;
select public.hw_stairs_report(:'new_id','incorrect');
select public.hw_stairs_report(:'new_id','inaccessible');
reset role;
do $$
begin
  if (select count(*) from public.hw_shared_stair_reports) <> 1 then
    raise exception 'Duplicate report was persisted';
  end if;
end;
$$;
set local role authenticated;
select public.hw_world_stairs_submit('3094667c-ed64-42fc-b676-622e29e29b70','Park stairs','',25,101.1234,3.1234,'MODERATE',30,'/9j/2Q==');
select public.hw_world_stairs_submit('3094667c-ed64-42fc-b676-622e29e29b70','Park stairs','',25,101.1234,3.1234,'MODERATE',30,'/9j/2Q==');
select public.hw_stairs_tag('3094667c-ed64-42fc-b676-622e29e29b70','verified');
select public.hw_stairs_tag('3094667c-ed64-42fc-b676-622e29e29b70','wet');
set local role anon;
do $$
begin
  if (select count(*) from public.hw_world_stairs_visible(101.12,3.12,101.13,3.13)
      where steps = 25 and angle = 30 and has_photo) <> 1 then
    raise exception 'Published stair with angle and photo is missing or duplicated';
  end if;
  if not exists (select from public.hw_stairs_overview(null) where id = '3094667c-ed64-42fc-b676-622e29e29b70') then
    raise exception 'Published stair missing from the overview';
  end if;
  if public.hw_stairs_photo('3094667c-ed64-42fc-b676-622e29e29b70') <> '/9j/2Q==' then
    raise exception 'Published photo did not round-trip';
  end if;
  if public.hw_stairs_tags('3094667c-ed64-42fc-b676-622e29e29b70') <> array['wet']::text[] then
    raise exception 'The public condition should reflect the latest tag from each reporter';
  end if;
  if not exists(select from public.hw_stairs_point('3094667c-ed64-42fc-b676-622e29e29b70') where steps=25 and angle=30 and has_photo) then
    raise exception 'A shared link should resolve a published stair without viewport search';
  end if;
  if has_table_privilege('hw_private.stair_conditions','select') or has_function_privilege('public.hw_stairs_tag(uuid,text)','execute') then
    raise exception 'An anonymous visitor can read raw reports or submit a tag';
  end if;
end $$;
rollback;
