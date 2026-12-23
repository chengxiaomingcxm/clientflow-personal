-- Only install in the personal environment. RPC is the sole write boundary.
create table public.company_records (
 user_id uuid not null references auth.users on delete cascade,
 external_id text not null,
 id uuid not null default gen_random_uuid() unique,
 data jsonb not null,
 revision integer not null default 1,
 primary key(user_id,external_id),
 check(external_id ~ '^(OTI-[0-9]+|UK00[12])$' and external_id=data->>'key')
);
create table public.enrichment_batches (
 user_id uuid not null references auth.users on delete cascade,
 id uuid not null,
 simulated boolean not null,
 created_at timestamptz not null default now(),
 members text[] not null,
 primary key(user_id,id)
);
create table public.enrichment_items (
 user_id uuid not null,
 batch_id uuid not null,
 external_id text not null,
 snapshot jsonb not null,
 review jsonb,
 history jsonb not null default '[]',
 applied integer,
 undone boolean not null default false,
 primary key(user_id,batch_id,external_id),
 foreign key(user_id,batch_id) references public.enrichment_batches on delete cascade,
 foreign key(user_id,external_id) references public.company_records on delete cascade
);
alter table public.company_records enable row level security;
alter table public.enrichment_batches enable row level security;
alter table public.enrichment_items enable row level security;
revoke all on public.company_records,public.enrichment_batches,public.enrichment_items from anon,authenticated;
create policy directory_owner on public.company_records for select using(user_id=auth.uid());
create policy batch_owner on public.enrichment_batches for select using(user_id=auth.uid());
create policy item_owner on public.enrichment_items for select using(user_id=auth.uid());

create function public.directory_request(payload jsonb) returns jsonb language plpgsql security definer
set search_path='' as $$
declare
 owner_id uuid:=auth.uid();
 op text:=payload->>'op';
 bid uuid:=(payload->>'batch')::uuid;
 k text:=payload->>'key';
 doc jsonb;
 old_row public.company_records%rowtype;
 job public.enrichment_batches%rowtype;
 item public.enrichment_items%rowtype;
 result jsonb;
 fields jsonb;
 decision text;
 changed integer:=0;
 conflicts text[]:='{}';
