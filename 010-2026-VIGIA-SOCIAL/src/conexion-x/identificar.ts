/** El agente pregunta qué cuenta entró: una fila por ronda, un envío y una sola reserva de gasto. */
import { esDiaDeCiclo } from "@/gasto/ciclo-cobro";
import {
  ErrorXConfiguracion,
  ErrorXLimite,
  ErrorXSinCreditos,
  ErrorXSinPermiso,
  ErrorXSinSaldo,
} from "@/x/errores";
import { quienEntro } from "@/x/leer";
import type { FalloIdentificacion, FilaConPermiso } from "./almacen";
import { abrirDeFila } from "./cifrar-permiso";
import { claseDe, conReintentos, exigirMismoCliente, ESPERAS_GUARDADO_MS } from "./comun";
import type { DepsIdentificar } from "./deps";
import type { CuentaX } from "./tipos";

type Respuesta =
  | { readonly cuenta: CuentaX }
  | { readonly fallo: FalloIdentificacion; readonly volverEn?: Date };

function falloDe(error: unknown): Extract<Respuesta, { fallo: FalloIdentificacion }> {
  if (error instanceof ErrorXSinSaldo || error instanceof ErrorXSinCreditos) return { fallo: "sin_saldo" };
  if (error instanceof ErrorXConfiguracion) return { fallo: "sin_configurar" };
  // Con los permisos concedidos no va a cambiar: repetir solo gasta.
  if (error instanceof ErrorXSinPermiso) return { fallo: "no_se_supo_la_cuenta" };
  return { fallo: "reintentar", volverEn: error instanceof ErrorXLimite ? error.volverEn : undefined };
}

async function preguntar(d: DepsIdentificar, fila: FilaConPermiso): Promise<Respuesta> {
  try {
    // Sin gasto previo el contador no concede nada: no es falta de saldo, es que falta configurarlo.
    if ((await d.contador.previoDelCiclo(d.x.ahora())) === null) {
      d.registro.warn("no está registrado el gasto previo del ciclo: no se llama a X");
      return { fallo: "sin_configurar" };
    }
    const { acceso } = abrirDeFila(d.cifrador, fila);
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
    return falloDe(error);
  }
}

export async function identificar(d: DepsIdentificar): Promise<void> {
  exigirMismoCliente(d.almacen, d.cifrador, d.contador);
  const turno = d.nuevoId();
  const fila = await d.almacen.tomarIdentificacion(turno);
  if (!fila) return;
  if (!d.app || !esDiaDeCiclo(d.diaDeCiclo)) {
    d.registro.warn("faltan las llaves de la app de X o el día de ciclo: no se llama a X");
    return d.almacen.terminarIdentificacion(turno, "sin_configurar");
  }
  const r = await preguntar(d, fila);
  if ("fallo" in r) return d.almacen.terminarIdentificacion(turno, r.fallo, r.volverEn);
  // La pregunta ya se pagó: perder la respuesta obliga a repetirla.
  await conReintentos(
    d,
    ESPERAS_GUARDADO_MS,
    () => d.almacen.guardarCuenta(turno, r.cuenta),
    (error) => d.registro.warn("no se pudo guardar la cuenta de X", { error: claseDe(error) }),
  );
}
