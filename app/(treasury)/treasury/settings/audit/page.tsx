import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { DataTable, Pager } from "@/components/ui/data";
import { Filter, FilterItem } from "@/components/ui/filter";
import { Input, Select } from "@/components/ui/input";
import { Page } from "@/components/ui/layout";
import { requireAdmin } from "@/lib/auth";
import { dateTimeText } from "@/lib/format";
import { auditLabel, auditTable, auditTargetHref } from "@/lib/labels";
import { pageRange, pageRows, parsePage } from "@/lib/paging";
import { must } from "@/lib/queries";
import { likeText, readSearch, toQuery, type Search } from "@/lib/search";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "操作履歴" };
const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const values = (v: Json) => (v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => `${k}: ${typeof x === "object" ? JSON.stringify(x) : x}`).join("\n") : "—");

export default async function AuditPage({ searchParams }: { searchParams: Search }) {
  await requireAdmin();
  const q = await readSearch(searchParams);
  const page = parsePage(q.page);
  const supabase = await createClient();
  let query = supabase.from("audit_logs").select(q.name ? "*, actor:profiles!inner(full_name)" : "*, actor:profiles(full_name)");
  if (q.action && q.action in auditLabel) query = query.eq("action", q.action);
  if (q.name) query = query.ilike("actor.full_name", likeText(q.name));
  if (isDate(q.from)) query = query.gte("created_at", `${q.from}T00:00:00+09:00`);
  if (isDate(q.to)) query = query.lte("created_at", `${q.to}T23:59:59.999+09:00`);
  const filtered = ["action", "name", "from", "to"].some((k) => q[k]);
  const { rows, hasNext } = pageRows(must(await query.order("id", { ascending: false }).range(...pageRange(page))));
  return (
    <Page title="操作履歴" back={{ href: "/treasury/settings", label: "設定" }}>
      <Filter active={filtered} clearHref="/treasury/settings/audit">
        <FilterItem label="操作"><Select name="action" defaultValue={q.action ?? ""}><option value="">すべて</option>{Object.entries(auditLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></FilterItem>
        <FilterItem label="操作者"><Input name="name" defaultValue={q.name} /></FilterItem>
        <FilterItem label="開始日"><Input type="date" name="from" defaultValue={q.from} /></FilterItem>
        <FilterItem label="終了日"><Input type="date" name="to" defaultValue={q.to} /></FilterItem>
      </Filter>
      <Card>
        <DataTable more rows={rows} rowKey={(r) => String(r.id)} empty={filtered ? "条件に合う操作履歴はありません" : "操作履歴はまだありません"} columns={[
          { label: "日時", cell: (r) => dateTimeText(r.created_at) },
          { label: "操作者", cell: (r) => r.actor?.full_name ?? "システム" },
          { label: "操作", mobile: "title", cell: (r) => auditLabel[r.action] ?? r.action },
          { label: "対象", mobile: "hidden", cell: (r) => <AuditTarget table={r.target_table} id={r.target_id} /> },
          { label: "変更前", mobile: "hidden", cell: (r) => <span className={styles.values}>{values(r.before)}</span> },
          { label: "変更後", mobile: "hidden", cell: (r) => <span className={styles.values}>{values(r.after)}</span> },
        ]} />
      </Card>
      <Pager page={page} hasNext={hasNext} href={(p) => toQuery({ ...q, page: String(p) })} />
    </Page>
  );
}

/** 対象の種類を画面の言葉で出し、開ける画面があればリンクにする。ID は問い合わせ用に小さく残す */
function AuditTarget({ table, id }: { table: string | null; id: string | null }) {
  const href = auditTargetHref(table, id);
  const name = table && Object.hasOwn(auditTable, table) ? auditTable[table] : (table ?? "—");
  return (
    <span className={styles.target}>
      {href ? <Link href={href}>{name}</Link> : name}
      {id && <><br /><small>{id}</small></>}
    </span>
  );
}
