/** Arma lo que `leerCliente` necesita para un cliente, con sus parámetros vigentes y su llave, y lee. */
import { randomUUID } from "node:crypto";
import { FalloAntesDeLeer, type Cadencia } from "@/agente/leer";
import type { Reloj } from "@/agente/reloj";
import { crearAlmacenQueEncola } from "@/analisis/almacen-que-encola";
import { encolar } from "@/analisis/encolar";
import type { Llavero } from "@/cifrado/llavero";
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";
import { leerAjustesDeContador, leerAjustesDePausa } from "@/gasto/ajustes";
import { crearContador } from "@/gasto/contador";
import type { EnTransaccion } from "@/gasto/transaccion";
import { AJUSTES_DE_LECTURA, ESPERA_DE_CUENTA_MIN } from "@/lectura/ajustes";
import { abrirCifradorDeCliente } from "@/lectura/cifrar-publicacion";
import { leerCliente, type DepsCliente, type ResultadoCliente } from "@/lectura/leer-cliente";
import type { PiezaPermiso } from "@/lectura/permiso";
import { leerParametro } from "@/parametros/leer";
import type { Registro } from "@/registro/log";
import type { DependenciasX } from "@/x/transporte";

type Entorno = Readonly<Record<string, string | undefined>>;

export interface DepsLector {
  enCliente(cliente: string): EnTransaccion;
  permisoDe(cliente: string, llave: LlaveGuardada): PiezaPermiso;
  readonly llavero: Llavero;
  readonly x: DependenciasX;
  readonly reloj: Reloj;
  readonly registro: Registro;
  readonly entorno?: Entorno;
}

const MINUTO_MS = 60_000;
/** Más de lo que trae una lectura casi siempre; lo que quede lo encola el ciclo de borrar, cada minuto. */
const RECIEN_LEIDAS = 500;

export interface LlaveGuardada {
  readonly version: number;
  readonly sobre: unknown;
}

export class ErrorSinLlaveVigente extends ErrorMostrable {
  constructor() {
    super("El cliente no tiene una llave vigente.");
    this.name = "ErrorSinLlaveVigente";
  }
}

/** La vigente del cliente de la transacción. */
export async function leerLlave(tx: Transaccion): Promise<LlaveGuardada> {
  const [fila] = await tx.$queryRaw<LlaveGuardada[]>`
    SELECT version, sobre FROM llave_cliente WHERE sobre IS NOT NULL ORDER BY version DESC LIMIT 1`;
  if (!fila) throw new ErrorSinLlaveVigente();
  return fila;
}

const preparar = (entorno?: Entorno) => async (tx: Transaccion) => ({
  llave: await leerLlave(tx),
  zona: (await leerParametro(tx, "zona_horaria", entorno)).valor,
  retencionTextoHoras: (await leerParametro(tx, "retencion_texto_horas", entorno)).valor,
  contador: await leerAjustesDeContador(tx, entorno),
  pausa: await leerAjustesDePausa(tx, entorno),
});

/** Cada cuánto se lee a ese cliente y cuándo se le leyó por última vez. */
export const cadenciaDe = (d: Pick<DepsLector, "enCliente" | "entorno">) => (cliente: string): Promise<Cadencia> =>
  d.enCliente(cliente)(async (tx) => {
    const { valor } = await leerParametro(tx, "intervalo_lectura_min", d.entorno);
    const [fila] = await tx.$queryRaw<Array<{ marca_en: Date | null }>>`
      SELECT marca_en FROM lectura_fuente WHERE fuente = 'menciones'`;
    return { intervaloMs: valor * MINUTO_MS, ultimaEn: fila?.marca_en ?? null };
  });

/** Las menciones recién guardadas pasan a la cola sin esperar al minuto. */
export const encolarLeidas = (d: Pick<DepsLector, "enCliente" | "reloj">) => async (cliente: string): Promise<void> => {
  await d.enCliente(cliente)((tx) => encolar(tx, { ahora: d.reloj.ahora(), maximo: RECIEN_LEIDAS }));
};

/** Lo que hay que tener antes de llamar a X. Si falla, se dice que la lectura no empezó. */
async function armarLectura(d: DepsLector, clienteId: string, senal: AbortSignal): Promise<DepsCliente> {
  const ahora = (): Date => d.reloj.ahora();
  const enTransaccion = d.enCliente(clienteId);
  const p = await enTransaccion(preparar(d.entorno));
  const { registro } = d;
  return {
    almacen: crearAlmacenQueEncola({ clienteId, enTransaccion, ahora, zona: p.zona, registro }),
    cifrador: abrirCifradorDeCliente({ clienteId, ...p.llave, llavero: d.llavero }),
    permiso: d.permisoDe(clienteId, p.llave),
    ciclo: {
      ahora,
      registro,
      // Los relee en cada reserva: apretar un tope rige a mitad de la lectura.
      contador: crearContador({
        clienteId, enTransaccion, ahora, leerAjustes: (tx) => leerAjustesDeContador(tx, d.entorno),
      }),
      ajustes: {
        pausa: p.pausa,
        limiteDudosoMicroUsd: p.contador.limiteDudosoMicroUsd,
        diaDeCiclo: p.contador.diaDeCiclo,
        esperaCuentaMin: ESPERA_DE_CUENTA_MIN,
      },
    },
    ajustes: { ...AJUSTES_DE_LECTURA, retencionTextoHoras: p.retencionTextoHoras },
    x: { dependencias: d.x, senal },
    nuevoId: randomUUID,
  };
}

export function crearLectorDeCliente(d: DepsLector): (cliente: string, senal: AbortSignal) => Promise<ResultadoCliente> {
  return async (clienteId, senal) => {
    let lectura: DepsCliente;
    try {
      lectura = await armarLectura(d, clienteId, senal);
    } catch (error) {
      throw new FalloAntesDeLeer(error);
    }
    return leerCliente(lectura);
  };
}
