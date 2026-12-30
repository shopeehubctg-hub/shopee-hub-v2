-- Preserve existing individual grants. An explicit override takes precedence over the client default.
alter table public.customer_users add column if not exists voucher_performance_override boolean;

CREATE OR REPLACE FUNCTION public.permission_effective_modules(p_tenant text, p_user_id bigint)
 RETURNS text[]
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 with member as(select * from public.customer_users where id=p_user_id and tenant_id=p_tenant),
 modules(id) as(select unnest(array['overview','design','calculator','packages','advertising','orders','health','protection','live_calendar','actions','overview_leaderboard','overview_leaderboard_all_stores','overview_store_sales','overview_payment_gateway','overview_voucher_performance'])),
 base as(
  select m.id from member u cross join modules m where m.id <> 'health' and m.id not like 'overview_%' and(
   u.role='superadmin'
   or exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id=m.id and p.enabled and p.additive_grant)
   or (u.module_access_mode='custom' and exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id=m.id and p.enabled and not p.additive_grant))
   or (u.module_access_mode='role_default' and case when m.id='live_calendar' then exists(select 1 from public.tenant_module_permissions t where t.tenant_id=p_tenant and t.module_id=m.id and t.enabled) else not exists(select 1 from public.tenant_module_permissions t where t.tenant_id=p_tenant and t.module_id=m.id and not t.enabled) end)
  )
 ), sections as(
  select m.id from member u cross join modules m where (m.id='health' or m.id like 'overview_%') and(
   u.role='superadmin' or(
    exists(select 1 from base where id='overview')
    and case when m.id='health' then
      exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id='health' and p.enabled and p.additive_grant)
    when m.id='overview_voucher_performance' then coalesce(u.voucher_performance_override,
      case when u.can_view_voucher_performance then true end,
      u.module_access_mode='role_default' and exists(select 1 from public.tenant_module_permissions t
        where t.tenant_id=p_tenant and t.module_id=m.id and t.enabled))
    when m.id='overview_leaderboard_all_stores' then
      u.module_access_mode='custom' and exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id=m.id and p.enabled and not p.additive_grant)
      and exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id='overview_leaderboard' and p.enabled and (p.additive_grant or u.module_access_mode='custom'))
    else exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id=m.id and p.enabled and (p.additive_grant or u.module_access_mode='custom')) end
   )
  )
 ) select coalesce(array_agg(id order by id),array[]::text[]) from(select id from base union all select id from sections)x
$function$;

revoke all on function public.permission_effective_modules(text,bigint) from public,anon,authenticated;
grant execute on function public.permission_effective_modules(text,bigint) to service_role;

create or replace function public.reset_overview_section_grants(p_tenant text,p_actor_id bigint,p_user_id bigint)
returns void language plpgsql security invoker set search_path = '' as $$
declare
 section_keys constant text[] := array[
   'health','overview_store_sales','overview_leaderboard','overview_leaderboard_all_stores','overview_payment_gateway'
 ];
 actor public.customer_users;
 previous_flag boolean;
 previous_voucher boolean;
 previous_override boolean;
 previous_sections text[];
