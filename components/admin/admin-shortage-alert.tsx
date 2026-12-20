import Link from "next/link";
import { Alert } from "@/components/ui/data";
import { isAdminShortage } from "@/lib/admins";

/** 管理者が1人以下のとき、会計管理の画面に常に出す注意 */
export function AdminShortageAlert({ count, viewerIsAdmin }: { count: number | null; viewerIsAdmin: boolean }) {
  if (!isAdminShortage(count)) return null;
  return (
    <Alert tone="warning" title={count === 0 ? "利用中の管理者がいません" : "管理者が1人です"}>
      <p>認証アプリを入れたスマホをなくしたときに、ほかの管理者が登録を解除して復旧できるよう、管理者を2人以上にしてください。</p>
      {viewerIsAdmin ? (
        <p>
          <Link href="/treasury/members">会員の一覧</Link>から会員を開き、「管理者に指定する」を押すと指定できます。
        </p>
      ) : count === 0 ? (
        <p>管理者がいないときは、Supabase のダッシュボードで指定します（手順は docs/setup.md の「最初の管理者」）。システムの担当者に頼んでください。</p>
      ) : (
        <p>管理者を指定できるのは管理者だけです。管理者に、もう1人指定するよう頼んでください。</p>
      )}
    </Alert>
  );
}
