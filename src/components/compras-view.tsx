"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { money, fmtDateTime } from "@/lib/format";
import { createPurchaseOrderAction, receivePurchaseOrderAction } from "@/lib/actions/compras";
import { EXPENSE_ORIGINS } from "@/lib/types";
import type { ExpenseOrigin, PurchaseOrder } from "@/lib/types";

interface IngredientOption {
  id: string;
  name: string;
  unit: string;
  supplier: string;
}

type Tab = "nueva" | "pendientes" | "historial";

export default function ComprasView({
  suppliers,
  ingredients,
  pendingOrders,
  receivedOrders,
}: {
  suppliers: string[];
  ingredients: IngredientOption[];
  pendingOrders: PurchaseOrder[];
  receivedOrders: PurchaseOrder[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("nueva");

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">Compras</h1>
      <div className="flex gap-2 flex-wrap">
        <TabButton active={tab === "nueva"} onClick={() => setTab("nueva")}>
          Nueva orden
        </TabButton>
        <TabButton active={tab === "pendientes"} onClick={() => setTab("pendientes")}>
          Por recibir ({pendingOrders.length})
        </TabButton>
        <TabButton active={tab === "historial"} onClick={() => setTab("historial")}>
          Historial
        </TabButton>
      </div>

      {tab === "nueva" && <NuevaOrdenTab suppliers={suppliers} ingredients={ingredients} router={router} />}
      {tab === "pendientes" && <PendientesTab orders={pendingOrders} router={router} />}
      {tab === "historial" && <HistorialTab orders={receivedOrders} />}
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} className={`btn ${active ? "bg-(--teal-t) border-(--teal) text-(--teal) font-semibold" : ""}`}>
      {children}
    </button>
  );
}

