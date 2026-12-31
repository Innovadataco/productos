/** Ciclo completo con reloj propio, contador y estado en memoria. Todo inventado. */
import type { AjustesCiclo, DepsCiclo } from "@/gasto/ciclo";
import type { EstadoCiclo } from "@/gasto/freno";
import { crearContadorMemoria } from "./contador-memoria";

export const INICIO = new Date("2030-01-02T00:00:00.000Z");
export const PASO_MIN = 5;

export const AJUSTES: AjustesCiclo = Object.freeze({
  pausa: Object.freeze({ fallas: 3, inicialMin: 30, maximaMin: 360 }),
  limiteDudosoMicroUsd: 500_000,
  esperaCuentaMin: 30,
  diaDeCiclo: 7,
});

export const SIN_FRENO = 1_000_000_000;

export interface OpcionesMontaje {
  readonly ajustes?: Partial<AjustesCiclo>;
  readonly topeMicroUsd?: number;
  readonly estado?: EstadoCiclo;
  readonly gastoPrevio?: number | null;
  readonly topePropioMicroUsd?: number;
}

export function montarCiclo(o: OpcionesMontaje = {}) {
  let minuto = 0;
  const ahora = () => new Date(INICIO.getTime() + minuto * 60_000);
  const ajustes: AjustesCiclo = { ...AJUSTES, ...o.ajustes };
  const memoria = crearContadorMemoria({
    ahora,
    topeMicroUsd: o.topeMicroUsd ?? 22_000_000,
    limiteDudosoMicroUsd: ajustes.limiteDudosoMicroUsd,
    diaDeCiclo: () => ajustes.diaDeCiclo ?? 7,
    gastoPrevio: o.gastoPrevio,
    topePropioMicroUsd: o.topePropioMicroUsd === undefined ? undefined : () => o.topePropioMicroUsd!,
  });
  let estado: EstadoCiclo = o.estado ?? { pausa: { fallas: 0, hasta: null, motivo: null }, freno: null };
  const repositorio = {
    leer: async () => estado,
    guardar: async (nuevo: EstadoCiclo) => void (estado = nuevo),
  };
  const registrado: unknown[] = [];
  const registro = { error: (msg: string, datos?: object) => void registrado.push([msg, datos]) };
  const deps: DepsCiclo = { ahora, repositorio, contador: memoria.contador, ajustes, registro };
  return {
    ...memoria,
    deps,
    registrado,
    ahora,
    minuto: () => minuto,
    avanzar: (min = PASO_MIN) => void (minuto += min),
    estado: () => estado,
  };
}
