// What the record form needs when the server cannot be reached: account names and categories.
// Balances are deliberately not kept on the phone.
import type { Account, Category } from "./types";

export type AccountChoice = Pick<Account, "id" | "name" | "currency" | "owner" | "owner_label">;
type Reference = { accounts: AccountChoice[]; categories: Category[] };

const KEY = "finance:offline-reference.v1";

export function saveOfflineReference(accounts: Account[], categories: Category[]) {
  const reference: Reference = {
    accounts: accounts.map(({ id, name, currency, owner, owner_label }) => ({ id, name, currency, owner, owner_label })),
    categories: categories.map(({ id, name, kind, essential, color, icon }) => ({ id, name, kind, essential, color, icon })),
  };
  try { localStorage.setItem(KEY, JSON.stringify(reference)); } catch { /* unavailable storage */ }
}

export function readOfflineReference(): Reference | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || "null");
    return Array.isArray(value?.accounts) && value.accounts.length && Array.isArray(value.categories) ? value : null;
  } catch {
    return null;
  }
}

export function clearOfflineReference() {
  try { localStorage.removeItem(KEY); } catch { /* unavailable storage */ }
}

/** The accounts the owner switch shows; everything when that person has none. */
export function accountsFor(owner: string, accounts: AccountChoice[]) {
  const own = accounts.filter((account) => owner === "all" || account.owner === owner);
  return own.length ? own : accounts;
}
