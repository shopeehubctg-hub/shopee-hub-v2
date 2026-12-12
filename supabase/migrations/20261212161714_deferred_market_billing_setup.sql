-- Operational registration creates a real Store before any financial data is entered.
alter table public.store_projects add column billing_company_name text
 check(billing_company_name is null or length(trim(billing_company_name)) between 1 and 240);

create index user_access_audit_operational_store_idx
 on public.user_access_audit_log(tenant_id,(result->>'id'))
 where request_payload->>'operation'='operational_storefront_create';

create function public.create_operational_storefront(
 p_tenant text,p_actor text,p_anchor_id text,p_project_name text,p_store_id text,
 p_store_name text,p_market text,p_details jsonb,p_expected_project_id uuid,p_expected_project_version bigint,p_request_id uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 actor public.customer_users;
 anchor public.stores;
 project public.store_projects;
 prior public.user_access_audit_log;
 payload jsonb;
 answer jsonb;
 previous_project uuid;
 store_name text:=regexp_replace(trim(coalesce(p_store_name,'')),'[[:space:]]+',' ','g');
 project_name text:=regexp_replace(trim(coalesce(p_project_name,'')),'[[:space:]]+',' ','g');
begin
 -- Serializes this operation with delegation, service lifecycle and project changes.
 actor:=public.account_assert_store_manager(p_tenant,p_actor,p_anchor_id);
 if actor.role not in ('superadmin','manager') then raise exception 'STORE_ACCESS_DENIED';end if;
 if p_request_id is null or p_expected_project_version is null or p_expected_project_version<0
  or (p_expected_project_id is null)<>(p_expected_project_version=0)
  or (p_anchor_id is null and p_expected_project_id is not null) or p_store_id is null or p_store_id!~'^shopee-[a-z0-9]+(-[a-z0-9]+)*$'
  or length(p_store_id)>200 or p_store_id='shopee-skindae-sg-by-ctg4u'
  or length(store_name) not between 1 and 120 or coalesce(p_market,'') not in ('MY','SG','TH','PH')
  or jsonb_typeof(p_details) is distinct from 'object'
  or (p_anchor_id is null and length(project_name) not between 1 and 120)
  or (p_anchor_id is not null and project_name<>'') then raise exception 'STORE_SETUP_INVALID';end if;
 if p_anchor_id is not null then
  select * into anchor from public.stores s where s.tenant_id=p_tenant and s.id=p_anchor_id;
  if not found or anchor.service_status<>'active' or public.store_project_market(anchor.platform) is null then
   raise exception 'STORE_ACCESS_DENIED';
  end if;
 end if;

 payload:=jsonb_build_object('operation','operational_storefront_create','actorId',actor.id,
  'anchorId',p_anchor_id,'projectName',project_name,'storeId',p_store_id,'storeName',store_name,
  'market',p_market,'details',p_details,'expectedProjectId',p_expected_project_id,
  'expectedProjectVersion',p_expected_project_version::text);
 select * into prior from public.user_access_audit_log where tenant_id=p_tenant and request_id=p_request_id;
 if found then
  if prior.request_payload is distinct from payload then raise exception 'ACCOUNT_REQUEST_CONFLICT';end if;
  return prior.result;
 end if;

 previous_project:=anchor.project_id;
 if previous_project is not null then
  select * into project from public.store_projects p where p.tenant_id=p_tenant and p.id=previous_project for update;
  if not found then raise exception 'STORE_PROJECT_NOT_FOUND';end if;
 end if;
 perform pg_advisory_xact_lock(hashtext(p_tenant),hashtext('store-registry'));
 if p_anchor_id is not null then
  select * into anchor from public.stores s where s.tenant_id=p_tenant and s.id=p_anchor_id for update;
  if not found or anchor.project_id is distinct from previous_project or anchor.service_status<>'active' then
   raise exception 'STORE_PROJECT_VERSION_CONFLICT';
  end if;
 end if;
 if previous_project is distinct from p_expected_project_id or coalesce(project.version,0)<>p_expected_project_version then
  raise exception 'STORE_PROJECT_VERSION_CONFLICT';
 end if;
 if exists(select 1 from public.stores s where s.id=p_store_id or (s.tenant_id=p_tenant and
  lower(store_name) in (lower(regexp_replace(trim(s.name),'[[:space:]]+',' ','g')),
   lower(regexp_replace(trim(s.display_name),'[[:space:]]+',' ','g')),
   lower(regexp_replace(trim(s.bigseller_name),'[[:space:]]+',' ','g'))))) then
  raise exception 'STORE_DUPLICATE';
 end if;

 if project.id is null then
  if p_anchor_id is not null then
   project_name:=regexp_replace(trim(coalesce(anchor.display_name,anchor.name)),'[[:space:]]+',' ','g');
  end if;
  insert into public.store_projects(tenant_id,name,requested_markets)
  values(p_tenant,project_name,array(
   select distinct requested from unnest(array[public.store_project_market(anchor.platform),p_market]) requested
   where requested is not null order by requested))
  returning * into project;
  if p_anchor_id is not null then
   update public.stores set project_id=project.id where tenant_id=p_tenant and id=p_anchor_id and project_id is null;
   if not found then raise exception 'STORE_PROJECT_VERSION_CONFLICT';end if;
  end if;
 else
  update public.store_projects set
   requested_markets=array(select distinct market from unnest(project.requested_markets||array[p_market]) market order by market),
   version=version+1,updated_at=now()
  where tenant_id=p_tenant and id=project.id returning * into project;
 end if;

 insert into public.stores(id,tenant_id,name,platform,bigseller_name,project_id,service_status_version)
 values(p_store_id,p_tenant,store_name,'Shopee '||p_market,store_name,project.id,1);
 perform public.account_write_store_directory(p_tenant,p_store_id,store_name,p_details);
 if actor.role='manager' then
  insert into public.user_store_access(user_id,store_id,enabled,service_access_version)
  values(actor.id,p_store_id,true,1);
  update public.customer_users set permissions_version=permissions_version+1 where id=actor.id and tenant_id=p_tenant;
 end if;
 answer:=jsonb_build_object('id',p_store_id,'name',store_name,'projectId',project.id,'market',p_market,'billingSetupPending',true,'projectVersion',project.version::text);
 insert into public.user_access_audit_log
 (tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
 values(p_tenant,actor.id,actor.id,actor.email,p_request_id,payload,
  jsonb_build_object('anchorProjectId',previous_project,'permissionsVersion',actor.permissions_version::text),
  jsonb_build_object('anchorProjectId',case when p_anchor_id is not null then project.id end,'storeId',p_store_id,
   'creatorStoreAccess',actor.role='manager','permissionsVersion',
   (actor.permissions_version+case when actor.role='manager' then 1 else 0 end)::text),answer);
 return answer;
end;
$$;

revoke all on function public.create_operational_storefront(text,text,text,text,text,text,text,jsonb,uuid,bigint,uuid) from public,anon,authenticated;
grant execute on function public.create_operational_storefront(text,text,text,text,text,text,text,jsonb,uuid,bigint,uuid) to service_role;

-- Pending means an operationally registered storefront has not had its first complete Account setup.
create function public.deferred_billing_store_ids(p_tenant text,p_actor text) returns text[]
language plpgsql security invoker set search_path='' as $$
declare ids text[];
begin
 perform public.account_assert_admin(p_tenant,p_actor);
 select coalesce(array_agg(s.id order by s.id),array[]::text[]) into ids
 from public.stores s
 where s.tenant_id=p_tenant and s.service_status='active'
 and exists(select 1 from public.user_access_audit_log a where a.tenant_id=s.tenant_id
  and a.request_payload->>'operation'='operational_storefront_create' and a.result->>'id'=s.id)
 and not exists(select 1 from public.account_billing_unit_versions v
  where v.tenant_id=s.tenant_id and v.roster_key='store:'||s.id and v.change_action='setup');
 return ids;
end;
$$;

create function public.deferred_store_billing_company(p_tenant text,p_actor text,p_store_id text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare storefront public.stores;
 project public.store_projects;
 candidates text[];
 account_version bigint;
begin
 perform public.account_assert_admin(p_tenant,p_actor);
 select * into storefront from public.stores s where s.tenant_id=p_tenant and s.id=p_store_id and s.service_status='active';
 if not found or storefront.project_id is null
  or public.store_project_market(storefront.platform) is null
  or not exists(select 1 from public.user_access_audit_log a where a.tenant_id=p_tenant
   and a.request_payload->>'operation'='operational_storefront_create' and a.result->>'id'=p_store_id) then
  raise exception 'STORE_NOT_FOUND';
 end if;
 select * into strict project from public.store_projects p where p.tenant_id=p_tenant and p.id=storefront.project_id;
 if project.billing_company_name is null then
  select array_agg(c.name order by c.name) into candidates from (
   select min(confirmed.legal_entity) as name from (
    select distinct on (b.roster_key) regexp_replace(trim(b.legal_entity),'[[:space:]]+',' ','g') legal_entity
    from public.stores s join public.account_billing_unit_versions b on b.tenant_id=s.tenant_id and b.store_id=s.id
    where s.tenant_id=p_tenant and s.project_id=project.id and s.id<>p_store_id
    and b.effective_month<=date_trunc('month',now() at time zone 'Asia/Kuala_Lumpur')::date
    order by b.roster_key,b.effective_month desc,b.version desc
   ) confirmed where length(confirmed.legal_entity) between 1 and 240 group by lower(confirmed.legal_entity)
  ) c;
 end if;
 select coalesce(max(v.version),0) into account_version from public.account_billing_unit_versions v
 where v.tenant_id=p_tenant and v.roster_key='store:'||p_store_id;
 return jsonb_build_object('name',coalesce(project.billing_company_name,case when cardinality(candidates)=1 then candidates[1] end),
  'needsConfirmation',coalesce(cardinality(candidates)>1,false),'market',public.store_project_market(storefront.platform),
  'projectVersion',project.version::text,'accountVersion',account_version::text);
end;
$$;

create function public.complete_deferred_store_billing(
 p_tenant text,p_actor text,p_store_id text,p_setup jsonb,p_expected_project_version bigint,p_expected_account_version bigint,p_request_id uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 storefront public.stores;
 project public.store_projects;
 last_account public.account_billing_unit_versions;
 company jsonb;
 setup jsonb;
 payload jsonb;
 prior jsonb;
 answer jsonb;
 market text;
 billing_version bigint;
begin
 -- The caller has passed Account step-up. Recheck active SA policy and serialize permission changes.
 perform pg_advisory_xact_lock(hashtext(p_tenant),hashtext('user-access-write'));
 perform public.account_assert_admin(p_tenant,p_actor);
 if p_request_id is null or p_expected_project_version is null or p_expected_project_version<1
  or p_expected_account_version is null or p_expected_account_version<0 then
  raise exception 'STORE_SETUP_INVALID';
 end if;
 payload:=jsonb_build_object('mode','complete-deferred-store-billing','actor',lower(p_actor),'storeId',p_store_id,
  'setup',p_setup,'projectVersion',p_expected_project_version::text,'accountVersion',p_expected_account_version::text);
 prior:=public.account_request_prior(p_tenant,p_request_id,payload);
 if prior is not null then return prior;end if;

 select * into storefront from public.stores s where s.tenant_id=p_tenant and s.id=p_store_id and s.service_status='active';
 if not found then raise exception 'STORE_NOT_FOUND';end if;
 select * into project from public.store_projects p where p.tenant_id=p_tenant and p.id=storefront.project_id for update;
 if not found then raise exception 'STORE_PROJECT_NOT_FOUND';end if;
 if project.version<>p_expected_project_version then raise exception 'STORE_PROJECT_VERSION_CONFLICT';end if;

 market:=public.store_project_market(storefront.platform);
 setup:=public.account_normalize_store_setup(p_tenant,market,p_setup);
 perform pg_advisory_xact_lock(hashtext(p_tenant),hashtext('store-registry'));
 perform 1 from public.stores s where s.tenant_id=p_tenant and s.id=p_store_id and s.project_id=project.id and s.service_status='active' for update;
 if not found then raise exception 'STORE_PROJECT_VERSION_CONFLICT';end if;
 company:=public.deferred_store_billing_company(p_tenant,p_actor,p_store_id);
 if company->>'name' is not null and setup->>'legalEntity' is distinct from company->>'name' then
  raise exception 'STORE_PROJECT_COMPANY_CONFLICT';
 end if;
 perform pg_advisory_xact_lock(hashtext(p_tenant),hashtext('unit:store:'||p_store_id));
 select * into last_account from public.account_billing_unit_versions v
 where v.tenant_id=p_tenant and v.roster_key='store:'||p_store_id order by v.version desc limit 1;
 if coalesce(last_account.version,0)<>p_expected_account_version or exists(
  select 1 from public.account_billing_unit_versions v where v.tenant_id=p_tenant
   and v.roster_key='store:'||p_store_id and v.change_action='setup'
 ) then raise exception 'ACCOUNT_VERSION_CONFLICT';end if;
 billing_version:=public.account_append_unit_setup(p_tenant,p_actor,'store:'||p_store_id,
  coalesce(last_account.roster_project,project.name),coalesce(last_account.currency,'MYR'),
  p_store_id,market,setup,'setup',p_expected_account_version,p_request_id);
 if project.billing_company_name is null then
  update public.store_projects set billing_company_name=setup->>'legalEntity',version=version+1,updated_at=now()
  where tenant_id=p_tenant and id=project.id;
  insert into public.account_audit_log(tenant_id,actor_email,action,record_type,record_id,before_value,after_value)
  values(p_tenant,lower(p_actor),'store_project_billing_company','store_project',project.id,null,
   jsonb_build_object('company',setup->>'legalEntity','sourceStoreId',p_store_id));
 end if;
 answer:=jsonb_build_object('id',p_store_id,'version',billing_version::text);
 insert into public.account_store_requests(tenant_id,request_id,request_payload,result)
 values(p_tenant,p_request_id,payload,answer);
 return answer;
end;
$$;

revoke all on function public.deferred_billing_store_ids(text,text),
 public.deferred_store_billing_company(text,text,text),
 public.complete_deferred_store_billing(text,text,text,jsonb,bigint,bigint,uuid) from public,anon,authenticated;
grant execute on function public.deferred_billing_store_ids(text,text),
 public.deferred_store_billing_company(text,text,text),
 public.complete_deferred_store_billing(text,text,text,jsonb,bigint,bigint,uuid) to service_role;
