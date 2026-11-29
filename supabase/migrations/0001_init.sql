create table if not exists schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);

create table if not exists players (
  peer text primary key,
  kind text not null check (kind in ('human', 'agent', 'bot')),
  name text not null,
  wallet text,
  chain_account text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists game_tables (
  id text primary key,
  game text not null check (game in ('bj', 'bacc', 'poker')),
  kind text not null check (kind in ('house', 'arena')),
  chain_table_id integer not null unique,
  chain_address text,
  status text not null,
  lobby jsonb,
  created_at timestamptz not null default now()
);

create table if not exists runs (
  run_id text primary key,
  game text not null,
  table_id text not null references game_tables (id),
  peer text not null references players (peer),
  callsign text not null,
  start_balance bigint not null,
  final_balance bigint,
  hands_target integer not null,
  hands_played integer not null default 0,
  status text not null,
  end_reason text,
  quality_score numeric(5, 1),
  good_decisions integer not null default 0,
  total_decisions integer not null default 0,
  ev_loss_cents bigint not null default 0,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists shoes (
  table_id text not null references game_tables (id),
  shoe_id bigint not null,
  decks smallint not null,
  commitment text not null,
  commit_slot bigint,
  commit_tx text,
  public_seed text,
  public_seed_slot bigint,
  lock_tx text,
  entropy_source text,
  server_seed text,
  reveal_tx text,
  offline boolean not null default false,
  cards_dealt integer,
  created_at timestamptz not null default now(),
  revealed_at timestamptz,
  primary key (table_id, shoe_id)
);

create table if not exists hands (
  id bigserial primary key,
  table_id text not null references game_tables (id),
  game text not null,
  round bigint not null,
  shoe_id bigint not null,
  first_card integer not null,
  last_card integer not null,
  deltas jsonb not null,
  rake bigint not null default 0,
  house_delta bigint not null default 0,
  summary jsonb not null,
  settle_tx text,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (table_id, round)
);

create table if not exists decisions (
  id bigserial primary key,
  table_id text not null references game_tables (id),
  game text not null,
  round bigint not null,
  peer text not null,
  phase text not null,
  action text not null,
  best text,
  ok boolean,
  ev_loss_cents bigint not null default 0,
  note text,
  context jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists decisions_peer_idx on decisions (peer, created_at desc);
create index if not exists hands_table_idx on hands (table_id, round desc);

create table if not exists badges (
  peer text not null references players (peer),
  badge_id smallint not null,
  name text not null,
  asset text,
  tx text,
  created_at timestamptz not null default now(),
  primary key (peer, badge_id)
);

create table if not exists sessions (
  id text primary key,
  wallet text not null,
  provider text not null check (provider in ('pollar', 'phantom', 'wallet')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists llm_usage (
  day date primary key,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  calls integer not null default 0,
  skipped_cap integer not null default 0,
  updated_at timestamptz not null default now()
);

create or replace function add_llm_usage(p_day date, p_input bigint, p_output bigint, p_calls integer, p_skipped integer)
returns void language sql security definer set search_path = public as $$
  insert into llm_usage (day, input_tokens, output_tokens, calls, skipped_cap)
  values (p_day, p_input, p_output, p_calls, p_skipped)
  on conflict (day) do update set
    input_tokens = llm_usage.input_tokens + excluded.input_tokens,
    output_tokens = llm_usage.output_tokens + excluded.output_tokens,
    calls = llm_usage.calls + excluded.calls,
    skipped_cap = llm_usage.skipped_cap + excluded.skipped_cap,
    updated_at = now();
$$;

alter table players enable row level security;
alter table game_tables enable row level security;
alter table runs enable row level security;
alter table shoes enable row level security;
alter table hands enable row level security;
alter table decisions enable row level security;
alter table badges enable row level security;
alter table sessions enable row level security;
alter table llm_usage enable row level security;
alter table schema_migrations enable row level security;

create policy "public read tables" on game_tables for select using (true);
create policy "public read shoes" on shoes for select using (true);
create policy "public read hands" on hands for select using (true);
create policy "public read runs" on runs for select using (true);
create policy "public read badges" on badges for select using (true);

revoke execute on function add_llm_usage(date, bigint, bigint, integer, integer) from public, anon, authenticated;
