import "server-only";
import { randomUUID } from "node:crypto";
import { verifyPin } from "@/lib/pin";
import { isGroupActive } from "@/lib/modifier-deps";
import { supabase } from "@/lib/supabase";
import {
  MODIFIER_GROUPS_REAL,
  seedIngredientsReal,
  seedProductsReal,
  seedTables,
  seedUsers,
} from "@/lib/seed";
import { round2 } from "@/lib/format";
import type {
  CashCount,
  DeliveryMode,
  Expense,
  ExpenseCategory,
  ExpenseOrigin,
  Ingredient,
  ModifierGroup,
  Order,
  OrderItem,
  PaymentMethod,
  Permission,
  PhysicalCount,
  Product,
  PurchaseOrder,
  PurchaseOrderLine,
  Role,
  Sale,
  SelectedModifier,
  Shift,
  StaffConsumption,
  Table,
  User,
} from "@/lib/types";
import { DEFAULT_ROLE_PERMS, hasCommission, CARD_COMMISSION } from "@/lib/types";

// ===== Catálogo fijo: solo cambia cuando se edita el código (seed.ts), así
// que no vive en la base de datos — se vuelve a generar igual en cada
// arranque del servidor. =====
const PRODUCTS: Product[] = seedProductsReal();
const MODIFIER_GROUPS: ModifierGroup[] = MODIFIER_GROUPS_REAL;
const TABLES: Table[] = seedTables();

function findModifierGroup(id: string): ModifierGroup | undefined {
  return MODIFIER_GROUPS.find((g) => g.id === id);
}

function findTable(id: string): Table | undefined {
  return TABLES.find((t) => t.id === id);
}

/** Para datos de prueba: si el producto tiene un grupo de modificadores
 * obligatorio (tamaño, tipo de pan, combo...), elige la primera opción. */
function defaultSelection(product: Product): SelectedModifier[] {
  const sel: SelectedModifier[] = [];
  const availableGroupIds = new Set(product.modifierGroupIds);
  const firstSelected = (gid: string) => sel.find((m) => m.groupId === gid)?.name;
  for (const gid of product.modifierGroupIds) {
    if (!isGroupActive(gid, availableGroupIds, firstSelected)) continue;
    const group = findModifierGroup(gid);
    if (!group) continue;
    if (group.type === "many") {
      for (const opt of group.options) {
        if (opt.defaultChecked) sel.push({ groupId: gid, name: opt.name, priceDelta: opt.priceDelta });
      }
      continue;
    }
    if (!group.required) continue;
    const opt = group.options[0];
    if (opt) sel.push({ groupId: gid, name: opt.name, priceDelta: opt.priceDelta });
  }
  return sel;
}

/** Arma una línea de comanda. Recibe los insumos ya consultados (para no
 * hacer una consulta a la base de datos por cada línea). */
function lineFor(
  ingredients: Ingredient[],
  product: Product,
  selected: SelectedModifier[],
  qty: number,
  note: string,
): OrderItem {
  const unitPrice = product.price + selected.reduce((a, m) => a + m.priceDelta, 0);
  let recipe: Record<string, number> = {};
  for (const [ing, q] of product.recipe) recipe[ing] = (recipe[ing] ?? 0) + q;
  // Un modificador con recipeOverride (ej. tamaño, tipo de pan) reemplaza toda la receta base.
  for (const m of selected) {
    const group = findModifierGroup(m.groupId);
    const opt = group?.options.find((o) => o.name === m.name);
    if (opt?.recipeOverride) {
      recipe = {};
      for (const [ing, q] of opt.recipeOverride) recipe[ing] = (recipe[ing] ?? 0) + q;
    }
  }
  // Un modificador con recipe (ej. combo, extra) se suma encima de la receta ya resuelta.
  for (const m of selected) {
    const group = findModifierGroup(m.groupId);
    const opt = group?.options.find((o) => o.name === m.name);
    for (const [ing, q] of opt?.recipe ?? []) recipe[ing] = (recipe[ing] ?? 0) + q;
  }
  const unitCost = Object.entries(recipe).reduce((a, [ingId, q]) => {
    const ing = ingredients.find((x) => x.id === ingId);
    return a + (ing ? ing.cost * Math.max(q, 0) : 0);
  }, 0);
  return {
    uid: randomUUID(),
    productId: product.id,
    name: product.name,
    qty,
    unitPrice,
    modifiers: selected,
    recipe,
    unitCost: round2(unitCost),
    note,
    status: "pendiente",
  };
}

// ===== Conexión a Supabase: siembra inicial (una sola vez por arranque del
// servidor) y caché corta de permisos por rol. =====

let seededOnce: Promise<void> | null = null;

async function ensureSeeded(): Promise<void> {
  if (!seededOnce) seededOnce = seedOnce();
  return seededOnce;
}

async function seedOnce(): Promise<void> {
  const userRows = seedUsers().map((u) => ({ id: u.id, name: u.name, role: u.role, pin_hash: u.pinHash }));
  const { error: e1 } = await supabase.from("users").upsert(userRows, { onConflict: "id", ignoreDuplicates: true });
  if (e1) throw new Error(e1.message);

  const rolePermRows = Object.entries(DEFAULT_ROLE_PERMS).flatMap(([role, perms]) =>
    perms.map((permission) => ({ role, permission })),
  );
  const { error: e2 } = await supabase
    .from("role_permissions")
    .upsert(rolePermRows, { onConflict: "role,permission", ignoreDuplicates: true });
  if (e2) throw new Error(e2.message);

  const ingredientRows = seedIngredientsReal().map((i) => ({
    id: i.id,
    name: i.name,
    unit: i.unit,
    category: i.category,
    cost: i.cost,
    supplier: i.supplier,
    area: i.area,
    stock: i.stock,
    min: i.min,
  }));
  const { error: e3 } = await supabase
    .from("ingredients")
    .upsert(ingredientRows, { onConflict: "id", ignoreDuplicates: true });
  if (e3) throw new Error(e3.message);
}

