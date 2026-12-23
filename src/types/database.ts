/**
 * =============================================================================
 * TEMPORARY TYPE SCAFFOLD - NOT GENERATED FROM A LIVE SUPABASE PROJECT
 * =============================================================================
 *
 * ClientFlow has no Supabase project linked yet (Phase 0), so the Supabase CLI
 * could not generate this file. It is hand-written to match
 * `supabase/migrations/20260921000000_init_clientflow_schema.sql` and exists so
 * that `createBrowserClient<Database>()` / `createServerClient<Database>()` are
 * type-safe today.
 *
 * DO NOT treat this file as the source of truth. As soon as a real project is
 * linked, replace it with the generated output:
 *
 *   npx supabase link --project-ref <project-ref>
 *   npx supabase gen types typescript --linked --schema public > src/types/database.ts
 *
 * Any schema change must be reflected here (or regenerated) in the same commit;
 * the shape below mirrors what `supabase gen types` emits so the swap is
 * mechanical.
 * =============================================================================
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

/** `public.project_status` enum. */
export type ProjectStatus = "planning" | "in_progress" | "on_hold" | "completed" | "cancelled";

/** `public.task_status` enum. */
export type TaskStatus = "todo" | "in_progress" | "done";

/** `public.task_priority` enum. */
export type TaskPriority = "low" | "medium" | "high";

/** `public.team_role` enum. */
export type TeamRole = "owner" | "admin" | "member" | "viewer";

/** `public.team_member_status` enum. */
export type TeamMemberStatus = "active" | "invited";

/** `public.subscription_plan` enum. */
export type SubscriptionPlan = "free" | "pro" | "agency";

/** `public.subscription_status` enum. */
export type SubscriptionStatus = "active" | "trialing" | "past_due" | "canceled";

/** Outreach acquisition source. */
export type OutreachLeadSource =
  "manual" | "csv" | "bookmarklet" | "serper" | "tavily" | "google_places";

/** Outreach AI fit recommendation level. */
export type OutreachFitVerdict = "strong_fit" | "possible_fit" | "skip";

/** Outreach campaign / ICP preset key. */
export type OutreachCampaignKey =
  "design_agency" | "docpulse_automation" | "docpulse_accounting" | "docpulse_freight";

/** Outreach pipeline status. */
export type OutreachLeadStatus =
  "new" | "evaluated" | "sent" | "replied" | "bounced" | "converted" | "skipped";

