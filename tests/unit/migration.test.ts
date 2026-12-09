// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Architectural regression tests for the database migration.
 *
 * These assertions read the SQL that ships in the repository and fail if a
 * future change drops an ownership column, a composite tenant key, Row Level
 * Security or a policy clause. They complement `tests/db/rls.test.ts`, which
 * proves the same guarantees against a real PostgreSQL instance.
 */
const migrationsDirectory = fileURLToPath(new URL("../../supabase/migrations", import.meta.url));

/** Removes `--` SQL comments so only executable statements are inspected. */
function stripSqlComments(source: string): string {
  return source.replace(/--[^\n]*/g, "");
}

function readMigrationFiles(): { name: string; sql: string }[] {
  const files = readdirSync(migrationsDirectory)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  if (files.length === 0) {
    throw new Error(`No SQL migrations found in ${migrationsDirectory}`);
  }

  return files.map((name) => ({
    name,
    sql: stripSqlComments(readFileSync(join(migrationsDirectory, name), "utf8")),
  }));
}

const migrationFiles = readMigrationFiles();
const sql = migrationFiles.map((file) => file.sql).join("\n");
const coreMigrationsSql = migrationFiles
  .filter(
    (file) =>
      !file.name.includes("billing_and_team_rbac") &&
      !file.name.includes("ai_intake_atomic_commit") &&
      !file.name.includes("lead_outreach"),
  )
  .map((file) => file.sql)
  .join("\n");
const billingRbacSql =
  migrationFiles.find((file) => file.name.includes("billing_and_team_rbac"))?.sql ?? "";
const aiAtomicCommitSql =
  migrationFiles.find((file) => file.name.includes("ai_intake_atomic_commit"))?.sql ?? "";
const leadOutreachSql = migrationFiles
  .filter((file) => file.name.includes("lead_outreach"))
  .map((file) => file.sql)
  .join("\n");
const TENANT_TABLES = ["profiles", "clients", "projects", "tasks"] as const;

type Policy = { table: string; command: string; role: string; body: string };

function parsePolicies(source: string): Policy[] {
  const policies: Policy[] = [];
  const pattern = /create policy "([^"]+)" on public\.(\w+)\s+for (\w+) to (\w+)/g;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    const end = source.indexOf(";", match.index);
    policies.push({
      table: match[2],
      command: match[3],
      role: match[4],
      body: source.slice(match.index, end),
    });
  }

  return policies;
}

const policies = parsePolicies(coreMigrationsSql);
const allPolicies = parsePolicies(sql);

describe("initial migration", () => {
  it("creates every entity of the ClientFlow data model", () => {
    for (const table of TENANT_TABLES) {
      expect(sql).toMatch(new RegExp(`create table public\\.${table} \\(`));
    }
  });

  it("gives every tenant-owned table a user_id owner column", () => {
    for (const table of TENANT_TABLES) {
      const tableDefinition = sql.match(
        new RegExp(`create table public\\.${table} \\(([\\s\\S]*?)\\n\\);`),
      )?.[1];

      expect(tableDefinition, `table ${table} not found`).toBeDefined();
      expect(tableDefinition).toMatch(/user_id uuid/);
    }
  });

  it("ties ownership to auth.users so orphaned rows cannot exist", () => {
    expect(
      coreMigrationsSql.match(/references auth\.users \(id\) on delete cascade/g),
    ).toHaveLength(4);
  });

  it("uses composite unique keys so tenant foreign keys can be validated", () => {
    expect(sql.match(/unique \(id, user_id\)/g)).toHaveLength(2);
  });

  it("validates tenant ownership with composite foreign keys", () => {
    expect(sql).toContain("foreign key (client_id, user_id)");
    expect(sql).toContain("references public.clients (id, user_id)");
    expect(sql).toContain("foreign key (project_id, user_id)");
    expect(sql).toContain("references public.projects (id, user_id)");
  });

  it("enables Row Level Security on every tenant table", () => {
    for (const table of TENANT_TABLES) {
      expect(sql).toMatch(new RegExp(`alter table public\\.${table} enable row level security;`));
    }
  });

  it("grants table access to authenticated and service_role only", () => {
    for (const table of TENANT_TABLES) {
      expect(sql).toMatch(new RegExp(`revoke all on table public\\.${table} from anon;`));
      expect(sql).toMatch(
        new RegExp(
          `grant select, insert, update, delete on table public\\.${table} to authenticated;`,
        ),
      );
      expect(sql).toMatch(new RegExp(`grant all on table public\\.${table} to service_role;`));
    }
  });
});

