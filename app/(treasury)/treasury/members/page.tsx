import type { Metadata } from "next";
import Link from "next/link";
import { AdminShortageAlert } from "@/components/admin/admin-shortage-alert";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable, Pager } from "@/components/ui/data";
import { Filter, FilterItem } from "@/components/ui/filter";
import { Input, Select } from "@/components/ui/input";
import { Page } from "@/components/ui/layout";
import { countActiveAdmins } from "@/lib/admins";
import { requireTreasurer } from "@/lib/auth";
import { memberStatus, roleLabel } from "@/lib/labels";
import { pageRange, pageRows, parsePage } from "@/lib/paging";
import { must } from "@/lib/queries";
import { likeText, readSearch, toQuery, type Search } from "@/lib/search";
import { createClient } from "@/lib/supabase/server";
import type { Enums } from "@/lib/supabase/database.types";

export const metadata: Metadata = { title: "会員の管理" };

export default async function MembersPage({ searchParams }: { searchParams: Search }) {
  const viewer = await requireTreasurer();
  const q = await readSearch(searchParams);
  const page = parsePage(q.page);
  const supabase = await createClient();
  let query = supabase.from("profiles").select("id, full_name, grade, cohort, status, user_roles!user_roles_user_id_fkey(role), bank_accounts(account_last4)");
  if (q.name) query = query.ilike("full_name", likeText(q.name));
  if (q.status && q.status in memberStatus) query = query.eq("status", q.status as Enums<"member_status">);
  const filtered = !!(q.name || q.status);
  const [result, admins] = await Promise.all([query.order("status").order("full_name").order("id").range(...pageRange(page)), countActiveAdmins()]);
  const { rows, hasNext } = pageRows(must(result));
  return (
    <Page title="会員">
      <AdminShortageAlert count={admins} viewerIsAdmin={viewer.isAdmin} />
      <Filter active={filtered} clearHref="/treasury/members">
        <FilterItem label="氏名"><Input name="name" defaultValue={q.name} /></FilterItem>
        <FilterItem label="状態">
          <Select name="status" defaultValue={q.status ?? ""}>
            <option value="">すべて</option>
            {Object.entries(memberStatus).map(([k, v]) => <option key={k} value={k}>{v.text}</option>)}
          </Select>
        </FilterItem>
      </Filter>
      <Card>
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          empty={filtered ? "条件に合う会員はいません" : "会員はまだいません"}
          columns={[
            { label: "氏名", mobile: "title", cell: (r) => <Link href={`/treasury/members/${r.id}`}><strong>{r.full_name}</strong></Link> },
            { label: "学年・期", mobile: "hidden", cell: (r) => [r.grade, r.cohort].filter(Boolean).join("・") || "—" },
            { label: "権限", cell: (r) => roleLabel[r.user_roles?.role ?? "member"] },
            { label: "口座", mobile: "hidden", cell: (r) => (r.bank_accounts ? "登録済み" : "未登録") },
            { label: "状態", cell: (r) => <StatusBadge status={memberStatus[r.status]} /> },
          ]}
        />
      </Card>
      <Pager page={page} hasNext={hasNext} href={(p) => toQuery({ ...q, page: String(p) })} />
    </Page>
  );
}
