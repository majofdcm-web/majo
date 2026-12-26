"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import * as store from "@/lib/store";
import type { ExpenseOrigin } from "@/lib/types";

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Ocurrió un error.";
}

export async function createPurchaseOrderAction(
  supplier: string,
  lines: { ingredientId: string; quantity: number }[],
) {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false as const, error: "Tu sesión terminó. Vuelve a entrar con tu PIN." };
    await store.createPurchaseOrder(user, supplier, lines);
    revalidatePath("/compras");
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: errMsg(e) };
  }
}

export async function receivePurchaseOrderAction(
  orderId: string,
  lines: { ingredientId: string; receivedQty: number; receivedCost: number }[],
  origin: ExpenseOrigin,
  hasInvoice: boolean,
) {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false as const, error: "Tu sesión terminó. Vuelve a entrar con tu PIN." };
    await store.receivePurchaseOrder(user, orderId, lines, origin, hasInvoice);
    revalidatePath("/compras");
    revalidatePath("/gastos");
    revalidatePath("/insumos");
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: errMsg(e) };
  }
}