/** Outreach sent guard record source. */
export type OutreachSentRecordSource = "imap_sent" | "foxmail_launch";

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          user_id: string;
          email: string;
          full_name: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          /** Tenant owner. Must equal `auth.uid()` (enforced by RLS). */
          user_id: string;
          email: string;
          full_name?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          email?: string;
          full_name?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      clients: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          email: string | null;
          phone: string | null;
          company: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          /** Tenant owner. Must equal `auth.uid()` (enforced by RLS). */
          user_id: string;
          name: string;
          email?: string | null;
          phone?: string | null;
          company?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          email?: string | null;
          phone?: string | null;
          company?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      projects: {
        Row: {
          id: string;
          user_id: string;
          client_id: string;
          name: string;
          description: string | null;
          status: ProjectStatus;
          value: number;
          start_date: string | null;
          due_date: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          /** Tenant owner. Must equal `auth.uid()` (enforced by RLS). */
          user_id: string;
          /** Must reference a client owned by the same `user_id` (composite FK). */
          client_id: string;
          name: string;
          description?: string | null;
          status?: ProjectStatus;
          value?: number;
          start_date?: string | null;
          due_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          client_id?: string;
          name?: string;
          description?: string | null;
          status?: ProjectStatus;
          value?: number;
          start_date?: string | null;
          due_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "projects_client_tenant_fkey";
            columns: ["client_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "user_id"];
          },
        ];
      };
      tasks: {
        Row: {
          id: string;
          user_id: string;
          project_id: string;
          title: string;
          description: string | null;
          status: TaskStatus;
          priority: TaskPriority;
          due_date: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          /** Tenant owner. Must equal `auth.uid()` (enforced by RLS). */
          user_id: string;
          /** Must reference a project owned by the same `user_id` (composite FK). */
          project_id: string;
          title: string;
          description?: string | null;
          status?: TaskStatus;
          priority?: TaskPriority;
          due_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          project_id?: string;
          title?: string;
          description?: string | null;
          status?: TaskStatus;
          priority?: TaskPriority;
          due_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_project_tenant_fkey";
            columns: ["project_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "user_id"];
          },
        ];
      };
      team_members: {
        Row: {
          id: string;
          user_id: string;
          email: string;
          full_name: string | null;
          role: TeamRole;
          status: TeamMemberStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          email: string;
          full_name?: string | null;
          role?: TeamRole;
          status?: TeamMemberStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          email?: string;
          full_name?: string | null;
          role?: TeamRole;
          status?: TeamMemberStatus;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          user_id: string;
          plan: SubscriptionPlan;
          status: SubscriptionStatus;
          stripe_customer_id: string | null;
          stripe_subscription_id: string | null;
          stripe_sub_created: number;
          stripe_event_created: number;
          stripe_event_rank: number;
          current_period_end: string | null;
          cancel_at_period_end: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          plan?: SubscriptionPlan;
          status?: SubscriptionStatus;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          stripe_sub_created?: number;
          stripe_event_created?: number;
          stripe_event_rank?: number;
          current_period_end?: string | null;
          cancel_at_period_end?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          plan?: SubscriptionPlan;
          status?: SubscriptionStatus;
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          stripe_sub_created?: number;
          stripe_event_created?: number;
          stripe_event_rank?: number;
          current_period_end?: string | null;
          cancel_at_period_end?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      billing_invoices: {
        Row: {
          id: string;
          user_id: string;
          stripe_invoice_id: string;
          amount_paid_cents: number;
          currency: string;
          status: string;
          hosted_invoice_url: string | null;
          invoice_pdf: string | null;
          period_start: string | null;
          period_end: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          stripe_invoice_id: string;
          amount_paid_cents?: number;
          currency?: string;
          status?: string;
          hosted_invoice_url?: string | null;
          invoice_pdf?: string | null;
          period_start?: string | null;
          period_end?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          stripe_invoice_id?: string;
          amount_paid_cents?: number;
          currency?: string;
          status?: string;
          hosted_invoice_url?: string | null;
          invoice_pdf?: string | null;
          period_start?: string | null;
          period_end?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      stripe_webhook_events: {
        Row: {
          event_id: string;
          event_type: string;
          processed_at: string;
        };
        Insert: {
          event_id: string;
          event_type: string;
          processed_at?: string;
        };
        Update: {
          event_id?: string;
          event_type?: string;
          processed_at?: string;
        };
        Relationships: [];
      };
      ai_intake_commits: {
        Row: {
          user_id: string;
          idempotency_key: string;
          client_id: string;
          project_id: string;
          task_count: number;
          created_at: string;
        };
        Insert: {
          user_id: string;
          idempotency_key: string;
          client_id: string;
          project_id: string;
          task_count: number;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          idempotency_key?: string;
          client_id?: string;
          project_id?: string;
          task_count?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      outreach_profiles: {
        Row: {
          user_id: string;
          sender_name: string | null;
          headline: string | null;
          skills: string | null;
          portfolio_url: string | null;
          ideal_client_criteria: string | null;
          email_signature: string | null;
          email_language: "en" | "zh";
          active_campaign: OutreachCampaignKey;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          sender_name?: string | null;
          headline?: string | null;
          skills?: string | null;
          portfolio_url?: string | null;
          ideal_client_criteria?: string | null;
          email_signature?: string | null;
          email_language?: "en" | "zh";
          active_campaign?: OutreachCampaignKey;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          sender_name?: string | null;
          headline?: string | null;
          skills?: string | null;
          portfolio_url?: string | null;
          ideal_client_criteria?: string | null;
          email_signature?: string | null;
          email_language?: "en" | "zh";
          active_campaign?: OutreachCampaignKey;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      outreach_leads: {
        Row: {
          id: string;
          user_id: string;
          company_name: string;
          website_url: string;
          normalized_domain: string;
          source: OutreachLeadSource;
          source_url: string | null;
          location: string | null;
          team_size: string | null;
          contact_name: string | null;
          contact_email: string | null;
          discovered_emails: string[];
          website_summary: string | null;
          fit_score: number | null;
          fit_verdict: OutreachFitVerdict | null;
          fit_summary: string | null;
          pain_points: string[];
          email_subject: string | null;
          email_body: string | null;
          status: OutreachLeadStatus;
          campaign_key: OutreachCampaignKey;
          follow_up_stage: number;
          linkedin_url: string | null;
          sent_at: string | null;
          follow_up_at: string | null;
          notes: string | null;
          converted_client_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          company_name: string;
          website_url: string;
          normalized_domain: string;
          source?: OutreachLeadSource;
          source_url?: string | null;
          location?: string | null;
          team_size?: string | null;
          contact_name?: string | null;
          contact_email?: string | null;
          discovered_emails?: string[];
          website_summary?: string | null;
          fit_score?: number | null;
          fit_verdict?: OutreachFitVerdict | null;
          fit_summary?: string | null;
          pain_points?: string[];
          email_subject?: string | null;
          email_body?: string | null;
          status?: OutreachLeadStatus;
          campaign_key?: OutreachCampaignKey;
          follow_up_stage?: number;
          linkedin_url?: string | null;
          sent_at?: string | null;
          follow_up_at?: string | null;
          notes?: string | null;
          converted_client_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          company_name?: string;
          website_url?: string;
          normalized_domain?: string;
          source?: OutreachLeadSource;
          source_url?: string | null;
          location?: string | null;
          team_size?: string | null;
          contact_name?: string | null;
          contact_email?: string | null;
          discovered_emails?: string[];
          website_summary?: string | null;
          fit_score?: number | null;
          fit_verdict?: OutreachFitVerdict | null;
          fit_summary?: string | null;
          pain_points?: string[];
          email_subject?: string | null;
          email_body?: string | null;
          status?: OutreachLeadStatus;
          campaign_key?: OutreachCampaignKey;
          follow_up_stage?: number;
          linkedin_url?: string | null;
          sent_at?: string | null;
          follow_up_at?: string | null;
          notes?: string | null;
          converted_client_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "outreach_leads_converted_client_fkey";
            columns: ["converted_client_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "user_id"];
          },
        ];
      };
      outreach_sent_records: {
        Row: {
          id: string;
          user_id: string;
          fingerprint: string;
          recipient_email: string;
          recipient_domain: string;
          subject: string | null;
          sent_at: string;
          source: OutreachSentRecordSource;
          mailbox: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          fingerprint: string;
          recipient_email: string;
          recipient_domain: string;
          subject?: string | null;
          sent_at: string;
          source?: OutreachSentRecordSource;
          mailbox?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          fingerprint?: string;
          recipient_email?: string;
          recipient_domain?: string;
          subject?: string | null;
          sent_at?: string;
          source?: OutreachSentRecordSource;
          mailbox?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      oti_step: { Args: { owner_id: string; bid: string; payload: Json }; Returns: Json };
      directory_request: { Args: { payload: Json }; Returns: Json };
      commit_ai_intake: {
        Args: {
          p_idempotency_key: string;
          p_existing_client_id: string | null;
          p_client: Json;
          p_project: Json;
          p_tasks: Json;
        };
        Returns: {
          client_id: string;
          project_id: string;
          task_count: number;
          replayed: boolean;
        }[];
      };
    };
    Enums: {
      project_status: ProjectStatus;
      task_status: TaskStatus;
      task_priority: TaskPriority;
      team_role: TeamRole;
      team_member_status: TeamMemberStatus;
      subscription_plan: SubscriptionPlan;
      subscription_status: SubscriptionStatus;
    };
    CompositeTypes: { [_ in never]: never };
  };
};

/** Convenience aliases used by application code and tests. */
export type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];
export type ClientRow = Database["public"]["Tables"]["clients"]["Row"];
export type ProjectRow = Database["public"]["Tables"]["projects"]["Row"];
export type TaskRow = Database["public"]["Tables"]["tasks"]["Row"];
export type ClientInsert = Database["public"]["Tables"]["clients"]["Insert"];
export type ProjectInsert = Database["public"]["Tables"]["projects"]["Insert"];
export type TaskInsert = Database["public"]["Tables"]["tasks"]["Insert"];
export type OutreachProfileRow = Database["public"]["Tables"]["outreach_profiles"]["Row"];
export type OutreachLeadRow = Database["public"]["Tables"]["outreach_leads"]["Row"];
export type OutreachSentRecordRow = Database["public"]["Tables"]["outreach_sent_records"]["Row"];