begin
 if owner_id is null then raise exception 'Unauthorized'; end if;
 if op='list' then
 with filtered as (
 select external_id,data,revision from public.company_records
 where user_id=owner_id
 and (coalesce(payload->>'all','')='yes' or (external_id like 'OTI-%' and (coalesce(data->>'verified','')='' or payload->>'status' in ('已确认官网','已确认邮箱')) and coalesce(data#>>'{fields,跟进状态}','') !~* '勿联系|拒联|不再联系|禁止联系|do not contact'))
 and (coalesce(payload->>'country','')='' or coalesce(data#>>'{raw,Nation}','') ilike '%'||(payload->>'country')||'%' or data#>>'{fields,国家}' ilike '%'||(payload->>'country')||'%')
 and concat_ws(' ',external_id,data#>>'{fields,公司名称}',data#>>'{fields,城市}',data#>>'{raw,City}',data#>>'{raw,State}') ilike '%'||coalesce(payload->>'q','')||'%'
 and (coalesce(payload->>'status','')='' or coalesce(data->>'verified','未核验')=payload->>'status')
 and (coalesce(payload->>'missing','')='' or coalesce(data->'fields'->>(payload->>'missing'),'')='')
 and (coalesce(payload->>'license','')='' or case when payload->>'license'='both' then data#>>'{raw,NVOCC}'='NVOCC' and data#>>'{raw,FF}'='FF' else data->'raw'->>(payload->>'license')=payload->>'license' end)
 )
 select jsonb_build_object('total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(t)) from (select data,revision from filtered order by external_id limit least(500,coalesce((payload->>'size')::int,50)) offset coalesce((payload->>'offset')::int,0)) t),'[]')) into result;
 return result;
 elsif op='clients' then
 return coalesce((select jsonb_agg(to_jsonb(t)) from (select id,name,company,phone,notes from public.clients where user_id=owner_id order by id limit 500 offset coalesce((payload->>'offset')::int,0)) t),'[]');
 elsif op='batches' then
 return coalesce((select jsonb_agg(to_jsonb(b) order by created_at desc) from public.enrichment_batches b where user_id=owner_id),'[]');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,1));
 if op='import' then
 for doc in select value from jsonb_array_elements(payload->'rows') loop
 k:=doc->>'key';
 if doc->>'client' is not null and not exists(select 1 from public.clients where user_id=owner_id and id=(doc->>'client')::uuid) then raise exception 'Invalid client';end if;
 select * into old_row from public.company_records where user_id=owner_id and external_id=k;
 if coalesce(old_row.revision,0)<>(doc->>'version')::int then raise exception '请刷新导入预览';end if;
 if doc::text ~* '\.example\.invalid' then raise exception '模拟数据不能导入'; end if;
 doc:=doc-'version'-'verified';
 if old_row.id is null then
 insert into public.company_records(user_id,external_id,data) values(owner_id,k,doc);
 else
 select coalesce(jsonb_object_agg(key,value),'{}') into fields from jsonb_each_text(old_row.data->'fields') where value<>'';
 if doc#>>'{fields,跟进状态}' ~* '勿联系|拒联|不再联系|禁止联系|do not contact' then
 fields:=fields-'跟进状态';
 end if;
 doc:=doc||old_row.data||jsonb_build_object('raw',doc->'raw','fields',(doc->'fields')||fields,
 'logs',(old_row.data->'logs')||coalesce((select jsonb_agg(value) from jsonb_array_elements(doc->'logs') where not (old_row.data->'logs') @> jsonb_build_array(value)),'[]'));
 update public.company_records set data=doc,revision=revision+1 where user_id=owner_id and external_id=k and data<>doc;
 end if;
 end loop;
 return 'true';
 elsif op='create' then
 insert into public.enrichment_batches(user_id,id,simulated,members) values(owner_id,bid,(payload->>'simulated')::boolean,array(select jsonb_array_elements_text(payload->'members'))) returning * into job;
 if cardinality(job.members) not between 1 and 50 then raise exception '限选 1–50 家';end if;
 insert into public.enrichment_items(user_id,batch_id,external_id,snapshot)
 select owner_id,bid,external_id,data||jsonb_build_object('version',revision) from public.company_records where user_id=owner_id and external_id=any(job.members) and external_id like 'OTI-%' and coalesce(data#>>'{fields,跟进状态}','') !~* '勿联系|拒联|不再联系|禁止联系|do not contact';
 get diagnostics changed=row_count;
 if changed<>cardinality(job.members) then raise exception '选中项包含样本、拒联或无效记录';end if;
 return 'true';
 end if;
 select * into strict job from public.enrichment_batches where user_id=owner_id and id=bid;
 if op='review' then
 select * into strict item from public.enrichment_items where user_id=owner_id and batch_id=bid and external_id=k;
 if item.undone or item.review is distinct from nullif(payload->'previous','null') then raise exception '记录已变化，请重新打开批次';end if;
 doc:=payload->'review';
 decision:=doc->>'decision';
 if item.review->>'decision' in ('已确认官网','已确认邮箱') and decision<>'已确认邮箱' then raise exception '已写回';end if;
 if decision='已确认邮箱' and (item.review->>'decision' is distinct from '已确认官网' or item.review->'candidate' is distinct from doc->'candidate') then raise exception '请先确认官网'; end if;
 if decision in ('已确认官网','已确认邮箱') and not job.simulated then
 if coalesce(doc#>>'{candidate,evidence}','') !~ '^https?://' or
 (decision='已确认邮箱' and (coalesce(doc->>'email','') not like '%@%' or coalesce(doc->>'source','') !~ '^https?://')) or
 coalesce(doc#>>'{candidate,url}','') !~ '^https?://' or doc::text ~* '\.invalid([/:"]|$)' then raise exception '模拟资料不可写回'; end if;
 fields:=case when decision='已确认官网' then jsonb_build_object('官网',doc#>>'{candidate,url}','核验日期',current_date) else jsonb_build_object('公开商务邮箱',doc->>'email') end;
 update public.company_records set data=data||jsonb_build_object('fields',(data->'fields')||fields,'verified',decision),revision=revision+1
 where user_id=owner_id and external_id=k and revision=coalesce(item.applied,(item.snapshot->>'version')::int)
 and coalesce(data->'fields'->>(case when decision='已确认官网' then '官网' else '公开商务邮箱' end),'') in ('',coalesce(fields->>'官网',fields->>'公开商务邮箱'))
 returning revision into item.applied;
 if not found then raise exception '已有人工值或版本冲突，请重新核对';end if;
 end if;
 update public.enrichment_items set history=case when review is null then history else history||jsonb_build_array(review) end,review=doc,applied=item.applied where user_id=owner_id and batch_id=bid and external_id=k;
 elsif op='undo' then
 for item in select * from public.enrichment_items where user_id=owner_id and batch_id=bid and not undone loop
 if item.applied is not null then
 update public.company_records set data=item.snapshot-'version',revision=revision+1 where user_id=owner_id and external_id=item.external_id and revision=item.applied;
 if not found then conflicts:=array_append(conflicts,item.external_id);continue;end if;
 end if;
 update public.enrichment_items set undone=true where user_id=owner_id and batch_id=bid and external_id=item.external_id;
 end loop;
 return to_jsonb(conflicts);
 elsif op<>'items' then raise exception 'Invalid operation';end if;
 return (select jsonb_agg(to_jsonb(i) order by external_id) from public.enrichment_items i where user_id=owner_id and batch_id=bid);
end $$;
revoke all on function public.directory_request(jsonb) from public,anon;
grant execute on function public.directory_request(jsonb) to authenticated;
