-- Canonical Voucher Performance client default, compatible with Production's existing module CHECK.
-- Apply after the four reviewed Voucher artifacts (observations, periods, individual permission, defaults/bulk).
-- This is additive: preserve every constraint, table, grant/default row and existing user override.
-- Own-environment compatibility seed only: never read another project or import Stage business data.
do $prepare$
begin
  if not exists(select 1 from information_schema.columns
    where table_schema='public' and table_name='tenants' and column_name='voucher_performance_default') then
    alter table public.tenants add column voucher_performance_default boolean not null default false;
    -- Stage may already hold an explicit Voucher default in its less restrictive legacy module table.
    -- Seed only when the canonical column is first created; reruns never overwrite a later admin choice.
    update public.tenants t set voucher_performance_default=true
    where exists(select 1 from public.tenant_module_permissions p
      where p.tenant_id=t.id and p.module_id='overview_voucher_performance' and p.enabled);
  end if;
  if not exists(select 1 from pg_attribute a where a.attrelid='public.tenants'::regclass
    and a.attname='voucher_performance_default' and a.atttypid='boolean'::regtype and a.attnotnull and not a.attisdropped) then
    raise exception 'Unexpected canonical Voucher default column definition';
  end if;
end
$prepare$;
comment on column public.tenants.voucher_performance_default is
  'Explicit Voucher Performance default for role-default members with effective Overview; absent legacy state is false. User overrides take precedence.';
-- Existing service role has table SELECT but no table UPDATE. Limit the new invoker capability to this column.
grant update(voucher_performance_default) on public.tenants to service_role;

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
      u.module_access_mode='role_default' and coalesce((select t.voucher_performance_default
        from public.tenants t where t.id=p_tenant),false))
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
 select t.voucher_performance_default into old_default from public.tenants t
 where t.id=p_tenant and t.active for update;
 if not found then raise exception 'PERMISSION_ACCESS_DENIED';end if;
 select coalesce(jsonb_object_agg(u.id::text,jsonb_build_object(
   'enabledModules',public.permission_effective_modules(p_tenant,u.id),'permissionsVersion',u.permissions_version,
   'voucherPerformanceOverride',coalesce(u.voucher_performance_override,case when u.can_view_voucher_performance then true end))), '{}'::jsonb)
 into previous_members from public.customer_users u where u.tenant_id=p_tenant and u.active and u.role<>'superadmin';
 result:=public.save_client_module_defaults(p_tenant,p_actor,p_enabled,inner_request_id);
 update public.tenants set voucher_performance_default=p_voucher_default
 where id=p_tenant and voucher_performance_default is distinct from p_voucher_default;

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
