begin;
do $$
declare
  tenant text;
  admin_email text;
  manager_id bigint;
  start_version bigint;
  payload jsonb;
  outcome jsonb;
begin
  select u.tenant_id,u.email into strict tenant,admin_email
    from public.customer_users u join public.tenants t on t.id=u.tenant_id and t.active
    where u.role='superadmin' and u.active limit 1;
  insert into public.customer_users(tenant_id,email,role,active,store_access_mode)
    values (tenant,'test-shortcut-checkbox-'||gen_random_uuid()::text||'@example.invalid','manager',true,'selected')
    returning id,permissions_version into manager_id,start_version;
  payload := jsonb_build_object('displayName','Combined checkbox','role','manager','active',true,'moduleAccessMode','custom',
    'enabledModules','["packages"]'::jsonb,'storeAccessMode','selected','storeIds','[]'::jsonb,'canManagePermissions',false,
    'expectedVersion',start_version,'requestId',gen_random_uuid());

  begin
    perform public.save_user_access_with_dashboard_upload(tenant,admin_email,manager_id,payload||'{"active":false}'::jsonb,true);
    raise exception 'Inactive target grant was accepted';
  exception when raise_exception then if sqlerrm<>'PERMISSION_SCOPE' then raise; end if;
  end;
  if exists (select 1 from public.customer_users where id=manager_id and
      (permissions_version<>start_version or not active or display_name='Combined checkbox'))
    or exists (select 1 from public.user_access_audit_log where target_user_id=manager_id) then
    raise exception 'Combined failure did not roll back user and audit';
  end if;

  outcome := public.save_user_access_with_dashboard_upload(tenant,admin_email,manager_id,payload,true);
  if (outcome->>'version')::bigint<>start_version+2 or not exists (
    select 1 from public.customer_users where id=manager_id and can_open_dashboard_upload and display_name='Combined checkbox')
    or not exists (select 1 from public.user_module_permissions where user_id=manager_id and module_id='packages' and enabled) then
    raise exception 'Combined save did not persist both changes';
  end if;
  if outcome is distinct from public.save_user_access_with_dashboard_upload(tenant,admin_email,manager_id,payload,true)
    or (select count(*) from public.user_access_audit_log where target_user_id=manager_id)<>2 then
    raise exception 'Exact replay changed the outcome or audit count';
  end if;
  begin
    perform public.save_user_access_with_dashboard_upload(tenant,admin_email,manager_id,payload,false);
    raise exception 'Conflicting checkbox replay was accepted';
  exception when raise_exception then if sqlerrm<>'PERMISSION_REQUEST_CONFLICT' then raise; end if;
  end;
  payload := payload || jsonb_build_object('expectedVersion',start_version+2,'requestId',gen_random_uuid());
  perform public.save_user_access(tenant,admin_email,manager_id,payload);
  begin
    perform public.save_user_access_with_dashboard_upload(tenant,admin_email,manager_id,payload,false);
    raise exception 'Previously committed request was reused';
  exception when raise_exception then if sqlerrm<>'PERMISSION_REQUEST_CONFLICT' then raise; end if;
  end;
  payload := payload || jsonb_build_object('expectedVersion',start_version+3,'requestId',gen_random_uuid());
  perform public.save_user_access_with_dashboard_upload(tenant,admin_email,manager_id,payload,false);
  if exists (select 1 from public.customer_users where id=manager_id and can_open_dashboard_upload) then
    raise exception 'Unchecking did not revoke shortcut';
  end if;
  if has_function_privilege('anon','public.save_user_access_with_dashboard_upload(text,text,bigint,jsonb,boolean)','EXECUTE')
    or has_function_privilege('authenticated','public.save_user_access_with_dashboard_upload(text,text,bigint,jsonb,boolean)','EXECUTE') then
    raise exception 'Combined RPC is exposed to non-server roles';
  end if;
end $$;
select 'PASS' as combined_module_and_shortcut_permissions;
rollback;
