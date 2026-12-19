import type { Metadata } from "next";
import Link from "next/link";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable, Pager } from "@/components/ui/data";
import { Filter, FilterItem } from "@/components/ui/filter";
import { Input, Select } from "@/components/ui/input";
import { Page, Row } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { addMonths, dateText, isMonth, yenText } from "@/lib/format";
import { expenseStatus } from "@/lib/labels";
import { isUuid, PAGE_SIZE, pageRange, parsePage } from "@/lib/paging";
import { getPaidTotals, must } from "@/lib/queries";
import { readSearch, toQuery, type Search } from "@/lib/search";
import { createClient } from "@/lib/supabase/server";
import type { Enums } from "@/lib/supabase/database.types";

export const metadata: Metadata = { title: "経費申請の管理" };
const likeText = (v: string) => `%${v.replace(/[\\%_]/g, "\\$&")}%`;

export default async function TreasuryExpensesPage({ searchParams }: { searchParams: Search }) {
  await requireTreasurer();
  const q = await readSearch(searchParams);
  const page = parsePage(q.page);
  const supabase = await createClient();
  let query = supabase
    .from("expense_requests")
    .select("id, used_on, requested_amount, approved_amount, project_name, status, is_overdue, is_self_approved, applicant:profiles!expense_requests_applicant_id_fkey!inner(full_name), categories(name)")
    .is("deleted_at", null)
    .neq("status", "draft");
  if (q.status === "open") query = query.in("status", ["submitted", "reviewing"]);
  else if (q.status && q.status in expenseStatus) query = query.eq("status", q.status as Enums<"expense_status">);
  if (q.name) query = query.ilike("applicant.full_name", likeText(q.name));
  if (q.project) query = query.ilike("project_name", likeText(q.project));
  if (q.type && isUuid(q.type)) query = query.eq("expense_type_id", q.type);
  if (isMonth(q.month)) query = query.gte("used_on", `${q.month}-01`).lt("used_on", `${addMonths(q.month, 1)}-01`);
  const [result, types] = await Promise.all([
    // 出し直した申請も上に来るよう最後に提出した日時で並べ、同じ日時でもページをまたいで重複しないよう id でも並べる
    // 一度も提出していない申請（会計担当者が自分の下書きを取り下げたものなど）は詳細を開けないので出さない
    query.not("submitted_at", "is", null).order("last_submitted_at", { ascending: false }).order("id").range(...pageRange(page)),
    supabase.from("categories").select("id, name").eq("kind", "expense_type").order("sort_order"),
  ]);
  const all = must(result);
  const rows = all.slice(0, PAGE_SIZE);
  const paid = await getPaidTotals(rows.map((r) => r.id));
  const active = ["status", "name", "project", "type", "month"].some((k) => q[k]);
  return (
    <Page title="経費申請">
      <Filter active={active} clearHref="/treasury/expenses">
        <FilterItem label="会員名"><Input name="name" defaultValue={q.name} /></FilterItem>
        <FilterItem label="申請状況">
          <Select name="status" defaultValue={q.status ?? ""}>
            <option value="">すべて</option>
            <option value="open">確認待ち・確認中</option>
            {Object.entries(expenseStatus).filter(([k]) => k !== "draft").map(([k, v]) => <option key={k} value={k}>{v.text}</option>)}
          </Select>
        </FilterItem>
        <FilterItem label="プロジェクト名"><Input name="project" defaultValue={q.project} /></FilterItem>
        <FilterItem label="利用年月"><Input name="month" type="month" defaultValue={q.month} /></FilterItem>
        <FilterItem label="申請区分">
          <Select name="type" defaultValue={q.type ?? ""}>
            <option value="">すべて</option>
            {must(types).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </FilterItem>
      </Filter>
      <Card>
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          empty={active ? "条件に合う申請はありません" : "申請はまだありません"}
          columns={[
            { label: "申請者", cell: (r) => <Link href={`/treasury/expenses/${r.id}`}><strong>{r.applicant.full_name}</strong></Link> },
            { label: "区分・プロジェクト", cell: (r) => r.project_name ?? r.categories.name },
            { label: "利用日", cell: (r) => dateText(r.used_on) },
            { label: "申請額", numeric: true, cell: (r) => yenText(r.requested_amount) },
            { label: "承認額", numeric: true, cell: (r) => yenText(r.approved_amount) },
            { label: "振込済み", numeric: true, cell: (r) => yenText(paid.get(r.id) ?? 0) },
            { label: "状況", cell: (r) => <Row><StatusBadge status={expenseStatus[r.status]} />{r.is_overdue && <Badge tone="warning">期限超過</Badge>}{r.is_self_approved && <Badge tone="info">自己承認</Badge>}</Row> },
          ]}
        />
      </Card>
      <Pager page={page} hasNext={all.length > PAGE_SIZE} href={(p) => toQuery({ ...q, page: String(p) })} />
    </Page>
  );
}
