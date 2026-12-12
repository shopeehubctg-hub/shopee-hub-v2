alter table public.customer_users
  add column can_view_notification_center boolean not null default true;

create table public.package_notification_seen (
  tenant_id text not null,
  user_id bigint not null,
  package_version_id text not null references public.package_versions(id),
  seen_at timestamptz not null default now(),
  primary key (tenant_id, user_id, package_version_id),
  foreign key (tenant_id, user_id) references public.customer_users (tenant_id, id)
);
alter table public.package_notification_seen enable row level security;
revoke all on table public.package_notification_seen from public, anon, authenticated, service_role;

-- Match the portal's existing effective access: explicit section grants depend on the member's
-- actual Overview access. Role defaults continue to determine inherited Overview access.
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
    and case when m.id='overview_leaderboard_all_stores' then
      u.module_access_mode='custom' and exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id=m.id and p.enabled and not p.additive_grant)
      and exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id='overview_leaderboard' and p.enabled and (p.additive_grant or u.module_access_mode='custom'))
    else exists(select 1 from public.user_module_permissions p where p.user_id=u.id and p.module_id=m.id and p.enabled and (p.additive_grant or u.module_access_mode='custom')) end
   )
  )
 ) select coalesce(array_agg(id order by id),array[]::text[]) from(select id from base union all select id from sections)x
$function$;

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
  result jsonb;
  item record;
begin
  if p_tenant is null or p_actor is null or p_target_id is null
    or jsonb_typeof(p_sections) is distinct from 'object' or p_sections = '{}'::jsonb
    or coalesce(p_payload->>'requestId','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or exists (select 1 from jsonb_each(p_sections) e where jsonb_typeof(e.value) <> 'boolean'
      or e.key not in ('overview_leaderboard','overview_store_sales','overview_payment_gateway','notificationCenter'))
    or (p_sections ? 'notificationCenter' and p_payload->>'role' is distinct from 'manager')
    or (p_sections - 'notificationCenter' <> '{}'::jsonb and p_payload->>'moduleAccessMode' is distinct from 'role_default') then
    raise exception 'PERMISSION_INVALID';
  end if;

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

  if p_dashboard_upload is null then
    perform public.save_user_access(p_tenant,p_actor,p_target_id,p_payload);
  else
    perform public.save_user_access_with_dashboard_upload(p_tenant,p_actor,p_target_id,p_payload,p_dashboard_upload);
  end if;
  select * into saved from public.customer_users where tenant_id=p_tenant and id=p_target_id;
  base_modules := public.permission_effective_modules(p_tenant,p_target_id);

  for item in select key,value::text::boolean as enabled from jsonb_each(p_sections - 'notificationCenter') order by key loop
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

  final_modules := public.permission_effective_modules(p_tenant,p_target_id);
  for item in select key,value::text::boolean as enabled from jsonb_each(p_sections - 'notificationCenter') loop
    if item.enabled is distinct from (item.key=any(final_modules)) then
      raise exception 'PERMISSION_INVALID';
    end if;
    if not item.enabled then
      update public.feature_grant_notifications set acknowledged_at=now()
        where tenant_id=p_tenant and user_id=p_target_id and module_id=item.key and acknowledged_at is null;
    end if;
  end loop;

  if p_sections ? 'notificationCenter' and (p_sections->>'notificationCenter')::boolean
    and (not saved.active or not (array['overview','packages'] <@ base_modules)) then
    raise exception 'PERMISSION_INVALID';
  end if;
  update public.customer_users set
    can_view_notification_center=coalesce((p_sections->>'notificationCenter')::boolean, can_view_notification_center),
    permissions_version=permissions_version+1
    where tenant_id=p_tenant and id=p_target_id returning * into saved;
  result := jsonb_build_object('id',p_target_id,'version',saved.permissions_version::text);
  insert into public.user_access_audit_log
    (tenant_id,actor_user_id,target_user_id,actor_email,request_id,request_payload,before_value,after_value,result)
  values (p_tenant,actor_id,p_target_id,lower(p_actor),section_request_id,request_content,
    jsonb_build_object('enabledModules',base_modules,'notificationCenter',original.can_view_notification_center),
    jsonb_build_object('enabledModules',final_modules,
      'notificationCenter',saved.can_view_notification_center),result);
  return result;
end;
$$;
revoke all on function public.save_user_access_with_overview_sections(text,text,bigint,jsonb,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.save_user_access_with_overview_sections(text,text,bigint,jsonb,jsonb,boolean) to service_role;
