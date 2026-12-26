import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { can, costeoDashboard, listIngredients, listProductMargins } from "@/lib/store";
import { SUPPLIERS } from "@/lib/seed";
import InsumosView from "@/components/insumos-view";

export default async function InsumosPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  if (!can(user, "inventario")) redirect("/sin-permisos");

  return (
    <InsumosView
      ingredients={await listIngredients()}
      suppliers={SUPPLIERS}
      margins={await listProductMargins(user)}
      costeo={await costeoDashboard(user)}
    />
  );
}