let rolePermsCache: Record<Role, Permission[]> | null = null;
let rolePermsCachedAt = 0;
const ROLE_PERMS_TTL_MS = 60_000;

async function warmRolePerms(): Promise<void> {
  await ensureSeeded();
  if (rolePermsCache && Date.now() - rolePermsCachedAt < ROLE_PERMS_TTL_MS) return;
  const { data, error } = await supabase.from("role_permissions").select("role, permission");
  if (error) throw new Error(error.message);
  const perms = { mesero: [], barra: [], caja: [], gerente: [], admin: [] } as Record<Role, Permission[]>;
  for (const row of data ?? []) perms[row.role as Role].push(row.permission as Permission);
  rolePermsCache = perms;
  rolePermsCachedAt = Date.now();
}

export class PermissionError extends Error {
  constructor(message = "No tienes permiso para hacer esto.") {
    super(message);
  }
}

/** Se mantiene síncrona (no consulta la base en cada llamada): se apoya en
 * una caché corta que se refresca cada que algo ya pasó por la base de
 * datos (getUser, login...), que ocurre al principio de cada solicitud. */
export function can(user: User | null | undefined, perm: Permission): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  return (rolePermsCache?.[user.role] ?? DEFAULT_ROLE_PERMS[user.role] ?? []).includes(perm);
}

function requirePerm(user: User | null | undefined, perm: Permission): User {
  if (!user || !can(user, perm)) throw new PermissionError();
  return user;
}

function rowToUser(r: { id: string; name: string; role: string; pin_hash: string }): User {
  return { id: r.id, name: r.name, role: r.role as Role, pinHash: r.pin_hash };
}

const MAX_ATTEMPTS = 5;
const LOCK_MS = 2 * 60 * 1000;

export async function loginAttemptStatus(deviceId: string): Promise<{ locked: boolean; remainingMs: number }> {
  const { data, error } = await supabase
    .from("login_attempts")
    .select("locked_until")
    .eq("device_id", deviceId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.locked_until) return { locked: false, remainingMs: 0 };
  const remaining = new Date(data.locked_until).getTime() - Date.now();
  return { locked: remaining > 0, remainingMs: Math.max(0, remaining) };
}

export async function findUserByPin(pin: string, deviceId: string): Promise<User | null> {
  await warmRolePerms();
  const { data: attempt, error: eAttempt } = await supabase
    .from("login_attempts")
    .select("*")
    .eq("device_id", deviceId)
    .maybeSingle();
  if (eAttempt) throw new Error(eAttempt.message);
  if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > Date.now()) return null;

  const { data: userRows, error: eUsers } = await supabase.from("users").select("*");
  if (eUsers) throw new Error(eUsers.message);
  const user = (userRows ?? []).map(rowToUser).find((u) => verifyPin(pin, u.pinHash)) ?? null;

  if (user) {
    if (attempt) await supabase.from("login_attempts").delete().eq("device_id", deviceId);
    return user;
  }

  // Si ya había un bloqueo y ya pasó, se empieza a contar de nuevo desde cero.
  const lockAlreadyExpired = attempt?.locked_until && new Date(attempt.locked_until).getTime() <= Date.now();
  let count = attempt && !lockAlreadyExpired ? attempt.count : 0;
  count += 1;
  let lockedUntil: string | null = lockAlreadyExpired ? null : (attempt?.locked_until ?? null);
  if (count >= MAX_ATTEMPTS) {
    lockedUntil = new Date(Date.now() + LOCK_MS).toISOString();
    count = 0;
  }
  const { error: eUpsert } = await supabase
    .from("login_attempts")
    .upsert({ device_id: deviceId, count, locked_until: lockedUntil });
  if (eUpsert) throw new Error(eUpsert.message);
  return null;
}

/** Busca un usuario con permiso de autorizar por su PIN (para descuentos/cancelaciones). */
export async function findAuthorizer(pin: string): Promise<User | null> {
  await warmRolePerms();
  const { data, error } = await supabase.from("users").select("*");
  if (error) throw new Error(error.message);
  const user = (data ?? []).map(rowToUser).find((u) => verifyPin(pin, u.pinHash));
  if (!user) return null;
  return can(user, "autorizar") ? user : null;
}

export async function getUser(userId: string): Promise<User | null> {
  await warmRolePerms();
  const { data, error } = await supabase.from("users").select("*").eq("id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToUser(data) : null;
}

export async function listUsers(): Promise<User[]> {
  await warmRolePerms();
  const { data, error } = await supabase.from("users").select("*");
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToUser);
}

export async function listRolePerms(): Promise<Record<Role, Permission[]>> {
  const { data, error } = await supabase.from("role_permissions").select("role, permission");
  if (error) throw new Error(error.message);
  const perms = { mesero: [], barra: [], caja: [], gerente: [], admin: [] } as Record<Role, Permission[]>;
  for (const row of data ?? []) perms[row.role as Role].push(row.permission as Permission);
  return perms;
}

export async function setRolePermission(user: User, role: Role, perm: Permission, enabled: boolean): Promise<void> {
  requirePerm(user, "usuarios");
  if (role === "admin") return; // el admin siempre tiene todo
  if (enabled) {
    const { error } = await supabase.from("role_permissions").upsert({ role, permission: perm });
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from("role_permissions").delete().eq("role", role).eq("permission", perm);
    if (error) throw new Error(error.message);
  }
  rolePermsCache = null;
}

export async function listTables(): Promise<Table[]> {
  const { data, error } = await supabase.from("orders").select("id, table_id");
  if (error) throw new Error(error.message);
  const byTable = new Map((data ?? []).map((r) => [r.table_id as string, r.id as string]));
  return TABLES.map((t) => ({ ...t, orderId: byTable.get(t.id) ?? null }));
}

