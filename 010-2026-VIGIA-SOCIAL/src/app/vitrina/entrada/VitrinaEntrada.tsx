"use client";

/** Simula al equipo para ver las pantallas: «piensa» un momento y acierta o falla. */
import { useEffect, useRef, useState } from "react";
import type { AccionesEntrada, EstadoEntrada } from "@/pantallas/entrada/contrato";
import { PantallaEntrada } from "@/pantallas/entrada/PantallaEntrada";
import { conEspera, type Escenario } from "./escenarios.ficticio";

export const RETRASO_RESPUESTA_MS = 1500;

function useSimulacion({ estado: inicial, falla }: Escenario) {
  const [estado, setEstado] = useState<EstadoEntrada>(inicial);
  const pendiente = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(pendiente.current), []);

  const responder = (respuesta: EstadoEntrada, ventanaAbierta = false) => {
    setEstado((actual) => conEspera(actual, ventanaAbierta));
    clearTimeout(pendiente.current);
    pendiente.current = setTimeout(() => setEstado(respuesta), RETRASO_RESPUESTA_MS);
  };

  const acciones: AccionesEntrada = {
    onRegistrar: () =>
      responder(falla ? { tipo: "registro_fallido", esperando: false } : { tipo: "registrado", esperando: false }, true),
    onEntrar: () => responder(falla ? { tipo: "entrada_fallida", esperando: false } : { tipo: "dentro" }, true),
    onContinuar: () => responder({ tipo: "dentro" }),
    onReintentar: () => responder(falla ? { tipo: "sin_conexion", esperando: false } : { tipo: "entrar", esperando: false }),
    onSalir: () => responder({ tipo: "entrar", esperando: false }),
    onIr: (destino) =>
      setEstado(destino === "celular_perdido" ? { tipo: destino } : { tipo: destino, esperando: false }),
  };

  return { estado, acciones };
}

export function VitrinaEntrada(escenario: Escenario) {
  const { estado, acciones } = useSimulacion(escenario);
  return <PantallaEntrada estado={estado} equipo={escenario.equipo} {...acciones} />;
}
