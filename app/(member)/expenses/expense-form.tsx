"use client";

import { FileText, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { FieldErrors, useFocusFirstError } from "@/components/form/field";
import { FilePicker } from "@/components/form/file-picker";
import { DateField, SelectField, TextareaField, TextField, YenField } from "@/components/form/inputs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/data";
import { shownMessage, ShownError } from "@/lib/shown-error";
import { uploadFile } from "@/lib/upload-client";
import { removeReceipt, saveExpense, submitExpense } from "./actions";
import styles from "./expense-form.module.css";

export type ExpenseValues = {
  id: string;
  status: "draft" | "submitted" | "returned";
  typeId: string;
  usedOn: string | null;
  project: string | null;
  content: string | null;
  amount: number | null;
  note: string | null;
  receipts: { id: string; name: string }[];
};
const MAX_FILES = 5;

export function ExpenseForm({ types, initial, today, deadlineMonths, hasBank }: {
  types: { id: string; name: string; requires_project: boolean }[];
  initial?: ExpenseValues;
  today: string;
  deadlineMonths: number;
  hasBank: boolean;
}) {
  const router = useRouter();
  const [typeId, setTypeId] = useState(initial?.typeId ?? types[0]?.id ?? "");
  const [receipts, setReceipts] = useState(initial?.receipts ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [, start] = useTransition();
  const [removing, startRemove] = useTransition();
  const busy = progress !== "" || removing;
  // 途中で失敗してやり直したときに、下書きが2つできないように覚えておく
  const savedId = useRef(initial?.id ?? "");
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstError(form, fields);
  const needsProject = types.find((t) => t.id === typeId)?.requires_project ?? false;
  const isEdit = initial && initial.status !== "draft";

  function save(submit: boolean) {
    if (busy) return;
    const data = new FormData(form.current!);
    const text = (k: string) => String(data.get(k) ?? "").trim();
    const missing: Record<string, string> = {};
    if (submit) {
      if (!text("usedOn")) missing.usedOn = "利用日を入力してください";
      if (!text("amount")) missing.amount = "申請金額を入力してください";
      if (needsProject && !text("project")) missing.project = "プロジェクト名を入力してください";
      if (needsProject && !text("content")) missing.content = "内容を入力してください";
    }
    setFields(missing);
    if (Object.keys(missing).length) return setError("入力内容を確認してください");
    setError("");
    data.set("id", savedId.current);
    setProgress("保存中…");
    start(async () => {
      try {
        const saved = await saveExpense(data);
        if (!saved.ok) {
          setFields(saved.fields ?? {});
          throw new ShownError(saved.error);
        }
        savedId.current = saved.id!;
        const queue = [...files];
        for (let i = 0; i < queue.length; i++) {
          setProgress(`画像を送信中…（${i + 1}/${queue.length}）`);
          const added = await uploadFile("receipt", savedId.current, queue[i]);
          // 途中で失敗しても、送れた分は登録済みの一覧に移す（消えたり、枚数の上限を超えたりしないように）
          setFiles((rest) => rest.filter((f) => f !== queue[i]));
          if (added) setReceipts((r) => [...r, added]);
        }
        if (submit) {
          setProgress("申請中…");
          const body = new FormData();
          body.set("id", savedId.current);
          const done = await submitExpense(body);
          if (!done.ok) throw new ShownError(done.error);
        }
        toast.success(!submit ? "下書きを保存しました" : initial?.status === "submitted" ? "申請内容を修正しました" : "申請しました");
        router.push(`/expenses/${savedId.current}`);
        router.refresh();
      } catch (e) {
        setError(shownMessage(e));
      } finally {
        setProgress("");
      }
    });
  }

  function remove(id: string) {
    if (busy) return;
    startRemove(async () => {
      const body = new FormData();
      body.set("id", id);
      try {
        const result = await removeReceipt(body);
        if (result.ok) setReceipts((r) => r.filter((x) => x.id !== id));
        else toast.error(result.error);
      } catch {
        toast.error("通信に失敗しました。電波の良い場所でもう一度お試しください");
      }
    });
  }

  function addFiles(picked: File[]) {
    const room = MAX_FILES - receipts.length - files.length;
    if (picked.length > room) toast.error(`添付できるのは${MAX_FILES}枚までです`);
    setFiles((f) => [...f, ...picked.slice(0, Math.max(0, room))]);
  }

  return (
    <form
      ref={form}
      noValidate
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        save(true);
      }}
    >
      <FieldErrors value={fields}>
        {!hasBank && <Alert tone="warning">振込先口座が未登録です。申請はできますが、マイページで登録するまで承認されません。</Alert>}
        <Card>
          <SelectField name="typeId" label="申請区分" required value={typeId} onChange={(e) => setTypeId(e.target.value)} options={types.map((t) => ({ value: t.id, label: t.name }))} />
          <DateField name="usedOn" label="利用日" required max={today} defaultValue={initial?.usedOn ?? ""} hint={`利用日から${deadlineMonths}か月以内が目安です。過ぎても申請できます。`} />
          {/* 区分を切り替えて戻っても入力が消えないよう、外さずに隠す（不要な区分ではサーバーが値を使わない） */}
          <div hidden={!needsProject} className={styles.projectFields}>
            <TextField name="project" label="プロジェクト名" required maxLength={100} defaultValue={initial?.project ?? ""} />
            <TextareaField name="content" label="内容" required maxLength={500} defaultValue={initial?.content ?? ""} />
          </div>
          <YenField name="amount" label="申請金額" required defaultValue={initial?.amount ?? ""} />
          <TextareaField name="note" label="備考" maxLength={1000} defaultValue={initial?.note ?? ""} />
        </Card>
        <Card title="領収書・証拠写真（任意・5枚まで）">
          {(receipts.length > 0 || files.length > 0) && (
            <ul className={styles.files}>
              {receipts.map((r) => <FileRow key={r.id} name={r.name} note="添付済み" disabled={busy} onRemove={() => remove(r.id)} />)}
              {files.map((f, i) => <FileRow key={`${f.name}-${i}`} name={f.name} note="保存時に送信" disabled={busy} onRemove={() => setFiles((rest) => rest.filter((x) => x !== f))} />)}
            </ul>
          )}
          <FilePicker multiple disabled={busy || receipts.length + files.length >= MAX_FILES} onPick={addFiles} />
        </Card>
      </FieldErrors>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className={styles.actions}>
        {!isEdit && <Button type="button" variant="outline" disabled={busy} onClick={() => save(false)}>下書き保存</Button>}
        <Button type="submit" disabled={busy}>{progress || (initial?.status === "returned" ? "再提出する" : initial?.status === "submitted" ? "修正を保存する" : "申請する")}</Button>
      </div>
    </form>
  );
}

function FileRow({ name, note, disabled, onRemove }: { name: string; note: string; disabled: boolean; onRemove: () => void }) {
  return (
    <li className={styles.file}>
      <FileText aria-hidden />
      <span className={styles.fileName}>{name}<small>{note}</small></span>
      <Button type="button" variant="ghost" size="icon" disabled={disabled} onClick={onRemove} aria-label={`${name}を外す`}><X aria-hidden /></Button>
    </li>
  );
}
