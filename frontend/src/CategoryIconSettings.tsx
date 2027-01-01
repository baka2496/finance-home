import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { api } from "./api";
import { CATEGORY_ICON_GROUPS, CategoryBadge, ON_TILE, categoryColors } from "./categoryIcons";
import { useChartTheme } from "./chartTheme";
import type { Category } from "./types";
import { Card, Dialog, cn } from "./ui";

/** Lets the user pick the icon shown for each category (dashboard tiles, spending highlights). */
export default function CategoryIconSettings({ categories }: { categories: Category[] }) {
  const client = useQueryClient();
  const theme = useChartTheme();
  const [target, setTarget] = useState<Category | null>(null);
  const save = useMutation({
    mutationFn: ({ id, icon }: { id: number; icon: string }) =>
      api<Category>(`/categories/${id}`, { method: "PATCH", body: JSON.stringify({ icon }) }),
    onSuccess: (updated) => {
      client.setQueryData<Category[]>(["categories"], (old) => old?.map((item) => (item.id === updated.id ? updated : item)));
      setTarget(null);
    },
  });
  const colorOf = categoryColors(categories, theme.categoryTiles, theme.income);
  const tintFor = (category: Category) => colorOf(category.name, category.kind === "income");

  return (
    <Card className="settings-detail-card mt-6 overflow-hidden">
      <ul className="grid grid-cols-4 gap-1 p-3 sm:grid-cols-5 lg:grid-cols-8">
        {categories.map((category) => (
          <li key={category.id}>
            <button
              type="button"
              onClick={() => setTarget(category)}
              className="flex w-full flex-col items-center gap-1.5 rounded-xl px-0.5 py-2 text-xs leading-4 font-medium text-slate-700 transition hover:bg-slate-50 active:scale-95"
              aria-label={`更換「${category.name}」的圖示`}
            >
              <CategoryBadge name={category.name} icon={category.icon} tint={tintFor(category)} />
              <span className="w-full text-center">{category.name}</span>
            </button>
          </li>
        ))}
      </ul>

      <Dialog open={Boolean(target)} title={target ? `「${target.name}」的圖示` : ""} onClose={() => setTarget(null)}>
        {target && (
          <div className="space-y-4">
            {CATEGORY_ICON_GROUPS.map((group) => (
              <section key={group.label}>
                <h3 className="mb-2 text-xs font-semibold text-slate-500">{group.label}</h3>
                <div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
                  {group.icons.map(([slug, Icon]) => {
                    const selected = target.icon === slug;
                    const tint = tintFor(target);
                    return (
                      <button
                        key={slug}
                        type="button"
                        disabled={save.isPending}
                        onClick={() => save.mutate({ id: target.id, icon: slug })}
                        aria-label={slug}
                        aria-pressed={selected}
                        className={cn(
                          "relative grid aspect-square place-items-center rounded-xl transition active:scale-95 disabled:opacity-60",
                          selected ? `${ON_TILE} ring-2 ring-offset-2 ring-offset-surface` : "bg-slate-100 text-slate-700 hover:bg-slate-200/70",
                        )}
                        style={selected ? { backgroundColor: tint, ["--tw-ring-color" as string]: tint } : undefined}
                      >
                        <Icon size={20} />
                        {selected && (
                          <span className={cn("absolute -right-1 -top-1 grid size-4 place-items-center rounded-full", ON_TILE)} style={{ background: tint }}>
                            <Check size={11} strokeWidth={3} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
            {save.isError && <p className="text-sm text-rose-600">目前無法儲存圖示，請稍後再試。</p>}
          </div>
        )}
      </Dialog>
    </Card>
  );
}
