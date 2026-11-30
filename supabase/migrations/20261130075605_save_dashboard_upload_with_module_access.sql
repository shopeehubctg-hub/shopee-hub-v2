create or replace function public.save_user_access_with_dashboard_upload(
  p_tenant text, p_actor text, p_target_id bigint, p_payload jsonb, p_enabled boolean
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  access_result jsonb;
  shortcut_result jsonb;
  access_request uuid;
  shortcut_request uuid;
  receipt_count integer;
begin
  if p_tenant is null or p_actor is null or p_target_id is null or p_enabled is null
    or p_payload->>'role' is distinct from 'manager'
    or coalesce(p_payload->>'requestId', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    raise exception 'PERMISSION_INVALID';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_tenant), hashtext('user-access-write'));
  if not exists (select 1 from public.customer_users
      where tenant_id = p_tenant and email = lower(p_actor) and active and role = 'superadmin') then
    raise exception 'PERMISSION_ACCESS_DENIED';
  end if;

  access_request := (p_payload->>'requestId')::uuid;
  shortcut_request := md5('shopeehub:dashboard-upload:' || access_request::text)::uuid;
  if shortcut_request = access_request then raise exception 'PERMISSION_REQUEST_CONFLICT'; end if;
  select count(*) into receipt_count from public.user_access_audit_log
    where tenant_id = p_tenant and request_id in (access_request, shortcut_request);
  if receipt_count = 1 then raise exception 'PERMISSION_REQUEST_CONFLICT'; end if;

  access_result := public.save_user_access(p_tenant, p_actor, p_target_id, p_payload);
  shortcut_result := public.set_manager_dashboard_upload_access(
    p_tenant, p_actor, p_target_id, p_enabled, (access_result->>'version')::bigint, shortcut_request
  );
  return jsonb_build_object('id', p_target_id, 'version', shortcut_result->>'permissionsVersion');
end;
$$;

revoke all on function public.save_user_access_with_dashboard_upload(text,text,bigint,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.save_user_access_with_dashboard_upload(text,text,bigint,jsonb,boolean) to service_role;
