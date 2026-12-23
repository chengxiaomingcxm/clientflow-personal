-- One worker per account. A lost response never refunds a reserved request.
create table public.oti_runs (
 user_id uuid not null, batch_id uuid not null,
 status text not null default 'ready',
 tasks jsonb not null default '{}',
 requests integer not null default 0 check(requests between 0 and 150),
 hits integer not null default 0,
 ceiling integer not null default 150 check(ceiling between 0 and 150),
 price numeric, lease uuid, expires timestamptz,
 primary key(user_id,batch_id),
 foreign key(user_id,batch_id) references public.enrichment_batches on delete cascade
);
create table public.oti_cache (
 user_id uuid references auth.users on delete cascade,
 token text, result jsonb not null, expires timestamptz not null,
 primary key(user_id,token)
);
alter table public.oti_runs enable row level security;
alter table public.oti_cache enable row level security;
revoke all on public.oti_runs,public.oti_cache from anon,authenticated;

create function public.oti_step(owner_id uuid,bid uuid,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 op text:=payload->>'op';
 k text:=payload->>'key';
 job public.oti_runs%rowtype;
 cached jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,1));
 if not exists(select 1 from public.enrichment_batches where user_id=owner_id and id=bid and not simulated)
 then raise exception 'Invalid batch'; end if;
 if op='preview' then
 return (select count(*) from public.oti_cache where user_id=owner_id and expires>now()
 and token in (select jsonb_array_elements_text(payload->'tokens')))::text::jsonb;
 end if;
 insert into public.oti_runs(user_id,batch_id) values(owner_id,bid) on conflict do nothing;
 select * into strict job from public.oti_runs where user_id=owner_id and batch_id=bid;
 if op='status' then return to_jsonb(job)-'lease'; end if;
 if op='start' and job.status='ready' then
 job.price:=(payload->>'price')::numeric;
 job.ceiling:=(payload->>'ceiling')::integer;
 job.status:='running';
 elsif op='pause' and job.status='running' then job.status:='paused';
 elsif op='resume' and job.status='paused' then job.status:='running';
 elsif op='cancel' then job.status:='cancelled';job.lease:=null;
 elsif op='retry' and job.status='done' then
 select coalesce(jsonb_object_agg(key,case when value->>'state'='failed'
 then value||'{"state":"pending","error":"","wait":0,"failures":0}'::jsonb||jsonb_build_object('queue',coalesce(value->'retryUrls','[]'::jsonb),'retryUrls','[]'::jsonb) else value end),'{}')
 into job.tasks from jsonb_each(job.tasks);
 job.status:='running';
 elsif op='claim' then
 if job.status<>'running' or exists(select 1 from public.oti_runs where user_id=owner_id and lease is not null and expires>now()) then return null;end if;
 job.lease:=gen_random_uuid();job.expires:=now()+interval '80 seconds';
 elsif op in ('reserve','finish','cache','done') then
 if job.lease is null or job.lease is distinct from (payload->>'lease')::uuid or job.expires<now() then raise exception 'Expired lease';end if;
 if op='done' then job.status:='done';job.lease:=null;
 else
 if not exists(select 1 from public.enrichment_items i join public.company_records c using(user_id,external_id)
 where i.user_id=owner_id and i.batch_id=bid and i.external_id=k and not i.undone and i.review is null
 and c.revision=(i.snapshot->>'version')::integer and coalesce(c.data#>>'{fields,跟进状态}','') !~* '勿联系|拒联|不再联系|禁止联系|do not contact')
 then
   if op='reserve' then return '{"stale":true}';end if;
   update public.oti_runs set lease=null,tasks=jsonb_set(tasks,array[k],coalesce(tasks->k,'{}')||'{"state":"资料已变化"}'::jsonb)
   where user_id=owner_id and batch_id=bid;
   return (select to_jsonb(r)-'lease' from public.oti_runs r where user_id=owner_id and batch_id=bid);
 end if;
 if op='reserve' then
 if job.status<>'running' then return null;end if;
 select result into cached from public.oti_cache where user_id=owner_id and token=payload->>'token' and expires>now();
 if cached is not null then job.hits:=job.hits+1;
 elsif payload->>'kind'='search' then
 if job.requests>=job.ceiling or coalesce((job.tasks->k->>'calls')::int,0)>=3 then return '{"blocked":true}';end if;
 job.requests:=job.requests+1;
 job.tasks:=jsonb_set(job.tasks,array[k],coalesce(job.tasks->k,'{}')||jsonb_build_object('calls',coalesce((job.tasks->k->>'calls')::int,0)+1));
 end if;
 elsif op='cache' then
 delete from public.oti_cache where user_id=owner_id and expires<=now();
 insert into public.oti_cache values(owner_id,payload->>'token',payload->'result',now()+interval '7 days')
 on conflict(user_id,token) do update set result=excluded.result,expires=excluded.expires;
 return 'true';
 else
 job.tasks:=jsonb_set(job.tasks,array[k],(payload->'task')||jsonb_build_object('calls',coalesce((job.tasks->k->>'calls')::int,0)));
 job.lease:=null;
 end if;
 end if;
 else raise exception 'Invalid transition';end if;
 update public.oti_runs set status=job.status,tasks=job.tasks,requests=job.requests,hits=job.hits,
 ceiling=job.ceiling,price=job.price,lease=job.lease,expires=job.expires where user_id=owner_id and batch_id=bid;
 if op='reserve' then return jsonb_build_object('cached',cached);end if;
 if op='claim' then return to_jsonb(job);end if;
 return to_jsonb(job)-'lease';
end $$;
revoke all on function public.oti_step(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.oti_step(uuid,uuid,jsonb) to service_role;
