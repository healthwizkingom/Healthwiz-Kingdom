create schema if not exists extensions;
create extension if not exists postgis with schema extensions;

create table if not exists public.hw_shared_stairs (
  id uuid primary key default gen_random_uuid(),
  submitter uuid references auth.users on delete set null,
  name text not null,
  notes text not null default '',
  steps integer check (steps between 1 and 1000),
  position extensions.geometry(Point,4326) not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);
create index if not exists hw_shared_stairs_position on public.hw_shared_stairs using gist (position);
create index if not exists hw_shared_stairs_distance on public.hw_shared_stairs using gist ((position::extensions.geography));
create index if not exists hw_shared_stairs_owner on public.hw_shared_stairs (submitter, created_at desc);

create table if not exists public.hw_shared_stair_reports (
  stair uuid references public.hw_shared_stairs on delete cascade,
  reporter uuid references auth.users on delete cascade,
  reason text not null check (reason in ('incorrect','inaccessible')),
  created_at timestamptz not null default now(),
  primary key (stair, reporter)
);
alter table public.hw_shared_stairs enable row level security;
alter table public.hw_shared_stair_reports enable row level security;
revoke all on public.hw_shared_stairs, public.hw_shared_stair_reports from public, anon, authenticated;

create or replace function public.hw_stairs_visible(w double precision, s double precision, e double precision, n double precision)
returns table (id uuid, name text, notes text, steps integer, lng double precision, lat double precision)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.notes, t.steps, extensions.st_x(t.position), extensions.st_y(t.position)
  from public.hw_shared_stairs t
  where w between -180 and 180 and e between -180 and 180
    and s >= -86 and n <= 86 and n-s between 0 and 2
    and (case when e >= w then e-w else 360+e-w end) between 0 and 3
    and t.status = 'approved' and (
      (e >= w and t.position operator(extensions.&&) extensions.st_makeenvelope(w,s,e,n,4326))
      or (e < w and (t.position operator(extensions.&&) extensions.st_makeenvelope(w,s,180,n,4326)
        or t.position operator(extensions.&&) extensions.st_makeenvelope(-180,s,e,n,4326)))
    )
  order by t.id limit 201;
$$;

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
  insert into public.hw_shared_stairs (submitter,name,notes,steps,position)
  values (me,btrim(label),btrim(coalesce(details,'')),count_steps,p) returning id into result;
  return result;
end;
$$;

create or replace function public.hw_stairs_mine()
returns table (id uuid, name text, status text)
language sql stable security definer set search_path = '' as $$
  select t.id,t.name,t.status from public.hw_shared_stairs t
  where t.submitter = auth.uid() order by t.created_at desc limit 50;
$$;

create or replace function public.hw_stairs_report(stop uuid, problem text)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in to report.'; end if;
  perform pg_advisory_xact_lock(hashtext(me::text), 231105159);
  if (select count(*) from public.hw_shared_stair_reports where reporter = me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Daily report limit reached.';
  end if;
  if not exists (select 1 from public.hw_shared_stairs where id = stop and status = 'approved') then
    raise exception 'This stop is no longer available.';
  end if;
  insert into public.hw_shared_stair_reports(stair,reporter,reason) values(stop,me,problem)
    on conflict (stair,reporter) do nothing;
end;
$$;

revoke execute on function public.hw_stairs_visible(double precision,double precision,double precision,double precision),
  public.hw_stairs_submit(text,text,integer,double precision,double precision),
  public.hw_stairs_report(uuid,text), public.hw_stairs_mine() from public, anon, authenticated;
grant execute on function public.hw_stairs_visible(double precision,double precision,double precision,double precision) to anon, authenticated;
grant execute on function public.hw_stairs_submit(text,text,integer,double precision,double precision),
  public.hw_stairs_report(uuid,text), public.hw_stairs_mine() to authenticated;
