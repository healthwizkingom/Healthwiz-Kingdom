create function hw_private.stair_catalog(own_only boolean, search_text text, page_no integer)
returns table(id uuid,name text,notes text,steps integer,lng double precision,lat double precision,intensity text,angle double precision,status text,owned boolean,revision text)
language sql stable security definer set search_path='' as $$
select t.id,t.name,t.notes,t.steps,extensions.st_x(t.position),extensions.st_y(t.position),t.intensity,t.angle,t.status,
coalesce(t.submitter=auth.uid(),false),case when t.submitter=auth.uid() then t.xmin::text end
from public.hw_shared_stairs t
where (case when own_only then auth.uid() is not null and t.submitter=auth.uid() else t.status='approved' end)
and strpos(lower(t.name),lower(left(trim(coalesce(search_text,'')),100)))>0
order by t.created_at desc,t.id limit 21 offset least(100000,greatest(0,page_no))*20
$$;
create function public.hw_stairs_catalog(own_only boolean,search_text text,page_no integer)
returns table(id uuid,name text,notes text,steps integer,lng double precision,lat double precision,intensity text,angle double precision,status text,owned boolean,revision text)
language sql stable security invoker set search_path='' as $$ select * from hw_private.stair_catalog(own_only,search_text,page_no) $$;
create function hw_private.revise_stair(stop uuid,expected text,label text,details text,count_steps integer,difficulty text,slope double precision,x double precision,y double precision)
returns boolean language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); p extensions.geometry; oldpos extensions.geometry;
begin
 if me is null then raise exception 'Sign in required'; end if;
 if label is null or length(trim(label)) not between 3 and 100 or length(coalesce(details,''))>500
 or count_steps not between 1 and 1000 or difficulty not in ('MILD','MODERATE','VIGOROUS')
 or slope<=0 or slope>=90 or x is null or y is null or x not between -180 and 180 or y not between -85.05 and 85.05 then raise exception 'Invalid fields'; end if;
 perform pg_advisory_xact_lock(231105159);
 select t.position into oldpos from public.hw_shared_stairs t where t.id=stop and t.submitter=me and t.xmin::text=expected and t.status in ('approved','pending') for update;
 if not found then return false; end if;
 p:=extensions.st_setsrid(extensions.st_makepoint(x,y),4326);
 if not extensions.st_equals(oldpos,p) and exists(select 1 from public.hw_shared_stairs t where t.id<>stop and t.status<>'rejected' and extensions.st_dwithin(t.position::extensions.geography,p::extensions.geography,12)) then raise exception 'Duplicate staircase'; end if;
 update public.hw_shared_stairs t set name=trim(label),notes=trim(coalesce(details,'')),steps=count_steps,intensity=difficulty,angle=slope,position=p where t.id=stop and t.submitter=me;
 return found;
end $$;
create function public.hw_stairs_revise(stop uuid,expected text,label text,details text,count_steps integer,difficulty text,slope double precision,x double precision,y double precision)
returns boolean language sql security invoker set search_path='' as $$select hw_private.revise_stair(stop,expected,label,details,count_steps,difficulty,slope,x,y)$$;
revoke all on function hw_private.stair_catalog(boolean,text,integer) from public,anon,authenticated;
grant execute on function hw_private.stair_catalog(boolean,text,integer) to anon,authenticated;
revoke all on function public.hw_stairs_catalog(boolean,text,integer) from public,anon,authenticated;
grant execute on function public.hw_stairs_catalog(boolean,text,integer) to anon,authenticated;
revoke all on function hw_private.revise_stair(uuid,text,text,text,integer,text,double precision,double precision,double precision) from public,anon,authenticated;
grant execute on function hw_private.revise_stair(uuid,text,text,text,integer,text,double precision,double precision,double precision) to authenticated;
revoke all on function public.hw_stairs_revise(uuid,text,text,text,integer,text,double precision,double precision,double precision) from public,anon,authenticated;
grant execute on function public.hw_stairs_revise(uuid,text,text,text,integer,text,double precision,double precision,double precision) to authenticated;
