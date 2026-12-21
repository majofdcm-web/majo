/**
 * Declara qué grupos de modificadores solo cuentan si antes se eligió cierta
 * opción en otro grupo "disparador" (ej. el tamaño del frappé solo aplica si
 * el estilo elegido fue "Frappé"). Si el grupo disparador no existe en el
 * producto actual, el grupo dependiente se considera activo siempre.
 *
 * Se usa tanto en el modal de producto (qué grupos mostrar) como en el
 * servidor (qué grupos contar en la selección por defecto).
 */
export interface GroupDependency {
  dependent: string;
  driver: string;
  show: string[];
}

export const GROUP_DEPENDENCIES: GroupDependency[] = [
  { dependent: "comboCaliente", driver: "combo", show: ["Combo (+$60)"] },
  { dependent: "comboFrio", driver: "combo", show: ["Combo (+$60)"] },

  { dependent: "lecheYTamCafeCapuchino", driver: "estiloCafeCapuchino", show: ["Caliente", "Frío"] },
  { dependent: "tamFrappeCapuchino", driver: "estiloCafeCapuchino", show: ["Frappé"] },

  { dependent: "lecheYTamMochaNormal", driver: "estiloCafeMocha", show: ["Caliente", "Frío"] },
  { dependent: "tamFrappeMocha", driver: "estiloCafeMocha", show: ["Frappé"] },

  { dependent: "lecheYTamMochaBlanco", driver: "estiloCafeMochaBlanco", show: ["Caliente", "Frío"] },
  { dependent: "tamFrappeBlanco", driver: "estiloCafeMochaBlanco", show: ["Frappé"] },

  { dependent: "lecheYTamChocolate", driver: "estiloChocolate", show: ["Caliente", "Frío"] },
  { dependent: "tamFrappeChocolate", driver: "estiloChocolate", show: ["Frappé"] },

  { dependent: "lecheYTamMatcha", driver: "estiloMatcha", show: ["Caliente", "Frío"] },
  { dependent: "tamFrappeMatcha", driver: "estiloMatcha", show: ["Frappé"] },

  { dependent: "lecheYTamCajetaLatte", driver: "estiloCajetaLatte", show: ["Caliente", "Frío"] },
  { dependent: "tamFrappeCajeta", driver: "estiloCajetaLatte", show: ["Frappé"] },

  { dependent: "lecheYTamTaro", driver: "estiloTaro", show: ["Caliente", "Frío"] },
  { dependent: "tamFrappeTaro", driver: "estiloTaro", show: ["Frappé"] },
];

/**
 * true si el grupo `groupId` debe contar, dado qué otros grupos tiene este
 * producto (`availableGroupIds`) y cuál es la selección actual de cada grupo
 * disparador (`firstSelected`).
 */
export function isGroupActive(
  groupId: string,
  availableGroupIds: Set<string>,
  firstSelected: (driverGroupId: string) => string | undefined,
): boolean {
  const rules = GROUP_DEPENDENCIES.filter((r) => r.dependent === groupId && availableGroupIds.has(r.driver));
  if (rules.length === 0) return true;
  return rules.some((r) => r.show.includes(firstSelected(r.driver) ?? ""));
}