type OrderRow = {
  id: string;
  table_id: string;
  waiter_id: string;
  waiter_name: string;
  opened_at: string;
  people: number;
  customer_name: string | null;
  delivery_mode: DeliveryMode;
  order_items: OrderItemRow[];
};

type OrderItemRow = {
  uid: string;
  product_id: string;
  name: string;
  qty: number;
  unit_price: number;
  modifiers: SelectedModifier[];
  recipe: Record<string, number>;
  unit_cost: number;
  note: string;
  status: OrderItem["status"];
};

function rowToOrderItem(r: OrderItemRow): OrderItem {
  return {
    uid: r.uid,
    productId: r.product_id,
    name: r.name,
    qty: r.qty,
    unitPrice: Number(r.unit_price),
    modifiers: r.modifiers,
    recipe: r.recipe,
    unitCost: Number(r.unit_cost),
    note: r.note,
    status: r.status,
  };
}

function rowToOrder(r: OrderRow): Order {
  return {
    id: r.id,
    tableId: r.table_id,
    waiterId: r.waiter_id,
    waiterName: r.waiter_name,
    openedAt: new Date(r.opened_at).getTime(),
    people: r.people,
    items: (r.order_items ?? []).map(rowToOrderItem),
    customerName: r.customer_name ?? undefined,
    deliveryMode: r.delivery_mode,
  };
}

export async function getOrder(orderId: string): Promise<Order | null> {
  const { data, error } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .eq("id", orderId)
    .order("position", { referencedTable: "order_items" })
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToOrder(data as OrderRow) : null;
}

export function listProductsByCategory(): { category: string; products: Product[] }[] {
  const byCat = new Map<string, Product[]>();
  for (const p of PRODUCTS) {
    if (!byCat.has(p.category)) byCat.set(p.category, []);
    byCat.get(p.category)!.push(p);
  }
  return [...byCat.entries()].map(([category, products]) => ({ category, products }));
}

export function modifierGroup(id: string): ModifierGroup | undefined {
  return findModifierGroup(id);
}

export function listModifierGroups(): ModifierGroup[] {
  return MODIFIER_GROUPS;
}

async function fetchAllIngredients(): Promise<Ingredient[]> {
  await ensureSeeded();
  const { data, error } = await supabase.from("ingredients").select("*");
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToIngredient);
}

function rowToIngredient(r: {
  id: string;
  name: string;
  unit: string;
  category: string;
  cost: number;
  supplier: string;
  area: string;
  stock: number;
  min: number;
}): Ingredient {
  return {
    id: r.id,
    name: r.name,
    unit: r.unit,
    category: r.category as Ingredient["category"],
    cost: Number(r.cost),
    supplier: r.supplier,
    area: r.area as Ingredient["area"],
    stock: Number(r.stock),
    min: Number(r.min),
  };
}

export interface ProductMargin {
  productId: string;
  productName: string;
  category: string;
  price: number;
  cost: number;
  /** Ganancia como % del precio: (precio - costo) / precio. */
  marginPct: number;
}

/** Costo y margen de cada producto, usando su selección por defecto (ej. tamaño mediano, leche entera). */
export async function listProductMargins(user: User): Promise<ProductMargin[]> {
  requirePerm(user, "inventario");
  const ingredients = await fetchAllIngredients();
  return PRODUCTS.map((p) => {
    const selected = defaultSelection(p);
    const line = lineFor(ingredients, p, selected, 1, "");
    const marginPct = line.unitPrice > 0 ? round2(((line.unitPrice - line.unitCost) / line.unitPrice) * 100) : 0;
    return {
      productId: p.id,
      productName: p.name,
      category: p.category,
      price: line.unitPrice,
      cost: line.unitCost,
      marginPct,
    };
  });
}

export interface CosteoSummary {
  /** Cuántas ventas hay en este periodo. */
  numVentas: number;
  /** Ingresos totales (lo que pagaron los clientes). */
  totalVentas: number;
  /** Costo real de lo que se vendió (receta real de cada venta, no la selección por defecto). */
  costoVendido: number;
  /** Lo gastado en compras de insumos (categoría "Insumos" en Gastos). */
  totalComprasInsumos: number;
  /** (ventas - costo vendido) / ventas, en %. */
  margenRealPct: number;
}

export interface CosteoDashboard {
  hoy: CosteoSummary;
  semana: CosteoSummary;
  mes: CosteoSummary;
  todo: CosteoSummary;
}

function summarizeCosteo(
  sales: { total: number; cost: number }[],
  insumosExpenses: { amount: number }[],
): CosteoSummary {
  const totalVentas = round2(sales.reduce((a, s) => a + s.total, 0));
  const costoVendido = round2(sales.reduce((a, s) => a + s.cost, 0));
  const totalComprasInsumos = round2(insumosExpenses.reduce((a, e) => a + e.amount, 0));
  const margenRealPct = totalVentas > 0 ? round2(((totalVentas - costoVendido) / totalVentas) * 100) : 0;
  return { numVentas: sales.length, totalVentas, costoVendido, totalComprasInsumos, margenRealPct };
}

/** Resumen real de ventas, costo vendido y compras de insumos en 4 periodos fijos,
 * para el Tabulador de costeo. Usa el costo real de cada venta (con lo que de verdad
 * se seleccionó), no la selección por defecto que usa `listProductMargins`. */
