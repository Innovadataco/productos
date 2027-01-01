"use client";

import { type RefObject, useEffect, useRef } from "react";
import { crearEntornoNavegador } from "./entorno-navegador";
import estilos from "./esfera.module.css";
import { montarEsfera } from "./motor";
import type { AspectoEsfera, EstadoEsfera, MotorEsfera } from "./tipos";

interface Props extends AspectoEsfera {
  readonly estado: EstadoEsfera;
  /** Sin animación: un cuadro fijo, que sigue reflejando el estado. No anula «reducir movimiento». */
  readonly quieta?: boolean;
  /** El sitio libre de la pantalla: la esfera se acomoda dentro. Sin él, usa toda la ventana. */
  readonly hueco?: RefObject<HTMLElement | null>;
}

/** El lienzo es decorativo (`aria-hidden`): el estado en texto lo da la pantalla que lo usa. */
export function Esfera({ estado, tono, recogida, alerta, vacia, quieta = false, hueco }: Props) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const motor = useRef<MotorEsfera | null>(null);
  const quietaActual = useRef(quieta);

  useEffect(() => {
    quietaActual.current = quieta;
    motor.current?.fijarQuieta(quieta);
  }, [quieta]);

  // Se monta una sola vez; el estado llega por el efecto de abajo, sin volver a montar el motor.
  useEffect(() => {
    if (!lienzo.current) return;
    const nuevo = montarEsfera(lienzo.current, crearEntornoNavegador(lienzo.current, hueco?.current), {
      quieta: quietaActual.current,
    });
    motor.current = nuevo;
    return () => {
      nuevo.desmontar();
      motor.current = null;
    };
  }, [hueco]);

  useEffect(() => {
    motor.current?.cambiar(estado, { tono, recogida, alerta, vacia });
  }, [estado, tono, recogida, alerta, vacia]);

  return <canvas ref={lienzo} aria-hidden="true" className={estilos.lienzo} />;
}
