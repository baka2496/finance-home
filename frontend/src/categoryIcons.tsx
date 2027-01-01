import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useChartTheme } from "./chartTheme";
import { palette } from "./palette";
import {
  Baby, Banknote, Beer, Bike, BookOpen, Briefcase, Bus, Car, Cat, Circle, Coffee, Coins, CreditCard, CupSoda,
  Dumbbell, Droplet, Film, Flame, Fuel, Gamepad2, Gift, GraduationCap, HandCoins, Hammer, Heart, HeartPulse,
  House, IceCreamCone, Landmark, Laptop, Music, Package, Palmtree, PawPrint, PiggyBank, Pill, Pizza, Plane,
  Receipt, Repeat, Scissors, Shield, Shirt, ShoppingBag, ShoppingCart, Smartphone, Sofa, Sparkles, Sprout,
  Stethoscope, Tag, Ticket, Train, TramFront, TrendingUp, Tv, Users, Utensils, Wallet, Wifi, Wrench, Zap,
  type LucideIcon,
} from "lucide-react";
import { api } from "./api";
import type { Category } from "./types";

/** Icons a user can pick for a category. Keys are the slugs stored in the backend `categories.icon` column. */
export const CATEGORY_ICON_GROUPS: { label: string; icons: [string, LucideIcon][] }[] = [
  { label: "吃喝", icons: [["utensils", Utensils], ["coffee", Coffee], ["pizza", Pizza], ["beer", Beer], ["cup-soda", CupSoda], ["ice-cream", IceCreamCone]] },
  { label: "交通", icons: [["bus", Bus], ["train", Train], ["tram", TramFront], ["car", Car], ["fuel", Fuel], ["bike", Bike], ["plane", Plane]] },
  { label: "生活", icons: [["house", House], ["sofa", Sofa], ["wifi", Wifi], ["zap", Zap], ["droplet", Droplet], ["flame", Flame], ["smartphone", Smartphone], ["wrench", Wrench], ["hammer", Hammer], ["scissors", Scissors]] },
  { label: "購物", icons: [["shopping-bag", ShoppingBag], ["shopping-cart", ShoppingCart], ["shirt", Shirt], ["gift", Gift], ["package", Package], ["laptop", Laptop], ["tag", Tag]] },
  { label: "娛樂", icons: [["gamepad", Gamepad2], ["film", Film], ["tv", Tv], ["music", Music], ["ticket", Ticket], ["palmtree", Palmtree], ["dumbbell", Dumbbell], ["repeat", Repeat]] },
  { label: "健康與家人", icons: [["heart-pulse", HeartPulse], ["stethoscope", Stethoscope], ["pill", Pill], ["baby", Baby], ["paw-print", PawPrint], ["cat", Cat], ["heart", Heart], ["users", Users], ["sprout", Sprout]] },
  { label: "學習與工作", icons: [["book-open", BookOpen], ["graduation-cap", GraduationCap], ["briefcase", Briefcase]] },
  { label: "金錢", icons: [["wallet", Wallet], ["banknote", Banknote], ["coins", Coins], ["hand-coins", HandCoins], ["piggy-bank", PiggyBank], ["trending-up", TrendingUp], ["credit-card", CreditCard], ["receipt", Receipt], ["landmark", Landmark], ["shield", Shield], ["sparkles", Sparkles], ["circle", Circle]] },
];

const ICONS: Record<string, LucideIcon> = Object.fromEntries(CATEGORY_ICON_GROUPS.flatMap((group) => group.icons));

export function categoryIconComponent(slug: string | undefined): LucideIcon | undefined {
  return slug ? ICONS[slug] : undefined;
}

/** Same category name always gets the same tint, so 餐飲 looks the same everywhere. */
export function categoryTint(name: string, palette: string[]) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}

export const INCOME_TINT = palette.light.pos; // the colour of income amounts
/** The icon on a category's colour: white, or near-black on the paler colours of dark mode. */
export const ON_TILE = "text-white dark:text-card";

/**
 * The one colour rule for a category, used by the record form, the transaction list, the overview,
 * the analysis donut and Settings alike (2026-12-19: 餐飲 was orange in one place and green in
 * another, and 交通 and 居住 shared a colour). Income is green; spending categories take the
 * theme's twelve tile colours in category order, so the first twelve never repeat.
 */
export function categoryColors(categories: Pick<Category, "id" | "name" | "kind">[], palette: string[], incomeTint = INCOME_TINT) {
  const byName = new Map<string, string>();
  [...categories]
    .filter((category) => category.kind !== "income")
    .sort((a, b) => a.id - b.id)
    .forEach((category, index) => byName.set(category.name, palette[index % palette.length]));
  return (name: string, income = false) => (income ? incomeTint : byName.get(name) ?? categoryTint(name, palette));
}

/** categoryColors for pages: reads the shared categories query and the light/dark palette. */
export function useCategoryColors() {
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories") });
  const theme = useChartTheme();
  return useMemo(() => categoryColors(categories.data || [], theme.categoryTiles, theme.income), [categories.data, theme]);
}

/** Category name → icon slug, from the shared categories query. */
export function useCategoryIcons() {
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories") });
  const map = new Map<string, string>();
  for (const category of categories.data || []) map.set(category.name, category.icon);
  return map;
}

/** Rounded tile showing a category's icon; falls back to the first character when the icon is unknown. */
export function CategoryBadge({
  name,
  icon,
  tint,
  size = "md",
  className = "",
}: {
  name: string;
  icon?: string;
  tint: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const Icon = categoryIconComponent(icon);
  const box = size === "sm" ? "size-9" : "size-10";
  return (
    <span
      className={`grid ${box} shrink-0 place-items-center rounded-xl text-sm font-semibold ${ON_TILE} ${className}`}
      style={{ backgroundColor: tint }}
      data-category-icon={Icon ? icon : "letter"}
      aria-hidden="true"
    >
      {Icon ? <Icon size={size === "sm" ? 17 : 19} strokeWidth={2} /> : name.slice(0, 1)}
    </span>
  );
}
