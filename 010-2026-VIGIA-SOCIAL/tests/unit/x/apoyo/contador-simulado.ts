/** Contador de gasto en memoria: apunta cada reserva y cómo se cerró. Cerrar dos veces es un fallo. */
import type { ContadorGasto } from "@/x/contador";

export interface Apunte {
  readonly peorCaso: number;
  estado: "abierta" | "confirmada" | "liberada";
  costo?: number;
}

export interface OpcionesContador {
  readonly reservasConSaldo?: number;
  readonly fallaAlConfirmar?: Error;
  readonly alReservar?: () => void;
}

export function crearContador(o: OpcionesContador = {}) {
  const apuntes: Apunte[] = [];
  const cerrar = (a: Apunte, estado: "confirmada" | "liberada") => {
    if (a.estado !== "abierta") throw new Error("reserva cerrada dos veces");
    a.estado = estado;
  };
  const contador: ContadorGasto = {
    async reservar(peorCaso) {
      if (apuntes.length >= (o.reservasConSaldo ?? Infinity)) return null;
      const apunte: Apunte = { peorCaso, estado: "abierta" };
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
      };
    },
  };
  const resumen = () => apuntes.map((a) => (a.estado === "confirmada" ? a.costo : a.estado));
  return { contador, apuntes, resumen };
}
