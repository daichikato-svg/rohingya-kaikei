import { FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DataTable, Details, Empty } from "@/components/ui/data";
import { Row } from "@/components/ui/layout";
import { NewTabLink } from "@/components/ui/new-tab-link";
import { dateText, dateTimeText, yenText } from "@/lib/format";
import { expenseStatus, sourceLabel } from "@/lib/labels";
import type { ExpenseDetail } from "@/lib/expenses";
import styles from "./expense-detail.module.css";

/** 会員画面と会計管理画面で共通の、申請の詳細 */
export function ExpenseAmounts({ e }: { e: ExpenseDetail }) {
  const remaining = e.approved_amount === null ? null : e.approved_amount - e.paid;
  return (
    <div className={styles.amounts}>
      <div><span>申請額</span><strong>{yenText(e.requested_amount)}</strong></div>
      <div><span>承認額</span><strong>{yenText(e.approved_amount)}</strong></div>
      <div><span>振込済み</span><strong>{yenText(e.paid)}</strong></div>
      {remaining !== null && remaining > 0 && <div className={styles.remaining}><span>未払い残額</span><strong>{yenText(remaining)}</strong></div>}
    </div>
  );
}

export function ExpenseInfo({ e, applicant }: { e: ExpenseDetail; applicant?: string }) {
  const items: [string, React.ReactNode][] = [];
  if (applicant) items.push(["申請者", applicant]);
  items.push(["申請区分", e.categories.name], ["利用日", <Row key="d">{dateText(e.used_on)}{e.is_overdue && <Badge tone="warning">期限超過</Badge>}</Row>]);
  if (e.project_name) items.push(["プロジェクト名", e.project_name]);
  if (e.content) items.push(["内容", e.content]);
  items.push(["備考", e.note || "—"], ["提出日時", dateTimeText(e.submitted_at)]);
  return <Card title="申請内容"><Details items={items} /></Card>;
}

export function ExpenseReceipts({ e }: { e: ExpenseDetail }) {
  const current = e.receipts.filter((r) => !r.removed_at);
  const old = e.receipts.filter((r) => r.removed_at);
  return (
    <Card title={`領収書・証拠写真（${current.length}枚）`}>
      {current.length ? <div className={styles.receipts}>{current.map((r) => <Receipt key={r.id} r={r} />)}</div> : <Empty>添付はありません</Empty>}
      {old.length > 0 && (
        <details>
          <summary className={styles.summary}>以前の提出で添付されていたもの（{old.length}枚）</summary>
          <div className={styles.receipts}>{old.map((r) => <Receipt key={r.id} r={r} />)}</div>
        </details>
      )}
    </Card>
  );
}
function Receipt({ r }: { r: ExpenseDetail["receipts"][number] }) {
  if (r.purged_at) return <span className={styles.receipt}><FileText aria-hidden /><small>保管期間が過ぎたため削除済み</small></span>;
  // 保存先から外した画像（#100）。開くと案内の画面になるので、リンクにしない
  if (r.archived_at) return <span className={styles.receipt}><FileText aria-hidden /><small>{r.original_name}（控えに保管中）</small></span>;
  const href = `/files/receipt/${r.id}`;
  return (
    <NewTabLink href={href} className={styles.receipt} icon={false}>
      {r.mime_type === "application/pdf" ? <FileText aria-hidden /> : (
        // 署名付きURLへ転送されるため next/image は使わない
        // eslint-disable-next-line @next/next/no-img-element
        <img src={href} alt={r.original_name} loading="lazy" />
      )}
      <small>{r.original_name}</small>
    </NewTabLink>
  );
}

export function ExpensePayments({ e }: { e: ExpenseDetail }) {
  if (!e.payments.length) return null;
  return (
    <Card title="振込の記録">
      <DataTable
        rows={e.payments.map((p, i) => ({ ...p, i }))}
        rowKey={(p) => String(p.i)}
        empty="振込はまだありません"
        columns={[
          { label: "振込日", cell: (p) => dateText(p.paid_on) },
          { label: "種類", cell: (p) => sourceLabel[p.source] },
          { label: "理由", cell: (p) => p.reason ?? "—" },
          { label: "金額", numeric: true, cell: (p) => yenText(p.amount) },
        ]}
      />
    </Card>
  );
}

export function ExpenseHistory({ e, names }: { e: ExpenseDetail; names?: Map<string, string> }) {
  return (
    <Card title="履歴">
      {e.events.length ? (
        <ol className={styles.history}>
          {e.events.map((v) => (
            <li key={v.id}>
              <p className={styles.event}>
                {v.from_status === v.to_status ? "承認額を変更" : `${expenseStatus[v.from_status].text} → ${expenseStatus[v.to_status].text}`}
                {v.amount_before !== null && v.amount_before !== v.amount_after && `（${yenText(v.amount_before)} → ${yenText(v.amount_after)}）`}
              </p>
              {v.reason && <p className={styles.reason}>理由：{v.reason}</p>}
              <p className={styles.when}>{dateTimeText(v.created_at)}{names && `・${names.get(v.actor_id) ?? "不明"}`}</p>
            </li>
          ))}
        </ol>
      ) : <Empty>履歴はまだありません</Empty>}
      {e.revisions.length > 1 && (
        <details>
          <summary className={styles.summary}>過去の申請内容（{e.revisions.length}版）</summary>
          <ol className={styles.history}>
            {e.revisions.map((r) => (
              <li key={r.revision_no}>
                <p className={styles.event}>第{r.revision_no}版・{dateTimeText(r.created_at)}</p>
                <Details
                  items={[
                    ["申請区分", r.snapshot.expense_type], ["利用日", dateText(r.snapshot.used_on)], ["プロジェクト名", r.snapshot.project_name ?? "—"], ["内容", r.snapshot.content ?? "—"],
                    ["申請額", yenText(r.snapshot.requested_amount)], ["備考", r.snapshot.note ?? "—"], ["添付", r.snapshot.receipts.map((x) => x.name).join("、") || "なし"],
                  ]}
                />
              </li>
            ))}
          </ol>
        </details>
      )}
    </Card>
  );
}
