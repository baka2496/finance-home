import type { NewTransaction } from "./offlineQueue";

/** Turn the record form into the entry to save: spending is negative, income positive. */
export function transactionFromForm(form: FormData): NewTransaction {
  const amount = Math.abs(Number(form.get("amount")));
  const kind = String(form.get("transaction_kind"));
  return {
    account_id: Number(form.get("account_id")),
    transaction_date: String(form.get("transaction_date")),
    description: String(form.get("description") ?? ""),
    amount: kind === "expense" || kind === "interest" ? -amount : amount,
    currency: String(form.get("currency") || "") || null,
    fx_rate: form.get("fx_rate") ? Number(form.get("fx_rate")) : null,
    transaction_kind: kind,
    category_id: form.get("category_id") ? Number(form.get("category_id")) : null,
    note: String(form.get("note") || "") || null,
  };
}
