/** Lo que la pantalla muestra de la preparación de las opciones. */
import type { Situacion } from "./adelanto";
import type { EstadoEntrada } from "./contrato";
import type { Inicio, Reloj } from "./puertos";
import * as t from "./transiciones";

/** Antes de esto, una preparación no se nota. */
export const AVISAR_TARDANZA_MS = 600;

export interface Marcas {
  /** Tras un fallo se bloquea todo. */
  readonly total: boolean;
  readonly tarda: boolean;
  /** Las opciones llegaron después de haber fallado. */
  readonly lista: boolean;
}

const SIN_MARCAS: Marcas = { total: false, tarda: false, lista: false };

export function conPreparacion(estado: EstadoEntrada, situacion: Situacion, marcas: Marcas): EstadoEntrada {
  if (!("esperando" in estado) || estado.esperando) return { ...estado };
  if (situacion === "preparando") {
    const preparando = marcas.total ? "todo" : "ventana";
    return { ...estado, preparando, ...(marcas.tarda && { preparacion: "lenta" as const }) };
  }
  if (situacion === "fallido") return { ...estado, preparacion: "fallo" };
  return situacion === "listo" && marcas.lista ? { ...estado, preparacion: "lista" } : { ...estado };
}

/** Lo que se pinta antes de montar, igual en el servidor y en el navegador: aún no hay opciones. */
export function estadoInicial(inicio: Inicio): EstadoEntrada {
  const { estado } = t.alAbrir(inicio);
  return t.opcionesQuePide(estado) ? conPreparacion(estado, "preparando", SIN_MARCAS) : estado;
}

/** Un solo reloj por preparación: avisa si tarda. */
export class Tardanza {
  tarda = false;
  private cancelar: (() => void) | null = null;

  constructor(
    private readonly reloj: Reloj,
    private readonly avisar: () => void,
  ) {}

  /** Alguien tocó: se dice ya, sin esperar el plazo. */
  ya(): void {
    this.cancelar?.();
    this.cancelar = () => undefined;
    this.tarda = true;
  }

  seguir(preparando: boolean): void {
    if (!preparando) return this.parar();
    if (this.cancelar) return;
    this.cancelar = this.reloj.programar(AVISAR_TARDANZA_MS, () => {
      this.tarda = true;
      this.avisar();
    });
  }

  parar(): void {
    this.cancelar?.();
    this.cancelar = null;
    this.tarda = false;
  }
}
