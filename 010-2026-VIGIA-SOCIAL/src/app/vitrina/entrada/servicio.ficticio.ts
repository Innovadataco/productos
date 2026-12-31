/**
 * Doble de los puertos de la entrada: elige su respuesta de una lista cerrada. No hay servidor ni llaves; todo es
 * inventado. Solo lo importa la vitrina (ficticio.candado.test.ts).
 */
import type { DelEquipo, Puertos, Respuesta, ServicioEntrada } from "../../../pantallas/entrada/puertos";

export const CASOS = [
  "acierta",
  "falla",
  "cancela",
  "ya_registrado",
  "equipo_no_sirve",
  "sin_conexion",
  "no_disponible",
  "no_sirve",
  "sin_cliente",
  "varios_clientes",
  "sin_respuesta_al_registrar",
] as const;

export type Caso = (typeof CASOS)[number];

/** Marca única: `scripts/comprobar-vitrina.mjs` la busca para que este doble no llegue al build normal. */
const OPCIONES = { challenge: "vigia-servidor-de-mentira-7f3a" };

function servidor(caso: Caso, retrasoMs: number): ServicioEntrada {
  const dar = <C>(cuerpo: C): Promise<Respuesta<C>> => {
    const sinRed = caso === "sin_conexion" ? "sin_respuesta" : null;
    const falla = sinRed ?? (caso === "no_disponible" ? "no_disponible" : null);
    const respuesta = (falla ? { ok: false, falla } : { ...cuerpo, ok: true }) as Respuesta<C>;
    return new Promise((resolver) => setTimeout(() => resolver(respuesta), retrasoMs));
  };
  const listo = () => dar({ estado: "listo", opciones: OPCIONES } as const);
  const cliente = caso === "sin_cliente" || caso === "varios_clientes" ? caso : "elegido";

  return {
    mirarEnlace: () => dar({ estado: caso === "no_sirve" ? "no_sirve" : "sirve" } as const),
    empezarRegistro: listo,
    terminarRegistro: () =>
      caso === "sin_respuesta_al_registrar"
        ? Promise.resolve({ ok: false, falla: "sin_respuesta" })
        : dar({ estado: caso === "falla" ? "fallo" : "registrado" } as const),
    empezarEntrada: listo,
    terminarEntrada: () => dar({ estado: caso === "falla" ? "fallo" : "entro" } as const),
    elegirCliente: () => dar({ estado: cliente } as const),
    salir: () => dar({ estado: "fuera" } as const),
  };
}

export function crearDoble(caso: Caso, retrasoMs = 0): Puertos {
  const equipo = (error: string | null): Promise<DelEquipo> => {
    const nombre = caso === "cancela" ? "NotAllowedError" : error;
    const respuesta: DelEquipo = nombre ? { ok: false, error: nombre } : { ok: true, respuesta: { id: "inventado" } };
    return new Promise((resolver) => setTimeout(() => resolver(respuesta), retrasoMs));
  };

  return {
    servicio: servidor(caso, retrasoMs),
    llaves: {
      disponibles: () => caso !== "equipo_no_sirve",
      registrar: () => equipo(caso === "ya_registrado" ? "InvalidStateError" : null),
      entrar: () => equipo(null),
    },
    navegacion: { tomarCodigo: () => "codigo-inventado", irAInicio: () => undefined },
    reloj: {
      ahora: () => Date.now(),
      programar: (ms, hacer) => {
        const id = setTimeout(hacer, ms);
        return () => clearTimeout(id);
      },
    },
    visibilidad: { visible: () => true, alCambiar: () => () => undefined },
  };
}
