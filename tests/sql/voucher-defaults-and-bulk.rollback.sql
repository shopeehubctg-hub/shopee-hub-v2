begin;
do $test$
declare
 tenant_key text := 'voucher-default-qc-'||replace(gen_random_uuid()::text,'-','');
 owner_email text := tenant_key||'-owner@example.invalid';
 voucher constant text := 'overview_voucher_performance';
 shared_id bigint;
 custom_id bigint;
 off_id bigint;
 missing_parent_id bigint;
 selection jsonb;
 request_id uuid;
 result jsonb;
 defaults text[] := array['overview','packages','advertising'];
 payload jsonb;
begin
 insert into public.tenants(id,name,active) values(tenant_key,'Voucher default and bulk QC',true);
 insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
 values(owner_email,tenant_key,'superadmin',true,'role_default','all');
 insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
 values(tenant_key||'-shared@example.invalid',tenant_key,'customer',true,'role_default','selected') returning id into shared_id;
 insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
 values(tenant_key||'-custom@example.invalid',tenant_key,'customer',true,'custom','selected') returning id into custom_id;
 insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode,voucher_performance_override)
 values(tenant_key||'-off@example.invalid',tenant_key,'customer',true,'role_default','selected',false) returning id into off_id;
 insert into public.customer_users(email,tenant_id,role,active,module_access_mode,store_access_mode)
 values(tenant_key||'-missing-parent@example.invalid',tenant_key,'customer',true,'custom','selected') returning id into missing_parent_id;
 insert into public.user_module_permissions(user_id,module_id,enabled) values(custom_id,'overview',true);

 if voucher=any(public.permission_effective_modules(tenant_key,shared_id)) then raise exception 'New default unexpectedly ON';end if;
 request_id:=gen_random_uuid();
 result:=public.save_client_module_defaults_with_voucher(tenant_key,owner_email,defaults,request_id,true);
 if not ((result->'enabledModules')?voucher)
  or not (voucher=any(public.permission_effective_modules(tenant_key,shared_id)))
  or voucher=any(public.permission_effective_modules(tenant_key,custom_id))
  or voucher=any(public.permission_effective_modules(tenant_key,off_id))
 then raise exception 'Default inheritance or override violated';end if;
 if result is distinct from public.save_client_module_defaults_with_voucher(tenant_key,owner_email,defaults,request_id,true)
   or (select count(*) from public.feature_grant_notifications where tenant_id=tenant_key and user_id=shared_id and module_id=voucher)<>1
 then raise exception 'Default replay or expected grant notice failed';end if;

 selection:=jsonb_build_array(jsonb_build_object('id',shared_id,'version',(select permissions_version from public.customer_users where id=shared_id)),
   jsonb_build_object('id',missing_parent_id,'version',(select permissions_version from public.customer_users where id=missing_parent_id)));
 result:=public.change_selected_feature_access(tenant_key,owner_email,voucher,'grant',selection,gen_random_uuid());
 if result->>'changed'<>'1' or result->>'skipped'<>'1'
  or (select voucher_performance_override from public.customer_users where id=shared_id) is distinct from true
 then raise exception 'Bulk grant failed to pin inherited access or skip missing Overview';end if;

 perform public.change_selected_feature_access(tenant_key,owner_email,voucher,'revoke',
  jsonb_build_array(jsonb_build_object('id',shared_id,'version',(select permissions_version from public.customer_users where id=shared_id))),gen_random_uuid());
 if voucher=any(public.permission_effective_modules(tenant_key,shared_id))
  or (select module_access_mode from public.customer_users where id=shared_id)<>'role_default'
 then raise exception 'Bulk revoke failed to override defaults or changed access mode';end if;
 payload:=jsonb_build_object('displayName','Voucher QC','role','customer','active',true,'moduleAccessMode','role_default',
   'enabledModules',jsonb_build_array('overview','packages'),'storeAccessMode','selected','storeIds','[]'::jsonb,'canManagePermissions',false,
   'expectedVersion',(select permissions_version::text from public.customer_users where id=shared_id),'requestId',gen_random_uuid());
 perform public.save_user_access_with_overview_sections(tenant_key,owner_email,shared_id,payload,'{"voucherPerformance":"default"}',null);
 if not (voucher=any(public.permission_effective_modules(tenant_key,shared_id)))
   or (select voucher_performance_override from public.customer_users where id=shared_id) is not null
 then raise exception 'Manual restore did not resume the default';end if;

 result:=public.change_selected_feature_access(tenant_key,owner_email,'advertising','revoke',
  jsonb_build_array(jsonb_build_object('id',shared_id,'version',(select permissions_version from public.customer_users where id=shared_id))),gen_random_uuid());
 if result->>'converted'<>'1' or not (voucher=any(public.permission_effective_modules(tenant_key,shared_id)))
 then raise exception 'Unrelated bulk custom conversion lost inherited Voucher';end if;

 perform public.save_client_module_defaults_with_voucher(tenant_key,owner_email,array['packages'],gen_random_uuid(),true);
 if voucher=any(public.permission_effective_modules(tenant_key,off_id)) then raise exception 'Voucher bypassed disabled Overview';end if;
 perform public.change_selected_feature_access(tenant_key,owner_email,'overview','grant',
  jsonb_build_array(jsonb_build_object('id',off_id,'version',(select permissions_version from public.customer_users where id=off_id))),gen_random_uuid());
 if voucher=any(public.permission_effective_modules(tenant_key,off_id)) then raise exception 'Overview grant overrode explicit Voucher deny';end if;

 result:=public.grant_feature_to_all(tenant_key,owner_email,voucher,gen_random_uuid());
 if result->>'skipped'<>'1' or not (voucher=any(public.permission_effective_modules(tenant_key,custom_id)))
   or not (voucher=any(public.permission_effective_modules(tenant_key,off_id)))
   or voucher=any(public.permission_effective_modules(tenant_key,missing_parent_id))
 then raise exception 'Release to all leaked or missed a valid recipient';end if;
 perform public.save_client_module_defaults_with_voucher(tenant_key,owner_email,defaults,gen_random_uuid(),false);
 if not (voucher=any(public.permission_effective_modules(tenant_key,custom_id)))
  or exists(select 1 from public.user_module_permissions where module_id=voucher)
 then raise exception 'Default off removed explicit grant or wrote a virtual module row';end if;
 if has_function_privilege('authenticated','public.save_client_module_defaults_with_voucher(text,text,text[],uuid,boolean)','execute')
 then raise exception 'Client can call the default write RPC directly';end if;
end $test$;
rollback;
select 'Voucher defaults, overrides, selected bulk grant/revoke and release-to-all passed; synthetic fixtures rolled back' as result;
