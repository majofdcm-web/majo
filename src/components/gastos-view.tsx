"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { money, money2, fmtDateTime, round2 } from "@/lib/format";
import { registerExpenseAction } from "@/lib/actions/expenses";
import { EXPENSE_CATEGORIES, EXPENSE_ORIGINS } from "@/lib/types";
import type { Expense, ExpenseCategory, ExpenseOrigin } from "@/lib/types";
import { SUPPLIERS } from "@/lib/seed";

interface IngredientOption {
  id: string;
  name: string;
  unit: string;
}

interface DraftLine {
  key: number;
  ingredientId: string;
  quantity: string;
  cost: string;
}

let lineKeySeq = 0;
function emptyLine(): DraftLine {
  return { key: ++lineKeySeq, ingredientId: "", quantity: "", cost: "" };
}

export default function GastosView({
  expenses,
  ingredients,
}: {
  expenses: Expense[];
  ingredients: IngredientOption[];
}) {
  const router = useRouter();
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [supplier, setSupplier] = useState<string>(SUPPLIERS[0]);
  const [origin, setOrigin] = useState<ExpenseOrigin>(EXPENSE_ORIGINS[0]);
  const [category, setCategory] = useState<ExpenseCategory>(EXPENSE_CATEGORIES[0]);
  const [hasInvoice, setHasInvoice] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  const isInsumos = category === "Insumos";
  const linesTotal = useMemo(
    () => round2(lines.reduce((sum, l) => sum + (Number(l.cost) || 0), 0)),
    [lines],
  );

  function updateLine(key: number, patch: Partial<DraftLine>) {
    setLines((list) => list.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function addLine() {
    setLines((list) => [...list, emptyLine()]);
  }

  function removeLine(key: number) {
    setLines((list) => (list.length > 1 ? list.filter((l) => l.key !== key) : list));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSavedMsg("");

    let payloadLines: { ingredientId: string; quantity: number; cost: number }[] | undefined;
    if (isInsumos) {
      const usable = lines.filter((l) => l.ingredientId || l.quantity || l.cost);
      if (usable.length === 0) {
        setError("Agrega al menos un producto comprado: todo gasto de Insumos entra directo al inventario.");
        return;
      }
      for (const l of usable) {
        if (!l.ingredientId || !(Number(l.quantity) > 0) || !(Number(l.cost) >= 0)) {
          setError("Revisa cada producto: necesita insumo, cantidad y costo.");
          return;
        }
      }
      payloadLines = usable.map((l) => ({ ingredientId: l.ingredientId, quantity: Number(l.quantity), cost: Number(l.cost) }));
    }

    setBusy(true);
    const res = await registerExpenseAction({
      description,
      amount: isInsumos ? linesTotal : Number(amount) || 0,
      supplier,
      origin,
      category,
      hasInvoice,
      lines: payloadLines,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    if (isInsumos) {
      setSavedMsg(`Se sumaron ${payloadLines!.length} producto(s) al inventario por un total de ${money(linesTotal)}.`);
    }
    setDescription("");
    setAmount("");
    setHasInvoice(false);
    setLines([emptyLine()]);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">Gastos</h1>

      <form onSubmit={submit} className="card flex flex-col gap-4 max-w-xl">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="desc" className="text-sm font-semibold text-(--muted)">
            Descripción
          </label>
          <input id="desc" className="input" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </div>
        <div className="flex gap-4 flex-wrap">
          <div className="flex flex-col gap-1.5 flex-1 min-w-[140px]">
            <label htmlFor="amount" className="text-sm font-semibold text-(--muted)">
              Monto
            </label>
            {isInsumos ? (
              <div className="input flex items-center font-semibold">{money(linesTotal)}</div>
            ) : (
              <input
                id="amount"
                className="input"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
                required
              />
            )}
          </div>
          <div className="flex flex-col gap-1.5 flex-1 min-w-[180px]">
            <label htmlFor="supplier" className="text-sm font-semibold text-(--muted)">
              Proveedor
            </label>
            <select id="supplier" className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              {SUPPLIERS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex gap-4 flex-wrap">
          <div className="flex flex-col gap-1.5 flex-1 min-w-[200px]">
            <label htmlFor="origin" className="text-sm font-semibold text-(--muted)">
              ¿De dónde salió el dinero?
            </label>
            <select id="origin" className="input" value={origin} onChange={(e) => setOrigin(e.target.value as ExpenseOrigin)}>
              {EXPENSE_ORIGINS.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5 flex-1 min-w-[160px]">
            <label htmlFor="category" className="text-sm font-semibold text-(--muted)">
              Categoría
            </label>
            <select id="category" className="input" value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-xs text-(--muted)">
          Usa <b>Insumos</b> solo para compras de producto (va directo al inventario). Para pagos de servicio —como
          policía, música, mantenimiento— usa la categoría que corresponda; no se liga a inventario.
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="w-5 h-5" checked={hasInvoice} onChange={(e) => setHasInvoice(e.target.checked)} />
          <span>Tiene factura</span>
        </label>

        {isInsumos && (
          <div className="flex flex-col gap-3 p-3 rounded-xl bg-(--teal-t)">
            <p className="text-sm font-semibold text-(--teal)">
              Este gasto entra directo al inventario. Agrega un renglón por cada producto del ticket (como cuando llegas de Sam&apos;s con varios productos).
            </p>
            <div className="flex flex-col gap-2">
              {lines.map((l, idx) => {
                const ing = ingredients.find((i) => i.id === l.ingredientId);
                return (
                  <div key={l.key} className="flex gap-2 flex-wrap items-end">
                    <div className="flex flex-col gap-1.5 flex-[2] min-w-[200px]">
                      {idx === 0 && <label className="text-xs font-semibold text-(--muted)">Producto</label>}
                      <select
                        className="input"
                        value={l.ingredientId}
                        onChange={(e) => updateLine(l.key, { ingredientId: e.target.value })}
                      >
                        <option value="">Elige un insumo…</option>
                        {ingredients.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name} ({i.unit})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col gap-1.5 flex-1 min-w-[110px]">
                      {idx === 0 && (
                        <label className="text-xs font-semibold text-(--muted)">Cantidad{ing ? ` (${ing.unit})` : ""}</label>
                      )}
                      <input
                        className="input"
                        inputMode="decimal"
                        placeholder="Cantidad"
                        value={l.quantity}
                        onChange={(e) => updateLine(l.key, { quantity: e.target.value.replace(/[^0-9.]/g, "") })}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5 flex-1 min-w-[110px]">
                      {idx === 0 && <label className="text-xs font-semibold text-(--muted)">Costo</label>}
                      <input
                        className="input"
                        inputMode="decimal"
                        placeholder="Costo"
                        value={l.cost}
                        onChange={(e) => updateLine(l.key, { cost: e.target.value.replace(/[^0-9.]/g, "") })}
                      />
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => removeLine(l.key)}
                      disabled={lines.length === 1}
                      aria-label="Quitar producto"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2">
              <button type="button" className="btn btn-sm" onClick={addLine}>
                + Agregar producto
              </button>
              <p className="text-sm font-semibold">Total del pedido: {money2(linesTotal)}</p>
            </div>
            <p className="text-xs text-(--muted)">
              Cada renglón suma esa cantidad al inventario y recalcula el costo del insumo con lo pagado.
            </p>
          </div>
        )}

        {savedMsg && <p className="chip chip-ok w-fit">{savedMsg}</p>}
        {error && <p className="text-(--red) text-sm">{error}</p>}
        <button type="submit" className="btn btn-pri" disabled={busy}>
          {busy ? "Guardando…" : "Registrar gasto"}
        </button>
      </form>

      <div className="card flex flex-col gap-2 max-w-2xl">
        <p className="label">Gastos recientes</p>
        {expenses.length === 0 && <p className="text-(--muted)">Todavía no hay gastos registrados.</p>}
        {expenses.map((e) => (
          <div key={e.id} className="flex flex-col gap-1 py-2 border-b border-(--line) text-sm">
            <div className="flex justify-between gap-2">
              <div>
                <div className="font-medium">{e.description}</div>
                <div className="text-(--muted) text-xs">
                  {fmtDateTime(e.ts)} · {e.supplier} · {e.origin} · {e.category}
                  {e.hasInvoice ? " · con factura" : " · sin factura"} · {e.registeredBy}
                </div>
              </div>
              <div className="font-semibold whitespace-nowrap">{money(e.amount)}</div>
            </div>
            {e.lines && e.lines.length > 0 && (
              <ul className="text-xs text-(--muted) pl-3 list-disc">
                {e.lines.map((l, i) => (
                  <li key={i}>
                    {l.ingredientName}: {l.quantity} {l.unit} · {money2(l.cost)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
