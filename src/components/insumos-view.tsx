"use client";

import { useMemo, useState } from "react";
import { money, money2, round2 } from "@/lib/format";
import { updateIngredientAction } from "@/lib/actions/ingredients";
import { INGREDIENT_CATEGORIES } from "@/lib/types";
import type { Ingredient, IngredientCategory } from "@/lib/types";
import type { CosteoDashboard, ProductMargin } from "@/lib/store";

const AREAS: Ingredient["area"][] = ["Barra", "Cocina", "Almacén"];

export default function InsumosView({
  ingredients,
  suppliers,
  margins,
  costeo,
}: {
  ingredients: Ingredient[];
  suppliers: readonly string[];
  margins: ProductMargin[];
  costeo: CosteoDashboard;
}) {
  const [tab, setTab] = useState<"insumos" | "rentabilidad" | "costeo">("insumos");
  const [items, setItems] = useState(ingredients);
  const [areaFilter, setAreaFilter] = useState<"Todas" | Ingredient["area"]>("Todas");
  const [categoryFilter, setCategoryFilter] = useState<"Todas" | IngredientCategory>("Todas");
  const [search, setSearch] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const filtered = useMemo(() => {
    return items.filter((i) => {
      if (areaFilter !== "Todas" && i.area !== areaFilter) return false;
      if (categoryFilter !== "Todas" && i.category !== categoryFilter) return false;
      if (search && !i.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [items, areaFilter, categoryFilter, search]);

  function patchLocal(id: string, patch: Partial<Ingredient>) {
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  }

  async function save(id: string, patch: Partial<Ingredient>) {
    setSavingId(id);
    setError("");
    const res = await updateIngredientAction(id, patch);
    setSavingId(null);
    if (!res.ok) setError(res.error);
  }

  const sinCosto = items.filter((i) => i.cost === 0).length;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">Insumos</h1>

      <div className="flex gap-2">
        <button
          onClick={() => setTab("insumos")}
          className={`btn btn-sm ${tab === "insumos" ? "bg-(--teal-t) border-(--teal) text-(--teal) font-semibold" : ""}`}
        >
          Insumos
        </button>
        <button
          onClick={() => setTab("rentabilidad")}
          className={`btn btn-sm ${tab === "rentabilidad" ? "bg-(--teal-t) border-(--teal) text-(--teal) font-semibold" : ""}`}
        >
          Rentabilidad
        </button>
        <button
          onClick={() => setTab("costeo")}
          className={`btn btn-sm ${tab === "costeo" ? "bg-(--teal-t) border-(--teal) text-(--teal) font-semibold" : ""}`}
        >
          Tabulador de costeo
        </button>
      </div>

      {tab === "insumos" && (
        <>
          <p className="text-(--muted) -mt-2">
            Captura aquí el costo, categoría, proveedor y área de cada insumo. Se usa para calcular el costo de
            cada platillo y el valor del inventario. {sinCosto > 0 && `Faltan ${sinCosto} por costear.`}
          </p>

          <div className="flex flex-wrap gap-2 items-center">
            <input
              className="input max-w-xs"
              placeholder="Buscar insumo…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="input !h-9 !min-h-0 max-w-[220px]"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as "Todas" | IngredientCategory)}
            >
              <option value="Todas">Todas las categorías</option>
              {INGREDIENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              {(["Todas", ...AREAS] as const).map((a) => (
                <button
                  key={a}
                  onClick={() => setAreaFilter(a)}
                  className={`btn btn-sm ${areaFilter === a ? "bg-(--teal-t) border-(--teal) text-(--teal) font-semibold" : ""}`}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>

          {error && <p className="text-(--red) text-sm">{error}</p>}

          <div className="card overflow-x-auto p-0">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  {["Insumo", "Categoría", "Área", "Unidad", "Costo unitario", "Proveedor", "Existencia", "Mínimo"].map((h) => (
                    <th key={h} className="text-left p-2.5 text-xs font-semibold uppercase text-(--muted) border-b border-(--line) whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((ing) => (
                  <tr key={ing.id} className={savingId === ing.id ? "opacity-60" : ""}>
                    <td className="p-2.5 border-b border-(--line) font-medium whitespace-nowrap">{ing.name}</td>
                    <td className="p-2.5 border-b border-(--line)">
                      <select
                        className="input !h-9 !min-h-0"
                        value={ing.category}
                        onChange={(e) => {
                          const category = e.target.value as IngredientCategory;
                          patchLocal(ing.id, { category });
                          save(ing.id, { category });
                        }}
                      >
                        {INGREDIENT_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2.5 border-b border-(--line)">
                      <select
                        className="input !h-9 !min-h-0"
                        value={ing.area}
                        onChange={(e) => {
                          const area = e.target.value as Ingredient["area"];
                          patchLocal(ing.id, { area });
                          save(ing.id, { area });
                        }}
                      >
                        {AREAS.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2.5 border-b border-(--line) text-(--muted) whitespace-nowrap">{ing.unit}</td>
                    <td className="p-2.5 border-b border-(--line)">
                      <input
                        className="input !h-9 !min-h-0 w-24"
                        inputMode="decimal"
                        value={ing.cost}
                        onChange={(e) => patchLocal(ing.id, { cost: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 })}
                        onBlur={(e) => save(ing.id, { cost: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 })}
                      />
                      {ing.cost === 0 && <span className="chip chip-w ml-1.5 align-middle">$0</span>}
                    </td>
                    <td className="p-2.5 border-b border-(--line)">
                      <select
                        className="input !h-9 !min-h-0"
                        value={ing.supplier}
                        onChange={(e) => {
                          patchLocal(ing.id, { supplier: e.target.value });
                          save(ing.id, { supplier: e.target.value });
                        }}
                      >
                        {suppliers.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2.5 border-b border-(--line)">
                      <input
                        className="input !h-9 !min-h-0 w-24"
                        inputMode="decimal"
                        value={ing.stock}
                        onChange={(e) => patchLocal(ing.id, { stock: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 })}
                        onBlur={(e) => save(ing.id, { stock: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 })}
                      />
                    </td>
                    <td className="p-2.5 border-b border-(--line)">
                      <input
                        className="input !h-9 !min-h-0 w-24"
                        inputMode="decimal"
                        value={ing.min}
                        onChange={(e) => patchLocal(ing.id, { min: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 })}
                        onBlur={(e) => save(ing.id, { min: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && <p className="p-4 text-(--muted)">No hay insumos que coincidan.</p>}
          </div>
          <p className="text-xs text-(--muted)">
            Costo de referencia: {money2(0)} es insumo sin costear todavía. Los cambios se guardan solos al salir del campo.
          </p>
        </>
      )}

      {tab === "rentabilidad" && <RentabilidadTab margins={margins} />}

      {tab === "costeo" && <CosteoTab margins={margins} ingredients={items} costeo={costeo} />}
    </div>
  );
}

function marginClass(pct: number) {
  if (pct < 50) return "text-(--red) font-semibold";
  if (pct < 65) return "text-(--orange) font-semibold";
  return "text-(--teal) font-semibold";
}

function RentabilidadTab({ margins }: { margins: ProductMargin[] }) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    return margins
      .filter((m) => !search || m.productName.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => a.marginPct - b.marginPct);
  }, [margins, search]);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-(--muted) -mt-2">
        Costo de receta (con la selección más común, ej. tamaño mediano) contra el precio de venta de cada
        producto. La columna &ldquo;Diferencia&rdquo; es cuánto ganas en pesos por cada venta — útil para ver productos
        de reventa (refrescos, agua embotellada) además del margen en porcentaje.
      </p>
      <input
        className="input max-w-xs"
        placeholder="Buscar producto…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="card overflow-x-auto p-0">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              {["Producto", "Categoría", "Precio (venta)", "Costo (compra)", "Diferencia", "Margen"].map((h) => (
                <th key={h} className="text-left p-2.5 text-xs font-semibold uppercase text-(--muted) border-b border-(--line) whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((m) => (
              <tr key={m.productId}>
                <td className="p-2.5 border-b border-(--line) font-medium whitespace-nowrap">{m.productName}</td>
                <td className="p-2.5 border-b border-(--line) text-(--muted) whitespace-nowrap">{m.category}</td>
                <td className="p-2.5 border-b border-(--line) whitespace-nowrap">{money(m.price)}</td>
                <td className="p-2.5 border-b border-(--line) whitespace-nowrap">{money2(m.cost)}</td>
                <td className="p-2.5 border-b border-(--line) whitespace-nowrap font-medium">{money2(m.price - m.cost)}</td>
                <td className={`p-2.5 border-b border-(--line) whitespace-nowrap ${marginClass(m.marginPct)}`}>
                  {m.marginPct}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && <p className="p-4 text-(--muted)">No hay productos que coincidan.</p>}
      </div>
    </div>
  );
}

const RANGE_LABEL: Record<keyof CosteoDashboard, string> = {
  hoy: "Hoy (últimas 24 h)",
  semana: "Últimos 7 días",
  mes: "Últimos 30 días",
  todo: "Todo el historial",
};

function CosteoTab({
  margins,
  ingredients,
  costeo,
}: {
  margins: ProductMargin[];
  ingredients: Ingredient[];
  costeo: CosteoDashboard;
}) {
  const [range, setRange] = useState<keyof CosteoDashboard>("mes");
  const [target, setTarget] = useState(65);
  const [search, setSearch] = useState("");
  const [costSim, setCostSim] = useState<Record<string, number>>({});

  const summary = costeo[range];
  const sinCostoIngs = useMemo(() => ingredients.filter((i) => i.cost === 0), [ingredients]);
  const stockBajoIngs = useMemo(() => ingredients.filter((i) => i.stock < i.min), [ingredients]);
  const bajosMargen = useMemo(
    () => margins.filter((m) => m.price > 0 && m.marginPct < target).sort((a, b) => a.marginPct - b.marginPct),
    [margins, target],
  );

  const filteredMargins = useMemo(() => {
    return margins
      .filter((m) => !search || m.productName.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => a.marginPct - b.marginPct);
  }, [margins, search]);

  function suggestedPrice(cost: number) {
    if (target >= 100) return cost;
    return round2(cost / (1 - target / 100));
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-(--muted) -mt-2">
        Resumen real de lo vendido y comprado, recomendaciones automáticas, y una calculadora para saber a qué
        precio hay que vender cada producto para lograr el margen que quieras.
      </p>

      <div className="flex flex-wrap gap-2">
        {(Object.keys(RANGE_LABEL) as (keyof CosteoDashboard)[]).map((r) => (
          <button
            key={r}
            onClick={() => setRange(r)}
            className={`btn btn-sm ${range === r ? "bg-(--teal-t) border-(--teal) text-(--teal) font-semibold" : ""}`}
          >
            {RANGE_LABEL[r]}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="card p-4">
          <p className="label">Ventas</p>
          <p className="text-xl font-bold">{money(summary.totalVentas)}</p>
          <p className="text-(--muted) text-sm">{summary.numVentas} ventas</p>
        </div>
        <div className="card p-4">
          <p className="label">Costo real de lo vendido</p>
          <p className="text-xl font-bold">{money(summary.costoVendido)}</p>
        </div>
        <div className="card p-4">
          <p className="label">Comprado en insumos</p>
          <p className="text-xl font-bold">{money(summary.totalComprasInsumos)}</p>
        </div>
        <div className="card p-4">
          <p className="label">Margen real</p>
          <p className={`text-xl ${marginClass(summary.margenRealPct)}`}>{summary.margenRealPct}%</p>
        </div>
      </div>

      <div className="card p-4 flex flex-col gap-2">
        <p className="font-semibold">Recomendaciones</p>
        {sinCostoIngs.length === 0 && stockBajoIngs.length === 0 && bajosMargen.length === 0 ? (
          <p className="text-(--teal)">Todo se ve bien: insumos costeados, stock sano y márgenes arriba del objetivo.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm list-disc pl-4">
            {sinCostoIngs.length > 0 && (
              <li>
                <strong>{sinCostoIngs.length} insumos sin costo capturado</strong> (
                {sinCostoIngs
                  .slice(0, 5)
                  .map((i) => i.name)
                  .join(", ")}
                {sinCostoIngs.length > 5 ? "…" : ""}
                ). Mientras no les pongas costo en la pestaña Insumos, esas recetas salen &ldquo;gratis&rdquo; y el
                margen se ve más alto de lo real.
              </li>
            )}
            {stockBajoIngs.length > 0 && (
              <li>
                <strong>{stockBajoIngs.length} insumos por debajo de su mínimo</strong> (
                {stockBajoIngs
                  .slice(0, 5)
                  .map((i) => i.name)
                  .join(", ")}
                {stockBajoIngs.length > 5 ? "…" : ""}
                ). Conviene comprarlos pronto para no quedarte sin ellos.
              </li>
            )}
            {bajosMargen.length > 0 && (
              <li>
                <strong>
                  {bajosMargen.length} productos con margen abajo de {target}%
                </strong>
                . El más urgente: {bajosMargen[0].productName} ({bajosMargen[0].marginPct}%, costo{" "}
                {money2(bajosMargen[0].cost)}) — para llegar a {target}% de margen tendría que costar{" "}
                {money(suggestedPrice(bajosMargen[0].cost))}.
              </li>
            )}
          </ul>
        )}
      </div>

      <div className="flex items-center gap-4 flex-wrap">
        <label className="flex items-center gap-2">
          <span className="label">Margen objetivo</span>
          <input
            type="number"
            className="input w-20"
            value={target}
            onChange={(e) => setTarget(Math.max(0, Math.min(99, Number(e.target.value) || 0)))}
          />
          <span>%</span>
        </label>
        <input
          className="input max-w-xs"
          placeholder="Buscar producto…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              {["Producto", "Categoría", "Costo (editable, para simular)", "Precio actual", "Margen actual", `Precio sugerido (${target}%)`, "¿Qué hacer?"].map(
                (h) => (
                  <th
                    key={h}
                    className="text-left p-2.5 text-xs font-semibold uppercase text-(--muted) border-b border-(--line) whitespace-nowrap"
                  >
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {filteredMargins.map((m) => {
              const cost = costSim[m.productId] ?? m.cost;
              const sugerido = suggestedPrice(cost);
              const diff = round2(sugerido - m.price);
              return (
                <tr key={m.productId}>
                  <td className="p-2.5 border-b border-(--line) font-medium whitespace-nowrap">{m.productName}</td>
                  <td className="p-2.5 border-b border-(--line) text-(--muted) whitespace-nowrap">{m.category}</td>
                  <td className="p-2.5 border-b border-(--line) whitespace-nowrap">
                    <input
                      type="number"
                      step="0.01"
                      className="input w-24"
                      value={cost}
                      onChange={(e) => setCostSim((s) => ({ ...s, [m.productId]: Number(e.target.value) || 0 }))}
                    />
                  </td>
                  <td className="p-2.5 border-b border-(--line) whitespace-nowrap">{money(m.price)}</td>
                  <td className={`p-2.5 border-b border-(--line) whitespace-nowrap ${marginClass(m.marginPct)}`}>
                    {m.marginPct}%
                  </td>
                  <td className="p-2.5 border-b border-(--line) whitespace-nowrap font-semibold">{money(sugerido)}</td>
                  <td
                    className={`p-2.5 border-b border-(--line) whitespace-nowrap ${diff > 0.5 ? "text-(--red) font-semibold" : "text-(--teal)"}`}
                  >
                    {diff > 0.5 ? `Subir precio a ${money(sugerido)}` : "Está bien así"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {filteredMargins.length === 0 && <p className="p-4 text-(--muted)">No hay productos que coincidan.</p>}
      </div>
      <p className="text-(--muted) text-xs -mt-2">
        La columna &ldquo;Costo&rdquo; es editable solo para simular (no se guarda en ningún lado); por defecto
        trae el costo de receta calculado automáticamente. El &ldquo;Precio sugerido&rdquo; es lo que habría que
        cobrar con ese costo para lograr el margen objetivo de arriba.
      </p>
    </div>
  );
}
