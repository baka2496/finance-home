import { HandCoins, Minus, Plus } from "lucide-react";

// One meaning everywhere, the same signs the amounts use: money in is +, money out is −.
// (2026-12-19: the old ↗/↘ arrows were not obvious without words.)
// Pages must use these instead of importing the icons directly, so the overview cards,
// the transaction types and the record form can never disagree.
export const IncomeIcon = Plus;
export const ExpenseIcon = Minus;
/** Paying back a loan or a card bill: a hand handing over coins. */
export const RepayIcon = HandCoins;
