"use client";

import { type CSSProperties, useEffect, useRef } from "react";
import { crearEntornoNavegador } from "./entorno-navegador";
import { montarEsfera } from "./motor";
import type { EstadoEsfera, MotorEsfera } from "./tipos";

/** Cubre la ventana, detrás del contenido de su contenedor, sin recibir toques. */
const ESTILO: CSSProperties = {
  position: "fixed",
  inset: 0,
  width: "100%",
  height: "100%",
  zIndex: -1,
  pointerEvents: "none",
};

/** El lienzo es decorativo (`aria-hidden`): el estado en texto lo da la pantalla que lo usa. */
export function Esfera({ estado }: { readonly estado: EstadoEsfera }) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const motor = useRef<MotorEsfera | null>(null);

  // Se monta una sola vez; el estado llega por el efecto de abajo, sin volver a montar el motor.
  useEffect(() => {
    if (!lienzo.current) return;
    const nuevo = montarEsfera(lienzo.current, crearEntornoNavegador(lienzo.current));
    motor.current = nuevo;
    return () => {
      nuevo.desmontar();
      motor.current = null;
    };
  }, []);

  useEffect(() => {
    motor.current?.cambiar(estado);
  }, [estado]);

  return <canvas ref={lienzo} aria-hidden="true" style={ESTILO} />;
}
