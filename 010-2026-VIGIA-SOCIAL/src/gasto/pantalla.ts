/**
 * Lo que la web muestra del gasto de X. Solo lee, con la transacción de la web: un ciclo que aún no se ha abierto se
 * calcula sin guardarlo.
 */
import type { Transaccion } from "@/db/con-cliente";
import { leerAjustesDeContador, leerAjustesDePausa } from "./ajustes";
import { cicloVigente, esDiaDeCiclo, primerCiclo } from "./ciclo-cobro";
import { dudosoDe, hayPrevioRegistradoAntes, ultimoCiclo, type CicloGuardado } from "./consultas";
import { leerEstadoDeLectura } from "./estado";
import { frenado, modoDe, type Modo } from "./freno";
import { AVISO_SOLO_GASTO_DE_VIGIA, MENSAJE_SIN_GASTO_PREVIO } from "./mensajes";
import type { EstadoPausa } from "./pausa";

export interface GastoParaPantalla {
  readonly topeMicroUsd: number;
  /** `null`: falta el día de inicio del ciclo. */
  readonly ciclo: CicloGuardado | null;
  readonly pausa: EstadoPausa;
  readonly frenoPuesto: boolean;
  readonly modo: Modo;
  readonly aviso: string | null;
  readonly limite: typeof AVISO_SOLO_GASTO_DE_VIGIA;
}

export interface OpcionesPantalla {
  readonly ahora: Date;
  readonly entorno?: Readonly<Record<string, string | undefined>>;
}

async function cicloQueSeVe(tx: Transaccion, ahora: Date, dia: number): Promise<CicloGuardado> {
  const ultimo = await ultimoCiclo(tx);
  const vigente = ultimo ? cicloVigente(ultimo, ahora, dia) : primerCiclo(ahora, dia);
  if (ultimo && vigente.inicio.getTime() === ultimo.inicio.getTime()) return ultimo;
  const previo = (await hayPrevioRegistradoAntes(tx, vigente.inicio)) ? 0 : null;
  return Object.freeze({ inicio: vigente.inicio, fin: vigente.fin, totalMicroUsd: 0, previoMicroUsd: previo });
}

export async function leerGastoParaPantalla(tx: Transaccion, o: OpcionesPantalla): Promise<GastoParaPantalla> {
  const entorno = o.entorno ?? process.env;
  const a = await leerAjustesDeContador(tx, entorno);
  const pausa = await leerAjustesDePausa(tx, entorno);
  const ciclo = esDiaDeCiclo(a.diaDeCiclo) ? await cicloQueSeVe(tx, o.ahora, a.diaDeCiclo) : null;
  const estado = await leerEstadoDeLectura(tx);
  const dudoso = await dudosoDe(tx, o.ahora);
  return Object.freeze({
    topeMicroUsd: a.topeMicroUsd,
    ciclo,
    pausa: estado.pausa,
    frenoPuesto: frenado(dudoso, a.limiteDudosoMicroUsd),
    modo: modoDe(estado, dudoso, o.ahora, { pausa, limiteDudosoMicroUsd: a.limiteDudosoMicroUsd }),
    aviso: ciclo && ciclo.previoMicroUsd === null ? MENSAJE_SIN_GASTO_PREVIO : null,
    limite: AVISO_SOLO_GASTO_DE_VIGIA,
  });
}
