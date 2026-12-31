"use client";

/** Simula al servidor para ver la pantalla: piensa un momento y contesta con un mensaje inventado y nuevo. */
import { useEffect, useRef, useState } from "react";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";
import type { DatosAhora, EstadoAhora, PreguntaAhora } from "@/pantallas/contrato/ahora";
import { DATOS_CALMA, ESCENARIOS, type NombreEscenario } from "./ejemplos.ficticio";

export const RETRASO_RESPUESTA_MS = 1500;

function respuesta(datos: DatosAhora, numero: number): EstadoAhora {
  const texto = `Respuesta de muestra ${numero}: piden la fecha de la reparación. Conviene publicarla hoy.`;
  return { tipo: "listo", datos: { ...datos, mensaje: { ...datos.mensaje, id: `m-respuesta-${numero}`, texto } } };
}

function useSimulacion(inicial: NombreEscenario) {
  const [estado, setEstado] = useState<EstadoAhora>(ESCENARIOS[inicial]);
  const pendiente = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const respuestas = useRef(0);

  useEffect(() => () => clearTimeout(pendiente.current), []);

  const contestarLuego = (datos: DatosAhora) => {
    clearTimeout(pendiente.current);
    pendiente.current = setTimeout(() => {
      respuestas.current += 1;
      setEstado(respuesta(datos, respuestas.current));
    }, RETRASO_RESPUESTA_MS);
  };

  const datos = "datos" in estado ? estado.datos : undefined;

  const preguntar = (pregunta: PreguntaAhora) => {
    if (!datos) return;
    setEstado({ tipo: "pensando", pregunta, datos });
    contestarLuego(datos);
  };

  const reintentar = () => {
    if (estado.tipo !== "error") return;
    if (estado.operacion === "preguntar") return preguntar(estado.pregunta);
    setEstado({ tipo: "cargando", datos });
    contestarLuego(datos ?? DATOS_CALMA);
  };

  return { estado, preguntar, reintentar };
}

export function VitrinaAhora({ inicial }: { readonly inicial: NombreEscenario }) {
  const { estado, preguntar, reintentar } = useSimulacion(inicial);
  // Con una sola parte no hay barra: nada que cambiar.
  return (
    <PantallaAhora
      estado={estado}
      onPreguntar={preguntar}
      onReintentar={reintentar}
      onCambiarParte={() => undefined}
    />
  );
}
