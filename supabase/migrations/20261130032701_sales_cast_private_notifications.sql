-- Receive-only capability for Live Sales Monitor. The room table remains the access authority.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'sales_cast_listener') then
    create role sales_cast_listener
      nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
  end if;
end
$$;

-- Realtime checks policies via its Supabase Admin connection. Do not grant this role to PostgREST.
grant usage on schema realtime to sales_cast_listener;
grant select on realtime.messages to sales_cast_listener;

create policy sales_cast_listener_receive on realtime.messages
for select to sales_cast_listener
using (
  extension = 'broadcast'
  -- Supabase probes a placeholder row when joining a private channel.
  and (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sales_cast_purpose') = 'live_sales_access'
  and (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sales_cast_project') in ('ubjfuveoqbvouryldqfu', 'zwnmonnbmqncwoytdigd')
  and (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'iss') = ('https://' || (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sales_cast_project') || '.supabase.co/auth/v1')
  and (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sales_cast_topic') like 'sales-cast-access:%'
  and topic = (select realtime.topic())
  and topic = (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sales_cast_topic')
);
