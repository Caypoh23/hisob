-- Hisob Telegram bot: storage and the 30-minute schedule.
-- Run in Supabase → SQL Editor. Safe to run again (nothing is dropped, the schedule is replaced).
-- Only the Edge Function reads these tables, with the service key: RLS is on and there are no policies,
-- so the anon and authenticated keys see nothing.

create extension if not exists pgcrypto;                 -- gen_random_bytes (Supabase has it in schema extensions)
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- One row per Uzum key (by its SHA-256). enc_key is the key itself, AES-GCM encrypted by the function.
create table if not exists public.hisob_tg (
  id           uuid primary key default gen_random_uuid(),
  key_hash     text unique not null,
  enc_key      text not null,
  chat_id      bigint,
  tg_name      text,
  link_code    text unique,
  link_expires timestamptz,
  prefs        jsonb not null default '{}',
  purchase     jsonb not null default '{}',   -- purchase prices set in Hisob: skuId → price
  state        jsonb not null default '{}',   -- what was already sent: order ids, review counts, stock, …
  last_run     timestamptz,
  last_error   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists hisob_tg_chat_id on public.hisob_tg (chat_id);

create table if not exists public.hisob_tg_meta (
  key   text primary key,
  value text not null
);

alter table public.hisob_tg enable row level security;
alter table public.hisob_tg_meta enable row level security;
revoke all on public.hisob_tg, public.hisob_tg_meta from anon, authenticated;

-- The secret pg_cron sends to /tg/cron (header x-hisob-cron). Kept if it already exists.
insert into public.hisob_tg_meta (key, value)
values ('cron', encode(gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;

-- Every 30 minutes (:00 and :30): the function checks each linked seller. 09:00 Tashkent = 04:00 UTC.
select cron.unschedule(jobid) from cron.job where jobname = 'hisob-tg';
select cron.schedule('hisob-tg', '*/30 * * * *', $$
  select net.http_post(
    url := 'https://kshjwwuacpxjkoqvosva.supabase.co/functions/v1/hisob-proxy/tg/cron',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hisob-cron', (select value from public.hisob_tg_meta where key = 'cron')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  )
$$);

-- Check: select jobid, schedule, active from cron.job where jobname = 'hisob-tg';
--        select status_code, created from net._http_response order by created desc limit 5;
-- Remove the bot completely: select cron.unschedule('hisob-tg'); drop table public.hisob_tg, public.hisob_tg_meta;
