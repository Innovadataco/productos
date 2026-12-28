/**
 * Argumentos de scripts/registrar-comision-dividendos.ts (INV-SPEC-28, F3). Puros y estrictos: se leen ANTES de abrir el
 * archivo y la base, así que lo que no se reconoce sale con 2 sin tocar nada. Dos formas:
 *   --archivo <neto-real.csv> --email <correo-del-dueño> [--aplicar]
 *   --deshacer --carga <id de la carga> --email <correo-del-dueño> [--aplicar]
 * - Cada opción una sola vez; nada suelto; ni `--`; la ruta nunca empieza por «-» y termina en .csv.
 * - El correo pasa por src/cli/correo.ts; la carga es un id de la base (minúsculas y dígitos). Sin --aplicar es ensayo.
 * - Los códigos nunca repiten lo que se escribió (la ruta, el correo o el id).
 */
import { correoDeCli } from "../../cli/correo";
import { leerConParseArgs } from "../../cli/opciones";
import { fallo, type OpcionesSalida, type SalidaCli } from "../../datos-oficiales/registro/reporte";

const LO_QUE_HACE = [
  "  Registra el neto real que Trii paga de cada dividendo ya cargado, del CSV del dueño:",
  "  fecha,nemotecnico,neto,fuente (fecha de pago AAAA-MM-DD; fuente APP_TRII; neto con punto, sin miles, > 0 y ≤ lo del archivo).",
  "  La diferencia con el valor del archivo entra a la caja como ajuste COMISION_DIVIDENDO_TRII; se suma lo ya ajustado (el",
  "  estimado del importador incluido), así que repetir el mismo CSV no escribe nada. Sin dividendo para esa fecha y especie,",
  "  la fila se omite: este comando nunca crea un dividendo. Un real ya cargado que difiere (REAL_DIVERGENTE) rechaza el archivo:",
  "  primero --deshacer --carga <id> (compensa los ajustes de esa carga, sin borrar nada) y después el CSV corregido.",
  "  Sin --aplicar es ensayo: valida y cuenta, no escribe nada.",
];

const SALIDAS = "  Salida: 0 bien · 1 error de la base o del cifrado · 2 uso o archivo ilegible · 3 rechazado (no escribió nada).";

export const USO_COMISION = [
  "Uso: npx tsx scripts/registrar-comision-dividendos.ts --archivo <neto-real.csv> --email <correo-del-dueño> [--aplicar]",
  "       npx tsx scripts/registrar-comision-dividendos.ts --deshacer --carga <id> --email <correo-del-dueño> [--aplicar]",
  ...LO_QUE_HACE,
  SALIDAS,
].join("\n");

export const USO_VIA_B_COMISION = [
  "Uso (vía B, §11 del runbook): el CSV va en el sobre; la cabecera privada lleva --email y el correo del dueño, y --aplicar",
  "  para escribir (sin él, ensayo):",
  "  scripts/armar-sobre.sh <cabecera> <neto-real.csv> | ssh <vps> <raíz>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh registrar-comision-dividendos",
  "  Para deshacer una carga (sin archivo; la cabecera lleva --email, --carga <id> y --aplicar):",
  "  scripts/armar-sobre.sh <cabecera> | ssh <vps> <raíz>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh deshacer-comision-dividendos",
  ...LO_QUE_HACE,
  SALIDAS,
].join("\n");

export type CodigoArgumentosComision =
  | "ARGUMENTOS_INVALIDOS"
  | "OPCION_REPETIDA"
  | "FALTA_ARCHIVO"
  | "ARCHIVO_NO_CSV"
  | "FALTA_EMAIL"
  | "EMAIL_INVALIDO"
  | "FALTA_CARGA"
  | "CARGA_INVALIDA";

export type ArgumentosComision =
  | { readonly ok: true; readonly operacion: "REGISTRAR"; readonly archivo: string; readonly email: string; readonly aplicar: boolean }
  | { readonly ok: true; readonly operacion: "DESHACER"; readonly cargaId: string; readonly email: string; readonly aplicar: boolean }
  | { readonly ok: false; readonly codigo: CodigoArgumentosComision };

const OPCIONES = { archivo: { type: "string" }, email: { type: "string" }, carga: { type: "string" }, deshacer: { type: "boolean" }, aplicar: { type: "boolean" } } as const;
/** El id de una carga de la base (cuid: minúsculas y dígitos). */
const CARGA_RE = /^[a-z0-9]{8,40}$/;

const no = (codigo: CodigoArgumentosComision): ArgumentosComision => ({ ok: false, codigo });

export function leerArgumentosComision(argv: readonly string[]): ArgumentosComision {
  const r = leerConParseArgs(argv, OPCIONES);
  if (!r) return no("ARGUMENTOS_INVALIDOS");
  if (r.repetidas.length > 0) return no("OPCION_REPETIDA");
  const { archivo, email, carga, deshacer, aplicar } = r.valores;
  if (deshacer === true) return leerDeshacer(archivo, carga, email, aplicar === true);
  if (carga !== undefined) return no("ARGUMENTOS_INVALIDOS");
  if (archivo === undefined || /^\s*$/.test(archivo)) return no("FALTA_ARCHIVO");
  if (archivo.startsWith("-")) return no("ARGUMENTOS_INVALIDOS");
  if (!archivo.toLowerCase().endsWith(".csv")) return no("ARCHIVO_NO_CSV");
  if (email === undefined) return no("FALTA_EMAIL");
  const correo = correoDeCli(email);
  return correo ? { ok: true, operacion: "REGISTRAR", archivo, email: correo, aplicar: aplicar === true } : no("EMAIL_INVALIDO");
}

function leerDeshacer(archivo: string | undefined, carga: string | undefined, email: string | undefined, aplicar: boolean): ArgumentosComision {
  if (archivo !== undefined) return no("ARGUMENTOS_INVALIDOS");
  if (carga === undefined) return no("FALTA_CARGA");
  if (!CARGA_RE.test(carga)) return no("CARGA_INVALIDA");
  if (email === undefined) return no("FALTA_EMAIL");
  const correo = correoDeCli(email);
  return correo ? { ok: true, operacion: "DESHACER", cargaId: carga, email: correo, aplicar } : no("EMAIL_INVALIDO");
}

/** Uso inválido: 2, con el código y la ayuda (la de la vía B en producción: sin `npx tsx`). */
export function salidaUsoComision(codigo: CodigoArgumentosComision, o: OpcionesSalida): SalidaCli {
  return fallo(o, 2, [`❌ argumentos · ${codigo}`, o.produccion ? USO_VIA_B_COMISION : USO_COMISION]);
}
