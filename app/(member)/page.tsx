import Link from "next/link";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, List, ListLink } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { dateText, dateTimeText, yenText } from "@/lib/format";
import { memberListAmount, needsPaidTotal } from "@/lib/expense-amount";
import { expenseStatus } from "@/lib/labels";
import { getPaidTotals, must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import styles from "./page.module.css";

export default async function HomePage() {
  const viewer = await requireMember();
  const supabase = await createClient();
  const noticeCols = "id, title, importance, created_at";
  const [unpaid, important, latest, expenses, returned] = await Promise.all([
    supabase.from("collection_members").select("id, collection_requests!inner(amount_per_person)").eq("user_id", viewer.id).eq("status", "unpaid").is("collection_requests.deleted_at", null),
    supabase.from("notices").select(noticeCols).eq("importance", "important").order("created_at", { ascending: false }).limit(3),
    supabase.from("notices").select(noticeCols).eq("importance", "normal").order("created_at", { ascending: false }).limit(3),
    supabase.from("expense_requests").select("id, used_on, requested_amount, approved_amount, project_name, status, categories(name)").eq("applicant_id", viewer.id).neq("status", "withdrawn").is("deleted_at", null).order("updated_at", { ascending: false }).limit(3),
    supabase.from("expense_requests").select("id").eq("applicant_id", viewer.id).eq("status", "returned").is("deleted_at", null),
  ]);
  const dues = must(unpaid);
  const total = dues.reduce((sum, d) => sum + d.collection_requests.amount_per_person, 0);
  const importantRows = must(important);
  const latestRows = must(latest);
  const expenseRows = must(expenses);
  const returnedRows = must(returned);
  // 承認後・振込後は承認額・振込額を出すため、振込済みの額を読む（台帳は本人に見えないので DB 関数で）
  const paid = await getPaidTotals(needsPaidTotal(expenseRows));

  return (
    <Page title={`${viewer.name} さん`}>
      {dues.length > 0 ? (
        <Link href="/collections" className={styles.due}>
          <span className={styles.dueLabel}>未払いの徴収が{dues.length}件あります</span>
          <span className={styles.dueAmount}>{yenText(total)}</span>
          <span className={styles.dueAction}>送金先を確認して報告する →</span>
        </Link>
      ) : (
        <p className={styles.clear}>未払いの徴収はありません</p>
      )}
      {importantRows.length > 0 && (
        <Card title="会計局からの案内">
          <List>
            {importantRows.map((n) => (
              <ListLink key={n.id} href={`/notices/${n.id}`} title={n.title} meta={dateTimeText(n.created_at)} badge={<Badge tone="danger">重要</Badge>} />
            ))}
          </List>
        </Card>
      )}
      <Card title="経費申請の状況" action={<Button asChild size="sm"><Link href="/expenses/new">申請する</Link></Button>}>
        {returnedRows.length > 0 && (
          <Link href={returnedRows.length === 1 ? `/expenses/${returnedRows[0].id}` : "/expenses"} className={styles.attention}>
            差し戻された申請が{returnedRows.length}件あります。理由を確認して修正してください →
          </Link>
        )}
        {expenseRows.length ? (
          <List>
            {expenseRows.map((e) => {
              const { amount, note } = memberListAmount(e, paid.get(e.id));
              return <ListLink key={e.id} href={`/expenses/${e.id}`} title={e.project_name ?? e.categories.name} meta={`利用日 ${dateText(e.used_on)}`} aside={yenText(amount)} asideNote={note} badge={<StatusBadge status={expenseStatus[e.status]} />} />;
            })}
          </List>
        ) : (
          <Empty>申請はまだありません</Empty>
        )}
      </Card>
      <Card title="最新のお知らせ" action={<Button asChild size="sm" variant="ghost"><Link href="/notices">すべて見る</Link></Button>}>
        {latestRows.length ? (
          <List>{latestRows.map((n) => <ListLink key={n.id} href={`/notices/${n.id}`} title={n.title} meta={dateTimeText(n.created_at)} />)}</List>
        ) : (
          <Empty>お知らせはまだありません</Empty>
        )}
      </Card>
    </Page>
  );
}