export async function costeoDashboard(user: User): Promise<CosteoDashboard> {
  requirePerm(user, "inventario");
  const day = 24 * 3600 * 1000;
  const since = new Date(Date.now() - 30 * day).toISOString();

  const { data: salesData, error: eSales } = await supabase
    .from("sales")
    .select("ts, total, cost")
    .gte("ts", since);
  if (eSales) throw new Error(eSales.message);
  const { data: allSalesData, error: eAllSales } = await supabase.from("sales").select("ts, total, cost");
  if (eAllSales) throw new Error(eAllSales.message);
  const { data: expensesData, error: eExp } = await supabase
    .from("expenses")
    .select("ts, amount, category")
    .eq("category", "Insumos")
    .gte("ts", since);
  if (eExp) throw new Error(eExp.message);
  const { data: allExpensesData, error: eAllExp } = await supabase
    .from("expenses")
    .select("ts, amount, category")
    .eq("category", "Insumos");
  if (eAllExp) throw new Error(eAllExp.message);

  const now = Date.now();
  const sales30 = (salesData ?? []).map((s) => ({ ts: new Date(s.ts).getTime(), total: Number(s.total), cost: Number(s.cost) }));
  const allSales = (allSalesData ?? []).map((s) => ({ ts: new Date(s.ts).getTime(), total: Number(s.total), cost: Number(s.cost) }));
  const exp30 = (expensesData ?? []).map((e) => ({ ts: new Date(e.ts).getTime(), amount: Number(e.amount) }));
  const allExp = (allExpensesData ?? []).map((e) => ({ ts: new Date(e.ts).getTime(), amount: Number(e.amount) }));

  const since7 = now - 7 * day;
  const since1 = now - day;
  return {
    hoy: summarizeCosteo(
      sales30.filter((s) => s.ts >= since1),
      exp30.filter((e) => e.ts >= since1),
    ),
    semana: summarizeCosteo(
      sales30.filter((s) => s.ts >= since7),
      exp30.filter((e) => e.ts >= since7),
    ),
    mes: summarizeCosteo(sales30, exp30),
    todo: summarizeCosteo(allSales, allExp),
  };
}

export async function openTable(user: User, tableId: string): Promise<Order> {
  requirePerm(user, "mesas");
  const table = findTable(tableId);
  if (!table) throw new Error("Mesa no encontrada");

  const { data: existingRow } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .eq("table_id", tableId)
    .order("position", { referencedTable: "order_items" })
    .maybeSingle();
  if (existingRow) return rowToOrder(existingRow as OrderRow);

  const { data, error } = await supabase
    .from("orders")
    .insert({
      table_id: tableId,
      waiter_id: user.id,
      waiter_name: user.name,
      opened_at: new Date().toISOString(),
      people: 2,
      delivery_mode: "aqui",
    })
    .select("*, order_items(*)")
    .single();
  if (error) throw new Error(error.message);
  return rowToOrder(data as OrderRow);
}

function assertCanEditOrder(user: User, order: Order) {
  if (order.waiterId === user.id) return;
  if (can(user, "cobrar") || can(user, "autorizar")) return;
  throw new PermissionError(`Esa mesa la abrió ${order.waiterName}; no puedes editarla.`);
}

export async function closeEmptyOrder(user: User, orderId: string): Promise<void> {
  const order = await getOrder(orderId);
  if (!order) return;
  if (order.items.length > 0) return;
  assertCanEditOrder(user, order);
  const { error } = await supabase.from("orders").delete().eq("id", orderId);
  if (error) throw new Error(error.message);
}

export async function setOrderPeople(user: User, orderId: string, people: number): Promise<void> {
  const order = await getOrder(orderId);
  if (!order) throw new Error("Orden no encontrada");
  assertCanEditOrder(user, order);
  const { error } = await supabase.from("orders").update({ people: Math.max(1, people) }).eq("id", orderId);
  if (error) throw new Error(error.message);
}

export async function setOrderCustomer(user: User, orderId: string, customerName: string): Promise<void> {
  const order = await getOrder(orderId);
  if (!order) throw new Error("Orden no encontrada");
  assertCanEditOrder(user, order);
  const { error } = await supabase
    .from("orders")
    .update({ customer_name: customerName.trim() || null })
    .eq("id", orderId);
  if (error) throw new Error(error.message);
}

export async function setOrderDeliveryMode(user: User, orderId: string, mode: DeliveryMode): Promise<void> {
  const order = await getOrder(orderId);
  if (!order) throw new Error("Orden no encontrada");
  assertCanEditOrder(user, order);
  const { error } = await supabase.from("orders").update({ delivery_mode: mode }).eq("id", orderId);
  if (error) throw new Error(error.message);
}

export interface CustomerStat {
  name: string;
  visits: number;
  total: number;
  lastVisit: number;
}

export async function listFrequentCustomers(): Promise<CustomerStat[]> {
  const { data, error } = await supabase.from("sales").select("customer_name, total, ts").not("customer_name", "is", null);
  if (error) throw new Error(error.message);
  const map = new Map<string, CustomerStat>();
  for (const s of data ?? []) {
    const name = s.customer_name as string;
    const ts = new Date(s.ts).getTime();
    const cur = map.get(name) ?? { name, visits: 0, total: 0, lastVisit: 0 };
    cur.visits += 1;
    cur.total = round2(cur.total + Number(s.total));
    cur.lastVisit = Math.max(cur.lastVisit, ts);
    map.set(name, cur);
  }
  return [...map.values()].sort((a, b) => b.lastVisit - a.lastVisit);
}

export async function addItem(
  user: User,
  orderId: string,
  productId: string,
  selected: SelectedModifier[],
  qty: number,
  note: string,
): Promise<void> {
  const order = await getOrder(orderId);
  if (!order) throw new Error("Orden no encontrada");
  assertCanEditOrder(user, order);
  const product = PRODUCTS.find((p) => p.id === productId);
  if (!product) throw new Error("Producto no encontrado");
  const ingredients = await fetchAllIngredients();
  const item = lineFor(ingredients, product, selected, qty, note);
  const { error } = await supabase.from("order_items").insert({
    order_id: orderId,
    product_id: item.productId,
    name: item.name,
    qty: item.qty,
    unit_price: item.unitPrice,
    modifiers: item.modifiers,
    recipe: item.recipe,
    unit_cost: item.unitCost,
    note: item.note,
    status: item.status,
  });
  if (error) throw new Error(error.message);
}

