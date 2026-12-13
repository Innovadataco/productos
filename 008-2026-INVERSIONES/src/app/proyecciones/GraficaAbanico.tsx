"use client";
/**
 * La gráfica de abanico (frente proyecciones-pantalla): la historia real del valor antes de «Hoy» y, desde hoy, la
 * mediana con las bandas P25–P75 y P5–P95 (con degradado) y lo aportado. Usa la gráfica de tiempo del módulo
 * reutilizable (src/app/_graficas).
 * - Al llegar otro resultado, el abanico va del anterior al nuevo por cuadros: se interpola el «plano» de tamaño fijo
 *   (src/app/proyecciones/abanico.ts) con la transición del módulo, y lo del cuadro va en `dibujo`; la leyenda, el
 *   detalle, el deslizador y la tabla dicen ya el resultado nuevo. Con «reducir movimiento», salta.
 * - Mira y detalle por mes: la historia es mensual y la proyección, un día por mes («Mes m · fecha»).
 */
import { useMemo } from "react";
import { GraficaTiempo, useTransicion } from "@/app/_graficas";
import { cop, copCompacto, etiquetaTick, fecha } from "@/app/tablero/formato";
import { aPlano, armarAbanico, capasDelAbanico, dePlano, type Abanico as DatosAbanico } from "./abanico";
import type { PuntoHistoria } from "./historia";
import { textoHorizonte } from "./opciones";
import type { VistaProyeccion } from "./vista";

export const TITULO_ABANICO = "Valor real y proyección";
const ALTO = 300;

/** Lo de /proyecciones: con lo aportado, la banda interior y el tono c1 (las capas son de `capasDelAbanico`). */
const capas = (a: DatosAbanico) => capasDelAbanico(a, { aportado: true, interior: true, tonoBanda: "c1" });

function resumen(historia: readonly PuntoHistoria[], v: VistaProyeccion): string {
  const [primero, ultimo] = [historia[0], historia.at(-1)];
  const antes = primero && ultimo ? `Historia real del ${fecha(primero.dia)} al ${fecha(ultimo.dia)}: de ${cop(primero.valor)} a ${cop(ultimo.valor)}. ` : "Sin historia del valor. ";
  const inicio = v.puntos[0]?.p50 ?? 0;
  return (
    `${antes}Desde hoy, ${fecha(v.hoy)}, a ${textoHorizonte(v.controles.horizonteMeses)}: la mediana va de ${cop(inicio)} a ${cop(v.final.p50)}; ` +
    `el 90 % de las trayectorias termina entre ${cop(v.final.p5)} y ${cop(v.final.p95)} (P5–P95). Lo aportado al final: ${cop(v.final.aportado)}.`
  );
}

export function Abanico({ historia, vista }: { readonly historia: readonly PuntoHistoria[]; readonly vista: VistaProyeccion }) {
  const final = useMemo(() => armarAbanico(historia, vista), [historia, vista]);
  const finales = useMemo(() => capas(final), [final]);
  const plano = useMemo(() => aPlano(vista.puntos), [vista.puntos]);
  const formatoDia = useMemo(() => {
    const mesDe = new Map(final.dias.map((d, i) => [d, final.mes[i] ?? null]));
    return (d: string) => {
      const m = mesDe.get(d) ?? null;
      if (m === null) return fecha(d);
      return m === 0 ? `Hoy · ${fecha(d)}` : `Mes ${m} · ${fecha(d)}`;
    };
  }, [final]);
  const animado = useTransicion(plano);
  // Al terminar, la transición devuelve otro arreglo con los mismos valores: en reposo no hay cuadro que armar.
  const enReposo = animado === plano || (animado.length === plano.length && animado.every((x, i) => x === plano[i]));
  const dibujo = useMemo(() => {
    if (enReposo) return undefined;
    const cuadro = armarAbanico(historia, vista, dePlano(animado, vista.puntos.length - 1));
    return capas(cuadro);
  }, [enReposo, animado, historia, vista]);
  const corte = useMemo(() => ({ indice: final.indiceHoy, nombre: "Hoy" }), [final]);
  return (
    <GraficaTiempo
      titulo={TITULO_ABANICO} resumen={resumen(historia, vista)} alto={ALTO} dias={final.dias} series={finales.series} bandas={finales.bandas}
      corte={corte} formatoY={cop} formatoEje={copCompacto} formatoDia={formatoDia} formatoTick={etiquetaTick} dibujo={dibujo}
    />
  );
}