describe("Row Level Security policies", () => {
  it("defines select, insert, update and delete policies for every tenant table", () => {
    for (const table of TENANT_TABLES) {
      for (const command of ["select", "insert", "update", "delete"]) {
        expect(
          policies.some((policy) => policy.table === table && policy.command === command),
          `missing ${command} policy on ${table}`,
        ).toBe(true);
      }
    }
  });

  it("never exposes a policy to the anon role", () => {
    expect(policies.filter((policy) => policy.role !== "authenticated")).toEqual([]);
  });

  it("uses USING to restrict which existing rows are visible or mutable", () => {
    for (const command of ["select", "update", "delete"]) {
      const matching = policies.filter((policy) => policy.command === command);

      expect(matching).toHaveLength(4);
      for (const policy of matching) {
        expect(policy.body, `${policy.table} ${command}`).toMatch(/\busing \(/);
      }
    }
  });

  it("uses WITH CHECK to validate inserted rows", () => {
    const inserts = policies.filter((policy) => policy.command === "insert");

    expect(inserts).toHaveLength(4);
    for (const policy of inserts) {
      expect(policy.body, policy.table).toMatch(/\bwith check \(/);
      expect(policy.body, policy.table).toMatch(/user_id = auth\.uid\(\)/);
    }
  });

  it("uses both USING and WITH CHECK on updates so rows cannot be transferred", () => {
    const updates = policies.filter((policy) => policy.command === "update");

    expect(updates).toHaveLength(4);
    for (const policy of updates) {
      expect(policy.body, policy.table).toMatch(/\busing \(/);
      expect(policy.body, policy.table).toMatch(/\bwith check \(/);
      expect(policy.body, policy.table).toMatch(/user_id = auth\.uid\(\)/);
    }
  });

  it("scopes child tables to the owner of the parent row as well", () => {
    for (const table of ["projects", "tasks"] as const) {
      const insert = policies.find(
        (policy) => policy.table === table && policy.command === "insert",
      );

      expect(insert?.body, table).toMatch(/exists \(/);
      expect(insert?.body, table).toMatch(/c\.user_id = auth\.uid\(\)|p\.user_id = auth\.uid\(\)/);
    }
  });

  it("does not use WITH CHECK on delete policies, which create no new row", () => {
    const deletes = policies.filter((policy) => policy.command === "delete");

    expect(deletes).toHaveLength(4);
    for (const policy of deletes) {
      expect(policy.body, policy.table).not.toMatch(/with check/);
    }
  });
});

describe("profile lifecycle migration", () => {
  it("creates a profile for every new auth user from a trigger", () => {
    expect(sql).toMatch(/create or replace function public\.handle_new_user\(\)/);
    expect(sql).toMatch(/after insert on auth\.users/);
    expect(sql).toMatch(/execute function public\.handle_new_user\(\)/);
  });

  it("runs the trigger as SECURITY DEFINER with a fixed, empty search_path", () => {
    const definition = sql.match(
      /create or replace function public\.handle_new_user\(\)([\s\S]*?)\$\$;/,
    )?.[1];

    expect(definition, "handle_new_user() not found").toBeDefined();
    expect(definition).toMatch(/security definer/);
    expect(definition).toMatch(/set search_path = ''/);
  });

  it("writes only the new user's own row, idempotently", () => {
    expect(sql).toMatch(
      /insert into public\.profiles \(user_id, email, full_name\)\s+values \(\s*new\.id/,
    );
    expect(sql).toMatch(/on conflict \(user_id\) do nothing/);
  });

  it("normalises untrusted sign-up metadata before storing it", () => {
    // Trimmed, empty becomes NULL, and truncated to the length the
    // profiles_full_name_check constraint allows.
    expect(sql).toMatch(/nullif\(left\(btrim\(coalesce\(new\.raw_user_meta_data ->> 'full_name'/);
  });

  it("keeps the trigger function out of reach of API roles", () => {
    for (const role of ["public", "anon", "authenticated"]) {
      expect(sql).toMatch(
        new RegExp(`revoke all on function public\\.handle_new_user\\(\\) from ${role};`),
      );
    }
  });

  it("backfills accounts that predate the trigger", () => {
    expect(sql).toMatch(/insert into public\.profiles \(user_id, email\)\s+select id, email/);
    expect(sql).toMatch(/where email is not null/);
  });

  it("adds no new Row Level Security policy", () => {
    // The trigger is SECURITY DEFINER, so it needs no policy. Ownership remains
    // governed solely by the Phase 0 owner-only policies asserted above.
    expect(policies).toHaveLength(16);
  });
});

describe("billing and team RBAC migration", () => {
  const BILLING_TABLES = [
    "team_members",
    "subscriptions",
    "billing_invoices",
    "stripe_webhook_events",
  ] as const;

  it("enables RLS and revokes anon privileges on every billing/team table", () => {
    for (const table of BILLING_TABLES) {
      expect(billingRbacSql).toMatch(
        new RegExp(`alter table public\\.${table} enable row level security;`),
      );
      expect(billingRbacSql).toMatch(
        new RegExp(`revoke all on table public\\.${table} from anon;`),
      );
    }
    expect(allPolicies.filter((policy) => policy.role !== "authenticated")).toEqual([]);
  });

  it("keeps subscriptions and billing_invoices read-only for authenticated users", () => {
    for (const table of ["subscriptions", "billing_invoices"] as const) {
      const tablePolicies = allPolicies.filter((policy) => policy.table === table);
      expect(tablePolicies.map((policy) => policy.command)).toEqual(["select"]);
      expect(billingRbacSql).toMatch(
        new RegExp(`grant select on table public\\.${table} to authenticated;`),
      );
    }
  });

  it("keeps stripe_webhook_events inaccessible to authenticated and anon roles", () => {
    expect(billingRbacSql).toMatch(
      /revoke all on table public\.stripe_webhook_events from authenticated;/,
    );
    expect(allPolicies.filter((policy) => policy.table === "stripe_webhook_events")).toEqual([]);
  });
});

describe("AI intake atomic commit migration", () => {
  it("creates ai_intake_commits with RLS, composite tenant FKs, and per-tenant idempotency key", () => {
    expect(aiAtomicCommitSql).toMatch(/create table public\.ai_intake_commits \(/);
    expect(aiAtomicCommitSql).toMatch(/primary key \(user_id, idempotency_key\)/);
    expect(aiAtomicCommitSql).toMatch(
      /alter table public\.ai_intake_commits enable row level security;/,
    );
    expect(aiAtomicCommitSql).toMatch(/revoke all on table public\.ai_intake_commits from anon;/);
    expect(aiAtomicCommitSql).toMatch(/references public\.clients \(id, user_id\)/);
    expect(aiAtomicCommitSql).toMatch(/references public\.projects \(id, user_id\)/);
  });

  it("defines commit_ai_intake as security invoker with advisory lock and atomic writes", () => {
    expect(aiAtomicCommitSql).toMatch(/create or replace function public\.commit_ai_intake\(/);
    expect(aiAtomicCommitSql).toMatch(/security invoker/);
    expect(aiAtomicCommitSql).toMatch(/pg_advisory_xact_lock/);
    expect(aiAtomicCommitSql).toMatch(
      /revoke all on function public\.commit_ai_intake\(.*\) from public, anon;/,
    );
  });
});

describe("lead outreach migration", () => {
  const OUTREACH_TABLES = ["outreach_profiles", "outreach_leads", "outreach_sent_records"] as const;

  it("enables RLS, revokes anon privileges, and adds all 4 owner policies", () => {
    for (const table of OUTREACH_TABLES) {
      expect(leadOutreachSql).toMatch(
        new RegExp(`alter table public\\.${table} enable row level security;`),
      );
      expect(leadOutreachSql).toMatch(
        new RegExp(`revoke all on table public\\.${table} from anon;`),
      );
      const tablePolicies = allPolicies.filter((policy) => policy.table === table);
      expect(tablePolicies.map((policy) => policy.command).sort()).toEqual([
        "delete",
        "insert",
        "select",
        "update",
      ]);
    }
  });

  it("deduplicates leads per tenant and protects client conversion with a composite FK", () => {
    expect(leadOutreachSql).toMatch(/unique \(user_id, normalized_domain\)/);
    expect(leadOutreachSql).toMatch(
      /foreign key \(converted_client_id, user_id\)\s+references public\.clients \(id, user_id\)/,
    );
  });
});