export async function removeItem(user: User, orderId: string, itemUid: string): Promise<void> {
  const order = await getOrder(orderId);
  if (!order) throw new Error("Orden no encontrada");
  assertCanEditOrder(user, order);
  const { error } = await supabase.from("order_items").delete().eq("uid", itemUid).eq("order_id", orderId);
  if (error) throw new Error(error.message);
}

export async function sendToKitchen(user: User, orderId: string): Promise<void> {
  const order = await getOrder(orderId);
  if (!order) throw new Error("Orden no encontrada");
  assertCanEditOrder(user, order);
  const { error } = await supabase
    .from("order_items")
    .update({ status: "enviado" })
    .eq("order_id", orderId)
    .eq("status", "pendiente");
  if (error) throw new Error(error.message);
}

export interface KitchenItem {
  orderId: string;
  tableId: string;
  tableName: string;
  waiterName: string;
  openedAt: number;
  uid: string;
  name: string;
  qty: number;
  modifiers: string[];
  note: string;
}

export async function listKitchenItems(): Promise<KitchenItem[]> {
  const { data, error } = await supabase.from("orders").select("*, order_items(*)");
  if (error) throw new Error(error.message);
  const out: KitchenItem[] = [];
  for (const row of (data ?? []) as OrderRow[]) {
    const table = findTable(row.table_id);
    for (const itemRow of row.order_items ?? []) {
      if (itemRow.status !== "enviado") continue;
      out.push({
        orderId: row.id,
        tableId: row.table_id,
        tableName: table?.name ?? "—",
        waiterName: row.waiter_name,
        openedAt: new Date(row.opened_at).getTime(),
        uid: itemRow.uid,
        name: itemRow.name,
        qty: itemRow.qty,
        modifiers: itemRow.modifiers.map((m) => m.name),
        note: itemRow.note,
      });
    }
  }
  return out.sort((a, b) => a.openedAt - b.openedAt);
}

export async function markItemReady(user: User, orderId: string, itemUid: string): Promise<void> {
  requirePerm(user, "barra");
  const { error } = await supabase
    .from("order_items")
    .update({ status: "listo" })
    .eq("uid", itemUid)
    .eq("order_id", orderId);
  if (error) throw new Error(error.message);
}

function stockDeltasFor(items: OrderItem[], sign: 1 | -1): { id: string; delta: number }[] {
  const totals = new Map<string, number>();
  for (const item of items) {
    for (const [ingId, q] of Object.entries(item.recipe)) {
      totals.set(ingId, (totals.get(ingId) ?? 0) + sign * q * item.qty);
    }
  }
  return [...totals.entries()].map(([id, delta]) => ({ id, delta: round2(delta) }));
}

export interface PayOrderInput {
  method: PaymentMethod;
  tip: number;
  discount: number;
  discountAuthorizerId: string | null;
}

export async function payOrder(user: User, orderId: string, input: PayOrderInput): Promise<Sale> {
  requirePerm(user, "cobrar");
  const order = await getOrder(orderId);
  if (!order) throw new Error("Orden no encontrada");
  if (order.items.length === 0) throw new Error("La mesa no tiene productos");

  let discountAuthorizedBy: string | null = null;
  if (input.discount > 0) {
    if (!input.discountAuthorizerId) throw new PermissionError("El descuento necesita autorización.");
    const authorizer = await getUser(input.discountAuthorizerId);
    if (!authorizer || !can(authorizer, "autorizar")) {
      throw new PermissionError("Ese PIN no puede autorizar descuentos.");
    }
    discountAuthorizedBy = authorizer.name;
  }

  const table = findTable(order.tableId);
  const subtotal = order.items.reduce((a, i) => a + i.unitPrice * i.qty, 0);
  const total = subtotal - input.discount + input.tip;
  const cost = order.items.reduce((a, i) => a + i.unitCost * i.qty, 0);
  const commission = hasCommission(input.method) ? round2(total * CARD_COMMISSION) : 0;

  const { data: folioValue, error: eFolio } = await supabase.rpc("next_counter", { p_name: "folio" });
  if (eFolio) throw new Error(eFolio.message);

  const saleTs = Date.now();
  const sale: Sale = {
    id: "", // se reemplaza por el id real que regresa la base de datos
    folio: `A-${folioValue}`,
    ts: saleTs,
    tableName: table?.name ?? "—",
    waiterName: order.waiterName,
    cashierName: user.name,
    items: order.items,
    subtotal,
    discount: input.discount,
    discountAuthorizedBy,
    tip: input.tip,
    total,
    method: input.method,
    commission,
    cost: round2(cost),
    customerName: order.customerName,
    deliveryMode: order.deliveryMode,
  };

  const saleItems = order.items.map((i) => ({
    product_id: i.productId,
    name: i.name,
    qty: i.qty,
    unit_price: i.unitPrice,
    modifiers: i.modifiers,
    recipe: i.recipe,
    unit_cost: i.unitCost,
    note: i.note,
    status: i.status,
  }));
  const deltas = stockDeltasFor(order.items, -1);

  const { data: newSaleId, error } = await supabase.rpc("apply_pay_order", {
    p_order_id: orderId,
    p_sale: {
      folio: sale.folio,
      ts: new Date(saleTs).toISOString(),
      table_name: sale.tableName,
      waiter_name: sale.waiterName,
      cashier_name: sale.cashierName,
      subtotal: sale.subtotal,
      discount: sale.discount,
      discount_authorized_by: sale.discountAuthorizedBy,
      tip: sale.tip,
      total: sale.total,
      method: sale.method,
      commission: sale.commission,
      cost: sale.cost,
      customer_name: sale.customerName ?? null,
      delivery_mode: sale.deliveryMode,
    },
    p_sale_items: saleItems,
    p_deltas: deltas,
  });
  if (error) throw new Error(error.message);

  sale.id = newSaleId as string;
  return sale;
}

