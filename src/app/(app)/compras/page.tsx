import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { can, listIngredients, listPurchaseOrders } from "@/lib/store";
import { SUPPLIERS } from "@/lib/seed";
import ComprasView from "@/components/compras-view";

export default async function ComprasPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  if (!can(user, "compras")) redirect("/sin-permisos");

  const ingredients = listIngredients().map((i) => ({ id: i.id, name: i.name, unit: i.unit, supplier: i.supplier }));

  return (
    <ComprasView
      suppliers={[...SUPPLIERS]}
      ingredients={ingredients}
      pendingOrders={listPurchaseOrders("enviada")}
      receivedOrders={listPurchaseOrders("recibida").slice(0, 15)}
    />
  );
}
