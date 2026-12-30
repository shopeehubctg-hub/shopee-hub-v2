begin;
do $test$
declare
  tenant_key text := 'voucher-qc-' || replace(gen_random_uuid()::text, '-', '');
  owner_email text := tenant_key || '-owner@example.invalid';
  manager_email text := tenant_key || '-manager@example.invalid';
  voucher_key constant text := 'overview_voucher_performance';
  owner_id bigint;
  manager_id bigint;
  customer_id bigint;
  inherited_id bigint;
  target bigint;
  expected bigint;
  mode text;
  payload jsonb;
  result jsonb;
  notices bigint;
begin
  insert into public.tenants(id,name,active) values(tenant_key,'Voucher permission QC',true);
  insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
    values(owner_email,tenant_key,'superadmin',true,'role_default','all') returning id into owner_id;
  insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode,can_manage_permissions)
    values(manager_email,tenant_key,'manager',true,'role_default','all',true) returning id into manager_id;
  insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
    values(tenant_key||'-customer@example.invalid',tenant_key,'customer',true,'custom','selected') returning id into customer_id;
  insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
    values(tenant_key||'-inherited@example.invalid',tenant_key,'customer',true,'role_default','selected') returning id into inherited_id;

  if not (voucher_key=any(public.permission_effective_modules(tenant_key,owner_id)))
    or voucher_key=any(public.permission_effective_modules(tenant_key,manager_id)) then
    raise exception 'Unexpected default voucher access';
  end if;

  payload := jsonb_build_object('displayName','Voucher QC customer','role','customer','active',true,
    'moduleAccessMode','custom','enabledModules',jsonb_build_array('overview','packages'),
    'storeAccessMode','selected','storeIds','[]'::jsonb,'canManagePermissions',false,
    'expectedVersion','0','requestId',gen_random_uuid());
  begin
    perform public.save_user_access_with_overview_sections(tenant_key,owner_email,customer_id,payload,'{"voucherPerformance":true}',null);
    raise exception 'A first-time Overview grant included Voucher';
  exception when raise_exception then
    if sqlerrm <> 'PERMISSION_OVERVIEW_GRANT_FIRST' then raise; end if;
  end;
  begin
    perform public.save_user_access(tenant_key,owner_email,customer_id,
      payload || jsonb_build_object('enabledModules',jsonb_build_array('overview',voucher_key)));
    raise exception 'Raw module access bypassed the Voucher grant';
  exception when raise_exception then
    if sqlerrm <> 'PERMISSION_INVALID' then raise; end if;
  end;
  perform public.save_user_access(tenant_key,owner_email,customer_id,payload);
  if voucher_key=any(public.permission_effective_modules(tenant_key,customer_id)) then raise exception 'Overview implied Voucher'; end if;

  foreach target in array array[customer_id,manager_id] loop
    mode := case when target=customer_id then 'custom' else 'role_default' end;
    select permissions_version into expected from public.customer_users where id=target;
    payload := jsonb_build_object('displayName','Voucher QC user','role',case when target=customer_id then 'customer' else 'manager' end,
      'active',true,'moduleAccessMode',mode,'enabledModules',jsonb_build_array('overview','packages'),
      'storeAccessMode',case when target=customer_id then 'selected' else 'all' end,'storeIds','[]'::jsonb,
      'canManagePermissions',target=manager_id,'expectedVersion',expected::text,'requestId',gen_random_uuid());
    begin
      perform public.save_user_access_with_overview_sections(tenant_key,manager_email,target,payload,'{"voucherPerformance":true}',null);
      raise exception 'Delegated admin modified Voucher';
    exception when raise_exception then
      if sqlerrm <> 'PERMISSION_ACCESS_DENIED' then raise; end if;
    end;
    result := public.save_user_access_with_overview_sections(tenant_key,owner_email,target,payload,'{"voucherPerformance":true}',null);
    if not (voucher_key=any(public.permission_effective_modules(tenant_key,target)))
      or public.save_user_access_with_overview_sections(tenant_key,owner_email,target,payload,'{"voucherPerformance":true}',null) is distinct from result then
      raise exception 'Grant or exact replay failed for %',mode;
    end if;
    begin
      perform public.save_user_access_with_overview_sections(tenant_key,owner_email,target,payload,'{"voucherPerformance":false}',null);
      raise exception 'Conflicting replay modified Voucher';
    exception when raise_exception then
      if sqlerrm <> 'PERMISSION_REQUEST_CONFLICT' then raise; end if;
    end;
    select count(*) into notices from public.feature_grant_notifications where tenant_id=tenant_key and user_id=target and module_id=voucher_key;
    if notices<>1 then raise exception 'Expected exactly one Voucher grant notice'; end if;

    if mode='role_default' then
      result := public.change_selected_feature_access(tenant_key,owner_email,'advertising','revoke',
        jsonb_build_array(jsonb_build_object('id',target,'version',(result->>'version')::bigint)),gen_random_uuid());
      if result->>'converted'<>'1' or not (voucher_key=any(public.permission_effective_modules(tenant_key,target))) then
        raise exception 'Unrelated bulk revoke invalidated Voucher or failed role conversion';
      end if;
      perform public.change_selected_feature_access(tenant_key,owner_email,'overview','revoke',
        jsonb_build_array(jsonb_build_object('id',target,'version', (select permissions_version from public.customer_users where id=target))),gen_random_uuid());
      if (select can_view_voucher_performance from public.customer_users where id=target) then raise exception 'Parent revoke did not clear Voucher'; end if;
      perform public.change_selected_feature_access(tenant_key,owner_email,'overview','grant',
        jsonb_build_array(jsonb_build_object('id',target,'version', (select permissions_version from public.customer_users where id=target))),gen_random_uuid());
    else
      payload := payload || jsonb_build_object('expectedVersion',result->>'version','requestId',gen_random_uuid());
      perform public.save_user_access_with_overview_sections(tenant_key,owner_email,target,payload,'{"voucherPerformance":false}',null);
    end if;
    if voucher_key=any(public.permission_effective_modules(tenant_key,target))
      or exists(select 1 from public.feature_grant_notifications where tenant_id=tenant_key and user_id=target and module_id=voucher_key and acknowledged_at is null)
      or exists(select 1 from public.user_module_permissions where user_id=target and module_id=voucher_key) then
      raise exception 'Voucher revocation or notice cleanup failed for %',mode;
    end if;
  end loop;

  payload := jsonb_build_object('displayName','Inherited Overview QC','role','customer','active',true,
    'moduleAccessMode','role_default','enabledModules',jsonb_build_array('overview','packages'),
    'storeAccessMode','selected','storeIds','[]'::jsonb,'canManagePermissions',false,
    'expectedVersion','0','requestId',gen_random_uuid());
  perform public.save_user_access_with_overview_sections(tenant_key,owner_email,inherited_id,payload,'{"voucherPerformance":true}',null);
  perform public.save_client_module_defaults(tenant_key,owner_email,array['packages'],gen_random_uuid());
  if voucher_key=any(public.permission_effective_modules(tenant_key,inherited_id)) then raise exception 'Disabled inherited Overview leaked Voucher'; end if;
  perform public.save_client_module_defaults(tenant_key,owner_email,array['overview','packages'],gen_random_uuid());
  if (select can_view_voucher_performance from public.customer_users where id=inherited_id)
    or voucher_key=any(public.permission_effective_modules(tenant_key,inherited_id)) then
    raise exception 'Re-enabling the Overview tenant default restored Voucher';
  end if;

  if has_function_privilege('anon','public.save_user_access_with_overview_sections(text,text,bigint,jsonb,jsonb,boolean)','EXECUTE')
    or has_function_privilege('authenticated','public.save_user_access_with_overview_sections(text,text,bigint,jsonb,jsonb,boolean)','EXECUTE') then
    raise exception 'Voucher write RPC is exposed to client roles';
  end if;
end $test$;
rollback;
select 'Voucher grant, revoke, replay, notices, default denial and bulk compatibility passed; fixtures rolled back' as result;