type SaleRow = {
  id: string;
  folio: string;
  ts: string;
  table_name: string;
  waiter_name: string;
  cashier_name: string;
  subtotal: number;
  discount: number;
  discount_authorized_by: string | null;
  tip: number;
  total: number;
  method: PaymentMethod;
  commission: number;
  cost: number;
  customer_name: string | null;
  delivery_mode: DeliveryMode;
  sale_items: (OrderItemRow & { id: number })[];
};

function rowToSale(r: SaleRow): Sale {
  return {
    id: r.id,
    folio: r.folio,
    ts: new Date(r.ts).getTime(),
    tableName: r.table_name,
    waiterName: r.waiter_name,
    cashierName: r.cashier_name,
    items: (r.sale_items ?? []).sort((a, b) => a.id - b.id).map(rowToOrderItem),
    subtotal: Number(r.subtotal),
    discount: Number(r.discount),
    discountAuthorizedBy: r.discount_authorized_by,
    tip: Number(r.tip),
    total: Number(r.total),
    method: r.method,
    commission: Number(r.commission),
    cost: Number(r.cost),
    customerName: r.customer_name ?? undefined,
    deliveryMode: r.delivery_mode,
  };
}

export async function getSale(saleId: string): Promise<Sale | null> {
  const { data, error } = await supabase
    .from("sales")
    .select("*, sale_items(*)")
    .eq("id", saleId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToSale(data as SaleRow) : null;
}

export async function registerExpense(
  user: User,
  input: {
    description: string;
    /** Monto total del gasto. Si la categoría es Insumos y hay líneas, se ignora: el total se recalcula sumando las líneas. */
    amount: number;
    supplier: string;
    origin: ExpenseOrigin;
    category: ExpenseCategory;
    hasInvoice: boolean;
    /** Para categoría Insumos: un renglón por cada producto de la compra (como un ticket de Sam's),
     * con su cantidad, unidad y costo. Suma cada uno al inventario con costo promedio ponderado. */
    lines?: { ingredientId: string; quantity: number; cost: number }[];
  },
): Promise<Expense> {
  requirePerm(user, "gastos");

  let lines: Expense["lines"];
  let amount = input.amount;

  if (input.category === "Insumos") {
    if (!input.lines || input.lines.length === 0) {
      throw new Error("Para un gasto de Insumos, agrega al menos un producto comprado.");
    }
    const ingredients = await fetchAllIngredients();
    lines = input.lines.map((l) => {
      if (!(l.quantity > 0)) throw new Error("Cada producto necesita una cantidad mayor a cero.");
      if (!(l.cost >= 0)) throw new Error("Cada producto necesita un costo válido.");
      const ing = ingredients.find((i) => i.id === l.ingredientId);
      if (!ing) throw new Error("Uno de los insumos ya no existe.");
      return { ingredientId: ing.id, ingredientName: ing.name, unit: ing.unit, quantity: l.quantity, cost: l.cost };
    });
    amount = round2(lines.reduce((sum, l) => sum + l.cost, 0));
  }

  const ts = Date.now();
  const expense: Expense = {
    id: "",
    ts,
    description: input.description,
    amount,
    supplier: input.supplier,
    origin: input.origin,
    category: input.category,
    hasInvoice: input.hasInvoice,
    registeredBy: user.name,
    lines,
  };

  const { data: newId, error } = await supabase.rpc("apply_register_expense", {
    p_expense: {
      ts: new Date(ts).toISOString(),
      description: expense.description,
      amount: expense.amount,
      supplier: expense.supplier,
      origin: expense.origin,
      category: expense.category,
      has_invoice: expense.hasInvoice,
      registered_by: expense.registeredBy,
      lines: lines ?? null,
    },
    p_lines: lines
      ? lines.map((l) => ({ ingredient_id: l.ingredientId, quantity: l.quantity, cost: l.cost }))
      : null,
  });
  if (error) throw new Error(error.message);

  expense.id = newId as string;
  return expense;
}

function rowToExpense(r: {
  id: string;
  ts: string;
  description: string;
  amount: number;
  supplier: string;
  origin: ExpenseOrigin;
  category: ExpenseCategory;
  has_invoice: boolean;
  registered_by: string;
  lines: Expense["lines"] | null;
}): Expense {
  return {
    id: r.id,
    ts: new Date(r.ts).getTime(),
    description: r.description,
    amount: Number(r.amount),
    supplier: r.supplier,
    origin: r.origin,
    category: r.category,
    hasInvoice: r.has_invoice,
    registeredBy: r.registered_by,
    lines: r.lines ?? undefined,
  };
}

export async function listExpensesForShift(shift: Shift): Promise<Expense[]> {
  const end = shift.closedAt ?? Date.now();
  const { data, error } = await supabase
    .from("expenses")
    .select("*")
    .gte("ts", new Date(shift.openedAt).toISOString())
    .lte("ts", new Date(end).toISOString());
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToExpense);
}

export async function listExpenses(limit = 30): Promise<Expense[]> {
  const { data, error } = await supabase.from("expenses").select("*").order("ts", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToExpense);
}

function rowToShift(r: { id: string; opened_at: string; closed_at: string | null; fund: number; opened_by: string }): Shift {
  return {
    id: r.id,
    openedAt: new Date(r.opened_at).getTime(),
    closedAt: r.closed_at ? new Date(r.closed_at).getTime() : null,
    fund: Number(r.fund),
    openedBy: r.opened_by,
  };
}

export async function getCurrentShift(): Promise<Shift | null> {
  const { data, error } = await supabase.from("shifts").select("*").is("closed_at", null).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToShift(data) : null;
}

export async function openShift(user: User, fund: number): Promise<Shift> {
  requirePerm(user, "corte");
  const current = await getCurrentShift();
  if (current) throw new Error("Ya hay un turno abierto.");
  const { data, error } = await supabase
    .from("shifts")
    .insert({ opened_at: new Date().toISOString(), fund, opened_by: user.name })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return rowToShift(data);
}

