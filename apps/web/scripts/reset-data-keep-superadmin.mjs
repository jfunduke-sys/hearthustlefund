/**
 * One-off: wipe payment + fundraising test data and Auth users except SuperAdmin.
 *
 * Usage (from apps/web):
 *   node --env-file=.env.local scripts/reset-data-keep-superadmin.mjs
 *
 * Requires NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPERADMIN_EMAIL.
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const keepEmail = process.env.SUPERADMIN_EMAIL?.toLowerCase().trim();

if (!url || !serviceKey || !keepEmail) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or SUPERADMIN_EMAIL."
  );
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** Delete all rows in a table (PostgREST requires a filter). */
async function wipe(table, filterColumn = "created_at") {
  const { error, count } = await admin
    .from(table)
    .delete({ count: "exact" })
    .gte(filterColumn, "1970-01-01T00:00:00.000Z");
  if (error) {
    // Table may not exist in older projects — skip.
    if (
      error.message.includes("does not exist") ||
      error.code === "42P01" ||
      error.message.includes("Could not find the table")
    ) {
      console.log(`  skip ${table} (missing)`);
      return 0;
    }
    throw new Error(`${table}: ${error.message}`);
  }
  console.log(`  wiped ${table}${count != null ? ` (${count})` : ""}`);
  return count ?? 0;
}

async function nullColumn(table, column) {
  const { error } = await admin
    .from(table)
    .update({ [column]: null })
    .not(column, "is", null);
  if (error) {
    if (
      error.message.includes("does not exist") ||
      error.message.includes("Could not find")
    ) {
      return;
    }
    // Ignore if no rows / column missing variants
    console.log(`  note ${table}.${column}: ${error.message}`);
  }
}

async function listAllAuthUsers() {
  const users = [];
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw new Error(`listUsers: ${error.message}`);
    const batch = data?.users ?? [];
    users.push(...batch);
    if (batch.length < 200) break;
    page += 1;
  }
  return users;
}

async function main() {
  console.log(`Keeping SuperAdmin: ${keepEmail}`);
  console.log("Wiping app tables…");

  // Break circular FKs when present.
  await nullColumn("payment_requests", "payment_agreement_id");
  await nullColumn("payment_agreements", "payment_request_id");

  // Leaf → root for payment collection.
  const tables = [
    "payment_campaign_payouts",
    "program_payments",
    "program_bill_lines",
    "program_bills",
    "payment_campaign_participants",
    "payment_campaign_members",
    "payment_campaign_invites",
    "payment_campaigns",
    "payment_account_members",
    "payment_account_invites",
    "payment_accounts",
    "payment_account_codes",
    "payment_requests",
    "payment_agreements",
    // Fundraising
    "fundraiser_payouts",
    "fundraiser_group_managers",
    "fundraiser_group_members",
    "fundraiser_groups",
    "athlete_contacts",
    "donations",
    "athletes",
    "fundraisers",
    "fundraiser_codes",
    "school_requests",
    "organization_agreements",
  ];

  for (const table of tables) {
    // program_bill_lines uses bill_id / no created_at on some schemas — try id then created_at
    try {
      await wipe(table, "created_at");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("created_at")) {
        await wipe(table, "id");
      } else {
        throw e;
      }
    }
  }

  console.log("Deleting Auth users except SuperAdmin…");
  const users = await listAllAuthUsers();
  let kept = 0;
  let deleted = 0;
  for (const u of users) {
    const email = (u.email || "").toLowerCase().trim();
    if (email && email === keepEmail) {
      kept += 1;
      console.log(`  keep ${email}`);
      continue;
    }
    const { error } = await admin.auth.admin.deleteUser(u.id);
    if (error) {
      console.error(`  fail delete ${email || u.id}: ${error.message}`);
    } else {
      deleted += 1;
      console.log(`  deleted ${email || u.id}`);
    }
  }

  console.log(`Done. Kept ${kept} SuperAdmin user(s), deleted ${deleted} Auth user(s).`);
  console.log(
    "Sign out of any leftover organizer sessions in the browser before retesting."
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
