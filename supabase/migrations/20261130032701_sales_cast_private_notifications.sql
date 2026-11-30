-- Empty permission-change broadcasts. The room ACL remains authoritative.
create schema sales_cast_private;
grant usage on schema sales_cast_private to anon;
revoke all on schema sales_cast_private from public;

select vault.create_secret(
  encode(extensions.gen_random_bytes(32), 'hex'),
  'sales_cast_realtime_topic_signing_key',
  'Live Sales Monitor private channel signing key'
) where not exists (
  select 1 from vault.secrets where name = 'sales_cast_realtime_topic_signing_key'
);

create function sales_cast_private.topic(p_tenant text, p_member bigint, p_slot bigint)
returns text
language sql stable
set search_path = ''
as $$
  with claim as (
    select format('sales-cast-access-v2:%s:%s:%s', p_slot,
      encode(convert_to(p_tenant, 'UTF8'), 'hex'), p_member) as payload
  )
  select payload || ':' || encode(extensions.hmac(
    convert_to(payload, 'UTF8'), decode(decrypted_secret, 'hex'), 'sha256'
  ), 'hex')
  from claim cross join vault.decrypted_secrets
  where name = 'sales_cast_realtime_topic_signing_key';
$$;
revoke all on function sales_cast_private.topic(text, bigint, bigint) from public, anon, authenticated;

create function sales_cast_private.can_receive(p_topic text)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  fields text[];
  signed_slot bigint;
  current_slot bigint := floor(extract(epoch from now()) / 1800);
  tenant text;
  member bigint;
begin
  if p_topic is null or length(p_topic) > 400 then return false; end if;
  fields := regexp_match(p_topic, '^sales-cast-access-v2:([0-9]{1,12}):((?:[0-9a-f]{2}){1,128}):([1-9][0-9]{0,18}):([0-9a-f]{64})$');
  if fields is null then return false; end if;
  signed_slot := fields[1]::bigint;
  if signed_slot <> current_slot and (
    signed_slot <> current_slot - 1 or extract(epoch from now()) >= current_slot * 1800 + 180
  ) then return false; end if;

  -- Verify the original bytes before parsing the tenant or member.
  if not coalesce((
    select extensions.digest(decode(fields[4], 'hex'), 'sha256') = extensions.digest(
      extensions.hmac(convert_to(split_part(p_topic, ':', 1) || ':' || fields[1] ||
        ':' || fields[2] || ':' || fields[3], 'UTF8'), decode(decrypted_secret, 'hex'), 'sha256'),
      'sha256'
    )
    from vault.decrypted_secrets where name = 'sales_cast_realtime_topic_signing_key'
  ), false) then return false; end if;

  tenant := convert_from(decode(fields[2], 'hex'), 'UTF8');
  member := fields[3]::bigint;
  return exists (
    select 1 from public.customer_users u
    join public.tenants t on t.id = u.tenant_id
    where u.id = member and u.tenant_id = tenant and u.active and t.active
  );
end;
$$;
revoke all on function sales_cast_private.can_receive(text) from public, anon, authenticated;
grant execute on function sales_cast_private.can_receive(text) to anon;

create policy sales_cast_receive_signed_hint on realtime.messages
for select to anon
using (
  extension = 'broadcast'
  and topic = (select realtime.topic())
  and (select sales_cast_private.can_receive((select realtime.topic())))
);
