/**
 * El pedido del simulador «¿y si…?» de /operar (POST /api/operar/simular): Siete campos (ocho con `instanteYahoo`, diez con la punta, once con ambas): todas son texto y cortas; el saldo en el comisionista va siempre vacío (D-039) y el precio actual de trii Pro puede ir vacío. La cantidad y el precio se escriben como en la ficha («3.172», «4.613,27») y se convierten sin punto
 * flotante, con un tope de largo ANTES de BigInt y de Decimal. Lo que se convierte, el motor lo revisa otra vez (lado,
 * cantidad, precio y tenencia) y devuelve sus errores como datos. Un texto con el carácter nulo invalida el pedido. El pedido no guarda nada (guardarlo es de quien lo llama); `crudo` conserva lo recibido. Puro.
 */
import { Prisma } from "@prisma/client";
import { objetoConClaves } from "@/plan/edicion/comun";
import { leerEnteroEs, leerMontoEs } from "@/plan/importar/valores-es";
import { COMISIONISTAS, type Comisionista, type LadoSimulado, type OperacionSimulada } from "../simulador/tipos";
import { MAX_LARGO_NUMERO, PRECIO_MAX, precioOpcionalEs } from "./precio-es";
import { CLAVES_PRECIO_ESCRITO, CLAVE_PRECIO_ESCRITO, VALOR_PRECIO_ESCRITO } from "./marca-precio-escrito";
import { leerPunta, type LecturaPunta } from "./punta";

export const CLAVES_SIMULACION = ["instrumentoId", "lado", "cantidad", "precioLimite", "comisionista", "saldoComisionista", "precioActual"] as const;
export type CampoSimulacion = (typeof CLAVES_SIMULACION)[number];
/**
 * S-PUNTA · las tres claves OPCIONALES de la punta (compra y venta de trii, y su hora). El pedido es de siete claves o de diez (las siete más estas
 * tres, todas juntas): sin punta el cliente manda las siete de siempre. «Explicar con IA» sigue exigiendo solo las siete.
 */
export const CLAVES_PUNTA = ["puntaCompra", "puntaVenta", "puntaHora"] as const;

/**
 * D-038 · la clave OPCIONAL que apunta a la barra de Yahoo de la que salió el precio actual (instante UTC al minuto). Exige un precio actual escrito;
 * que exista o coincida lo decide el servidor después (si no, la fuente es «escrito»): aquí solo se valida el formato. Combinaciones: 7 a 12 claves (con la punta, el instante y la marca de E3b; la marca junto al instante es una forma válida pero se ignora).
 */
export const CLAVES_YAHOO = ["instanteYahoo"] as const;
const INSTANTE_YAHOO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/;
/** PostgreSQL no guarda el carácter nulo en un texto (22021): precedente en src/plan/edicion/comun.ts. */
const NULO = "\u0000";

export { MAX_LARGO_NUMERO };
/** El tope del precio actual de una acción que se escribe a mano: un millón de pesos (inclusive). */
export const PRECIO_ACTUAL_MAX = PRECIO_MAX;
/** Los ids de la base son cuid; el guion se admite para los de las pruebas. */
const ID = /^[a-z0-9-]{1,64}$/;
const LADOS: readonly LadoSimulado[] = ["COMPRAR", "VENDER"];

export interface PedidoSimulacion {
  readonly operacion: OperacionSimulada;
  readonly comisionista: Comisionista;
  /** D-039 · el saldo ya no se escribe: siempre null (la caja sale de A&V). La clave sigue en el pedido porque «Explicar con IA» exige las siete. */
  readonly saldo: null;
  /** El precio que el dueño ve en trii Pro (tiempo real) para la especie operada; null si lo dejó vacío (se usa el último cierre). No se guarda. */
  readonly precioActual: Prisma.Decimal | null;
  /** La punta escrita (leída, o ignorada con su motivo); sin la propiedad si no se escribió: el pedido de siete claves es el de siempre. */
  readonly punta?: LecturaPunta;
  /** El puntero a la barra de Yahoo (ya con formato válido y con precio actual escrito); sin la propiedad si no llegó. */
  readonly instanteYahoo?: string;
  /** E3b (a) · D1 · `true` solo si llegó la clave de la marca con el valor exacto «SI», hay un precio actual escrito y NO llegó `instanteYahoo`; sin la propiedad en cualquier otro caso. La decisión del cliente («lo escribió el dueño») no se confía: esta es la ÚNICA decisión; `recibidasDe` y la fila derivan de ella. */
  readonly precioEscritoPorDueno?: true;
  /** Las claves recibidas tal como llegaron: texto como texto; lo que no era texto, en su JSON. */
  readonly crudo: Readonly<Record<string, string>>;
}

