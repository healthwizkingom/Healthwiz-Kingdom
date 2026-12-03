-- Store one recent condition per account and staircase. Only aggregate labels
-- are exposed. Reporters and timestamps remain in the private schema.
create schema if not exists hw_private;
create table if not exists hw_private.stair_conditions (
  stair_id uuid not null references public.hw_shared_stairs on delete cascade,
  reporter_id uuid not null references auth.users on delete cascade,
  condition text not null check (condition in ('verified','wet','closed')),
  updated_at timestamptz not null default now(),
  primary key (stair_id, reporter_id)
);
alter table hw_private.stair_conditions enable row level security;
revoke all on hw_private.stair_conditions from public, anon, authenticated;

create or replace function hw_private.set_stair_condition(stop uuid, tag text)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in to share a status.'; end if;
  if tag is null or tag not in ('verified','wet','closed') then raise exception 'Unknown stair status.'; end if;
  if not exists (select from public.hw_shared_stairs s where s.id=stop and s.status='approved') then
    raise exception 'Published staircase unavailable.';
  end if;
  insert into hw_private.stair_conditions as c(stair_id,reporter_id,condition)
  values (stop,me,tag)
  on conflict (stair_id,reporter_id) do update set condition=excluded.condition,updated_at=now();
end $$;

create or replace function hw_private.stair_conditions_at(stop uuid)
returns text[] language sql stable security definer set search_path='' as $$
  select array(
    select distinct c.condition from hw_private.stair_conditions c
    join public.hw_shared_stairs s on s.id=c.stair_id and s.status='approved'
    where c.stair_id=stop and c.updated_at > now() - case c.condition
      when 'wet' then interval '1 day' when 'closed' then interval '7 days' else interval '180 days' end
  )
$$;

create or replace function hw_private.stair_point(stop uuid)
returns table(id uuid,name text,notes text,steps integer,lng double precision,lat double precision,intensity text,
  angle double precision,has_photo boolean)
language sql stable security definer set search_path='' as $$
  select t.id,t.name,t.notes,t.steps,extensions.st_x(t.position),extensions.st_y(t.position),t.intensity,
    t.angle,p.stair_id is not null
  from public.hw_shared_stairs t left join public.hw_shared_stair_photos p on p.stair_id=t.id
  where t.id=stop and t.status='approved'
$$;

create or replace function public.hw_stairs_tag(stop uuid, tag text)
returns void language sql security invoker set search_path='' as $$
  select hw_private.set_stair_condition(stop,tag)
$$;
create or replace function public.hw_stairs_tags(stop uuid)
returns text[] language sql stable security invoker set search_path='' as $$ select hw_private.stair_conditions_at(stop) $$;
create or replace function public.hw_stairs_point(stop uuid)
returns table(id uuid,name text,notes text,steps integer,lng double precision,lat double precision,intensity text,
  angle double precision,has_photo boolean)
language sql stable security invoker set search_path='' as $$ select * from hw_private.stair_point(stop) $$;

revoke all on function hw_private.set_stair_condition, hw_private.stair_conditions_at, hw_private.stair_point,
  public.hw_stairs_tag, public.hw_stairs_tags, public.hw_stairs_point from public, anon, authenticated;
grant execute on function hw_private.set_stair_condition, public.hw_stairs_tag to authenticated;
grant execute on function hw_private.stair_conditions_at, hw_private.stair_point, public.hw_stairs_tags,
  public.hw_stairs_point to anon, authenticated;