export async function shiftNumbers(shift: Shift) {
  const end = shift.closedAt ?? Date.now();
  const { data: salesData, error: eSales } = await supabase
    .from("sales")
    .select("*, sale_items(*)")
    .gte("ts", new Date(shift.openedAt).toISOString())
    .lte("ts", new Date(end).toISOString());
  if (eSales) throw new Error(eSales.message);
  const sales = (salesData ?? []).map((r) => rowToSale(r as SaleRow));
  const byMethod = (m: PaymentMethod) => sales.filter((s) => s.method === m).reduce((a, s) => a + (s.total - s.tip), 0);
  const cashSales = byMethod("efectivo");
  const expenses = await listExpensesForShift(shift);
  const cashExpenses = expenses.filter((e) => e.origin === "Caja del turno").reduce((a, e) => a + e.amount, 0);
  const tipCard = sales.filter((s) => s.method !== "efectivo").reduce((a, s) => a + s.tip, 0);
  const tipCash = sales.filter((s) => s.method === "efectivo").reduce((a, s) => a + s.tip, 0);
  const expected = shift.fund + cashSales + tipCash - cashExpenses - tipCard - tipCash;
  return {
    sales,
    expenses,
    cashSales,
    cardCredito: byMethod("tarjeta_credito"),
    cardDebito: byMethod("tarjeta_debito"),
    vales: byMethod("vales"),
    cashExpenses,
    tipCard,
    tipCash,
    expected: round2(expected),
    commission: round2(sales.reduce((a, s) => a + s.commission, 0)),
  };
}

export async function closeShift(user: User, counted: number): Promise<CashCount> {
  requirePerm(user, "corte");
  const shift = await getCurrentShift();
  if (!shift) throw new Error("No hay turno abierto.");
  const { expected } = await shiftNumbers(shift);
  const closedAt = Date.now();
  const count: CashCount = {
    shiftId: shift.id,
    closedAt,
    expected,
    counted,
    difference: round2(counted - expected),
    countedBy: user.name,
  };
  const { error } = await supabase.rpc("apply_close_shift", {
    p_shift_id: shift.id,
    p_cash_count: {
      closed_at: new Date(closedAt).toISOString(),
      expected: count.expected,
      counted: count.counted,
      difference: count.difference,
      counted_by: count.countedBy,
    },
  });
  if (error) throw new Error(error.message);
  return count;
}

export interface StaffConsumptionItemInput {
  productId: string;
  selected: SelectedModifier[];
  qty: number;
  note: string;
}

export async function registerStaffConsumption(
  user: User,
  employeeName: string,
  items: StaffConsumptionItemInput[],
): Promise<StaffConsumption> {
  requirePerm(user, "personal");
  const name = employeeName.trim();
  if (!name) throw new Error("Falta elegir quién comió.");
  if (items.length === 0) throw new Error("Agrega al menos un producto.");

  const ingredients = await fetchAllIngredients();
  const lines = items.map((it) => {
    const product = PRODUCTS.find((p) => p.id === it.productId);
    if (!product) throw new Error("Producto no encontrado.");
    return lineFor(ingredients, product, it.selected, it.qty, it.note);
  });

  const cost = round2(lines.reduce((a, i) => a + i.unitCost * i.qty, 0));
  const ts = Date.now();
  const record: StaffConsumption = {
    id: "",
    ts,
    employeeName: name,
    items: lines,
    cost,
    registeredBy: user.name,
  };
  const deltas = stockDeltasFor(lines, -1);

  const { data: newId, error } = await supabase.rpc("apply_staff_consumption", {
    p_record: {
      ts: new Date(ts).toISOString(),
      employee_name: name,
      cost,
      registered_by: user.name,
    },
    p_items: lines,
    p_deltas: deltas,
  });
  if (error) throw new Error(error.message);

  record.id = newId as string;
  return record;
}

export async function listStaffConsumptions(limit = 30): Promise<StaffConsumption[]> {
  const { data, error } = await supabase
    .from("staff_consumptions")
    .select("*")
    .order("ts", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    ts: new Date(r.ts).getTime(),
    employeeName: r.employee_name,
    items: r.items,
    cost: Number(r.cost),
    registeredBy: r.registered_by,
  }));
}

export async function listIngredients(): Promise<Ingredient[]> {
  const list = await fetchAllIngredients();
  return list.sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export interface IngredientPatch {
  cost?: number;
  supplier?: string;
  area?: Ingredient["area"];
  category?: Ingredient["category"];
  min?: number;
  stock?: number;
}

export async function updateIngredient(user: User, ingredientId: string, patch: IngredientPatch): Promise<Ingredient> {
  requirePerm(user, "inventario");
  const update: Record<string, unknown> = {};
  if (patch.cost !== undefined) update.cost = Math.max(0, patch.cost);
  if (patch.supplier !== undefined) update.supplier = patch.supplier;
  if (patch.area !== undefined) update.area = patch.area;
  if (patch.category !== undefined) update.category = patch.category;
  if (patch.min !== undefined) update.min = Math.max(0, patch.min);
  if (patch.stock !== undefined) update.stock = Math.max(0, patch.stock);
  const { data, error } = await supabase.from("ingredients").update(update).eq("id", ingredientId).select().maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Insumo no encontrado");
  return rowToIngredient(data);
}

export async function listIngredientsByArea(area: Ingredient["area"]): Promise<Ingredient[]> {
  const list = await fetchAllIngredients();
  return list.filter((i) => i.area === area).sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export interface PhysicalCountInput {
  ingredientId: string;
  counted: number;
}

export async function submitPhysicalCount(
  user: User,
  area: Ingredient["area"],
  counts: PhysicalCountInput[],
): Promise<PhysicalCount> {
  requirePerm(user, "conteo");
  const ingredients = await fetchAllIngredients();
  const lines = counts.map((c) => {
    const ing = ingredients.find((i) => i.id === c.ingredientId);
    if (!ing) throw new Error("Insumo no encontrado");
    const previousStock = ing.stock;
    const difference = round2(c.counted - previousStock);
    const differenceValue = round2(difference * ing.cost);
    return {
      ingredientId: ing.id,
      ingredientName: ing.name,
      unit: ing.unit,
      previousStock,
      countedStock: c.counted,
      difference,
      differenceValue,
    };
  });
  const ts = Date.now();
  const record: PhysicalCount = {
    id: "",
    ts,
    area,
    countedBy: user.name,
    lines,
  };
  const stockSets = lines.map((l) => ({ id: l.ingredientId, stock: Math.max(0, l.countedStock) }));

  const { data: newId, error } = await supabase.rpc("apply_physical_count", {
    p_record: { ts: new Date(ts).toISOString(), area, counted_by: user.name },
    p_lines: lines,
    p_stock_sets: stockSets,
  });
  if (error) throw new Error(error.message);

  record.id = newId as string;
  return record;
}

export async function listPhysicalCounts(limit = 10): Promise<PhysicalCount[]> {
  const { data, error } = await supabase
    .from("physical_counts")
    .select("*")
    .order("ts", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    ts: new Date(r.ts).getTime(),
    area: r.area,
    countedBy: r.counted_by,
    lines: r.lines,
  }));
}

