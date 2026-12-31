/** El agente pregunta qué cuenta entró: una fila por ronda, un envío y una sola reserva de gasto. */
import { esDiaDeCiclo } from "@/gasto/ciclo-cobro";
import { ErrorXConfiguracion, ErrorXSinCreditos, ErrorXSinSaldo } from "@/x/errores";
import { quienEntro } from "@/x/leer";
import type { FalloIdentificacion, FilaConPermiso } from "./almacen";
import { claseDe } from "./comun";
import type { DepsIdentificar } from "./deps";
import type { CuentaX } from "./tipos";

type Respuesta = { readonly cuenta: CuentaX } | { readonly fallo: FalloIdentificacion };

function falloDe(error: unknown): FalloIdentificacion {
  if (error instanceof ErrorXSinSaldo || error instanceof ErrorXSinCreditos) return "sin_saldo";
  return error instanceof ErrorXConfiguracion ? "sin_configurar" : "reintentar";
}

async function preguntar(d: DepsIdentificar, fila: FilaConPermiso): Promise<Respuesta> {
  try {
    const { acceso } = d.cifrador.abrirPermiso(fila.id, fila.permisoSobre);
    // Sin cuenta propia todavía: se reserva con la tarifa alta.
    const lector = {
      token: acceso,
      contador: d.contador.para("normal"),
      dependencias: d.x,
      ajustes: { ...d.ajustesX, intentos: 1 },
    };
    const { id, usuario, nombre } = await quienEntro(lector);
    return { cuenta: { id, usuario, nombre } };
  } catch (error) {
    d.registro.warn("no se pudo saber qué cuenta de X entró", { error: claseDe(error) });
    return { fallo: falloDe(error) };
  }
}

export async function identificar(d: DepsIdentificar): Promise<void> {
  const turno = d.nuevoId();
  const fila = await d.almacen.tomarIdentificacion(turno);
  if (!fila) return;
  if (!d.app || !esDiaDeCiclo(d.diaDeCiclo)) {
    d.registro.warn("faltan las llaves de la app de X o el día de ciclo: no se llama a X");
    return d.almacen.terminarIdentificacion(turno, "sin_configurar");
  }
  const r = await preguntar(d, fila);
  if ("fallo" in r) return d.almacen.terminarIdentificacion(turno, r.fallo);
  await d.almacen.guardarCuenta(turno, r.cuenta);
}
