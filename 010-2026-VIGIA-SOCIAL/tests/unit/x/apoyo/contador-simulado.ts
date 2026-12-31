/** Contador de gasto en memoria: apunta cada reserva y cómo se cerró. Cerrar dos veces es un fallo. */
import type { ClaseDeGasto, ContadorGasto } from "@/x/contador";

export interface Apunte {
  readonly peorCaso: number;
  readonly clase: ClaseDeGasto;
  estado: "abierta" | "confirmada" | "liberada" | "dudosa";
  costo?: number;
}

export interface OpcionesContador {
  readonly reservasConSaldo?: number;
  readonly fallaAlConfirmar?: Error;
  readonly alReservar?: () => void;
}

export function crearContador(o: OpcionesContador = {}) {
  const apuntes: Apunte[] = [];
  const cerrar = (a: Apunte, estado: Exclude<Apunte["estado"], "abierta">) => {
    if (a.estado !== "abierta") throw new Error("reserva cerrada dos veces");
    a.estado = estado;
  };
  const contador: ContadorGasto = {
    async reservar(peorCaso, clase) {
      if (apuntes.length >= (o.reservasConSaldo ?? Infinity)) return null;
      const apunte: Apunte = { peorCaso, clase, estado: "abierta" };
      apuntes.push(apunte);
      o.alReservar?.();
      return {
        async confirmar(costo) {
          if (o.fallaAlConfirmar) throw o.fallaAlConfirmar;
          cerrar(apunte, "confirmada");
          apunte.costo = costo;
        },
        async liberar() {
          cerrar(apunte, "liberada");
        },
        async darPorGastado() {
          cerrar(apunte, "dudosa");
        },
      };
    },
  };
  /** Confirmado: el costo. Dudoso: con su peor caso, para que no se confunda con lo cobrado. */
  const resumen = () =>
    apuntes.map((a) => {
      if (a.estado === "confirmada") return a.costo;
      return a.estado === "dudosa" ? `dudosa:${a.peorCaso}` : a.estado;
    });
  return { contador, apuntes, resumen };
}
