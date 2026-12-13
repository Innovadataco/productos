"use client";
/**
 * La hora del servidor en el navegador: avanza con el reloj monótono (`performance.now`) y se corrige contra
 * GET /api/bolsa/ahora al montar, cada 60 s (no con la pestaña oculta), al volver a la pestaña, al enfocar y tras una
 * suspensión del equipo. `Date.now()` solo DETECTA esa suspensión (su salto difiere del monótono en más de 5 s): nunca
 * decide la hora que se muestra. Se repinta solo en el límite de cada minuto. Sin sincronía en 3 minutos, `sinConfirmar`.
 */
import { useEffect, useState } from "react";
import { PERIODO_SINCRONIA_MS, REINTENTO_MS, ahoraEstimado, medirSincronia, sincroniaVencida, type BaseDeReloj } from "@/bolsa/sincronia";

const RUTA_HORA = "/api/bolsa/ahora";
const MS_POR_MINUTO = 60_000;
/** Margen para caer ya dentro del minuto nuevo aunque el temporizador salte un poco antes. */
const MARGEN_MS = 50;
/** Diferencia entre el salto de Date y el del reloj monótono que delata una suspensión. */
const SALTO_SOSPECHOSO_MS = 5_000;

export interface EstadoReloj {
  readonly minutoMs: number;
  readonly sinConfirmar: boolean;
}

const alMinuto = (ms: number): number => ms - (ms % MS_POR_MINUTO);

class RelojServidor {
  private base: BaseDeReloj;
  private activo = true;
  private enCurso = false;
  private minuto: ReturnType<typeof setTimeout> | undefined;
  private reintento: ReturnType<typeof setTimeout> | undefined;
  private periodico: ReturnType<typeof setInterval> | undefined;
  private marcaDate = Date.now();
  private marcaMonotono = performance.now();
  private readonly alVolver = (): void => {
    if (document.visibilityState !== "hidden") void this.sincronizar();
  };

  constructor(
    ahoraMs: number,
    private readonly publicar: (estado: EstadoReloj) => void,
  ) {
    this.base = { servidorMs: ahoraMs, localMs: performance.now(), errorMs: 0 };
  }

  iniciar(): void {
    this.programarMinuto();
    void this.sincronizar();
    this.periodico = setInterval(() => this.alIntervalo(), PERIODO_SINCRONIA_MS);
    document.addEventListener("visibilitychange", this.alVolver);
    window.addEventListener("focus", this.alVolver);
  }

  detener(): void {
    this.activo = false;
    clearTimeout(this.minuto);
    clearTimeout(this.reintento);
    clearInterval(this.periodico);
    document.removeEventListener("visibilitychange", this.alVolver);
    window.removeEventListener("focus", this.alVolver);
  }

  private alIntervalo(): void {
    if (document.visibilityState !== "hidden") void this.sincronizar();
  }

  private refrescar(): void {
    if (!this.activo) return;
    const local = performance.now();
    this.publicar({ minutoMs: alMinuto(ahoraEstimado(this.base, local)), sinConfirmar: sincroniaVencida(this.base, local) });
  }

  /** ¿Date saltó distinto del reloj monótono desde la última marca? Solo detecta; la hora no sale de Date. */
  private huboSuspension(): boolean {
    const salto = Date.now() - this.marcaDate;
    const monotono = performance.now() - this.marcaMonotono;
    this.marcarTiempo();
    return Math.abs(salto - monotono) > SALTO_SOSPECHOSO_MS;
  }

  private marcarTiempo(): void {
    this.marcaDate = Date.now();
    this.marcaMonotono = performance.now();
  }

  private programarMinuto(): void {
    clearTimeout(this.minuto);
    const ahora = ahoraEstimado(this.base, performance.now());
    this.minuto = setTimeout(() => this.alMinutoNuevo(), MS_POR_MINUTO - (ahora % MS_POR_MINUTO) + MARGEN_MS);
  }

  private alMinutoNuevo(): void {
    if (this.huboSuspension()) void this.sincronizar();
    this.refrescar();
    this.programarMinuto();
  }

  private fallar(): void {
    this.refrescar();
    if (this.activo) this.reintento = setTimeout(() => void this.sincronizar(), REINTENTO_MS);
  }

  private async pedirHora(): Promise<number | null> {
    const respuesta = await fetch(RUTA_HORA, { cache: "no-store" });
    const cuerpo = (await respuesta.json()) as { ahoraMs?: unknown } | null;
    return respuesta.ok && cuerpo !== null && typeof cuerpo.ahoraMs === "number" ? cuerpo.ahoraMs : null;
  }

  async sincronizar(): Promise<void> {
    if (!this.activo || this.enCurso) return;
    this.enCurso = true;
    clearTimeout(this.reintento);
    const t0 = performance.now();
    try {
      const ahoraMs = await this.pedirHora();
      const medida = ahoraMs === null ? null : medirSincronia(t0, performance.now(), ahoraMs);
      if (!this.activo) return;
      if (medida?.ok) this.aceptar(medida.base);
      else this.fallar();
    } catch {
      if (this.activo) this.fallar();
    } finally {
      this.enCurso = false;
    }
  }

  private aceptar(base: BaseDeReloj): void {
    this.base = base;
    this.marcarTiempo();
    this.refrescar();
    this.programarMinuto();
  }
}

/** La hora de Colombia del servidor, cortada al minuto, desde la que llegó con la primera pintura. */
export function useRelojServidor(ahoraMs: number): EstadoReloj {
  const [estado, setEstado] = useState<EstadoReloj>(() => ({ minutoMs: alMinuto(ahoraMs), sinConfirmar: false }));
  useEffect(() => {
    const reloj = new RelojServidor(ahoraMs, setEstado);
    reloj.iniciar();
    return () => reloj.detener();
  }, [ahoraMs]);
  return estado;
}
