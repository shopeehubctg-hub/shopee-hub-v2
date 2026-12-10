-- Test the new permission using separate synthetic data and roll everything back.
begin;
do $test$
declare
  tenant_key text := 'payment-qc-' || replace(gen_random_uuid()::text, '-', '');
  owner_email text := tenant_key || '-owner@example.invalid';
  store_key text := 'shopee-' || tenant_key;
  payment_id text := 'overview_payment_gateway';
  customer_id bigint;
  manager_id bigint;
  no_overview_id bigint;
  customer_payload jsonb;
  response jsonb;
  request_id uuid := gen_random_uuid();
  notices bigint;
  original_default jsonb;
begin
  insert into public.tenants(id,name,active) values(tenant_key,'Payment Gateway QC',true);
  insert into public.tenant_module_permissions(tenant_id,module_id,enabled) values(tenant_key,'overview',false);
  select to_jsonb(d) into original_default from public.tenant_module_permissions d where tenant_id=tenant_key and module_id='overview';
  insert into public.stores(id,tenant_id,name,platform,bigseller_name)
    values(store_key,tenant_key,'Payment Gateway QC','Shopee MY','Payment Gateway QC');
  insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
    values(owner_email,tenant_key,'superadmin',true,'role_default','all');
  insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
    values(tenant_key||'-customer@example.invalid',tenant_key,'customer',true,'custom','selected') returning id into customer_id;
  insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
    values(tenant_key||'-manager@example.invalid',tenant_key,'manager',true,'role_default','selected') returning id into manager_id;
  insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
    values(tenant_key||'-no-overview@example.invalid',tenant_key,'customer',true,'custom','selected') returning id into no_overview_id;
  insert into public.user_store_access(user_id,store_id,enabled) values(customer_id,store_key,true),(manager_id,store_key,true),(no_overview_id,store_key,true);
  insert into public.user_module_permissions(user_id,module_id,enabled) values(customer_id,'overview',true),(customer_id,'packages',true);
  insert into public.user_module_permissions(user_id,module_id,enabled,additive_grant) values(manager_id,'overview',true,true);

  if payment_id=any(public.permission_effective_modules(tenant_key,customer_id))
    or payment_id=any(public.permission_effective_modules(tenant_key,manager_id)) then
    raise exception 'Payment Gateway leaked into Overview or role defaults';
  end if;

  customer_payload:=jsonb_build_object('displayName','QC customer','role','customer','active',true,
    'moduleAccessMode','custom','enabledModules',jsonb_build_array('overview','packages',payment_id),
    'storeAccessMode','selected','storeIds',jsonb_build_array(store_key),'canManagePermissions',false,
    'expectedVersion','0','requestId',request_id::text);
  response:=public.save_user_access(tenant_key,owner_email,customer_id,customer_payload);
  if not (payment_id=any(public.permission_effective_modules(tenant_key,customer_id)))
    or public.permission_effective_stores(tenant_key,customer_id) is distinct from array[store_key] then
    raise exception 'Custom grant missing or store scope changed';
  end if;
  if public.save_user_access(tenant_key,owner_email,customer_id,customer_payload) is distinct from response then
    raise exception 'Request replay was inconsistent';
  end if;
  select count(*) into notices from public.feature_grant_notifications
    where tenant_id=tenant_key and user_id=customer_id and module_id=payment_id;
  if notices<>1 then raise exception 'Expected a single notice for the new grant'; end if;

  response:=public.change_selected_feature_access(tenant_key,owner_email,payment_id,'grant',
    jsonb_build_array(jsonb_build_object('id',manager_id,'version',0),jsonb_build_object('id',no_overview_id,'version',0)),gen_random_uuid());
  if response->>'changed'<>'1' or response->>'skipped'<>'1'
    or not (payment_id=any(public.permission_effective_modules(tenant_key,manager_id)))
    or payment_id=any(public.permission_effective_modules(tenant_key,no_overview_id)) then
    raise exception 'Selected grant failed or bypassed Overview requirement';
  end if;

  perform public.change_selected_feature_access(tenant_key,owner_email,payment_id,'revoke',
    jsonb_build_array(jsonb_build_object('id',customer_id,'version',1)),gen_random_uuid());
  if public.permission_effective_modules(tenant_key,customer_id) is distinct from array['overview','packages']
    or public.permission_effective_stores(tenant_key,customer_id) is distinct from array[store_key] then
    raise exception 'Revocation changed unrelated access';
  end if;

  perform public.change_selected_feature_access(tenant_key,owner_email,'overview','revoke',
    jsonb_build_array(jsonb_build_object('id',manager_id,'version',1)),gen_random_uuid());
  perform public.change_selected_feature_access(tenant_key,owner_email,'overview','grant',
    jsonb_build_array(jsonb_build_object('id',manager_id,'version',2)),gen_random_uuid());
  if payment_id=any(public.permission_effective_modules(tenant_key,manager_id)) then
    raise exception 'Regranting Overview unexpectedly restored the Payment Gateway grant';
  end if;
  if (select to_jsonb(d) from public.tenant_module_permissions d where tenant_id=tenant_key and module_id='overview') is distinct from original_default
    or (select count(*) from public.tenant_module_permissions where tenant_id=tenant_key)<>1 then
    raise exception 'Permission operations wrote Client Module Defaults';
  end if;
end $test$;
rollback;
