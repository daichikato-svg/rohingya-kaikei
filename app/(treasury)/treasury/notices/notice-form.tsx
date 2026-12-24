import { ActionForm } from "@/components/form/action-form";
import { TextareaField, TextField } from "@/components/form/inputs";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/input";
import { saveNotice } from "./actions";

export function NoticeForm({ notice }: { notice?: { id: string; title: string; body: string; importance: string } }) {
  return (
    <Card>
      <ActionForm action={saveNotice} hidden={{ id: notice?.id ?? "" }} submitLabel={notice ? "更新する" : "投稿する"} confirm={{ title: notice ? "お知らせを更新しますか？" : "お知らせを投稿しますか？", description: "新しく「重要」にすると、全会員にメールとサイト内通知が届きます。" }}>
        <TextField name="title" label="タイトル" required maxLength={100} defaultValue={notice?.title} />
        <TextareaField name="body" label="本文" required maxLength={5000} rows={10} defaultValue={notice?.body} />
        <Checkbox name="important" label="重要なお知らせにする（ホームに表示し、全会員にメールを送る）" defaultChecked={notice?.importance === "important"} />
      </ActionForm>
    </Card>
  );
}
