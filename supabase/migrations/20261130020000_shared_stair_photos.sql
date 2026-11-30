create table if not exists public.hw_shared_stair_photos (
  stair_id uuid primary key references public.hw_shared_stairs(id) on delete cascade,
  jpeg bytea not null check (octet_length(jpeg) between 4 and 360000
    and substring(jpeg from 1 for 3) = decode('ffd8ff','hex'))
);
alter table public.hw_shared_stair_photos enable row level security;
revoke all on public.hw_shared_stair_photos from public, anon, authenticated;

create or replace function public.hw_photo_stairs_submit(label text, details text, count_steps integer,
    lng double precision, lat double precision, intensity text, photo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare stop_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to submit.'; end if;
  if length(photo) > 480000 then raise exception 'The photo is too large.'; end if;
  stop_id := public.hw_rated_stairs_submit(label, details, count_steps, lng, lat, intensity);
  if photo is not null then
    insert into public.hw_shared_stair_photos(stair_id,jpeg) values (stop_id,decode(photo,'base64'));
  end if;
  return stop_id;
end;
$$;

create or replace function public.hw_stairs_photo(stop uuid)
returns text language sql stable security definer set search_path = '' as $$
  select replace(encode(p.jpeg,'base64'),chr(10),'')
  from public.hw_shared_stair_photos p
  join public.hw_shared_stairs s on s.id = p.stair_id
  where p.stair_id = stop and s.status = 'approved'
$$;

revoke execute on function public.hw_photo_stairs_submit(text,text,integer,double precision,double precision,text,text),
  public.hw_stairs_photo(uuid) from public, anon, authenticated;
grant execute on function public.hw_photo_stairs_submit(text,text,integer,double precision,double precision,text,text) to authenticated;
grant execute on function public.hw_stairs_photo(uuid) to anon, authenticated;
