alter table public.hw_shared_stairs add column if not exists intensity text
  check (intensity in ('MILD','MODERATE','VIGOROUS'));

create or replace function public.hw_rated_stairs_visible(w double precision, s double precision, e double precision, n double precision)
returns table (id uuid, name text, notes text, steps integer, lng double precision, lat double precision, intensity text)
language sql stable security definer set search_path = '' as $$
  select v.*, t.intensity from public.hw_stairs_visible(w,s,e,n) v
  join public.hw_shared_stairs t on t.id = v.id
$$;

create or replace function public.hw_rated_stairs_submit(label text, details text, count_steps integer,
    lng double precision, lat double precision, intensity text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare stop_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to submit.'; end if;
  stop_id := public.hw_stairs_submit(label, details, count_steps, lng, lat);
  update public.hw_shared_stairs t set intensity = hw_rated_stairs_submit.intensity where t.id = stop_id;
  return stop_id;
end;
$$;

revoke execute on function public.hw_rated_stairs_visible(double precision,double precision,double precision,double precision),
  public.hw_rated_stairs_submit(text,text,integer,double precision,double precision,text) from public, anon, authenticated;
grant execute on function public.hw_rated_stairs_visible(double precision,double precision,double precision,double precision) to anon, authenticated;
grant execute on function public.hw_rated_stairs_submit(text,text,integer,double precision,double precision,text) to authenticated;
