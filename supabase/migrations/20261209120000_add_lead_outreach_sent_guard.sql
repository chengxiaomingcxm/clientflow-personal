-- =============================================================================
-- ClientFlow Personal-Only: Sent Email History & Duplicate Outreach Guard
-- =============================================================================
-- Adds:
--   `public.outreach_sent_records` - Stores read-only synced Sent folder metadata
--   (IMAP) and Foxmail launch logs to prevent duplicate outreach to the same
--   recipient email or agency domain.
-- =============================================================================

create table public.outreach_sent_records (
  id               uuid        primary key default gen_random_uuid(),
  user_id          uuid        not null references auth.users (id) on delete cascade,
  fingerprint      text        not null
    check (char_length(btrim(fingerprint)) between 1 and 200),
  recipient_email  text        not null
    check (char_length(btrim(recipient_email)) between 3 and 255),
  recipient_domain text        not null
    check (char_length(btrim(recipient_domain)) between 1 and 255),
  subject          text,
  sent_at          timestamptz not null,
  source           text        not null default 'imap_sent'
    check (source in ('imap_sent', 'foxmail_launch')),
  mailbox          text,
  created_at       timestamptz not null default timezone('utc', now()),

  unique (user_id, fingerprint)
);

comment on table public.outreach_sent_records is
  'Read-only synced Sent email metadata and Foxmail launch history used for pre-send duplicate prevention.';

create index outreach_sent_records_user_email_idx
  on public.outreach_sent_records (user_id, recipient_email);

create index outreach_sent_records_user_domain_idx
  on public.outreach_sent_records (user_id, recipient_domain);

create index outreach_sent_records_user_sent_at_idx
  on public.outreach_sent_records (user_id, sent_at desc);

alter table public.outreach_sent_records enable row level security;

revoke all on table public.outreach_sent_records from anon;
grant select, insert, update, delete on table public.outreach_sent_records to authenticated;
grant all on table public.outreach_sent_records to service_role;

create policy "outreach_sent_records_select_own" on public.outreach_sent_records
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "outreach_sent_records_insert_own" on public.outreach_sent_records
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "outreach_sent_records_update_own" on public.outreach_sent_records
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "outreach_sent_records_delete_own" on public.outreach_sent_records
  for delete to authenticated
  using ((select auth.uid()) = user_id);
