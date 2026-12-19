import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Muted, Page, Row, UserText } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { dateTimeText } from "@/lib/format";
import { isUuid } from "@/lib/paging";
import { maybe } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "お知らせ" };

export default async function NoticePage({ params }: { params: Promise<{ id: string }> }) {
  await requireMember();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const n = maybe(await supabase.from("notices").select("*").eq("id", id).maybeSingle());
  if (!n) notFound();
  const edited = n.updated_at !== n.created_at;
  return (
    <Page title={n.title} back={{ href: "/notices", label: "お知らせ" }} narrow>
      <Card>
        <Row>
          {n.importance === "important" && <Badge tone="danger">重要</Badge>}
          <Muted>{dateTimeText(n.created_at)}・{n.author_name}{edited && `（${dateTimeText(n.updated_at)} 編集）`}</Muted>
        </Row>
        <UserText>{n.body}</UserText>
      </Card>
    </Page>
  );
}
