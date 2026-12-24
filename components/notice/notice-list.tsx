import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Empty, List, ListLink, Pager } from "@/components/ui/data";
import { dateTimeText } from "@/lib/format";
import { pageRange, pageRows } from "@/lib/paging";
import { must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

/** お知らせの一覧（会員の画面と会計管理の画面で共通）。basePath は詳細とページ送りのリンク先 */
export async function NoticeList({ page, basePath }: { page: number; basePath: "/notices" | "/treasury/notices" }) {
  const supabase = await createClient();
  const { rows, hasNext } = pageRows(must(await supabase.from("notices").select("id, title, importance, author_name, created_at").order("created_at", { ascending: false }).order("id").range(...pageRange(page))));
  return (
    <>
      <Card>
        {rows.length ? (
          <List>
            {rows.map((n) => (
              <ListLink key={n.id} href={`${basePath}/${n.id}`} title={n.title} meta={`${dateTimeText(n.created_at)}・${n.author_name}`} badge={n.importance === "important" && <Badge tone="danger">重要</Badge>} />
            ))}
          </List>
        ) : (
          <Empty>お知らせはまだありません</Empty>
        )}
      </Card>
      <Pager page={page} hasNext={hasNext} href={(p) => `${basePath}?page=${p}`} />
    </>
  );
}
