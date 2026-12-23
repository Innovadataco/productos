/**
 * El formulario /edicion/decretos → el camino único (D1, R3): lee el pedido con las reglas del CSV (formulario.ts), resuelve
 * la especie a una ACCIÓN registrada (nunca crea instrumentos), y llama `guardarDecretos` con el autor (que sale de la
 * sesión) y la versión de partida de cada cuota, y le pasa el recálculo de los esperados (`recalcularTrasDecreto`, con import ESTÁTICO: así el
 * candado de escrituras ve ruta → registrar → recalcular). No escribe nada por su cuenta: todo pasa por guardar.ts (candado
 * tests/unit/datos-oficiales/decretos/camino-unico.test.ts).
 * - INVALIDO: un dato que no cumple (campo y código, nunca el valor) o una anulación sin decreto → 422.
 * - CONFLICTO: otra pestaña o carga se adelantó (CONFLICTO_CONCURRENTE) o la cadena guardada está rota (CADENA_ROTA) → 409.
 * - Sin cambios, no se escribe nada (SIN_CAMBIOS).
 */
import type { PrismaClient } from "@prisma/client";
import { obtenerLlavero, type Llavero } from "../../cifrado/llavero";
import type { ErrorCampo } from "../../plan/errores";
import { fechaEnBogota } from "../../precios/horario";
import { camposDeHallazgos, leerFormulario, sha256Pedido, type PedidoDecreto } from "./formulario";
import type { Hallazgo } from "../registro/hallazgos";
import { claveDecreto, guardarDecretos, type CodigoDecretos, type ConteosDecretos, type DecretoResuelto } from "./guardar";
import { AMBIGUA, resolverAcciones } from "./importar";
import { recalcularTrasDecreto } from "./recalcular-tras";

export const NOMBRE_FORMULARIO = "formulario-decretos";

export type ResultadoRegistrar =
  | { readonly estado: "APLICADO" | "SIN_CAMBIOS"; readonly conteos: ConteosDecretos }
  | { readonly estado: "INVALIDO"; readonly campos: readonly ErrorCampo[] }
  | { readonly estado: "CONFLICTO"; readonly codigo: "CONFLICTO_CONCURRENTE" | "CADENA_ROTA" | "CLAVE_OCUPADA" };

export interface OpcionesRegistrar {
  /** El dueño de la sesión: autor de cada versión y de la carga. */
  readonly autorId: string;
  readonly llavero?: Llavero;
  /** Reloj (pruebas); por defecto, ahora. Un anuncio posterior a hoy en Bogotá se rechaza. */
  readonly ahora?: Date;
}

const invalido = (campo: string, codigo: string): ResultadoRegistrar => ({ estado: "INVALIDO", campos: [{ campo, codigo }] });
const PRIMERA_LINEA = 2;

export async function registrarDecreto(db: PrismaClient, pedido: PedidoDecreto, o: OpcionesRegistrar): Promise<ResultadoRegistrar> {
  const llavero = o.llavero ?? obtenerLlavero();
  const lectura = leerFormulario(pedido, fechaEnBogota(o.ahora ?? new Date()));
  if (!lectura.ok) return { estado: "INVALIDO", campos: camposDeHallazgos(lectura.hallazgos, pedido) };
  const especie = lectura.filas[0]!.decreto.especie;
  const instrumentoId = (await resolverAcciones(db, [especie])).get(especie);
  if (instrumentoId === undefined || instrumentoId === AMBIGUA) return invalido("especie", instrumentoId === AMBIGUA ? "ESPECIE_AMBIGUA" : "ESPECIE_NO_REGISTRADA");
  const resueltos: DecretoResuelto[] = lectura.filas.map((fila) => ({ fila, instrumentoId }));
  const esperadas = new Map(resueltos.map((r, i) => [claveDecreto(instrumentoId, r.fila.decreto.tipo, r.fila.decreto.fechaAnuncio, r.fila.decreto.cuota), pedido.cuotas[i]!.versionBase]));
  const r = await guardarDecretos(db, {
    usuarioId: o.autorId, sha256: sha256Pedido(pedido), resueltos, llavero, esperadas, recalcular: recalcularTrasDecreto, origen: { nombreArchivo: NOMBRE_FORMULARIO, registradoPorId: o.autorId },
  });
  if (r.estado !== "RECHAZADO") return { estado: r.estado, conteos: r.conteos };
  const choque = r.hallazgos.find((h) => h.codigo === "CONFLICTO_CONCURRENTE" || h.codigo === "CADENA_ROTA" || h.codigo === "CLAVE_OCUPADA");
  if (choque) return { estado: "CONFLICTO", codigo: choque.codigo as "CONFLICTO_CONCURRENTE" | "CADENA_ROTA" | "CLAVE_OCUPADA" };
  return { estado: "INVALIDO", campos: sinRepetidos(r.hallazgos.map((h) => campoDelRechazo(h, pedido))) };
}

/** La referencia es una sola por decreto: si la rechazan varias cuotas, el campo sale una vez. */
function sinRepetidos(campos: readonly ErrorCampo[]): ErrorCampo[] {
  return campos.filter((c, i) => campos.findIndex((o) => o.campo === c.campo && o.codigo === c.codigo) === i);
}

/** Cada código de RECHAZO del camino único con su campo; uno nuevo sin mapa no cae en silencio en el campo de la anulación. */
function campoDelRechazo(h: Hallazgo, pedido: PedidoDecreto): ErrorCampo {
  const codigo = h.codigo as CodigoDecretos;
  switch (codigo) {
    case "ANULACION_SIN_DECRETO":
      return { campo: `cuota${pedido.cuotas[h.linea - PRIMERA_LINEA]?.cuota ?? 0}.anulada`, codigo };
    case "MONEDA_MEZCLADA":
      return { campo: "moneda", codigo };
    case "REFERENCIA_FUERA_DEL_EMISOR":
    case "EMISOR_SIN_DOMINIO":
      return { campo: "referencia", codigo };
    case "CONFLICTO_CONCURRENTE":
    case "CADENA_ROTA":
    case "CLAVE_OCUPADA":
      return { campo: "cuerpo", codigo };
    default: {
      const sinMapa: never = codigo;
      throw new Error(`código de rechazo sin mapa: ${String(sinMapa)}`);
    }
  }
}
