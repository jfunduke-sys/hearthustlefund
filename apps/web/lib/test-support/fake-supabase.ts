/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import { calendarDateInTimeZone } from "@heart-and-hustle/shared";

/**
 * In-memory stand-in for the Supabase REST and auth APIs, used by tests.
 * The RPC handlers mirror add_event_double_and_student_passes.sql
 * and block_early_event_check_in.sql.
 */
export type Row = Record<string, any>;

const now = () => new Date().toISOString();

const DEFAULTS: Record<string, () => Row> = {
  event_tickets: () => ({
    status: "issued", issued_at: now(), checked_in_at: null, checked_in_station: null, voided_at: null,
    ticket_email_sent_at: null, program_payment_id: null, pass_kind: "standard", pass_token: null,
    double_order_id: null, guest_first_name: null, guest_last_name: null, guest_outside: false,
    guest_school: null, approval_status: null, decided_by: null, decided_by_label: null, decided_at: null,
    student_user_id: null, revoked_by: null, revoked_by_label: null,
  }),
  event_double_orders: () => ({ status: "pending", program_payment_id: null, stripe_session_id: null }),
  program_bills: () => ({ status: "open", unique_link_token: randomUUID(), fundraiser_id: null }),
  program_payments: () => ({ refunded_at: null }),
  payment_campaign_participants: () => ({ user_id: null, program_bill_id: null, email: null }),
  email_verification_codes: () => ({ attempts: 0, used_at: null }),
  light_show_sessions: () => ({ epoch: 0 }),
};

class DbError extends Error {
  constructor(message: string, public code = "P0001") { super(message); }
}

