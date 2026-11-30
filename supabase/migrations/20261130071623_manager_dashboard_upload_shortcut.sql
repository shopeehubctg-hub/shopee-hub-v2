alter table public.customer_users
  add column if not exists can_open_dashboard_upload boolean not null default false;

create or replace function public.clear_manager_dashboard_upload_access()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- The ordinary access audit records the role change that clears the capability.
  if new.role <> 'manager' then
    new.can_open_dashboard_upload := false;
  end if;
  return new;
end;
$$;

create or replace trigger customer_user_dashboard_upload_manager_only
before insert or update of role, can_open_dashboard_upload on public.customer_users
for each row execute function public.clear_manager_dashboard_upload_access();

create or replace function public.set_manager_dashboard_upload_access(
  p_tenant text, p_actor text, p_target_id bigint, p_enabled boolean,
  p_expected_version bigint, p_request_id uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  actor public.customer_users;
  target public.customer_users;
  prior public.user_access_audit_log;
  request_value jsonb;
  resulting_version bigint;
  result jsonb;
begin
  if p_tenant is null or p_actor is null or p_target_id is null or p_enabled is null
    or p_expected_version is null or p_expected_version < 0 or p_request_id is null then
    raise exception 'PERMISSION_INVALID';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_tenant), hashtext('user-access-write'));

  select * into actor from public.customer_users
    where tenant_id = p_tenant and email = lower(p_actor) for share;
  if not found or not actor.active or actor.role <> 'superadmin'
    or not exists (select 1 from public.tenants where id = p_tenant and active) then
    raise exception 'PERMISSION_ACCESS_DENIED';
  end if;

  select * into target from public.customer_users
    where tenant_id = p_tenant and id = p_target_id for update;
  if not found or target.role <> 'manager' or (p_enabled and not target.active) then
    raise exception 'PERMISSION_SCOPE';
  end if;

  request_value := jsonb_build_object('action', 'manager_dashboard_upload_access', 'actor', actor.email,
    'target', p_target_id, 'enabled', p_enabled, 'expectedVersion', p_expected_version);
  select * into prior from public.user_access_audit_log
    where tenant_id = p_tenant and request_id = p_request_id;
  if found then
    if prior.request_payload is distinct from request_value then
      raise exception 'PERMISSION_REQUEST_CONFLICT';
    end if;
    return prior.result;
  end if;
  if target.permissions_version <> p_expected_version then
    raise exception 'PERMISSION_VERSION_CONFLICT';
  end if;

  update public.customer_users
    set can_open_dashboard_upload = p_enabled, permissions_version = permissions_version + 1
    where id = target.id and tenant_id = p_tenant
    returning permissions_version into resulting_version;

  result := jsonb_build_object('permissionsVersion', resulting_version::text, 'canOpenDashboardUpload', p_enabled);
  insert into public.user_access_audit_log (
    tenant_id, actor_email, actor_user_id, target_user_id, request_id, request_payload, before_value, after_value, result
  ) values (
    p_tenant, actor.email, actor.id, target.id, p_request_id, request_value,
    jsonb_build_object('canOpenDashboardUpload', target.can_open_dashboard_upload, 'permissionsVersion', target.permissions_version::text),
    result, result
  );
  return result;
end;
$$;

revoke all on function public.clear_manager_dashboard_upload_access() from public, anon, authenticated;
revoke all on function public.set_manager_dashboard_upload_access(text,text,bigint,boolean,bigint,uuid) from public, anon, authenticated;
grant execute on function public.set_manager_dashboard_upload_access(text,text,bigint,boolean,bigint,uuid) to service_role;
