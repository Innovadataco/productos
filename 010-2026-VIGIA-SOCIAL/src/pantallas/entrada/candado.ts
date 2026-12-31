"use client";

/**
 * Candado contra el doble toque: `esperando` llega del padre y puede tardar; dos toques antes abrirían dos ventanas
 * del sistema. Se toma en el primer toque y se suelta cuando llega otro `estado`.
 */
import { useEffect, useRef } from "react";
import type { EstadoEntrada } from "./contrato";

/** Devuelve cómo tomarlo: `false` si ya estaba tomado para este estado. */
export function useCandado(estado: EstadoEntrada): () => boolean {
  const tomado = useRef(false);

  // Cada estado nuevo lo suelta, incluso si es uno que ya se había visto.
  useEffect(() => {
    tomado.current = false;
  }, [estado]);

  return () => {
    if (tomado.current) return false;
    tomado.current = true;
    return true;
  };
}
