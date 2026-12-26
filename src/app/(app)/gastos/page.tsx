import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { can, listExpenses, listIngredients } from "@/lib/store";
import GastosView from "@/components/gastos-view";

export default async function GastosPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  if (!can(user, "gastos")) redirect("/sin-permisos");

  const expenses = await listExpenses(30);
  const ingredients = (await listIngredients()).map((i) => ({ id: i.id, name: i.name, unit: i.unit }));

  return <GastosView expenses={expenses} ingredients={ingredients} />;
}
