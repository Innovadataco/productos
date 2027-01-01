"use client";

/** Simula al servidor para ver la pantalla: piensa un momento y contesta con una respuesta inventada y nueva. */
import { useEffect, useRef, useState } from "react";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";
import type { DatosAhora, EstadoAhora, PreguntaAhora } from "@/pantallas/contrato/ahora";
import { DATOS_ALERTA, DATOS_CALMA, type NombreVitrina, VITRINA } from "./ejemplos.ficticio";
import { responder, RESPUESTA_LARGA } from "./respuestas.ficticio";

/** El botón se ve como en la aplicación; aquí no hay sesión que cerrar. */
const SALIDA = { onSalir: () => undefined, saliendo: false, fallo: false } as const;

export const RETRASO_RESPUESTA_MS = 1500;
/** Se lanza en `window` para ver llegar una alerta sin recargar la página, que olvidaría la pausa. */
const EVENTO_LLEGA_ALERTA = "vitrina:llega-alerta";

function conRespuesta(datos: DatosAhora, pregunta: PreguntaAhora, numero: number, larga: boolean): EstadoAhora {
  const calculada = datos.horas[datos.horas.length - 1]!;
  const respuesta = {
    id: `r-${numero}`,
    pregunta,
    texto: larga ? RESPUESTA_LARGA : responder(datos, pregunta),
    calculada: { iso: "2027-01-15T20:21:00Z", etiqueta: calculada.etiqueta },
  };
  return { tipo: "listo", datos, respuesta };
}

const datosDe = (estado: EstadoAhora) => ("datos" in estado ? estado.datos : undefined);

/** La alerta que llega no pisa una pregunta en curso o fallida: ahí solo cambian los datos. */
const conPregunta = (estado: EstadoAhora) =>
  estado.tipo === "pensando" || (estado.tipo === "error" && estado.operacion === "preguntar");

function useSimulacion(inicial: NombreVitrina, larga: boolean) {
  const [estado, setEstado] = useState<EstadoAhora>(VITRINA[inicial]);
  const pendiente = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const respuestas = useRef(0);

  useEffect(() => () => clearTimeout(pendiente.current), []);

  useEffect(() => {
    const llegar = () =>
      setEstado((actual) => {
        if (conPregunta(actual)) return { ...actual, datos: DATOS_ALERTA };
        // Una recarga por contestarse no debe pisar la alerta.
        clearTimeout(pendiente.current);
        return { tipo: "listo", datos: DATOS_ALERTA };
      });
    window.addEventListener(EVENTO_LLEGA_ALERTA, llegar);
    return () => window.removeEventListener(EVENTO_LLEGA_ALERTA, llegar);
  }, []);

  /** La respuesta se arma al llegar, con los datos vigentes. Sin pregunta, solo vuelven los datos. */
  const contestarLuego = (pregunta?: PreguntaAhora) => {
    clearTimeout(pendiente.current);
    pendiente.current = setTimeout(() => {
      respuestas.current += 1;
      const numero = respuestas.current;
      setEstado((actual) => {
        const vigentes = datosDe(actual) ?? DATOS_CALMA;
        return pregunta ? conRespuesta(vigentes, pregunta, numero, larga) : { tipo: "listo", datos: vigentes };
      });
    }, RETRASO_RESPUESTA_MS);
  };

  const datos = datosDe(estado);

  const preguntar = (pregunta: PreguntaAhora) => {
    if (!datos) return;
    setEstado({ tipo: "pensando", pregunta, datos });
    contestarLuego(pregunta);
  };

  const reintentar = () => {
    if (estado.tipo !== "error") return;
    if (estado.operacion === "preguntar") return preguntar(estado.pregunta);
    setEstado({ tipo: "cargando", datos });
    contestarLuego();
  };

  return { estado, preguntar, reintentar };
}

interface Props {
  readonly inicial: NombreVitrina;
  readonly campoLibre?: boolean;
  /** Contesta con cinco párrafos. */
  readonly larga?: boolean;
}

export function VitrinaAhora({ inicial, campoLibre, larga = false }: Props) {
  const { estado, preguntar, reintentar } = useSimulacion(inicial, larga);
  // Con una sola parte no hay barra: nada que cambiar.
  return (
    <PantallaAhora
      estado={estado}
      campoLibre={campoLibre}
      salida={SALIDA}
      onPreguntar={preguntar}
      onReintentar={reintentar}
      onCambiarParte={() => undefined}
    />
  );
}
