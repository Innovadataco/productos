"use client";

/**
 * Velo detrás del texto: fondo opaco solo cuando puede cruzarse con los puntos de la esfera (letra grande, ventana
 * baja u horizontal). CSS solo no basta: ninguna consulta de medios se entera de la letra al 200 %.
 */
import { useEffect, useRef, useState } from "react";
import { calcularMedidas } from "../esfera/medidas";

/** Hasta dónde llegan los puntos bajo el centro, en radios: perspectiva, relieve y tamaño del punto. */
const ALCANCE = 1.25;

export function cruzaLaEsfera(topeDelTexto: number, ventana: { readonly ancho: number; readonly alto: number }): boolean {
  const { cy, radio } = calcularMedidas({ ...ventana, densidad: 1 });
  return topeDelTexto < cy + radio * ALCANCE;
}

/** `area` es lo que se desplaza y `bloque` lo que lleva el texto. */
export function useVelo() {
  const area = useRef<HTMLDivElement>(null);
  const bloque = useRef<HTMLDivElement>(null);
  const [velado, setVelado] = useState(false);

  useEffect(() => {
    const contenedor = area.current;
    const texto = bloque.current;
    if (!contenedor || !texto || typeof ResizeObserver === "undefined") return;
    // Se cuenta desde el principio del texto: desplazar no debe poner ni quitar el velo.
    const medir = () => {
      const tope = texto.getBoundingClientRect().top + contenedor.scrollTop;
      setVelado(cruzaLaEsfera(tope, { ancho: window.innerWidth, alto: window.innerHeight }));
    };
    const vigia = new ResizeObserver(medir);
    vigia.observe(contenedor);
    vigia.observe(texto);
    return () => vigia.disconnect();
  }, []);

  return { area, bloque, velado };
}
