"use client";
/**
 * Barra con la hora de Colombia y el estado de la bolsa, en todas las páginas (layout raíz). La primera pintura sale con la
 * hora del servidor que llega por props; después la lleva `useRelojServidor` (reloj monótono, corregido contra el servidor;
 * nunca la hora del equipo). Se repinta solo en el límite de cada minuto. Sin sincronía en 3 minutos dice «hora sin confirmar».
 */
import { useMemo } from "react";
import { estadoBolsa } from "@/bolsa/estado-bolsa";
import { claveAnuncio, textosReloj } from "@/bolsa/textos-reloj";
import "./reloj-bolsa.css";
import { useRelojServidor } from "./useRelojServidor";

export interface DatosReloj {
  /** La hora del servidor al renderizar, en ms UTC. */
  readonly ahoraMs: number;
  /** Días no hábiles `AAAA-MM-DD` del calendario de la BVC. */
  readonly noHabiles: readonly string[];
  /** Años con festivos sembrados. */
  readonly aniosCubiertos: readonly number[];
  /** La lectura del calendario cayó y se usó el respaldo. */
  readonly respaldo: boolean;
}

export function RelojBolsa({ ahoraMs, noHabiles, aniosCubiertos, respaldo }: DatosReloj) {
  const { minutoMs, sinConfirmar } = useRelojServidor(ahoraMs);

  const calendario = useMemo(() => ({ noHabiles: new Set(noHabiles), aniosCubiertos: new Set(aniosCubiertos), respaldo }), [noHabiles, aniosCubiertos, respaldo]);
  const ahora = new Date(minutoMs);
  const estado = estadoBolsa(ahora, calendario);
  const textos = textosReloj(ahora, estado, sinConfirmar);
  // El lector de pantalla solo oye el cambio de tipo de estado y los cruces de 30, 15, 5 y 1 minutos.
  const clave = claveAnuncio(estado);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- el texto se congela entre cruces a propósito
  const anuncio = useMemo(() => textos.completo, [clave, sinConfirmar]);

  return (
    <section className="reloj-bolsa" aria-label="Hora de Colombia y estado de la bolsa" data-estado={estado.tipo}>
      <p className="reloj-fila reloj-fecha">
        <time dateTime={textos.dateTime}>{textos.fecha}</time>
      </p>
      <p className="reloj-fila reloj-estado">{textos.estado}</p>
      <p className="sr" role="status" aria-live="polite">
        {anuncio}
      </p>
    </section>
  );
}
