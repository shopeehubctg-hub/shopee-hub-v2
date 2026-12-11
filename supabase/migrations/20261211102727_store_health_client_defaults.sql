-- Keep existing effective access until an administrator explicitly saves Health as a customer default.
alter table public.user_module_permissions add column if not exists exclude_inherited boolean not null default false;

CREATE OR REPLACE FUNCTION public.permission_effective_modules(p_tenant text, p_user_id bigint)
 RETURNS text[]
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 with member as(select * from public.customer_users where id=p_user_id and tenant_id=p_tenant),
 modules(id) as(select unnest(array['overview','design','calculator','packages','advertising','orders','health','protection','live_calendar','actions','overview_leaderboard','overview_leaderboard_all_stores','overview_store_sales','overview_payment_gateway'])),
 base as(
  select m.id from member u cross join modules m where m.id not like 'overview_%' and(
   u.role='superadmin'
   or exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id=m.id and p.enabled and p.additive_grant)
   or (m.id<>'health' and u.module_access_mode='custom' and exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id=m.id and p.enabled and not p.additive_grant))
   or (m.id='health' and u.role='customer' and u.module_access_mode='role_default'
       and exists(select 1 from public.tenant_module_permissions t
         where t.tenant_id=p_tenant and t.module_id='health' and t.enabled)
       and not exists(select 1 from public.user_module_permissions p
         where p.user_id=u.id and p.module_id='health' and p.exclude_inherited))
   or (m.id<>'health' and u.module_access_mode='role_default' and case when m.id='live_calendar' then exists(select 1 from public.tenant_module_permissions t where t.tenant_id=p_tenant and t.module_id=m.id and t.enabled) else not exists(select 1 from public.tenant_module_permissions t where t.tenant_id=p_tenant and t.module_id=m.id and not t.enabled) end)
  )
 ), sections as(
  select m.id from member u cross join modules m where m.id like 'overview_%' and(
   u.role='superadmin' or(
    exists(select 1 from base where id='overview')
    and (m.id='overview_payment_gateway' or not exists(select 1 from public.tenant_module_permissions t
      where t.tenant_id=p_tenant and t.module_id='overview' and not t.enabled))
    and case when m.id='overview_leaderboard_all_stores' then
      u.module_access_mode='custom' and exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id=m.id and p.enabled and not p.additive_grant)
      and exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id='overview_leaderboard' and p.enabled and (p.additive_grant or u.module_access_mode='custom'))
    else exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id=m.id and p.enabled and (p.additive_grant or u.module_access_mode='custom')) end
   )
  )
 ) select coalesce(array_agg(id order by id),array[]::text[]) from(select id from base union all select id from sections)x
