begin;
do $$
declare
  tenant text;
  admin_email text;
  manager_id bigint;
  customer_id bigint;
  manager_email text := 'test-dashboard-shortcut-' || gen_random_uuid()::text || '@example.invalid';
  original_version bigint;
  grant_request uuid := gen_random_uuid();
  audit_count integer;
  outcome jsonb;
begin
  select u.tenant_id,u.email into strict tenant,admin_email
    from public.customer_users u join public.tenants t on t.id=u.tenant_id and t.active
    where u.role='superadmin' and u.active limit 1;
  insert into public.customer_users(tenant_id,email,role,active,store_access_mode)
    values (tenant,manager_email,'manager',true,'selected') returning id,permissions_version into manager_id,original_version;
  insert into public.customer_users(tenant_id,email,role,active,store_access_mode)
    values (tenant,'test-dashboard-customer-'||gen_random_uuid()::text||'@example.invalid','customer',true,'selected') returning id into customer_id;
  if (select can_open_dashboard_upload from public.customer_users where id=manager_id) then raise exception 'default allowed'; end if;
  if cardinality(public.permission_effective_stores(tenant,manager_id))<>0 then raise exception 'unexpected store grant'; end if;
  begin
    perform public.set_manager_dashboard_upload_access(tenant,manager_email,manager_id,true,original_version,gen_random_uuid());
    raise exception 'manager granted shortcut';
  exception when raise_exception then if sqlerrm<>'PERMISSION_ACCESS_DENIED' then raise; end if;
  end;
  begin
    perform public.set_manager_dashboard_upload_access(tenant,admin_email,customer_id,true,0,gen_random_uuid());
    raise exception 'customer was granted shortcut';
  exception when raise_exception then if sqlerrm<>'PERMISSION_SCOPE' then raise; end if;
  end;
  outcome := public.set_manager_dashboard_upload_access(tenant,admin_email,manager_id,true,original_version,grant_request);
  if outcome is distinct from public.set_manager_dashboard_upload_access(tenant,admin_email,manager_id,true,original_version,grant_request)
    or not (select can_open_dashboard_upload from public.customer_users where id=manager_id)
    or cardinality(public.permission_effective_stores(tenant,manager_id))<>0 then raise exception 'grant or replay mismatch'; end if;
  begin
    perform public.set_manager_dashboard_upload_access(tenant,admin_email,manager_id,false,original_version,grant_request);
    raise exception 'changed request passed';
  exception when raise_exception then if sqlerrm<>'PERMISSION_REQUEST_CONFLICT' then raise; end if;
  end;
  begin
    perform public.set_manager_dashboard_upload_access(tenant,admin_email,manager_id,false,original_version,gen_random_uuid());
    raise exception 'stale save passed';
  exception when raise_exception then if sqlerrm<>'PERMISSION_VERSION_CONFLICT' then raise; end if;
  end;
  perform public.save_user_access(tenant,admin_email,manager_id,jsonb_build_object('displayName','', 'role','manager','active',true,
    'moduleAccessMode','role_default','enabledModules','[]'::jsonb,'storeAccessMode','selected','storeIds','[]'::jsonb,
    'canManagePermissions',false,'expectedVersion',original_version+1,'requestId',gen_random_uuid()));
  if not (select can_open_dashboard_upload from public.customer_users where id=manager_id) then raise exception 'ordinary save changed shortcut'; end if;
  perform public.set_manager_dashboard_upload_access(tenant,admin_email,manager_id,false,original_version+2,gen_random_uuid());
  if (select can_open_dashboard_upload from public.customer_users where id=manager_id) then raise exception 'revoke failed'; end if;
  perform public.set_manager_dashboard_upload_access(tenant,admin_email,manager_id,true,original_version+3,gen_random_uuid());
  update public.customer_users set role='customer' where id=manager_id;
  update public.customer_users set role='manager' where id=manager_id;
  if (select can_open_dashboard_upload from public.customer_users where id=manager_id) then raise exception 'role round-trip resurrected shortcut'; end if;
  select count(*) into audit_count from public.user_access_audit_log where target_user_id=manager_id and request_payload->>'action'='manager_dashboard_upload_access';
  if audit_count<>3 then raise exception 'incorrect shortcut audit count %',audit_count; end if;
  if has_function_privilege('anon','public.set_manager_dashboard_upload_access(text,text,bigint,boolean,bigint,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.set_manager_dashboard_upload_access(text,text,bigint,boolean,bigint,uuid)','EXECUTE')
    or not has_function_privilege('service_role','public.set_manager_dashboard_upload_access(text,text,bigint,boolean,bigint,uuid)','EXECUTE') then raise exception 'RPC grants mismatch'; end if;
end $$;
select 'PASS' as manager_shortcut_rollback_check;
rollback;