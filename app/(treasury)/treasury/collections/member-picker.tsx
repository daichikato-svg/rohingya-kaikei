"use client";

import { useContext, useId, useState } from "react";
import { FieldError, FieldErrors } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/input";
import styles from "./member-picker.module.css";

type Member = { id: string; name: string; note: string };

export function MemberPicker({ members, initial }: { members: Member[]; initial: string[] }) {
  const [selected, setSelected] = useState(() => new Set(initial));
  const errorId = useId();
  // エラーがあるときだけ、まとまり全体からエラーの文を指す
  const pickerErrorId = useContext(FieldErrors).users ? errorId : undefined;
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <fieldset className={styles.picker} aria-describedby={pickerErrorId}>
      <legend className={styles.legend}>徴収対象者（{selected.size}人を選択中）</legend>
      <div className={styles.actions}>
        <Button type="button" size="sm" variant="secondary" onClick={() => setSelected(new Set(members.map((m) => m.id)))}>全員選択</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setSelected(new Set())}>全員解除</Button>
      </div>
      <div className={styles.list}>
        {members.map((m) => (
          <Checkbox key={m.id} name="users[]" value={m.id} checked={selected.has(m.id)} onChange={() => toggle(m.id)} label={<>{m.name}{m.note && <small className={styles.note}>{m.note}</small>}</>} />
        ))}
      </div>
      <FieldError name="users" id={errorId} />
    </fieldset>
  );
}
