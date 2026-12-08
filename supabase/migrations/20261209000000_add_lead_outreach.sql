-- =============================================================================
-- ClientFlow Personal-Only: Lead Outreach, Discovery & AI Fit Scoring
-- =============================================================================
-- Adds:
--   1. `public.outreach_profiles` - User's developer positioning & email signature
--   2. `public.outreach_leads`    - Discovered agency leads, scraped summaries,
--                                   AI fit score, personalized email draft, and
--                                   Foxmail / client conversion tracking.
--
-- Security design:
--   * Both tables enforce Row Level Security (`(select auth.uid()) = user_id`).
--   * `anon` has zero access; `authenticated` can manage only their own rows.
--   * `outreach_leads` enforces `unique (user_id, normalized_domain)` for
--     automatic deduplication across manual, CSV, bookmarklet, and API discovery.
--   * `converted_client_id` uses a composite FK `(converted_client_id, user_id)`
--     referencing `public.clients (id, user_id)` so cross-tenant linking is
--     impossible even at the database level.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- outreach_profiles
-- -----------------------------------------------------------------------------
create table public.outreach_profiles (
  user_id               uuid        primary key references auth.users (id) on delete cascade,
  sender_name           text,
  headline              text,
  skills                text,
  portfolio_url         text,
  ideal_client_criteria text,
  email_signature       text,
  email_language        text        not null default 'en'
    check (email_language in ('en', 'zh')),
  created_at            timestamptz not null default timezone('utc', now()),
  updated_at            timestamptz not null default timezone('utc', now())
);

comment on table public.outreach_profiles is
  'Personal developer positioning and email signature used to score agency leads and draft outreach emails.';

create trigger outreach_profiles_set_updated_at
  before update on public.outreach_profiles
  for each row execute function public.set_updated_at();

alter table public.outreach_profiles enable row level security;

revoke all on table public.outreach_profiles from anon;
grant select, insert, update, delete on table public.outreach_profiles to authenticated;
grant all on table public.outreach_profiles to service_role;

create policy "outreach_profiles_select_own" on public.outreach_profiles
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "outreach_profiles_insert_own" on public.outreach_profiles
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "outreach_profiles_update_own" on public.outreach_profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "outreach_profiles_delete_own" on public.outreach_profiles
  for delete to authenticated
  using ((select auth.uid()) = user_id);


-- -----------------------------------------------------------------------------
-- outreach_leads
-- -----------------------------------------------------------------------------
create table public.outreach_leads (
  id                  uuid        primary key default gen_random_uuid(),
  user_id             uuid        not null references auth.users (id) on delete cascade,
  company_name        text        not null
    check (char_length(btrim(company_name)) between 1 and 200),
  website_url         text        not null
    check (char_length(btrim(website_url)) between 4 and 500),
  normalized_domain   text        not null
    check (char_length(btrim(normalized_domain)) between 3 and 255),
  source              text        not null default 'manual'
    check (source in ('manual', 'csv', 'bookmarklet', 'serper', 'tavily', 'google_places')),
  source_url          text,
  location            text,
  team_size           text,
  contact_name        text,
  contact_email       text,
  discovered_emails   text[]      not null default '{}',
  website_summary     text,
  fit_score           integer     check (fit_score between 0 and 100),
  fit_verdict         text
    check (fit_verdict in ('strong_fit', 'possible_fit', 'skip')),
  fit_summary         text,
  pain_points         text[]      not null default '{}',
  email_subject       text,
  email_body          text,
  status              text        not null default 'new'
    check (status in ('new', 'evaluated', 'sent', 'replied', 'converted', 'skipped')),
  sent_at             timestamptz,
  follow_up_at        date,
  notes               text,
  converted_client_id uuid,
  created_at          timestamptz not null default timezone('utc', now()),
  updated_at          timestamptz not null default timezone('utc', now()),

  unique (user_id, normalized_domain),

  constraint outreach_leads_converted_client_fkey
    foreign key (converted_client_id, user_id)
    references public.clients (id, user_id)
    on delete set null
);

comment on table public.outreach_leads is
  'Agency outreach pipeline isolated per tenant, deduplicated by normalized domain.';

create index outreach_leads_user_created_idx
  on public.outreach_leads (user_id, created_at desc);

create index outreach_leads_user_status_idx
  on public.outreach_leads (user_id, status);

create index outreach_leads_user_fit_score_idx
  on public.outreach_leads (user_id, fit_score desc nulls last);

create trigger outreach_leads_set_updated_at
  before update on public.outreach_leads
  for each row execute function public.set_updated_at();

alter table public.outreach_leads enable row level security;

revoke all on table public.outreach_leads from anon;
grant select, insert, update, delete on table public.outreach_leads to authenticated;
grant all on table public.outreach_leads to service_role;

create policy "outreach_leads_select_own" on public.outreach_leads
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "outreach_leads_insert_own" on public.outreach_leads
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "outreach_leads_update_own" on public.outreach_leads
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "outreach_leads_delete_own" on public.outreach_leads
  for delete to authenticated
  using ((select auth.uid()) = user_id);