export function createFakeSupabase() {
  const tables: Record<string, Row[]> = {};
  const users: Row[] = [];
  const emails: Row[] = [];
  const t = (name: string) => (tables[name] ??= []);

  function insert(name: string, row: Row): Row {
    const full: Row = { id: randomUUID(), created_at: now(), ...(DEFAULTS[name]?.() ?? {}), ...row };
    const rows = t(name);
    const dup = (fn: (r: Row) => boolean) => {
      if (rows.some(fn)) throw new DbError("duplicate key value violates unique constraint", "23505");
    };
    if (name === "event_tickets") {
      dup((r) => r.admit_code === full.admit_code);
      dup((r) => r.program_bill_id === full.program_bill_id &&
        (r.pass_kind === "double_guest") === (full.pass_kind === "double_guest"));
      if (full.student_user_id) dup((r) => r.payment_campaign_id === full.payment_campaign_id && r.student_user_id === full.student_user_id);
    }
    if (name === "program_payments") dup((r) => r.stripe_payment_id === full.stripe_payment_id);
    if (name === "payment_campaign_participants" && full.user_id) {
      dup((r) => r.payment_campaign_id === full.payment_campaign_id && r.user_id === full.user_id);
    }
    rows.push(full);
    return full;
  }

  function update(name: string, row: Row, patch: Row) {
    if (name === "event_tickets") {
      if (row.pass_kind !== "standard" && row.status === "void" && patch.status && patch.status !== "void") {
        throw new DbError("A voided pass cannot be restored.");
      }
      const next = { ...row, ...patch };
      if (next.status === "checked_in" && next.approval_status && next.approval_status !== "approved") {
        throw new DbError("event_tickets_locked_check", "23514");
      }
    }
    const refunding = name === "program_payments" && !row.refunded_at && patch.refunded_at;
    Object.assign(row, patch);
    if (refunding) rpc.refund_double_event_passes({ p_payment_id: row.id });
  }

  const byId = (name: string, id: string) => t(name).find((r) => r.id === id);
  const live = (cid: string) => t("event_tickets").filter((r) => r.payment_campaign_id === cid && r.status !== "void");

  function checkIn(a: Row, confirmed: boolean) {
    const code = String(a.p_code).toUpperCase().replace(/[^A-Z0-9]/g, "");
    const r = t("event_tickets").find((x) => x.admit_code === code);
    if (!r) return { result: "invalid", holderName: null, admitCode: code };
    if (r.payment_campaign_id !== a.p_campaign_id) return { result: "wrong_event", holderName: null, admitCode: code };
    const out = (result: string) => ({ result, holderName: r.holder_name, admitCode: code, checkedInAt: r.checked_in_at, stationLabel: a.p_station_label });
    if (r.status === "void") return out("void");
    if (r.status === "checked_in") return out("already_used");
    const campaign = byId("payment_campaigns", r.payment_campaign_id);
    const eventDate = campaign?.event_date
      ? String(campaign.event_date).slice(0, 10)
      : null;
    if (eventDate && calendarDateInTimeZone(new Date()) < eventDate) {
      return out("too_early");
    }
    if (r.approval_status === "pending" || r.approval_status === "declined") return out("locked");
    if (r.pass_kind === "student" && !confirmed) return out("confirm_required");
    update("event_tickets", r, { status: "checked_in", checked_in_at: now(), checked_in_by: a.p_scanner_user_id });
    return out("admitted");
  }

  const rpc: Record<string, (a: Row) => any> = {
    acquire_money_lock: (a) => {
      const held = t("money_movement_locks").find((r) => r.lock_key === a.p_key);
      if (held && held.expires_at > Date.now()) return false;
      if (held) tables.money_movement_locks = t("money_movement_locks").filter((r) => r !== held);
      insert("money_movement_locks", { lock_key: a.p_key, holder: a.p_holder, expires_at: Date.now() + a.p_seconds * 1000 });
      return true;
    },
    use_email_code_attempt: (a) => {
      const r = byId("email_verification_codes", a.p_id);
      if (!r || r.used_at || Date.parse(r.expires_at) <= Date.now() || r.attempts >= a.p_max) return null;
      r.attempts++;
      return r.code_hash;
    },
    find_auth_user_id_by_email: (a) => users.find((u) => u.email === a.p_email)?.id ?? null,
    check_in_event_ticket: (a) => checkIn(a, false),
    confirm_student_pass_check_in: (a) => checkIn(a, true),
    event_has_capacity: (a) => {
      const c = byId("payment_campaigns", a.p_campaign_id);
      return c ? c.max_tickets == null || live(c.id).length < c.max_tickets : false;
    },
    issue_double_event_passes: (a) => {
      const o = byId("event_double_orders", a.p_order_id);
      const p = byId("program_payments", a.p_payment_id);
      if (!o || !p || p.bill_id !== o.program_bill_id) return { result: "unknown_order" };
      const b = byId("program_bills", o.program_bill_id)!;
      if (o.status === "refunded" || p.refunded_at) return { result: "refunded" };
      if (o.status === "paid") return { result: "existing" };
      if (Math.abs(p.stated_amount - o.price) > 0.009) return { result: "price_mismatch" };
      if (["cancelled", "paid", "refunded"].includes(b.status) || t("event_tickets").some((r) => r.program_bill_id === b.id)) return { result: "conflict" };
      tables.program_bill_lines = t("program_bill_lines").filter((l) => l.bill_id !== b.id);
      insert("program_bill_lines", { bill_id: b.id, description: `${b.title} · Double ticket`, quantity: 1, unit_amount: o.price });
      Object.assign(b, { status: "paid", student_name: o.holder_name });
      Object.assign(o, { status: "paid", program_payment_id: p.id });
      const base = { payment_campaign_id: o.payment_campaign_id, payment_account_id: b.payment_account_id, payment_campaign_participant_id: b.payment_campaign_participant_id, program_bill_id: b.id, program_payment_id: p.id, double_order_id: o.id };
      const main = insert("event_tickets", { ...base, holder_name: o.holder_name, admit_code: a.p_main_code, pass_kind: "double_main", pass_token: randomUUID() });
      insert("event_tickets", { ...base, holder_name: `${o.guest_first_name} ${o.guest_last_name}`, admit_code: a.p_guest_code, pass_kind: "double_guest", pass_token: randomUUID(), guest_first_name: o.guest_first_name, guest_last_name: o.guest_last_name, guest_outside: o.guest_outside, guest_school: o.guest_school, approval_status: o.guest_outside ? "pending" : null });
      return { result: "issued", ticketId: main.id };
    },
    refund_double_event_passes: (a) => {
      const o = t("event_double_orders").find((r) => r.program_payment_id === a.p_payment_id && r.status !== "pending");
      if (!o) return false;
      o.status = "refunded";
      for (const r of t("event_tickets")) if (r.double_order_id === o.id) Object.assign(r, { status: "void", voided_at: now() });
      return true;
    },
    claim_free_student_pass: (a) => {
      const c = byId("payment_campaigns", a.p_campaign_id);
      const s = t("event_pass_settings").find((r) => r.payment_campaign_id === a.p_campaign_id);
      if (!c || !s || s.student_code !== a.p_code) return { result: "invalid_code" };
      const out = (result: string, r: Row) => ({ result, ticketId: r.id, passToken: r.pass_token, status: r.status });
      const mine = t("event_tickets").find((r) => r.payment_campaign_id === c.id && r.student_user_id === a.p_user_id);
      if (mine) return out("existing", mine);
      if (!s.student_enabled || !(c.amount_due > 0)) return { result: "disabled" };
      if (c.status !== "open") return { result: "closed" };
      if (s.student_cap != null && live(c.id).filter((r) => r.pass_kind === "student").length >= s.student_cap) return { result: "cap_reached" };
      if (c.max_tickets != null && live(c.id).length >= c.max_tickets) return { result: "at_capacity" };
      let part = t("payment_campaign_participants").find((r) => r.payment_campaign_id === c.id && r.user_id === a.p_user_id);
      if (part) {
        const old = byId("program_bills", part.program_bill_id);
        if (old?.status === "paid") return { result: "has_ticket" };
        if (old) old.status = "cancelled";
        part.full_name = a.p_full_name;
      } else {
        part = insert("payment_campaign_participants", { payment_campaign_id: c.id, payment_account_id: c.payment_account_id, full_name: a.p_full_name, email: a.p_email, user_id: a.p_user_id });
      }
      const b = insert("program_bills", { payment_account_id: c.payment_account_id, payment_campaign_id: c.id, coach_id: c.created_by, payment_campaign_participant_id: part.id, student_name: a.p_full_name, kind: "event_ticket", status: "paid", title: `${c.title} · Free Student Pass`, payer_email: a.p_email });
      insert("program_bill_lines", { bill_id: b.id, description: b.title, quantity: 1, unit_amount: 0 });
      part.program_bill_id = b.id;
      return out("claimed", insert("event_tickets", { payment_campaign_id: c.id, payment_account_id: c.payment_account_id, payment_campaign_participant_id: part.id, program_bill_id: b.id, holder_name: a.p_full_name, admit_code: a.p_admit_code, pass_kind: "student", pass_token: randomUUID(), student_user_id: a.p_user_id }));
    },
  };

  function matches(value: any, expr: string): boolean {
    const i = expr.indexOf(".");
    const op = expr.slice(0, i);
    const arg = expr.slice(i + 1);
    switch (op) {
      case "eq": return value != null && String(value) === arg;
      case "neq": return value != null && String(value) !== arg;
      case "is": return arg === "null" ? value == null : String(value) === arg;
      case "in": return arg.replace(/^\(|\)$/g, "").split(",").map((s) => s.replace(/^"|"$/g, "")).includes(String(value));
      case "gte": return value != null && value >= arg;
      case "lt": return value != null && value < arg;
      case "ilike": return value != null && String(value).toLowerCase().includes(arg.replace(/[%*]/g, "").toLowerCase());
      default: throw new DbError(`Unsupported filter ${expr}`);
    }
  }

  const json = (body: any, status = 200, headers: Record<string, string> = {}) =>
    new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

  function addUser(email: string, meta: Row = {}, password = "password123") {
    const u: Row = { id: randomUUID(), aud: "authenticated", role: "authenticated", email, user_metadata: meta, app_metadata: {}, created_at: now(), password };
    users.push(u);
    return u;
  }
  const b64 = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const tokenFor = (u: Row) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: u.id, exp: 4102444800, role: "authenticated" })}.sig`;
  const userFor = (auth: string | null) => {
    try {
      const sub = JSON.parse(Buffer.from(String(auth).split(".")[1] ?? "", "base64url").toString()).sub;
      return users.find((u) => u.id === sub);
    } catch { return undefined; }
  };
  const session = (u: Row) => ({ access_token: tokenFor(u), refresh_token: u.id, token_type: "bearer", expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: u });

  async function handle(input: any, init?: RequestInit): Promise<Response> {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const text = req.method === "GET" || req.method === "HEAD" ? "" : await req.text();
    const body = text ? JSON.parse(text) : {};
    const path = url.pathname;

    if (url.hostname.includes("resend")) {
      emails.push(body);
      return json({ id: `email_${emails.length}` });
    }
    if (path === "/auth/v1/user") {
      const u = userFor(req.headers.get("authorization"));
      return u ? json(u) : json({ message: "invalid" }, 401);
    }
    if (path === "/auth/v1/token") {
      const u = users.find((x) => x.id === body.refresh_token || (x.email === body.email && x.password === body.password));
      return u ? json(session(u)) : json({ error: "invalid_grant", error_description: "Invalid login credentials", msg: "Invalid login credentials" }, 400);
    }
    if (path === "/auth/v1/logout") return json(null, 204);
    if (path === "/auth/v1/admin/users" && req.method === "POST") {
      if (users.some((u) => u.email === body.email)) return json({ msg: "User already registered" }, 422);
      const u = addUser(body.email, body.user_metadata, body.password);
      u.app_metadata = body.app_metadata ?? {};
      return json(u);
    }
    if (path.startsWith("/auth/v1/admin/users/")) {
      const u = users.find((x) => x.id === path.split("/").pop());
      if (u && req.method === "PUT") {
        const { app_metadata, user_metadata, ...rest } = body;
        Object.assign(u, rest);
        Object.assign(u.app_metadata, app_metadata);
        Object.assign(u.user_metadata, user_metadata);
      }
      if (u && req.method === "DELETE") users.splice(users.indexOf(u), 1);
      return u ? json(u) : json({ msg: "not found" }, 404);
    }

    try {
      if (path.startsWith("/rest/v1/rpc/")) {
        const fn = rpc[path.slice(13)];
        if (!fn) throw new DbError("function does not exist", "42883");
        return json(fn(body));
      }
      if (!path.startsWith("/rest/v1/")) return json({ message: "not found" }, 404);
      const name = path.slice(9);
      let rows = t(name).filter((r) => {
        for (const [k, v] of Array.from(url.searchParams.entries())) {
          if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
          if (k === "or") {
            const any = v.slice(1, -1).split(",").some((c) => { const i = c.indexOf("."); return matches(r[c.slice(0, i)], c.slice(i + 1)); });
            if (!any) return false;
          } else if (!matches(r[k], v)) return false;
        }
        return true;
      });
      const prefer = req.headers.get("prefer") ?? "";
      if (req.method === "POST") {
        const key = url.searchParams.get("on_conflict");
        rows = (Array.isArray(body) ? body : [body]).flatMap((row: Row) => {
          const existing = key ? t(name).find((r) => r[key] === row[key]) : undefined;
          if (!existing) return [insert(name, row)];
          if (prefer.includes("ignore-duplicates")) return [];
          Object.assign(existing, row);
          return [existing];
        });
      } else if (req.method === "PATCH") {
        rows.forEach((r) => update(name, r, body));
      } else if (req.method === "DELETE") {
        tables[name] = t(name).filter((r) => !rows.includes(r));
      }
      const order = url.searchParams.get("order");
      if (order) {
        const [col, dir] = order.split(".");
        rows = [...rows].sort((a, b) => String(a[col!] ?? "").localeCompare(String(b[col!] ?? "")) * (dir === "desc" ? -1 : 1));
      }
      const total = rows.length;
      const limit = url.searchParams.get("limit");
      if (limit) rows = rows.slice(0, Number(limit));
      const range = { "content-range": `0-${Math.max(0, total - 1)}/${total}` };
      if (req.method === "HEAD") return new Response(null, { status: 200, headers: range });
      if (req.method !== "GET" && !prefer.includes("return=representation")) return json(null, 204);
      if (req.headers.get("accept")?.includes("vnd.pgrst.object")) {
        return rows.length === 1 ? json(rows[0]) : json({ code: "PGRST116", message: "no rows", details: `The result contains ${rows.length} rows` }, 406);
      }
      return json(rows, 200, range);
    } catch (e) {
      if (e instanceof DbError) return json({ code: e.code, message: e.message }, e.code === "23505" ? 409 : 400);
      throw e;
    }
  }

  return { t, insert, update, addUser, tokenFor, emails, users, handle };
}