export async function listIngredientsBySupplier(supplier: string): Promise<Ingredient[]> {
  const list = await fetchAllIngredients();
  return list.filter((i) => i.supplier === supplier).sort((a, b) => a.name.localeCompare(b.name, "es"));
}

function rowToPurchaseOrder(r: {
  id: string;
  folio: string;
  ts: string;
  supplier: string;
  status: PurchaseOrder["status"];
  created_by: string;
  lines: PurchaseOrderLine[];
  received_at: string | null;
  received_by: string | null;
}): PurchaseOrder {
  return {
    id: r.id,
    folio: r.folio,
    ts: new Date(r.ts).getTime(),
    supplier: r.supplier,
    status: r.status,
    createdBy: r.created_by,
    lines: r.lines,
    receivedAt: r.received_at ? new Date(r.received_at).getTime() : undefined,
    receivedBy: r.received_by ?? undefined,
  };
}

export async function createPurchaseOrder(
  user: User,
  supplier: string,
  lines: { ingredientId: string; quantity: number }[],
): Promise<PurchaseOrder> {
  requirePerm(user, "compras");
  const picked = lines.filter((l) => l.quantity > 0);
  if (picked.length === 0) throw new Error("Agrega al menos un insumo con cantidad.");

  const ingredients = await fetchAllIngredients();
  const orderLines: PurchaseOrderLine[] = picked.map((l) => {
    const ing = ingredients.find((i) => i.id === l.ingredientId);
    if (!ing) throw new Error("Insumo no encontrado.");
    return { ingredientId: ing.id, ingredientName: ing.name, unit: ing.unit, orderedQty: l.quantity };
  });

  const { data: folioValue, error: eFolio } = await supabase.rpc("next_counter", { p_name: "po_folio" });
  if (eFolio) throw new Error(eFolio.message);

  const { data, error } = await supabase
    .from("purchase_orders")
    .insert({
      folio: `OC-${folioValue}`,
      ts: new Date().toISOString(),
      supplier,
      status: "enviada",
      created_by: user.name,
      lines: orderLines,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return rowToPurchaseOrder(data);
}

export async function listPurchaseOrders(status?: PurchaseOrder["status"]): Promise<PurchaseOrder[]> {
  let query = supabase.from("purchase_orders").select("*").order("ts", { ascending: false });
  if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToPurchaseOrder);
}

export async function receivePurchaseOrder(
  user: User,
  orderId: string,
  received: { ingredientId: string; receivedQty: number; receivedCost: number }[],
  origin: ExpenseOrigin,
  hasInvoice: boolean,
): Promise<PurchaseOrder> {
  requirePerm(user, "compras");
  const { data: orderRow, error: eGet } = await supabase
    .from("purchase_orders")
    .select("*")
    .eq("id", orderId)
    .maybeSingle();
  if (eGet) throw new Error(eGet.message);
  if (!orderRow) throw new Error("Orden de compra no encontrada.");
  const order = rowToPurchaseOrder(orderRow);
  if (order.status !== "enviada") throw new Error("Esta orden ya fue recibida.");

  let total = 0;
  const finalLines: PurchaseOrderLine[] = order.lines.map((line) => {
    const r = received.find((x) => x.ingredientId === line.ingredientId);
    const receivedQty = r && r.receivedQty > 0 ? r.receivedQty : 0;
    const receivedCost = r && r.receivedCost > 0 ? r.receivedCost : 0;
    if (receivedQty > 0) total = round2(total + receivedCost);
    return { ...line, receivedQty, receivedCost };
  });

  const { error } = await supabase.rpc("apply_receive_purchase_order", {
    p_order_id: orderId,
    p_updates: finalLines.map((l) => ({
      ingredient_id: l.ingredientId,
      received_qty: l.receivedQty ?? 0,
      received_cost: l.receivedCost ?? 0,
    })),
    p_lines_to_store: finalLines,
    p_received_by: user.name,
    p_expense:
      total > 0
        ? {
            description: `Compra a ${order.supplier} (orden ${order.folio})`,
            amount: total,
            supplier: order.supplier,
            origin,
            category: "Insumos",
            has_invoice: hasInvoice,
            registered_by: user.name,
          }
        : null,
  });
  if (error) throw new Error(error.message);

  return {
    ...order,
    lines: finalLines,
    status: "recibida",
    receivedAt: Date.now(),
    receivedBy: user.name,
  };
}
