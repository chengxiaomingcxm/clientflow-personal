-- =============================================================================
-- ClientFlow Personal-Only: Multi-Campaign ICP, Follow-Up Sequence & Bounce Status
-- =============================================================================
-- Adds:
--   1. `outreach_profiles.active_campaign` - Currently selected outreach campaign
--   2. `outreach_leads.campaign_key`       - Campaign / ICP preset this lead belongs to
--   3. `outreach_leads.follow_up_stage`    - Multi-step sequence progress (0..3)
--   4. `outreach_leads.linkedin_url`       - Optional LinkedIn profile / company URL
--   5. Extends `outreach_leads.status` check constraint with `'bounced'`
--
-- Backward-compatible: all new columns have safe defaults so existing rows work
-- immediately without data backfill.
-- =============================================================================

alter table public.outreach_profiles
  add column if not exists active_campaign text not null default 'design_agency';

alter table public.outreach_leads
  add column if not exists campaign_key text not null default 'design_agency',
  add column if not exists follow_up_stage integer not null default 0
    check (follow_up_stage between 0 and 3),
  add column if not exists linkedin_url text;

-- 扩展 status 检查约束以支持 IMAP 收件箱检测到的退信状态（bounced）
alter table public.outreach_leads
  drop constraint if exists outreach_leads_status_check;

alter table public.outreach_leads
  add constraint outreach_leads_status_check
    check (status in ('new', 'evaluated', 'sent', 'replied', 'bounced', 'converted', 'skipped'));

create index if not exists outreach_leads_user_campaign_idx
  on public.outreach_leads (user_id, campaign_key, status);

create index if not exists outreach_leads_user_followup_idx
  on public.outreach_leads (user_id, status, follow_up_at)
  where status = 'sent';
