-- Run only after the five reviewed Voucher migrations. Synthetic rows; explicit ROLLBACK.
-- Compatible with Production's restrictive tenant-module CHECK and isolated Stage.
begin;
do $test$
declare
  t text := 'voucher-default-qc-'||replace(gen_random_uuid()::text,'-','');
  actor_email text := t||'-owner@example.invalid';
  owner_id bigint;
  inherited_id bigint;
  custom_id bigint;
  legacy_id bigint;
  manager_id bigint;
  no_parent_id bigint;
  request_uuid uuid := gen_random_uuid();
  result jsonb;
  audit_count bigint;
  notice_count bigint;
  before_constraint text;
  payload jsonb;
  voucher_id constant text := 'overview_voucher_performance';
begin
  select coalesce(string_agg(pg_get_constraintdef(oid),E'\n' order by conname),'') into before_constraint
  from pg_constraint where conrelid='public.tenant_module_permissions'::regclass and contype='c';
  if has_function_privilege('anon','public.save_client_module_defaults_with_voucher(text,text,text[],uuid,boolean)','EXECUTE')
    or has_function_privilege('authenticated','public.save_client_module_defaults_with_voucher(text,text,text[],uuid,boolean)','EXECUTE')
    or not has_column_privilege('service_role','public.tenants','voucher_performance_default','UPDATE')
    or has_table_privilege('service_role','public.tenants','UPDATE')
    or has_column_privilege('anon','public.tenants','voucher_performance_default','UPDATE')
    or has_column_privilege('authenticated','public.tenants','voucher_performance_default','UPDATE') then
    raise exception 'Unexpected Voucher default RPC/column privileges';
  end if;
  insert into public.tenants(id,name,active) values(t,'Voucher default synthetic QC',true);
  insert into public.customer_users(tenant_id,email,role,active,module_access_mode,store_access_mode)
    values(t,actor_email,'superadmin',true,'role_default','all') returning id into owner_id;
  insert into public.customer_users(tenant_id,email,role,active,module_access_mode,store_access_mode)
    values(t,t||'-inherited@example.invalid','customer',true,'role_default','all') returning id into inherited_id;
  insert into public.customer_users(tenant_id,email,role,active,module_access_mode,store_access_mode)
    values(t,t||'-custom@example.invalid','customer',true,'custom','selected') returning id into custom_id;
  insert into public.customer_users(tenant_id,email,role,active,module_access_mode,store_access_mode,can_view_voucher_performance)
    values(t,t||'-legacy@example.invalid','customer',true,'custom','selected',true) returning id into legacy_id;
  insert into public.customer_users(tenant_id,email,role,active,module_access_mode,store_access_mode)
    values(t,t||'-manager@example.invalid','manager',true,'role_default','all') returning id into manager_id;
  insert into public.user_module_permissions(user_id,module_id,enabled)
    values(custom_id,'overview',true),(legacy_id,'overview',true);
  if (select voucher_performance_default from public.tenants where id=t)
    or voucher_id=any(public.permission_effective_modules(t,inherited_id))
    or not(voucher_id=any(public.permission_effective_modules(t,legacy_id))) then
    raise exception 'Initial OFF/legacy compatibility failed';
  end if;

  -- Exercise the actual SECURITY INVOKER write with the server role, not an owner-only illusion.
  begin
    execute 'set local role service_role';
    result := public.save_client_module_defaults_with_voucher(t,actor_email,array['overview','packages'],request_uuid,true);
    execute 'reset role';
  exception when others then execute 'reset role';raise;
  end;
  if not(select voucher_performance_default from public.tenants where id=t)
    or not(voucher_id=any(public.permission_effective_modules(t,inherited_id)))
    or not(voucher_id=any(public.permission_effective_modules(t,manager_id)))
    or voucher_id=any(public.permission_effective_modules(t,custom_id))
    or not(voucher_id=any(public.permission_effective_modules(t,legacy_id)))
    or exists(select 1 from public.tenant_module_permissions where tenant_id=t and module_id=voucher_id) then
    raise exception 'Canonical default, Custom denial, Manager, legacy grant or CHECK isolation failed';
  end if;
  select count(*) into audit_count from public.user_access_audit_log where tenant_id=t;
  select count(*) into notice_count from public.feature_grant_notifications where tenant_id=t and module_id=voucher_id;
  if notice_count<>2 then raise exception 'Expected exactly two effective inherited grant notices';end if;
  if public.save_client_module_defaults_with_voucher(t,actor_email,array['overview','packages'],request_uuid,true) is distinct from result
    or (select count(*) from public.user_access_audit_log where tenant_id=t)<>audit_count
    or (select count(*) from public.feature_grant_notifications where tenant_id=t and module_id=voucher_id)<>notice_count then
    raise exception 'Exact defaults replay changed rows';
  end if;
  begin
    perform public.save_client_module_defaults_with_voucher(t,actor_email,array['overview','packages'],request_uuid,false);
    raise exception 'Changed request replay accepted';
  exception when raise_exception then if sqlerrm<>'PERMISSION_REQUEST_CONFLICT' then raise;end if;end;
  begin
    perform public.save_client_module_defaults_with_voucher(t,t||'-manager@example.invalid',array['overview','packages'],gen_random_uuid(),false);
    raise exception 'Non-owner defaults change accepted';
  exception when raise_exception then if sqlerrm<>'PERMISSION_ACCESS_DENIED' then raise;end if;end;
  begin
    perform public.save_client_module_defaults_with_voucher('foreign-'||t,actor_email,array['overview','packages'],gen_random_uuid(),false);
    raise exception 'Cross-tenant defaults change accepted';
  exception when raise_exception then if sqlerrm<>'PERMISSION_ACCESS_DENIED' then raise;end if;end;

  payload:=jsonb_build_object('displayName','Explicit opt-out','role','customer','active',true,
    'moduleAccessMode','role_default','enabledModules','[]'::jsonb,'storeAccessMode','all','storeIds','[]'::jsonb,
    'canManagePermissions',false,'expectedVersion',(select permissions_version::text from public.customer_users where id=inherited_id),'requestId',gen_random_uuid());
  perform public.save_user_access_with_overview_sections(t,actor_email,inherited_id,payload,'{"voucherPerformance":false}',null);
  perform public.save_client_module_defaults_with_voucher(t,actor_email,array['overview','packages'],gen_random_uuid(),false);
  perform public.save_client_module_defaults_with_voucher(t,actor_email,array['overview','packages'],gen_random_uuid(),true);
  if voucher_id=any(public.permission_effective_modules(t,inherited_id))
    or (select voucher_performance_override from public.customer_users where id=inherited_id) is distinct from false
    or not(voucher_id=any(public.permission_effective_modules(t,legacy_id))) then
    raise exception 'Explicit deny or legacy grant did not survive default changes';
  end if;
  -- A deliberate global default can accompany a newly effective Overview; explicit false still wins.
  perform public.save_client_module_defaults_with_voucher(t,actor_email,array['packages'],gen_random_uuid(),true);
  insert into public.customer_users(tenant_id,email,role,active,module_access_mode,store_access_mode)
    values(t,t||'-parent@example.invalid','customer',true,'role_default','all') returning id into no_parent_id;
  perform public.change_selected_feature_access(t,actor_email,'overview','grant',
    jsonb_build_array(jsonb_build_object('id',no_parent_id,'version',0)),gen_random_uuid());
  if not(voucher_id=any(public.permission_effective_modules(t,no_parent_id))) then
    raise exception 'Selected Overview grant failed configured inheritance';
  end if;
  perform public.save_client_module_defaults_with_voucher(t,actor_email,array['overview','packages'],gen_random_uuid(),true);
  if voucher_id=any(public.permission_effective_modules(t,inherited_id)) then
    raise exception 'Joint parent/default activation defeated explicit false';
  end if;
  if (select coalesce(string_agg(pg_get_constraintdef(oid),E'\n' order by conname),'')
      from pg_constraint where conrelid='public.tenant_module_permissions'::regclass and contype='c')
    is distinct from before_constraint
    or exists(select 1 from public.user_module_permissions where user_id in(inherited_id,custom_id,legacy_id,manager_id,no_parent_id) and module_id=voucher_id)
    or cardinality(public.permission_effective_modules('foreign-'||t,inherited_id))<>0 then
    raise exception 'Constraint, virtual-row or tenant isolation changed';
  end if;
end
$test$;
rollback;
select 'Canonical tenant default, server-role column write, default/manual/bulk inheritance, replay and isolation passed; fixtures rolled back' as result;
