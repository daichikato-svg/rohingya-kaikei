import type { Metadata } from "next";
import { Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { todayJst } from "@/lib/format";
import { getCategories, getSettings, maybe } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { ExpenseForm } from "../expense-form";

export const metadata: Metadata = { title: "経費を申請する" };

export default async function NewExpensePage() {
  const viewer = await requireMember();
  const supabase = await createClient();
  const [types, settings, bank] = await Promise.all([
    getCategories("expense_type"),
    getSettings(),
    supabase.from("bank_accounts").select("user_id").eq("user_id", viewer.id).maybeSingle(),
  ]);
  return (
    <Page title="経費を申請する" back={{ href: "/expenses", label: "経費申請" }} narrow>
      <ExpenseForm types={types} today={todayJst()} deadlineMonths={settings.expense_deadline_months} hasBank={!!maybe(bank)} />
    </Page>
  );
}
