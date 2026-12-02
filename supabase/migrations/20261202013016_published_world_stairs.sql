-- Older clients promise review. Only publish submissions made through the new form.
alter table public.hw_shared_stairs alter column status set default 'approved',
  add column if not exists angle double precision check (angle > 0 and angle < 90);
create or replace function public.hw_stairs_submit(label text, details text, count_steps integer, lng double precision, lat double precision)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p extensions.geometry;
  result uuid;
begin
  if me is null then raise exception 'Sign in to submit.'; end if;
  if label is null or char_length(btrim(label)) not between 3 and 100
    or char_length(coalesce(details,'')) > 500 or lng is null or lat is null
    or lng not between -180 and 180 or lat not between -85.05 and 85.05 then
    raise exception 'Check the name, notes and coordinates.';
  end if;
  p := extensions.st_setsrid(extensions.st_makepoint(lng,lat),4326);
  -- Serialize duplicate checks so simultaneous submissions cannot bypass them.
  perform pg_advisory_xact_lock(231105159);
  if (select count(*) from public.hw_shared_stairs where submitter = me and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Daily submission limit reached.';
  end if;
  if exists (select 1 from public.hw_shared_stairs t where t.status <> 'rejected'
    and extensions.st_dwithin(t.position::extensions.geography,p::extensions.geography,12)) then
    raise exception 'A staircase within 12 metres is already submitted.';
  end if;
  insert into public.hw_shared_stairs (submitter,name,notes,steps,position,status)
  values (me,btrim(label),btrim(coalesce(details,'')),count_steps,p,'pending') returning id into result;
  return result;
end;
$$;


create schema if not exists hw_private;
grant usage on schema hw_private to anon, authenticated;

create or replace function hw_private.publish_stair(stop uuid, label text, details text, count_steps integer,
  lng double precision, lat double precision, intensity text, angle double precision, photo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare inserted uuid;
begin
  if auth.uid() is null or stop is null then raise exception 'Sign in to publish.'; end if;
  perform pg_advisory_xact_lock(231105159);
  if exists(select from public.hw_shared_stairs s where s.id=stop and s.submitter=auth.uid()) then return stop; end if;
  if length(photo)>480000 then raise exception 'Photo is too large.'; end if;
  inserted := public.hw_rated_stairs_submit(label,details,count_steps,lng,lat,intensity);
  update public.hw_shared_stairs set id=stop, status='approved', angle=publish_stair.angle where id=inserted;
  if photo is not null then
    insert into public.hw_shared_stair_photos values (stop,decode(photo,'base64'));
  end if;
  return stop;
end $$;

create or replace function public.hw_world_stairs_submit(stop uuid,label text,details text,count_steps integer,
  lng double precision,lat double precision,intensity text,angle double precision,photo text)
returns uuid language sql security invoker set search_path='' as $$
  select hw_private.publish_stair(stop,label,details,count_steps,lng,lat,intensity,angle,photo)
$$;

create or replace function hw_private.world_stairs_visible(w double precision,s double precision,e double precision,n double precision)
returns table(id uuid,name text,notes text,steps integer,lng double precision,lat double precision,intensity text,
  angle double precision,has_photo boolean)
language sql stable security definer set search_path='' as $$
  select v.*, t.angle, p.stair_id is not null from public.hw_rated_stairs_visible(w,s,e,n) v
  join public.hw_shared_stairs t using(id) left join public.hw_shared_stair_photos p on p.stair_id=t.id
$$;
create or replace function public.hw_world_stairs_visible(w double precision,s double precision,e double precision,n double precision)
returns table(id uuid,name text,notes text,steps integer,lng double precision,lat double precision,intensity text,
  angle double precision,has_photo boolean)
language sql stable security invoker set search_path='' as $$ select * from hw_private.world_stairs_visible(w,s,e,n) $$;
revoke all on function hw_private.publish_stair, public.hw_world_stairs_submit, hw_private.world_stairs_visible, public.hw_world_stairs_visible from public, anon, authenticated;
grant execute on function hw_private.publish_stair, public.hw_world_stairs_submit to authenticated;
grant execute on function hw_private.world_stairs_visible, public.hw_world_stairs_visible to anon, authenticated;
