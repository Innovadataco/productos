"use client";
/**
 * El ancho en px del elemento que contiene a quien lo pide (el dibujo de la gráfica), por un centinela sin tamaño. null
 * mientras no se mide (en el servidor, en el primer pintado y donde no hay diseño): quien lo usa se las arregla sin él.
 */
import { useEffect, useState } from "react";

export function useAnchoDelPadre(): { readonly ref: (el: HTMLElement | null) => void; readonly ancho: number | null } {
  const [centinela, setCentinela] = useState<HTMLElement | null>(null);
  const [ancho, setAncho] = useState<number | null>(null);
  useEffect(() => {
    const padre = centinela?.parentElement;
    if (!padre) return undefined;
    const medir = () => {
      const w = padre.getBoundingClientRect().width;
      setAncho(w > 0 ? Math.round(w) : null);
    };
    medir();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observador = new ResizeObserver(medir);
    observador.observe(padre);
    return () => observador.disconnect();
  }, [centinela]);
  return { ref: setCentinela, ancho };
}
