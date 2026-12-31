"use client";

import { useEffect, useState } from "react";
import type { AccionesEntrada, EstadoEntrada } from "./contrato";
import { type Configuracion, Controlador } from "./controlador";
import { estadoInicial } from "./preparacion";

/** La configuración se lee una vez, al montar. */
export function useEntrada(configuracion: Configuracion): {
  readonly estado: EstadoEntrada;
  readonly acciones: AccionesEntrada;
} {
  const [estado, setEstado] = useState<EstadoEntrada>(() => estadoInicial(configuracion.inicio));
  const [controlador] = useState(() => new Controlador(configuracion, setEstado));

  useEffect(() => controlador.arrancar(), [controlador]);

  return { estado, acciones: controlador.acciones };
}
