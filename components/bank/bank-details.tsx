import { Details } from "@/components/ui/data";
import type { BankAccount } from "@/lib/crypto/bank";

export function BankDetails({ account: a }: { account: BankAccount }) {
  return <Details items={[["金融機関名", a.bankName], ["支店名", a.branchName], ["預金種別", a.accountType], ["口座番号", a.accountNumber], ["口座名義", a.accountHolder]]} />;
}