function NuevaOrdenTab({
  suppliers,
  ingredients,
  router,
}: {
  suppliers: string[];
  ingredients: IngredientOption[];
  router: ReturnType<typeof useRouter>;
}) {
  const [supplier, setSupplier] = useState(suppliers[0]);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");

  const catalog = ingredients.filter((i) => i.supplier === supplier);
  const total = catalog.reduce((n, i) => n + (Number(qty[i.id]) > 0 ? 1 : 0), 0);

  function selectSupplier(s: string) {
    setSupplier(s);
    setQty({});
    setError("");
    setSavedMsg("");
  }

  async function submit() {
    setBusy(true);
    setError("");
    setSavedMsg("");
    const lines = catalog
      .map((i) => ({ ingredientId: i.id, quantity: Number(qty[i.id]) || 0 }))
      .filter((l) => l.quantity > 0);
    const res = await createPurchaseOrderAction(supplier, lines);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setSavedMsg(`Orden de compra a ${supplier} creada y enviada.`);
    setQty({});
    router.refresh();
  }

  return (
    <div className="card flex flex-col gap-3 max-w-2xl">
      <div className="flex flex-col gap-1.5 max-w-xs">
        <label className="text-sm font-semibold text-(--muted)">Proveedor</label>
        <select className="input" value={supplier} onChange={(e) => selectSupplier(e.target.value)}>
          {suppliers.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {catalog.length === 0 ? (
        <p className="text-(--muted) text-sm">
          {supplier} todavía no tiene insumos asignados. Ve a Insumos y en cada uno elige a {supplier} como
          proveedor para que aparezca aquí.
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          {catalog.map((i) => (
            <div key={i.id} className="flex items-center justify-between gap-3 py-1.5 border-b border-(--line) last:border-none">
              <span>{i.name}</span>
              <div className="flex items-center gap-2">
                <input
                  className="input !h-10 !min-h-0 w-28 text-right"
                  inputMode="decimal"
                  placeholder="0"
                  value={qty[i.id] ?? ""}
                  onChange={(e) => setQty((v) => ({ ...v, [i.id]: e.target.value.replace(/[^0-9.]/g, "") }))}
                />
                <span className="text-xs text-(--muted) w-10">{i.unit}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <p className="text-(--red) text-sm">{error}</p>}
      {savedMsg && <p className="chip chip-ok w-fit">{savedMsg}</p>}
      <button onClick={submit} className="btn btn-pri mt-1 w-fit" disabled={busy || total === 0}>
        {busy ? "Creando…" : `Crear orden de compra (${total})`}
      </button>
    </div>
  );
}

function PendientesTab({ orders, router }: { orders: PurchaseOrder[]; router: ReturnType<typeof useRouter> }) {
  const [openId, setOpenId] = useState<string | null>(null);

  if (orders.length === 0) {
    return (
      <div className="card">
        <p className="text-(--muted)">No hay órdenes de compra pendientes de recibir.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 max-w-2xl">
      {orders.map((o) => (
        <div key={o.id} className="card flex flex-col gap-2">
          <div className="flex justify-between items-start gap-2">
            <div>
              <div className="font-semibold">
                {o.folio} · {o.supplier}
              </div>
              <div className="text-xs text-(--muted)">
                {fmtDateTime(o.ts)} · pidió {o.createdBy}
              </div>
            </div>
            <button className="btn" onClick={() => setOpenId(openId === o.id ? null : o.id)}>
              {openId === o.id ? "Cerrar" : "Recibir"}
            </button>
          </div>
          <div className="text-sm text-(--muted)">
            {o.lines.map((l) => `${l.ingredientName} (${l.orderedQty} ${l.unit})`).join(" · ")}
          </div>
          {openId === o.id && (
            <RecepcionForm
              order={o}
              onDone={() => {
                setOpenId(null);
                router.refresh();
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}

function RecepcionForm({ order, onDone }: { order: PurchaseOrder; onDone: () => void }) {
  const [vals, setVals] = useState<Record<string, { qty: string; cost: string }>>(
    Object.fromEntries(order.lines.map((l) => [l.ingredientId, { qty: String(l.orderedQty), cost: "" }])),
  );
  const [origin, setOrigin] = useState<ExpenseOrigin>(EXPENSE_ORIGINS[0]);
  const [hasInvoice, setHasInvoice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function setVal(id: string, field: "qty" | "cost", value: string) {
    setVals((v) => ({ ...v, [id]: { ...v[id], [field]: value.replace(/[^0-9.]/g, "") } }));
  }

  async function submit() {
    setBusy(true);
    setError("");
    const lines = order.lines.map((l) => ({
      ingredientId: l.ingredientId,
      receivedQty: Number(vals[l.ingredientId]?.qty) || 0,
      receivedCost: Number(vals[l.ingredientId]?.cost) || 0,
    }));
    const res = await receivePurchaseOrderAction(order.id, lines, origin, hasInvoice);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onDone();
  }

  return (
    <div className="flex flex-col gap-3 p-3 rounded-xl bg-(--teal-t)">
      <p className="text-sm font-semibold text-(--teal)">Captura lo que realmente llegó</p>
      {order.lines.map((l) => (
        <div key={l.ingredientId} className="flex items-center justify-between gap-2 flex-wrap">
          <span className="flex-1 min-w-[140px]">{l.ingredientName}</span>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-(--muted)">Cantidad recibida ({l.unit})</label>
            <input
              className="input !h-9 !min-h-0 w-28 text-right"
              inputMode="decimal"
              value={vals[l.ingredientId]?.qty ?? ""}
              onChange={(e) => setVal(l.ingredientId, "qty", e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-(--muted)">Costo total pagado</label>
            <input
              className="input !h-9 !min-h-0 w-28 text-right"
              inputMode="decimal"
              placeholder="$"
              value={vals[l.ingredientId]?.cost ?? ""}
              onChange={(e) => setVal(l.ingredientId, "cost", e.target.value)}
            />
          </div>
        </div>
      ))}
      <div className="flex gap-4 flex-wrap">
        <div className="flex flex-col gap-1.5 flex-1 min-w-[200px]">
          <label className="text-sm font-semibold text-(--muted)">¿De dónde salió el dinero?</label>
          <select className="input" value={origin} onChange={(e) => setOrigin(e.target.value as ExpenseOrigin)}>
            {EXPENSE_ORIGINS.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 self-end pb-2">
          <input type="checkbox" className="w-5 h-5" checked={hasInvoice} onChange={(e) => setHasInvoice(e.target.checked)} />
          <span>Tiene factura</span>
        </label>
      </div>
      {error && <p className="text-(--red) text-sm">{error}</p>}
      <button className="btn btn-pri w-fit" onClick={submit} disabled={busy}>
        {busy ? "Guardando…" : "Confirmar recepción"}
      </button>
    </div>
  );
}

function HistorialTab({ orders }: { orders: PurchaseOrder[] }) {
  if (orders.length === 0) {
    return (
      <div className="card">
        <p className="text-(--muted)">Todavía no hay órdenes de compra recibidas.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 max-w-2xl">
      {orders.map((o) => {
        const total = o.lines.reduce((n, l) => n + (l.receivedCost ?? 0), 0);
        return (
          <div key={o.id} className="card flex flex-col gap-1">
            <div className="flex justify-between items-start gap-2">
              <div>
                <div className="font-semibold">
                  {o.folio} · {o.supplier}
                </div>
                <div className="text-xs text-(--muted)">
                  Recibió {o.receivedBy} · {o.receivedAt ? fmtDateTime(o.receivedAt) : ""}
                </div>
              </div>
              <div className="font-semibold">{money(total)}</div>
            </div>
            <div className="text-sm text-(--muted)">
              {o.lines.map((l) => `${l.ingredientName} (${l.receivedQty ?? 0} ${l.unit})`).join(" · ")}
            </div>
          </div>
        );
      })}
    </div>
  );
}
