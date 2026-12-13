/**
 * D-039 fase 1 · las claves del plan que la fila guardada del DUEÑO ya NO trae (veredicto-v3). Una sola fuente de verdad: lo que se guarda es lo mismo que recibe
 * el dueño, y esa respuesta ya no las arma (no se calculan para esconderlas). Esta lista la usan la prueba unitaria y la e2e: la fila v3 no trae NINGUNA (ausencia) y la
 * fila v2 ficticia (tests/e2e/apoyo/simulacion-vieja.ficticio.ts) SÍ las trae, y `clavesDelPlanEn` las detecta (el control positivo). Puro.
 *
 * Origen de cada clave, con su archivo:línea de la base 0fea575a9:
 * - `tecnica.reglas`: las reglas del plan que toca la orden («Su regla de … dice»), src/app/operar/serializar-simulacion.ts:124.
 * - `practica.suPlan`: «Su plan dice» y su alerta, src/app/operar/practico/vista.ts:267 (tipo en src/app/operar/practico/tipos.ts:56).
 * - `practica.datos.fuentes.lineas` con «Plan vigente desde …»: la versión del plan, src/app/operar/practico/vista.ts:155.
 * - (no es una clave: se filtra) `practica.dondeMirar` sin los cambios de regla (REGLA_TOCADA, REGLA_EN_EL_NIVEL, REGLA_DISTANCIA): ni su cuenta («y N más») ni su texto vacío, src/app/operar/practico/donde-mirar.ts:20 y :149-158.
 * - `tecnica.decision.veredicto`: el SÍ, NO o ESPERAR con sus motivos, el plazo mínimo y el umbral de 50 %, src/app/operar/decision/vista.ts:355-365 (v2).
 * - `tecnica.decision.secciones[clave = "plan"]`: el estado del plan y el mínimo por orden (MONTO_ORDEN_BAJO), src/app/operar/decision/vista.ts:342 (v2).
 * - `versiones.plan` (F1): la versión del plan con que se calculó; la v3 del dueño la guarda en null (src/operar/guardadas/simular-y-guardar.ts, `plan: null`).
 * - `tecnica.analisis.frases[Su plan]`: la frase «Su plan para esta especie: …» (src/operar/analisis/texto.ts:123), que la v3 del dueño no arma (`sinPlan`).
 * - `practica.dondeMirar`: un ítem cuyo texto nombra la regla de un plan, la cuenta «y N más» cuando solo puede ser de reglas (menos ítems a la vista que el máximo) y el vacío «solo reglas».
 */
export const CLAVES_DEL_PLAN = [
  "versiones.plan",
  "tecnica.reglas",
  "tecnica.analisis.frases[Su plan]",
  "tecnica.decision.veredicto",
  "tecnica.decision.secciones[plan]",
  "practica.suPlan",
  "practica.datos.fuentes.lineas[Plan vigente desde]",
  "practica.dondeMirar.items[regla]",
  "practica.dondeMirar.mas[reglas]",
  "practica.dondeMirar.vacio[solo reglas]",
] as const;
export type ClaveDelPlan = (typeof CLAVES_DEL_PLAN)[number];

/** Estos dos textos son los de src/app/operar/practico/donde-mirar.ts (la prueba unitaria los compara); aquí no se importan para que este módulo siga puro y sin dependencias. */
const MAX_ITEMS_A_LA_VISTA = 3;
const VACIO_SOLO_REGLAS = "Fuera de las reglas de su plan, ninguna medida cambia de nivel con esta operación";
const LINEA_DEL_PLAN = /plan vigente desde|sin plan vigente/i;
const FRASE_DEL_PLAN = /su plan para esta especie/i;
const ITEM_DE_REGLA = /nivel de la regla de|regla de su plan|su regla de/i;

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const hijo = (v: unknown, clave: string): unknown => (esObjeto(v) ? v[clave] : undefined);
const tiene = (v: unknown, clave: string): boolean => esObjeto(v) && Object.hasOwn(v, clave);
const lista = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);
const textos = (v: unknown): readonly string[] => lista(v).filter((x): x is string => typeof x === "string");

/**
 * Lo que mira: el `resultado` guardado y, con él, las `versiones`. Se puede pasar la fila entera (`{ resultado, versiones }`) o las dos partes (`resultado`, `versiones`);
 * con solo el `resultado` no se mira `versiones.plan`.
 */
export function clavesDelPlanEn(filaOResultado: unknown, versionesAparte?: unknown): readonly ClaveDelPlan[] {
  const esFila = esObjeto(filaOResultado) && tiene(filaOResultado, "resultado");
  const resultado = esFila ? hijo(filaOResultado, "resultado") : filaOResultado;
  const versiones = esFila ? hijo(filaOResultado, "versiones") : versionesAparte;
  const practica = hijo(resultado, "practica");
  const tecnica = hijo(resultado, "tecnica");
  const decision = hijo(tecnica, "decision");
  const donde = hijo(practica, "dondeMirar");
  const items = lista(hijo(donde, "items"));
  const presentes: readonly [ClaveDelPlan, boolean][] = [
    ["versiones.plan", hijo(versiones, "plan") != null],
    ["tecnica.reglas", tiene(tecnica, "reglas")],
    ["tecnica.analisis.frases[Su plan]", textos(hijo(hijo(tecnica, "analisis"), "frases")).some((f) => FRASE_DEL_PLAN.test(f))],
    ["tecnica.decision.veredicto", tiene(decision, "veredicto")],
    ["tecnica.decision.secciones[plan]", lista(hijo(decision, "secciones")).some((s) => hijo(s, "clave") === "plan")],
    ["practica.suPlan", tiene(practica, "suPlan")],
    ["practica.datos.fuentes.lineas[Plan vigente desde]", textos(hijo(hijo(hijo(practica, "datos"), "fuentes"), "lineas")).some((l) => LINEA_DEL_PLAN.test(l))],
    ["practica.dondeMirar.items[regla]", items.some((i) => typeof hijo(i, "frase") === "string" && ITEM_DE_REGLA.test(hijo(i, "frase") as string))],
    ["practica.dondeMirar.mas[reglas]", typeof hijo(donde, "mas") === "string" && items.length < MAX_ITEMS_A_LA_VISTA],
    ["practica.dondeMirar.vacio[solo reglas]", hijo(donde, "vacio") === VACIO_SOLO_REGLAS],
  ];
  return presentes.filter(([, hay]) => hay).map(([clave]) => clave);
}