$function$;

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
  if 'health'=any(target_modules) and target.module_access_mode='role_default'
    and not exists(select 1 from public.user_module_permissions p where p.user_id=target.id
      and p.module_id='health' and p.enabled and p.additive_grant)
    then raise exception 'PERMISSION_INHERITED_HEALTH';end if;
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
 before_value:=jsonb_build_object('displayName',coalesce(target.display_name,''),'role',target.role,'active',target.active,'moduleAccessMode',target.module_access_mode,'enabledModules',target_modules,'storeAccessMode',target.store_access_mode,'storeIds',target_stores,'canManagePermissions',target.can_manage_permissions,'permissionsVersion',target.permissions_version::text);
 update public.customer_users set display_name=nullif(trim(p_payload->>'displayName'),''),
 role=p_payload->>'role',active=(p_payload->>'active')::boolean,module_access_mode=p_payload->>'moduleAccessMode',store_access_mode=p_payload->>'storeAccessMode',
 can_manage_permissions=case when actor.role='superadmin' then (p_payload->>'canManagePermissions')::boolean else target.can_manage_permissions end,
 permissions_version=target.permissions_version+1 where id=target.id and tenant_id=p_tenant returning * into saved;
 if saved.module_access_mode='custom' then
  insert into public.user_module_permissions(user_id,module_id,enabled,updated_at)
  select saved.id,m,m=any(selected_modules),now() from unnest(ordinary) m
  where m<>'health' or not(p_payload?'storeHealthAccess')
  on conflict(user_id,module_id) do update set enabled=excluded.enabled,updated_at=excluded.updated_at;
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
 after_value:=jsonb_build_object('displayName',coalesce(saved.display_name,''),'role',saved.role,'active',saved.active,'moduleAccessMode',saved.module_access_mode,'enabledModules',public.permission_effective_modules(p_tenant,saved.id),'storeAccessMode',saved.store_access_mode,'storeIds',public.permission_effective_stores(p_tenant,saved.id),'canManagePermissions',saved.can_manage_permissions,'permissionsVersion',saved.permissions_version::text);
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
    'overview_leaderboard_all_stores','overview_store_sales','overview_payment_gateway'];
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
    then array['overview','overview_leaderboard','overview_leaderboard_all_stores','overview_store_sales','overview_payment_gateway']
    when p_module='overview_leaderboard' then array[p_module,'overview_leaderboard_all_stores']
    else array[p_module] end;
  for item in select x from jsonb_array_elements(p_users) x order by (x->>'id')::bigint loop
    select * into target from public.customer_users where tenant_id=p_tenant and id=(item->>'id')::bigint for update;
    if not found or not target.active or target.role='superadmin' then raise exception 'PERMISSION_SCOPE'; end if;
    if target.permissions_version <> (item->>'version')::bigint then raise exception 'PERMISSION_VERSION_CONFLICT'; end if;

    before_modules := public.permission_effective_modules(p_tenant,target.id);
    if (p_module=any(before_modules)) = (p_action='grant')
      and not (p_action='revoke' and p_module in ('overview','overview_leaderboard','overview_leaderboard_all_stores','overview_store_sales','overview_payment_gateway') and exists(
        select 1 from public.user_module_permissions where user_id=target.id and enabled
          and (module_id=p_module or (p_module='overview_leaderboard' and module_id='overview_leaderboard_all_stores')
            or (p_module='overview' and module_id='overview_payment_gateway'))
      ))
    then
      unchanged := unchanged+1;
      continue;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('module',module_id,'enabled',enabled,'additive',additive_grant,'excludeInherited',exclude_inherited)
      order by module_id),'[]'::jsonb) into previous_rows
    from public.user_module_permissions where user_id=target.id;

    after_mode := target.module_access_mode;
    if p_action='grant' then
      if p_module='overview_payment_gateway' and not ('overview'=any(before_modules))
      then skipped := skipped+1; continue; end if;
      if p_module='overview_leaderboard_all_stores'
        and (target.module_access_mode<>'custom' or not ('overview_leaderboard'=any(before_modules)))
      then skipped := skipped+1; continue; end if;
      if (p_module in ('live_calendar','overview_store_sales') and target.store_access_mode <> 'selected')
        or (p_module in ('live_calendar','overview_store_sales','overview_leaderboard') and target.store_access_mode='selected'
          and cardinality(public.permission_effective_stores(p_tenant,target.id))=0)
      then skipped := skipped+1; continue; end if;
      added_modules := case when p_module in ('overview_leaderboard','overview_store_sales') and not ('overview'=any(before_modules))
        then array['overview',p_module] else array[p_module] end;
      foreach module in array added_modules loop
        insert into public.user_module_permissions(user_id,module_id,enabled,additive_grant,updated_at)
          values(target.id,module,true,module<>'overview_leaderboard_all_stores',now())
          on conflict(user_id,module_id) do update set enabled=true,additive_grant=excluded.additive_grant,
            exclude_inherited=case when excluded.module_id='health' then false else user_module_permissions.exclude_inherited end,
            updated_at=excluded.updated_at;
      end loop;
      expected_modules := before_modules || added_modules;
    else
      if p_module='health' then
        insert into public.user_module_permissions(user_id,module_id,enabled,additive_grant,exclude_inherited,updated_at)
          values(target.id,'health',false,false,true,now())
          on conflict(user_id,module_id) do update set enabled=false,additive_grant=false,exclude_inherited=true,updated_at=now();
      else
        update public.user_module_permissions set enabled=false,additive_grant=false,updated_at=now()
          where user_id=target.id and enabled
            and (module_id=p_module or (p_module='overview_leaderboard' and module_id='overview_leaderboard_all_stores')
              or (p_module='overview' and module_id='overview_payment_gateway'));
      end if;
      if p_module=any(public.permission_effective_modules(p_tenant,target.id)) then
        update public.user_module_permissions set enabled=false,updated_at=now()
          where user_id=target.id and enabled and not additive_grant and module_id=any(managed_modules) and not(module_id=any(before_modules));
        foreach module in array before_modules loop
          if module=any(removed_modules) then continue; end if;
          insert into public.user_module_permissions(user_id,module_id,enabled,additive_grant,updated_at)
            values(target.id,module,true,module='health',now())
            on conflict(user_id,module_id) do update set enabled=true,
              additive_grant=case when excluded.module_id='health' then true else user_module_permissions.additive_grant end,
              exclude_inherited=case when excluded.module_id='health' then false else user_module_permissions.exclude_inherited end,
              updated_at=excluded.updated_at;
        end loop;
        update public.customer_users set module_access_mode='custom' where id=target.id and tenant_id=p_tenant;
        after_mode := 'custom';
        converted := converted + 1;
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
      jsonb_build_object('enabledModules',before_modules,'mode',target.module_access_mode,'moduleRows',previous_rows,'permissionsVersion',target.permissions_version),
      jsonb_build_object('enabledModules',after_modules,'mode',after_mode,'permissionsVersion',target.permissions_version+1),
      jsonb_build_object('id',target.id));
    changed := changed+1;
  end loop;

  result := jsonb_build_object('changed',changed,'unchanged',unchanged,'skipped',skipped,'converted',converted);
  insert into public.user_access_audit_log(tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
  values(p_tenant,actor.id,actor.id,actor.email,p_request_id,payload,'{}'::jsonb,'{}'::jsonb,result);
  return result;
end $function$;


CREATE OR REPLACE FUNCTION public.save_client_module_defaults(
 p_tenant text, p_actor text, p_enabled text[], p_request_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $function$
declare
 actor public.customer_users;
 prior public.user_access_audit_log;
 payload jsonb;
 result jsonb;
 defaults_before text[];
 health_was_on boolean;
 health_is_on boolean;
 supported constant text[]:=array['overview','design','calculator','packages','advertising','orders','health','protection','live_calendar','actions'];
begin
 if p_tenant is null or p_actor is null or p_request_id is null or p_enabled is null
    or array_position(p_enabled,null) is not null or not(p_enabled <@ supported)
    or cardinality(p_enabled)<>(select count(distinct id) from unnest(p_enabled) id)
 then raise exception 'PERMISSION_INVALID'; end if;
 perform pg_advisory_xact_lock(hashtext(p_tenant),hashtext('user-access-write'));
 if not exists (select 1 from public.tenants where id=p_tenant and active)
 then raise exception 'PERMISSION_ACCESS_DENIED'; end if;
 select * into actor from public.customer_users where tenant_id=p_tenant and email=lower(p_actor) for share;
 if not found or not actor.active or actor.role<>'superadmin'
 then raise exception 'PERMISSION_ACCESS_DENIED'; end if;
 payload:=jsonb_build_object('operation','save_client_module_defaults','enabledModules',p_enabled);
 select * into prior from public.user_access_audit_log where tenant_id=p_tenant and request_id=p_request_id;
 if found then
  if prior.actor_user_id<>actor.id or prior.request_payload is distinct from payload
  then raise exception 'PERMISSION_REQUEST_CONFLICT'; end if;
  return prior.result;
 end if;
 select array(select m from unnest(supported) m
   left join public.tenant_module_permissions p on p.tenant_id=p_tenant and p.module_id=m
   where coalesce(p.enabled,m not in ('health','live_calendar'))) into defaults_before;
 health_was_on:='health'=any(defaults_before);
 health_is_on:='health'=any(p_enabled);
 insert into public.tenant_module_permissions(tenant_id,module_id,enabled,updated_by,updated_at)
 select p_tenant,m,m=any(p_enabled),actor.email,now() from unnest(supported) m
 on conflict(tenant_id,module_id) do update set enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=excluded.updated_at
 where tenant_module_permissions.enabled is distinct from excluded.enabled;

 if health_is_on and not health_was_on then
  insert into public.user_access_audit_log(tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
  select p_tenant,actor.id,u.id,actor.email,gen_random_uuid(),
    jsonb_build_object('operation','inherit_store_health','rootRequestId',p_request_id),
    '{"enabledModules":[]}'::jsonb,'{"enabledModules":["health"]}'::jsonb,'{}'::jsonb
  from public.customer_users u
  where u.tenant_id=p_tenant and u.active and u.role='customer' and u.module_access_mode='role_default'
    and not exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id='health'
      and (p.exclude_inherited or (p.enabled and p.additive_grant)));
 elsif health_was_on and not health_is_on then
  update public.feature_grant_notifications n set acknowledged_at=now()
  from public.customer_users u
  where n.tenant_id=p_tenant and n.user_id=u.id and u.tenant_id=p_tenant and n.module_id='health'
    and n.acknowledged_at is null and u.role='customer' and u.module_access_mode='role_default'
    and not exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id='health'
      and p.enabled and p.additive_grant);
 end if;
 result:=jsonb_build_object('enabledModules',p_enabled);
 insert into public.user_access_audit_log(tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
 values(p_tenant,actor.id,actor.id,actor.email,p_request_id,payload,
   jsonb_build_object('clientDefaults',defaults_before),jsonb_build_object('clientDefaults',p_enabled),result);
 return result;
end $function$;

revoke all on function public.save_client_module_defaults(text,text,text[],uuid) from public,anon,authenticated;
grant execute on function public.save_client_module_defaults(text,text,text[],uuid) to service_role;