begin
 select u.* into actor from public.customer_users u
 join public.tenants t on t.id=u.tenant_id and t.active
 where u.tenant_id=p_tenant and u.id=p_actor_id and u.active
 and (u.role='superadmin' or u.can_manage_permissions);
 if not found then raise exception 'PERMISSION_ACCESS_DENIED'; end if;

 select u.can_view_notification_center,u.can_view_voucher_performance,u.voucher_performance_override into previous_flag,previous_voucher,previous_override from public.customer_users u
 where u.tenant_id=p_tenant and u.id=p_user_id and u.role<>'superadmin'
 and (actor.role='superadmin' or (u.role='customer' and not u.can_manage_permissions and u.id<>actor.id
   and (u.store_access_mode<>'all' or actor.store_access_mode='all')
   and public.permission_effective_stores(p_tenant,u.id) <@ public.permission_effective_stores(p_tenant,actor.id)))
 for update;
 if not found then raise exception 'PERMISSION_SCOPE'; end if;

 select array(select module_id from public.user_module_permissions
   where user_id=p_user_id and module_id=any(section_keys) and (enabled or additive_grant)
   order by module_id)
 into previous_sections;

 update public.user_module_permissions
 set enabled=false, additive_grant=false, updated_at=now()
 where user_id=p_user_id and module_id=any(section_keys) and (enabled or additive_grant);

 update public.customer_users set can_view_notification_center=false,can_view_voucher_performance=false,
   voucher_performance_override=case when voucher_performance_override is false then false end
 where tenant_id=p_tenant and id=p_user_id and (can_view_notification_center or can_view_voucher_performance or voucher_performance_override is true);

 update public.feature_grant_notifications set acknowledged_at=now()
 where tenant_id=p_tenant and user_id=p_user_id
   and module_id=any(section_keys || array['overview_voucher_performance']) and acknowledged_at is null;

 if previous_flag or previous_voucher or previous_override is true or cardinality(previous_sections)>0 then
  insert into public.user_access_audit_log
    (tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
  values(p_tenant,p_actor_id,p_user_id,actor.email,gen_random_uuid(),
    jsonb_build_object('operation','reset_overview_section_grants'),
    jsonb_build_object('overviewSectionGrants',previous_sections,'notificationCenter',previous_flag,'voucherPerformanceOverride',coalesce(previous_override,case when previous_voucher then true end)),
    jsonb_build_object('overviewSectionGrants','[]'::jsonb,'notificationCenter',false,
      'voucherPerformanceOverride',case when previous_override is false then false end),
    jsonb_build_object('id',p_user_id));
 end if;
end;
$$;
revoke all on function public.reset_overview_section_grants(text,bigint,bigint) from public,anon,authenticated;
grant execute on function public.reset_overview_section_grants(text,bigint,bigint) to service_role;

CREATE OR REPLACE FUNCTION public.save_user_access(p_tenant text, p_actor text, p_target_id bigint, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 actor public.customer_users;target public.customer_users;saved public.customer_users;
 prior public.user_access_audit_log;v_request_id uuid;expected bigint;v_request_payload jsonb;result jsonb;
 actor_modules text[];target_modules text[];actor_stores text[];target_stores text[];
 selected_modules text[];selected_stores text[];before_value jsonb;after_value jsonb;
 ordinary text[]:=array['overview','design','calculator','packages','advertising','orders','health','protection','live_calendar','actions','overview_leaderboard','overview_leaderboard_all_stores','overview_store_sales','overview_payment_gateway'];
begin
 if p_tenant is null or p_actor is null or p_target_id is null then raise exception 'PERMISSION_INVALID';end if;
 -- All writers of user access use this tenant lock, followed by actor/target rows.
 -- It serializes capability revocation with delegated edits and avoids mutual-admin deadlocks.
 perform pg_advisory_xact_lock(hashtext(p_tenant),hashtext('user-access-write'));
 perform 1 from public.tenants where id=p_tenant and active;
 if not found then raise exception 'PERMISSION_ACCESS_DENIED';end if;
 select * into actor from public.customer_users where tenant_id=p_tenant and email=lower(p_actor) for share;
 if not found or not actor.active or (actor.role<>'superadmin' and not actor.can_manage_permissions) then raise exception 'PERMISSION_ACCESS_DENIED';end if;
 select * into target from public.customer_users where tenant_id=p_tenant and id=p_target_id for update;
 if not found then raise exception 'PERMISSION_SCOPE';end if;

 -- Reject unknown or partial state; routes extract this exact allowlist from UI rows.
 if jsonb_typeof(p_payload) is distinct from 'object'
 or exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('displayName','role','active','moduleAccessMode','enabledModules','storeAccessMode','storeIds','canManagePermissions','expectedVersion','requestId','storeHealthAccess'))
 or not(p_payload?&array['displayName','role','active','moduleAccessMode','enabledModules','storeAccessMode','storeIds','canManagePermissions','expectedVersion','requestId'])
 or jsonb_typeof(p_payload->'displayName') is distinct from 'string' or length(trim(p_payload->>'displayName'))>120
 or coalesce(p_payload->>'role','') not in ('customer','manager','superadmin')
 or jsonb_typeof(p_payload->'active') is distinct from 'boolean'
 or coalesce(p_payload->>'moduleAccessMode','') not in ('role_default','custom')
 or coalesce(p_payload->>'storeAccessMode','') not in ('all','selected')
 or jsonb_typeof(p_payload->'canManagePermissions') is distinct from 'boolean'
 or coalesce(p_payload->>'expectedVersion','')!~'^[0-9]{1,18}$'
 or jsonb_typeof(p_payload->'requestId') is distinct from 'string'
 or coalesce(p_payload->>'requestId','')!~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 or jsonb_typeof(p_payload->'enabledModules') is distinct from 'array'
 or jsonb_typeof(p_payload->'storeIds') is distinct from 'array' then raise exception 'PERMISSION_INVALID';end if;
 if p_payload?'storeHealthAccess' then
  if actor.role<>'superadmin' then raise exception 'PERMISSION_ACCESS_DENIED';end if;
  if jsonb_typeof(p_payload->'storeHealthAccess') is distinct from 'boolean'
   or p_payload->>'role'='superadmin' then raise exception 'PERMISSION_INVALID';end if;
 end if;
 if jsonb_array_length(p_payload->'enabledModules')>cardinality(ordinary) or jsonb_array_length(p_payload->'storeIds')>1000
 or exists(select 1 from jsonb_array_elements(p_payload->'enabledModules') v where jsonb_typeof(v) is distinct from 'string' or not((v#>>'{}')=any(ordinary)))
 or exists(select 1 from jsonb_array_elements(p_payload->'storeIds') v where jsonb_typeof(v) is distinct from 'string' or length(v#>>'{}') not between 1 and 160) then raise exception 'PERMISSION_INVALID';end if;
 select coalesce(array_agg(v order by v),array[]::text[]) into selected_modules from jsonb_array_elements_text(p_payload->'enabledModules') v;
 select coalesce(array_agg(v order by v),array[]::text[]) into selected_stores from jsonb_array_elements_text(p_payload->'storeIds') v;
 if cardinality(selected_modules)<>(select count(distinct v) from unnest(selected_modules) v)
 or cardinality(selected_stores)<>(select count(distinct v) from unnest(selected_stores) v) then raise exception 'PERMISSION_INVALID';end if;
 if exists(select 1 from unnest(selected_stores) x where x='shopee-skindae-sg-by-ctg4u' or not exists(select 1 from public.stores s where s.id=x and s.tenant_id=p_tenant)) then raise exception 'PERMISSION_SCOPE';end if;

 if p_payload->>'storeAccessMode'='selected' and p_payload->>'role'<>'superadmin' and exists(select 1 from public.stores s where s.tenant_id=p_tenant and s.id=any(selected_stores) and s.service_status<>'active') then raise exception 'STORE_SERVICE_INACTIVE';end if;

 if 'overview_leaderboard_all_stores'=any(selected_modules) and not('overview_leaderboard'=any(selected_modules)) then raise exception 'PERMISSION_INVALID';end if;
 if 'overview_leaderboard'=any(selected_modules) and
 (p_payload->>'moduleAccessMode'<>'custom' or not('overview'=any(selected_modules))) then
  raise exception 'PERMISSION_INVALID';
 end if;
 if ('overview_store_sales'=any(selected_modules) or 'overview_payment_gateway'=any(selected_modules)) and
 (p_payload->>'moduleAccessMode'<>'custom' or not('overview'=any(selected_modules))) then
  raise exception 'PERMISSION_INVALID';
 end if;
 if 'overview_store_sales'=any(selected_modules) and
 (p_payload->>'storeAccessMode'<>'selected' or cardinality(selected_stores)=0) then
  raise exception 'PERMISSION_INVALID';
 end if;

 -- Fresh auth and protected-target checks precede request replay too.
 perform 1 from public.user_module_permissions where user_id in (actor.id,target.id) for share;
 perform 1 from public.user_store_access where user_id in (actor.id,target.id) for share;
 actor_modules:=public.permission_effective_modules(p_tenant,actor.id);
 target_modules:=public.permission_effective_modules(p_tenant,target.id);
 actor_stores:=public.permission_effective_stores(p_tenant,actor.id);
 target_stores:=public.permission_effective_stores(p_tenant,target.id);
 if actor.role<>'superadmin' then
  if target.id=actor.id or target.role<>'customer' or target.can_manage_permissions then raise exception 'PERMISSION_PROTECTED';end if;
  if (target.store_access_mode='all' and actor.store_access_mode<>'all') or not(target_stores<@actor_stores) or not(target_modules<@actor_modules) then raise exception 'PERMISSION_SCOPE';end if;
  if p_payload->>'role'<>'customer' or (p_payload->>'canManagePermissions')::boolean
  or p_payload->>'moduleAccessMode'<>'custom' or p_payload->>'storeAccessMode'<>'selected'
  or not(selected_modules<@actor_modules) or not(selected_stores<@actor_stores) then raise exception 'PERMISSION_SCOPE';end if;
 end if;
 if target.id=actor.id and actor.role='superadmin' and (not(p_payload->>'active')::boolean or p_payload->>'role'<>'superadmin') then raise exception 'PERMISSION_SELF';end if;
 if p_payload->>'role'='customer'
 and ((p_payload->>'moduleAccessMode'='custom' and 'live_calendar'=any(selected_modules)) or (p_payload->>'moduleAccessMode'='role_default' and exists(select 1 from public.tenant_module_permissions t where t.tenant_id=p_tenant and t.module_id='live_calendar' and t.enabled)))
 and (p_payload->>'storeAccessMode'<>'selected' or cardinality(selected_stores)=0) then raise exception 'PERMISSION_INVALID';end if;

 v_request_id:=(p_payload->>'requestId')::uuid;expected:=(p_payload->>'expectedVersion')::bigint;
 v_request_payload:=jsonb_build_object('actor',lower(p_actor),'target',p_target_id,'payload',p_payload);
 select * into prior from public.user_access_audit_log where tenant_id=p_tenant and request_id=v_request_id;
 if found then
  if prior.request_payload is distinct from v_request_payload then raise exception 'PERMISSION_REQUEST_CONFLICT';end if;
  return prior.result;
 end if;
 if target.permissions_version<>expected then raise exception 'PERMISSION_VERSION_CONFLICT';end if;
 if not ('overview'=any(target_modules)) and (
   (p_payload->>'storeHealthAccess')::boolean is true
   or selected_modules && array['health','overview_store_sales','overview_leaderboard','overview_leaderboard_all_stores','overview_payment_gateway']
 ) then raise exception 'PERMISSION_OVERVIEW_GRANT_FIRST'; end if;
 before_value:=jsonb_build_object('displayName',coalesce(target.display_name,''),'role',target.role,'active',target.active,'moduleAccessMode',target.module_access_mode,'enabledModules',target_modules,'storeAccessMode',target.store_access_mode,'storeIds',target_stores,'canManagePermissions',target.can_manage_permissions,'notificationCenter',target.can_view_notification_center,'permissionsVersion',target.permissions_version::text);
 update public.customer_users set display_name=nullif(trim(p_payload->>'displayName'),''),
 role=p_payload->>'role',active=(p_payload->>'active')::boolean,module_access_mode=p_payload->>'moduleAccessMode',store_access_mode=p_payload->>'storeAccessMode',
 can_manage_permissions=case when actor.role='superadmin' then (p_payload->>'canManagePermissions')::boolean else target.can_manage_permissions end,
 permissions_version=target.permissions_version+1 where id=target.id and tenant_id=p_tenant returning * into saved;
 if saved.module_access_mode='custom' then
  insert into public.user_module_permissions(user_id,module_id,enabled,updated_at)
  select saved.id,m,m=any(selected_modules),now() from unnest(ordinary) m
  where m<>'health' or actor.role<>'superadmin'
  on conflict(user_id,module_id) do update set enabled=excluded.enabled,updated_at=excluded.updated_at;
 end if;
 if saved.role<>'superadmin' and not ('overview'=any(target_modules))
   and 'overview'=any(public.permission_effective_modules(p_tenant,saved.id)) then
  perform public.reset_overview_section_grants(p_tenant,actor.id,saved.id);
  select * into saved from public.customer_users where tenant_id=p_tenant and id=saved.id;
 elsif saved.role='manager' and target.role<>'manager' and saved.can_view_notification_center then
  update public.customer_users set can_view_notification_center=false where tenant_id=p_tenant and id=saved.id;
 end if;
 if (p_payload->>'storeHealthAccess')::boolean
    and not ('overview'=any(public.permission_effective_modules(p_tenant,saved.id))) then
  raise exception 'PERMISSION_OVERVIEW_REQUIRED';
 end if;
 if p_payload?'storeHealthAccess' then
  insert into public.user_module_permissions(user_id,module_id,enabled,additive_grant,exclude_inherited,updated_at)
  values(saved.id,'health',(p_payload->>'storeHealthAccess')::boolean,
    (p_payload->>'storeHealthAccess')::boolean,not (p_payload->>'storeHealthAccess')::boolean,now())
  on conflict(user_id,module_id) do update set enabled=excluded.enabled,
    additive_grant=excluded.additive_grant,exclude_inherited=excluded.exclude_inherited,updated_at=excluded.updated_at;
 end if;
 if saved.store_access_mode='selected' and saved.role<>'superadmin' then
  update public.user_store_access set enabled=false where user_id=saved.id and not(store_id=any(selected_stores));
  -- selected_stores is an explicit, fresh-CAS permission edit, not a status reactivation.
  insert into public.user_store_access(user_id,store_id,enabled,service_access_version)
  select saved.id,s.id,true,s.service_status_version from public.stores s
  where s.tenant_id=p_tenant and s.service_status='active' and s.id=any(selected_stores)
  on conflict(user_id,store_id) do update set enabled=true,service_access_version=excluded.service_access_version;
 end if;
 if saved.role<>'superadmin' and (saved.can_view_voucher_performance or saved.voucher_performance_override is true)
   and not ('overview'=any(public.permission_effective_modules(p_tenant,saved.id))) then
  update public.customer_users set can_view_voucher_performance=false,
    voucher_performance_override=case when voucher_performance_override is false then false end
   where tenant_id=p_tenant and id=saved.id returning * into saved;
  update public.feature_grant_notifications set acknowledged_at=now()
   where tenant_id=p_tenant and user_id=saved.id and module_id='overview_voucher_performance' and acknowledged_at is null;
 end if;
 after_value:=jsonb_build_object('displayName',coalesce(saved.display_name,''),'role',saved.role,'active',saved.active,'moduleAccessMode',saved.module_access_mode,'enabledModules',public.permission_effective_modules(p_tenant,saved.id),'storeAccessMode',saved.store_access_mode,'storeIds',public.permission_effective_stores(p_tenant,saved.id),'canManagePermissions',saved.can_manage_permissions,'notificationCenter',(select can_view_notification_center from public.customer_users where id=saved.id and tenant_id=p_tenant),'permissionsVersion',saved.permissions_version::text);
 before_value:=before_value||jsonb_build_object('voucherPerformanceOverride',coalesce(target.voucher_performance_override,case when target.can_view_voucher_performance then true end));
 after_value:=after_value||jsonb_build_object('voucherPerformanceOverride',coalesce(saved.voucher_performance_override,case when saved.can_view_voucher_performance then true end));
 if ('health'=any(target_modules) or (p_payload->>'storeHealthAccess')::boolean is false)
    and not((after_value->'enabledModules')?'health') then
  update public.feature_grant_notifications set acknowledged_at=now()
   where tenant_id=p_tenant and user_id=saved.id and module_id='health' and acknowledged_at is null;
 end if;
 result:=jsonb_build_object('id',saved.id,'version',saved.permissions_version::text);
 insert into public.user_access_audit_log(tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
 values(p_tenant,actor.id,target.id,lower(p_actor),v_request_id,v_request_payload,before_value,after_value,result);
 return result;
end $function$;
revoke all on function public.save_user_access(text,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.save_user_access(text,text,bigint,jsonb) to service_role;

create or replace function public.save_user_access_with_overview_sections(
  p_tenant text, p_actor text, p_target_id bigint, p_payload jsonb, p_sections jsonb, p_dashboard_upload boolean
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  actor_id bigint;
  original public.customer_users;
  saved public.customer_users;
  base_modules text[];
  final_modules text[];
  prior public.user_access_audit_log;
  v_request_id uuid;
  section_request_id uuid;
  shortcut_request_id uuid;
  request_content jsonb;
  voucher_change boolean;
  voucher_choice text;
  result jsonb;
  item record;
begin
  if p_tenant is null or p_actor is null or p_target_id is null
    or jsonb_typeof(p_sections) is distinct from 'object' or p_sections = '{}'::jsonb
    or coalesce(p_payload->>'requestId','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or exists (select 1 from jsonb_each(p_sections) e where
      e.key not in ('overview_leaderboard','overview_store_sales','overview_payment_gateway','notificationCenter','voucherPerformance')
      or (jsonb_typeof(e.value) <> 'boolean' and not (e.key='voucherPerformance' and e.value='"default"'::jsonb)))
    or (p_sections ? 'notificationCenter' and p_payload->>'role' is distinct from 'manager')
    or (p_sections - array['notificationCenter','voucherPerformance'] <> '{}'::jsonb and p_payload->>'moduleAccessMode' is distinct from 'role_default') then
    raise exception 'PERMISSION_INVALID';
  end if;

  voucher_choice := p_sections->>'voucherPerformance';
  voucher_change := case when voucher_choice in ('true','false') then voucher_choice::boolean end;
  perform pg_advisory_xact_lock(hashtext(p_tenant), hashtext('user-access-write'));
  select m.id into actor_id from public.customer_users m
  join public.tenants t on t.id=m.tenant_id and t.active
  where m.tenant_id=p_tenant and m.email=lower(p_actor) and m.active and m.role='superadmin' for share of m;
  if not found then raise exception 'PERMISSION_ACCESS_DENIED'; end if;

  select * into original from public.customer_users where tenant_id=p_tenant and id=p_target_id for update;
  if not found or original.role='superadmin' or p_payload->>'role'='superadmin' then raise exception 'PERMISSION_PROTECTED'; end if;

  v_request_id := (p_payload->>'requestId')::uuid;
  section_request_id := md5('shopeehub:overview-sections:' || v_request_id::text)::uuid;
  shortcut_request_id := md5('shopeehub:dashboard-upload:' || v_request_id::text)::uuid;
  request_content := jsonb_build_object('actor',lower(p_actor),'target',p_target_id,'payload',p_payload,
    'overviewSections',p_sections,'dashboardUpload',p_dashboard_upload);
  select * into prior from public.user_access_audit_log
    where tenant_id=p_tenant and public.user_access_audit_log.request_id=section_request_id;
  if found then
    if prior.request_payload is distinct from request_content then raise exception 'PERMISSION_REQUEST_CONFLICT'; end if;
    return prior.result;
  end if;
  if exists (select 1 from public.user_access_audit_log a where a.tenant_id=p_tenant
    and a.request_id in (v_request_id,section_request_id,shortcut_request_id)) then
    raise exception 'PERMISSION_REQUEST_CONFLICT';
  end if;

  if exists(select 1 from jsonb_each(p_sections) where value='true'::jsonb)
    and not ('overview'=any(public.permission_effective_modules(p_tenant,p_target_id))) then
    raise exception 'PERMISSION_OVERVIEW_GRANT_FIRST';
  end if;
  if (p_sections->>'notificationCenter')::boolean and original.role<>'manager' then
    raise exception 'PERMISSION_NOTIFICATION_MANAGER_FIRST';
  end if;

  if p_dashboard_upload is null then
    perform public.save_user_access(p_tenant,p_actor,p_target_id,p_payload);
  else
    perform public.save_user_access_with_dashboard_upload(p_tenant,p_actor,p_target_id,p_payload,p_dashboard_upload);
  end if;
  select * into saved from public.customer_users where tenant_id=p_tenant and id=p_target_id;
  base_modules := public.permission_effective_modules(p_tenant,p_target_id);

  for item in select key,value::text::boolean as enabled from jsonb_each(p_sections - array['notificationCenter','voucherPerformance']) order by key loop
    if item.enabled and (not saved.active or not ('overview'=any(base_modules))
      or (item.key='overview_store_sales' and (saved.store_access_mode<>'selected'
        or cardinality(public.permission_effective_stores(p_tenant,p_target_id))=0))) then
      raise exception 'PERMISSION_INVALID';
    end if;
    insert into public.user_module_permissions (user_id,module_id,enabled,additive_grant,updated_at)
    values (p_target_id,item.key,item.enabled,item.enabled,now())
    on conflict (user_id,module_id) do update set enabled=excluded.enabled,
      additive_grant=excluded.additive_grant,updated_at=excluded.updated_at;
  end loop;

  if p_sections ? 'notificationCenter' and (p_sections->>'notificationCenter')::boolean
    and (not saved.active or not (array['overview','packages'] <@ base_modules)) then
    raise exception 'PERMISSION_INVALID';
  end if;
  if voucher_change is true and (not saved.active or not ('overview'=any(base_modules))) then
    raise exception 'PERMISSION_INVALID';
  end if;
  update public.customer_users set
    can_view_voucher_performance=case when voucher_choice is null then can_view_voucher_performance else false end,
    voucher_performance_override=case when voucher_choice is null then voucher_performance_override else voucher_change end,
    can_view_notification_center=coalesce((p_sections->>'notificationCenter')::boolean, can_view_notification_center),
    permissions_version=permissions_version+1
    where tenant_id=p_tenant and id=p_target_id returning * into saved;
  final_modules := public.permission_effective_modules(p_tenant,p_target_id);
  for item in select key,value::text::boolean as enabled from jsonb_each(p_sections - array['notificationCenter','voucherPerformance']) loop
    if item.enabled is distinct from (item.key=any(final_modules)) then
      raise exception 'PERMISSION_INVALID';
    end if;
    if not item.enabled then
      update public.feature_grant_notifications set acknowledged_at=now()
        where tenant_id=p_tenant and user_id=p_target_id and module_id=item.key and acknowledged_at is null;
    end if;
  end loop;

  if voucher_change is not null and voucher_change is distinct from ('overview_voucher_performance'=any(final_modules)) then
    raise exception 'PERMISSION_INVALID';
  end if;
  if voucher_choice is not null and not ('overview_voucher_performance'=any(final_modules)) then
    update public.feature_grant_notifications set acknowledged_at=now()
      where tenant_id=p_tenant and user_id=p_target_id and module_id='overview_voucher_performance' and acknowledged_at is null;
  end if;
  result := jsonb_build_object('id',p_target_id,'version',saved.permissions_version::text);
  insert into public.user_access_audit_log
    (tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
  values (p_tenant,actor_id,p_target_id,lower(p_actor),section_request_id,request_content,
    jsonb_build_object('enabledModules',base_modules,'notificationCenter',original.can_view_notification_center,'voucherPerformanceOverride',coalesce(original.voucher_performance_override,case when original.can_view_voucher_performance then true end)),
    jsonb_build_object('enabledModules',final_modules,
      'notificationCenter',saved.can_view_notification_center,'voucherPerformanceOverride',coalesce(saved.voucher_performance_override,case when saved.can_view_voucher_performance then true end)),result);
  return result;
end;
$$;
revoke all on function public.save_user_access_with_overview_sections(text,text,bigint,jsonb,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.save_user_access_with_overview_sections(text,text,bigint,jsonb,jsonb,boolean) to service_role;

CREATE OR REPLACE FUNCTION public.change_selected_feature_access(p_tenant text, p_actor text, p_module text, p_action text, p_users jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  actor public.customer_users;
  target public.customer_users;
  prior public.user_access_audit_log;
  item jsonb;
  payload jsonb;
  result jsonb;
  previous_rows jsonb;
  before_modules text[];
  after_modules text[];
  removed_modules text[];
  added_modules text[];
  expected_modules text[];
  module text;
  changed int := 0;
  unchanged int := 0;
  skipped int := 0;
  converted int := 0;
  after_mode text;
  managed_modules constant text[] := array['overview','design','calculator','packages','advertising',
    'orders','health','protection','live_calendar','actions','overview_leaderboard',
    'overview_leaderboard_all_stores','overview_store_sales','overview_payment_gateway','overview_voucher_performance'];
begin
  if p_tenant is null or p_actor is null or p_request_id is null
    or p_action is null or p_action not in ('grant', 'revoke')
    or p_module is null or not (p_module=any(managed_modules))
    or jsonb_typeof(p_users) is distinct from 'array'
  then raise exception 'PERMISSION_INVALID'; end if;
  if jsonb_array_length(p_users) not between 1 and 1000
    or exists (select 1 from jsonb_array_elements(p_users) x where
      coalesce(x->>'id','') !~ '^[1-9][0-9]{0,15}$' or coalesce(x->>'version','') !~ '^[0-9]{1,16}$')
    or jsonb_array_length(p_users) <> (select count(distinct x->>'id') from jsonb_array_elements(p_users) x)
  then raise exception 'PERMISSION_INVALID'; end if;

  perform pg_advisory_xact_lock(hashtext(p_tenant), hashtext('user-access-write'));
  if not exists (select 1 from public.tenants where id=p_tenant and active)
  then raise exception 'PERMISSION_ACCESS_DENIED'; end if;
  select * into actor from public.customer_users where tenant_id=p_tenant and email=lower(p_actor) for share;
  if not found or not actor.active or actor.role <> 'superadmin'
  then raise exception 'PERMISSION_ACCESS_DENIED'; end if;

  payload := jsonb_build_object('operation','change_selected_feature_access','module',p_module,
    'action',p_action,'actor',actor.id,'users',p_users);
  select * into prior from public.user_access_audit_log where tenant_id=p_tenant and request_id=p_request_id;
  if found then
    if prior.request_payload is distinct from payload then raise exception 'PERMISSION_REQUEST_CONFLICT'; end if;
    return prior.result;
  end if;

  removed_modules := case when p_module='overview'
    then array['overview','health','overview_leaderboard','overview_leaderboard_all_stores','overview_store_sales','overview_payment_gateway','overview_voucher_performance']
    when p_module='overview_leaderboard' then array[p_module,'overview_leaderboard_all_stores']
    else array[p_module] end;
  for item in select x from jsonb_array_elements(p_users) x order by (x->>'id')::bigint loop
    select * into target from public.customer_users where tenant_id=p_tenant and id=(item->>'id')::bigint for update;
    if not found or not target.active or target.role='superadmin' then raise exception 'PERMISSION_SCOPE'; end if;
    if target.permissions_version <> (item->>'version')::bigint then raise exception 'PERMISSION_VERSION_CONFLICT'; end if;

    before_modules := public.permission_effective_modules(p_tenant,target.id);
    if p_module='overview_voucher_performance' then
      if p_action='grant' and not ('overview'=any(before_modules)) then skipped:=skipped+1;continue;end if;
      if target.voucher_performance_override is not distinct from (p_action='grant') then unchanged:=unchanged+1;continue;end if;
      update public.customer_users set can_view_voucher_performance=false,
        voucher_performance_override=(p_action='grant'),permissions_version=permissions_version+1
        where tenant_id=p_tenant and id=target.id;
      after_modules:=public.permission_effective_modules(p_tenant,target.id);
      if (p_module=any(after_modules)) is distinct from (p_action='grant') then raise exception 'PERMISSION_SCOPE';end if;
      if p_action='revoke' then
        update public.feature_grant_notifications set acknowledged_at=now()
          where tenant_id=p_tenant and user_id=target.id and module_id=p_module and acknowledged_at is null;
      end if;
      insert into public.user_access_audit_log(tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
      values(p_tenant,actor.id,target.id,actor.email,gen_random_uuid(),
        jsonb_build_object('operation','change_selected_feature_access_member','module',p_module,'rootRequestId',p_request_id),
        jsonb_build_object('enabledModules',before_modules,'permissionsVersion',target.permissions_version,
          'voucherPerformanceOverride',coalesce(target.voucher_performance_override,case when target.can_view_voucher_performance then true end)),
        jsonb_build_object('enabledModules',after_modules,'permissionsVersion',target.permissions_version+1,
          'voucherPerformanceOverride',p_action='grant'),jsonb_build_object('id',target.id));
      changed:=changed+1;
      continue;
    end if;
    if (p_module=any(before_modules)) = (p_action='grant')
      and not (p_action='revoke' and p_module in ('overview','health','overview_leaderboard','overview_leaderboard_all_stores','overview_store_sales','overview_payment_gateway') and exists(
        select 1 from public.user_module_permissions where user_id=target.id and enabled
          and (module_id=p_module or (p_module='overview_leaderboard' and module_id='overview_leaderboard_all_stores')
            or (p_module='overview' and module_id in ('health','overview_payment_gateway')))
      ))
      and not (p_action='revoke' and p_module='overview' and (target.can_view_voucher_performance or target.voucher_performance_override is true))
    then
      unchanged := unchanged+1;
      continue;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('module',module_id,'enabled',enabled,'additive',additive_grant,'excludeInherited',exclude_inherited)
      order by module_id),'[]'::jsonb) into previous_rows
    from public.user_module_permissions where user_id=target.id;

    after_mode := target.module_access_mode;
    if p_action='grant' then
      if p_module in ('health','overview_payment_gateway','overview_leaderboard','overview_store_sales') and not ('overview'=any(before_modules))
      then skipped := skipped+1; continue; end if;
      if p_module='overview_leaderboard_all_stores'
        and (target.module_access_mode<>'custom' or not ('overview_leaderboard'=any(before_modules)))
      then skipped := skipped+1; continue; end if;
      if (p_module in ('live_calendar','overview_store_sales') and target.store_access_mode <> 'selected')
        or (p_module in ('live_calendar','overview_store_sales','overview_leaderboard') and target.store_access_mode='selected'
          and cardinality(public.permission_effective_stores(p_tenant,target.id))=0)
      then skipped := skipped+1; continue; end if;
      added_modules := array[p_module];
      foreach module in array added_modules loop
        insert into public.user_module_permissions(user_id,module_id,enabled,additive_grant,updated_at)
          values(target.id,module,true,module<>'overview_leaderboard_all_stores',now())
          on conflict(user_id,module_id) do update set enabled=true,additive_grant=excluded.additive_grant,
            exclude_inherited=case when excluded.module_id='health' then false else user_module_permissions.exclude_inherited end,
            updated_at=excluded.updated_at;
      end loop;
      expected_modules := before_modules || added_modules;
      if p_module='overview' then
        perform public.reset_overview_section_grants(p_tenant,actor.id,target.id);
        if 'overview_voucher_performance'=any(public.permission_effective_modules(p_tenant,target.id)) then
          expected_modules:=expected_modules||array['overview_voucher_performance'];
        end if;
      end if;
    else
      if p_module='health' then
        insert into public.user_module_permissions(user_id,module_id,enabled,additive_grant,exclude_inherited,updated_at)
          values(target.id,'health',false,false,true,now())
          on conflict(user_id,module_id) do update set enabled=false,additive_grant=false,exclude_inherited=true,updated_at=now();
      else
        update public.user_module_permissions set enabled=false,additive_grant=false,updated_at=now()
          where user_id=target.id and enabled
            and (module_id=p_module or (p_module='overview_leaderboard' and module_id='overview_leaderboard_all_stores')
              or (p_module='overview' and module_id in ('health','overview_payment_gateway')));
      end if;
      if p_module=any(public.permission_effective_modules(p_tenant,target.id)) then
        update public.user_module_permissions set enabled=false,updated_at=now()
          where user_id=target.id and enabled and not additive_grant and module_id=any(managed_modules) and not(module_id=any(before_modules));
        foreach module in array before_modules loop
          -- Voucher Performance is an explicit user capability, never a grant row.
          if module=any(removed_modules) or module='overview_voucher_performance' then continue; end if;
          insert into public.user_module_permissions(user_id,module_id,enabled,additive_grant,updated_at)
            values(target.id,module,true,module='health',now())
            on conflict(user_id,module_id) do update set enabled=true,
              additive_grant=case when excluded.module_id='health' then true else user_module_permissions.additive_grant end,
              exclude_inherited=case when excluded.module_id='health' then false else user_module_permissions.exclude_inherited end,
              updated_at=excluded.updated_at;
        end loop;
        update public.customer_users set module_access_mode='custom',
          voucher_performance_override=case
            when 'overview_voucher_performance'=any(before_modules) and not('overview_voucher_performance'=any(removed_modules))
              then true else voucher_performance_override end
          where id=target.id and tenant_id=p_tenant;
        after_mode := 'custom';
        converted := converted + 1;
      end if;
      if p_module='overview' and (target.can_view_voucher_performance or target.voucher_performance_override is true) then
        update public.customer_users set can_view_voucher_performance=false,
          voucher_performance_override=case when voucher_performance_override is false then false end
          where tenant_id=p_tenant and id=target.id;
      end if;
      expected_modules := array(select m from unnest(before_modules) m where not(m=any(removed_modules)));
    end if;

    after_modules := public.permission_effective_modules(p_tenant,target.id);
    if not (after_modules <@ expected_modules and expected_modules <@ after_modules)
    then raise exception 'PERMISSION_SCOPE'; end if;
    if p_action='revoke' then
      update public.feature_grant_notifications set acknowledged_at=now()
        where tenant_id=p_tenant and user_id=target.id and acknowledged_at is null
          and (module_id=any(before_modules) or module_id=any(removed_modules))
          and not(module_id=any(after_modules));
    end if;
    update public.customer_users set permissions_version=permissions_version+1 where id=target.id and tenant_id=p_tenant;
    insert into public.user_access_audit_log(tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
    values(p_tenant,actor.id,target.id,actor.email,gen_random_uuid(),
      jsonb_build_object('operation','change_selected_feature_access_member','rootRequestId',p_request_id),
      jsonb_build_object('enabledModules',before_modules,'mode',target.module_access_mode,'moduleRows',previous_rows,'permissionsVersion',target.permissions_version,'voucherPerformanceOverride',coalesce(target.voucher_performance_override,case when target.can_view_voucher_performance then true end)),
      jsonb_build_object('enabledModules',after_modules,'mode',after_mode,'permissionsVersion',target.permissions_version+1,
        'voucherPerformanceOverride',(select coalesce(voucher_performance_override,case when can_view_voucher_performance then true end)
          from public.customer_users where tenant_id=p_tenant and id=target.id)),
      jsonb_build_object('id',target.id));
    changed := changed+1;
  end loop;

  result := jsonb_build_object('changed',changed,'unchanged',unchanged,'skipped',skipped,'converted',converted);
  insert into public.user_access_audit_log(tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
  values(p_tenant,actor.id,actor.id,actor.email,p_request_id,payload,'{}'::jsonb,'{}'::jsonb,result);
  return result;
end $function$;
revoke all on function public.change_selected_feature_access(text,text,text,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.change_selected_feature_access(text,text,text,text,jsonb,uuid) to service_role;

create or replace function public.grant_feature_to_all(p_tenant text,p_actor text,p_module text,p_request_id uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare actor public.customer_users;target public.customer_users;prior public.user_access_audit_log;before_modules text[];after_modules text[];before_value jsonb;after_value jsonb;child_id uuid;result jsonb;granted int:=0;skipped int:=0;already_enabled int:=0;
begin
 if p_tenant is null or p_actor is null or p_request_id is null or p_module is null or not(p_module=any(array['overview','design','calculator','packages','advertising','orders','protection','live_calendar','actions','overview_leaderboard','overview_store_sales','overview_voucher_performance'])) then raise exception 'PERMISSION_INVALID';end if;
 perform pg_advisory_xact_lock(hashtext(p_tenant),hashtext('user-access-write'));
 if not exists(select 1 from public.tenants where id=p_tenant and active) then raise exception 'PERMISSION_ACCESS_DENIED';end if;
 select * into actor from public.customer_users where tenant_id=p_tenant and email=lower(p_actor) for share;
 if not found or not actor.active or actor.role<>'superadmin' then raise exception 'PERMISSION_ACCESS_DENIED';end if;
 select * into prior from public.user_access_audit_log where tenant_id=p_tenant and request_id=p_request_id;
 if found then if prior.request_payload is distinct from jsonb_build_object('operation','grant_feature_to_all','actor',lower(p_actor),'module',p_module) then raise exception 'PERMISSION_REQUEST_CONFLICT';end if;return prior.result;end if;
 for target in select * from public.customer_users where tenant_id=p_tenant and active and role<>'superadmin' order by id for update loop
  before_modules:=public.permission_effective_modules(p_tenant,target.id);
  if p_module in ('overview_leaderboard','overview_store_sales','overview_voucher_performance') and not ('overview'=any(before_modules))
  then skipped:=skipped+1;continue;end if;
  if (p_module='overview_voucher_performance' and target.voucher_performance_override is true)
    or (p_module<>'overview_voucher_performance' and p_module=any(before_modules))
  then already_enabled:=already_enabled+1;continue;end if;
  if p_module in('live_calendar','overview_store_sales') and (target.store_access_mode<>'selected' or cardinality(public.permission_effective_stores(p_tenant,target.id))=0) then skipped:=skipped+1;continue;end if;
  if p_module='overview_leaderboard' and target.store_access_mode='selected' and cardinality(public.permission_effective_stores(p_tenant,target.id))=0 then skipped:=skipped+1;continue;end if;
  before_value:=jsonb_build_object('enabledModules',before_modules,'permissionsVersion',target.permissions_version::text);
  if p_module='overview_voucher_performance' then
    before_value:=before_value||jsonb_build_object('voucherPerformanceOverride',
      coalesce(target.voucher_performance_override,case when target.can_view_voucher_performance then true end));
    update public.customer_users set can_view_voucher_performance=false,voucher_performance_override=true
      where tenant_id=p_tenant and id=target.id;
  else
    insert into public.user_module_permissions(user_id,module_id,enabled,additive_grant,updated_at)
    values(target.id,p_module,true,true,now())
    on conflict(user_id,module_id) do update set enabled=true,additive_grant=true,updated_at=excluded.updated_at;
  end if;
  if p_module='overview' then perform public.reset_overview_section_grants(p_tenant,actor.id,target.id); end if;
  update public.customer_users set permissions_version=permissions_version+1 where id=target.id;
  after_modules:=public.permission_effective_modules(p_tenant,target.id);
  if not(p_module=any(after_modules)) or ('overview_leaderboard_all_stores'=any(after_modules) and not('overview_leaderboard_all_stores'=any(before_modules))) then raise exception 'PERMISSION_SCOPE';end if;
  after_value:=jsonb_build_object('enabledModules',after_modules,'permissionsVersion',(target.permissions_version+1)::text);
  if p_module='overview_voucher_performance' then after_value:=after_value||jsonb_build_object('voucherPerformanceOverride',true);end if;
  child_id:=gen_random_uuid();
  insert into public.user_access_audit_log(id,tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
  values(child_id,p_tenant,actor.id,target.id,lower(p_actor),gen_random_uuid(),jsonb_build_object('operation','grant_feature_to_all_member','module',p_module,'rootRequestId',p_request_id),before_value,after_value,jsonb_build_object('id',target.id,'version',(target.permissions_version+1)::text));
  granted:=granted+1;
 end loop;
 result:=jsonb_build_object('granted',granted,'skipped',skipped,'alreadyEnabled',already_enabled);
 insert into public.user_access_audit_log(tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
 values(p_tenant,actor.id,actor.id,lower(p_actor),p_request_id,jsonb_build_object('operation','grant_feature_to_all','actor',lower(p_actor),'module',p_module),jsonb_build_object('operation','grant_feature_to_all'),jsonb_build_object('operation','grant_feature_to_all'),result);
 return result;
end $$;
revoke all on function public.grant_feature_to_all(text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.grant_feature_to_all(text,text,text,uuid) to service_role;

-- Keep the legacy defaults command compatible. This command saves both choices atomically.
create or replace function public.save_client_module_defaults_with_voucher(
 p_tenant text,p_actor text,p_enabled text[],p_request_id uuid,p_voucher_default boolean
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 voucher_id constant text := 'overview_voucher_performance';
 actor public.customer_users;
 prior public.user_access_audit_log;
 target public.customer_users;
 old_default boolean;
 previous_members jsonb;
 member_before jsonb;
 was_enabled boolean;
 now_enabled boolean;
 final_modules text[];
 payload jsonb;
 result jsonb;
 inner_request_id uuid;
begin
 if p_tenant is null or p_actor is null or p_enabled is null or p_request_id is null or p_voucher_default is null then
  raise exception 'PERMISSION_INVALID';
 end if;
 perform pg_advisory_xact_lock(hashtext(p_tenant),hashtext('user-access-write'));
 select u.* into actor from public.customer_users u join public.tenants t on t.id=u.tenant_id and t.active
 where u.tenant_id=p_tenant and u.email=lower(p_actor) and u.active and u.role='superadmin' for share of u;
 if not found then raise exception 'PERMISSION_ACCESS_DENIED';end if;
 payload:=jsonb_build_object('operation','save_client_module_defaults_with_voucher','enabledModules',p_enabled,'voucherPerformanceDefault',p_voucher_default);
 select * into prior from public.user_access_audit_log where tenant_id=p_tenant and request_id=p_request_id;
 if found then
  if prior.actor_user_id<>actor.id or prior.request_payload is distinct from payload then raise exception 'PERMISSION_REQUEST_CONFLICT';end if;
  return prior.result;
 end if;
 inner_request_id:=md5('shopeehub:voucher-client-defaults:'||p_request_id::text)::uuid;
 if exists(select 1 from public.user_access_audit_log where tenant_id=p_tenant and request_id=inner_request_id)
 then raise exception 'PERMISSION_REQUEST_CONFLICT';end if;
 old_default:=exists(select 1 from public.tenant_module_permissions where tenant_id=p_tenant and module_id=voucher_id and enabled);
 select coalesce(jsonb_object_agg(u.id::text,jsonb_build_object(
   'enabledModules',public.permission_effective_modules(p_tenant,u.id),'permissionsVersion',u.permissions_version,
   'voucherPerformanceOverride',coalesce(u.voucher_performance_override,case when u.can_view_voucher_performance then true end))), '{}'::jsonb)
 into previous_members from public.customer_users u where u.tenant_id=p_tenant and u.active and u.role<>'superadmin';
 result:=public.save_client_module_defaults(p_tenant,p_actor,p_enabled,inner_request_id);
 insert into public.tenant_module_permissions(tenant_id,module_id,enabled,updated_by,updated_at)
 values(p_tenant,voucher_id,p_voucher_default,actor.email,now())
 on conflict(tenant_id,module_id) do update set enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=excluded.updated_at
 where tenant_module_permissions.enabled is distinct from excluded.enabled;

 for target in select * from public.customer_users where tenant_id=p_tenant and active and role<>'superadmin' order by id for update loop
  final_modules:=public.permission_effective_modules(p_tenant,target.id);
  member_before:=previous_members->(target.id::text);
  was_enabled:=coalesce((member_before->'enabledModules')?voucher_id,false);
  now_enabled:=voucher_id=any(final_modules);
  if was_enabled=now_enabled then continue;end if;
  update public.customer_users set permissions_version=permissions_version+1 where tenant_id=p_tenant and id=target.id;
  if not now_enabled then
   update public.feature_grant_notifications set acknowledged_at=now()
   where tenant_id=p_tenant and user_id=target.id and module_id=voucher_id and acknowledged_at is null;
  end if;
  insert into public.user_access_audit_log(tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
  values(p_tenant,actor.id,target.id,actor.email,gen_random_uuid(),
   jsonb_build_object('operation','save_voucher_default_member','module',voucher_id,'rootRequestId',p_request_id),
   (coalesce(member_before,'{}'::jsonb)-'enabledModules')||jsonb_build_object('effectiveModules',member_before->'enabledModules',
     'enabledModules',case when was_enabled then jsonb_build_array(voucher_id) else '[]'::jsonb end),
   jsonb_build_object('effectiveModules',final_modules,'permissionsVersion',target.permissions_version+1,
     'enabledModules',case when now_enabled then jsonb_build_array(voucher_id) else '[]'::jsonb end,
     'voucherPerformanceOverride',coalesce(target.voucher_performance_override,case when target.can_view_voucher_performance then true end)),
   jsonb_build_object('id',target.id));
 end loop;
 if p_voucher_default then result:=jsonb_set(result,'{enabledModules}',(result->'enabledModules')||jsonb_build_array(voucher_id));end if;
 insert into public.user_access_audit_log(tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
 values(p_tenant,actor.id,actor.id,actor.email,p_request_id,payload,jsonb_build_object('voucherPerformanceDefault',old_default),
   jsonb_build_object('voucherPerformanceDefault',p_voucher_default),result);
 return result;
end $$;
revoke all on function public.save_client_module_defaults_with_voucher(text,text,text[],uuid,boolean) from public,anon,authenticated;
grant execute on function public.save_client_module_defaults_with_voucher(text,text,text[],uuid,boolean) to service_role;
