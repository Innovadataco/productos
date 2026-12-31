"use client";

import { useEffect, useRef } from "react";
import { crearEntornoNavegador } from "./entorno-navegador";
import estilos from "./esfera.module.css";
import { montarEsfera } from "./motor";
import type { EstadoEsfera, MotorEsfera } from "./tipos";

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

  return <canvas ref={lienzo} aria-hidden="true" className={estilos.lienzo} />;
}
