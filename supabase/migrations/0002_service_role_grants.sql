grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function add_llm_usage(date, bigint, bigint, integer, integer) to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
grant select on game_tables, shoes, hands, runs, badges to anon, authenticated;