export type LecturaSimulacion = { readonly ok: true; readonly valor: PedidoSimulacion } | { readonly ok: false; readonly campos: readonly CampoSimulacion[] };

const corto = (v: unknown): v is string => typeof v === "string" && v.length <= MAX_LARGO_NUMERO;

function cantidadDe(v: unknown): bigint | null {
  return corto(v) ? leerEnteroEs(v) : null;
}

function precioDe(v: unknown): Prisma.Decimal | null {
  const leido = corto(v) ? leerMontoEs(v) : null;
  return leido === null ? null : new Prisma.Decimal(leido);
}

/** D-039 · el saldo ya no se escribe: solo vacío o espacios (null); con contenido, undefined (el campo se rechaza). */
function saldoDe(v: unknown): null | undefined {
  return typeof v === "string" && v.length <= MAX_LARGO_NUMERO && v.trim() === "" ? null : undefined;
}

/**
 * Las siete claves, más cada subconjunto de los tres grupos opcionales (la punta, el instante de Yahoo y la marca «escrito por Jelk»): 7, 8, 9, 10, 11 o 12 claves. La marca sola o con cualquiera de los otros dos.
 */
const COMBINACIONES: readonly (readonly string[])[] = [[], CLAVES_PUNTA, CLAVES_YAHOO, [...CLAVES_PUNTA, ...CLAVES_YAHOO]].flatMap((otras) => [
  [...CLAVES_SIMULACION, ...otras],
  [...CLAVES_SIMULACION, ...otras, ...CLAVES_PRECIO_ESCRITO],
]);

const comoTexto = (v: unknown): string => (typeof v === "string" ? v : (JSON.stringify(v) ?? String(v)));

/** null si el cuerpo no es un objeto con las claves de una combinación válida (7 a 12), si algún texto lleva U+0000 o si `instanteYahoo` está mal o sin precio; si no, el pedido o los campos que no se pudieron leer. */
export function leerPedidoSimulacion(valor: unknown): LecturaSimulacion | null {
  const r = COMBINACIONES.reduce<Record<string, unknown> | null>((a, c) => a ?? objetoConClaves(valor, c), null);
  if (r === null) return null;
  if (Object.values(r).some((v) => typeof v === "string" && v.includes(NULO))) return null;
  const crudo = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, comoTexto(v)]));
  const instante = r["instanteYahoo"];
  if (Object.hasOwn(r, "instanteYahoo") && (typeof instante !== "string" || !INSTANTE_YAHOO.test(instante) || typeof r["precioActual"] !== "string" || r["precioActual"].trim() === "")) return null;
  const instrumentoId = typeof r["instrumentoId"] === "string" && ID.test(r["instrumentoId"]) ? r["instrumentoId"] : null;
  const lado = LADOS.find((l) => l === r["lado"]) ?? null;
  const cantidad = cantidadDe(r["cantidad"]);
  const precioLimite = precioDe(r["precioLimite"]);
  const comisionista = COMISIONISTAS.find((c) => c === r["comisionista"]) ?? null;
  const saldo = saldoDe(r["saldoComisionista"]);
  const precioActual = precioOpcionalEs(r["precioActual"]);
  const campos: CampoSimulacion[] = [
    ...(instrumentoId === null ? ["instrumentoId" as const] : []),
    ...(lado === null ? ["lado" as const] : []),
    ...(cantidad === null ? ["cantidad" as const] : []),
    ...(precioLimite === null ? ["precioLimite" as const] : []),
    ...(comisionista === null ? ["comisionista" as const] : []),
    ...(saldo === undefined ? ["saldoComisionista" as const] : []),
    ...(precioActual === undefined ? ["precioActual" as const] : []),
  ];
  if (instrumentoId === null || lado === null || cantidad === null || precioLimite === null || comisionista === null || saldo === undefined || precioActual === undefined) return { ok: false, campos };
  const punta = leerPunta(r["puntaCompra"], r["puntaVenta"], r["puntaHora"]);
  // E3b (a) · D1 · LA decisión de la marca, en un solo sitio: el valor EXACTO «SI», con un precio actual escrito y SIN `instanteYahoo` (con el instante el precio es de Yahoo: la marca se ignora). Todo lo demás deriva de este booleano.
  const escrito = r[CLAVE_PRECIO_ESCRITO] === VALOR_PRECIO_ESCRITO && precioActual !== null && typeof instante !== "string";
  return { ok: true, valor: { operacion: { instrumentoId, lado, cantidad, precioLimite }, comisionista, saldo, precioActual, ...(escrito ? { precioEscritoPorDueno: true as const } : {}), ...(punta === null ? {} : { punta }), ...(typeof instante === "string" ? { instanteYahoo: instante } : {}), crudo } };
}
