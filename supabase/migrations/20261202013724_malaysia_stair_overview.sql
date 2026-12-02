-- A narrow index of public locations for client-side clustering on the globe.
-- Receivers page by the primary key and fetch descriptions and photos on demand.
create or replace function hw_private.malaysia_stairs(after_id uuid)
returns table (id uuid,name text,lng double precision,lat double precision,intensity text)
language sql stable security definer set search_path='' as $$
  select t.id,t.name,extensions.st_x(t.position),extensions.st_y(t.position),t.intensity
    from public.hw_shared_stairs t where t.status='approved'
    and (after_id is null or t.id>after_id)
    and (t.position operator(extensions.&&) extensions.st_makeenvelope(99.5,1.2,104.7,6.8,4326)
      or t.position operator(extensions.&&) extensions.st_makeenvelope(109.4,.8,119.5,7.5,4326))
    order by t.id limit 500
$$;
create or replace function public.hw_stairs_overview(after_id uuid)
returns table(id uuid,name text,lng double precision,lat double precision,intensity text)
language sql stable security invoker set search_path='' as $$ select * from hw_private.malaysia_stairs(after_id) $$;
revoke all on function hw_private.malaysia_stairs, public.hw_stairs_overview from public, anon, authenticated;
grant execute on function hw_private.malaysia_stairs, public.hw_stairs_overview to anon, authenticated;
