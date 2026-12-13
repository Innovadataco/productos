"use client";
/**
 * El plegable «Proyección» de la hoja de vida de la acción (HOJA-PI), minimalista y cerrado por omisión: p5, mediana y p95 a 3, 6
 * y 12 meses DESDE EL PRECIO ACTUAL (la mediana grande, el rango aparte, en gris y más pequeño) y, debajo, el abanico de
 * proyecciones (`armarAbanico` y la gráfica de tiempo del módulo reutilizable): el precio de los últimos 12 meses, la mediana y la
 * banda p5–p95 desde «Hoy». No dibuja «lo aportado»: es el precio de una acción, sin aportes. El rótulo dice «según la historia,
 * no es una predicción». Con la historia corta o sin cierres, el texto y ninguna cifra. Recibe la sección ya calculada (el servidor
 * la arma con `armarProyeccionHoja`, dentro de `conTurno` con la clave `:hoja`); aquí no se calcula nada. Solo importa módulos puros
 * y tipos (sin Prisma): llega al navegador.
 */
import { useMemo } from "react";
import { GraficaTiempo } from "@/app/_graficas";
import { armarAbanico, capasDelAbanico } from "@/app/proyecciones/abanico";
import { cop, copCompacto, etiquetaTick, fecha } from "@/app/tablero/formato";
import type { ProyeccionHoja as DatosProyeccion } from "@/operar/hoja/proyeccion";
import type { Seccion } from "@/operar/hoja/tipos";
import { ERROR_PROYECCION, textoSinProyeccion } from "./textos";
import "./plegables-hoja.css";

export const TITULO_PROYECCION = "Proyección";
export const NOTA_PROYECCION = "Según la historia, no es una predicción. El rango deja fuera el 5 % más bajo y el 5 % más alto.";
const TITULO_GRAFICA = "Precio y proyección";
const ALTO = 220;

const SIN_DATOS = "Sin datos para proyectar.";

function textoSinCifras(s: Exclude<Seccion<DatosProyeccion>, { tipo: "OK" }>): string {
  if (s.tipo === "ERROR") return ERROR_PROYECCION;
  if (s.tipo === "DATOS_INSUFICIENTES") return textoSinProyeccion(s.motivo);
  return SIN_DATOS;
}

function Abanico({ p }: { readonly p: DatosProyeccion }) {
  const a = useMemo(() => armarAbanico(p.historia, p), [p]);
  const { series, bandas } = useMemo(() => capasDelAbanico(a, { aportado: false, interior: false, tonoBanda: "neutro", nombreReal: "Precio" }), [a]);
  const formatoDia = useMemo(() => {
    const mesDe = new Map(a.dias.map((d, i) => [d, a.mes[i] ?? null]));
    return (d: string) => {
      const m = mesDe.get(d) ?? null;
      if (m === null) return fecha(d);
      return m === 0 ? `Hoy · ${fecha(d)}` : `Mes ${m} · ${fecha(d)}`;
    };
  }, [a]);
  const corte = useMemo(() => ({ indice: a.indiceHoy, nombre: "Hoy" }), [a]);
  const f = p.horizontes.at(-1);
  const resumen =
    `Precio de los últimos 12 meses (el último cierre de cada mes) y, desde hoy, ${fecha(p.hoy)}, con ${cop(p.referencia)}, la proyección según la historia, no una predicción.` +
    (f === undefined ? "" : ` A ${f.meses} meses, la mediana es ${cop(f.mediana)} y el rango p5–p95, de ${cop(f.p5)} a ${cop(f.p95)}.`);
  return (
    <GraficaTiempo
      titulo={TITULO_GRAFICA} resumen={resumen} alto={ALTO} dias={a.dias} series={series} bandas={bandas} corte={corte}
      formatoY={cop} formatoEje={copCompacto} formatoDia={formatoDia} formatoTick={etiquetaTick}
    />
  );
}

export function ProyeccionHoja({ seccion }: { readonly seccion: Seccion<DatosProyeccion> }) {
  return (
    <details className="hoja-plegable" data-plegable="proyeccion">
      <summary>{TITULO_PROYECCION}</summary>
      {seccion.tipo !== "OK" ? (
        <p className="nota" data-sin-cifras={seccion.tipo === "DATOS_INSUFICIENTES" ? seccion.motivo : seccion.tipo}>{textoSinCifras(seccion)}</p>
      ) : (
        <>
          <p className="nota hoja-nota">{NOTA_PROYECCION}</p>
          <p className="hoja-referencia" data-referencia="">Desde el precio actual: {cop(seccion.valor.referencia)} al {fecha(seccion.valor.fechaReferencia)}</p>
          <ul className="hoja-proyeccion" role="list">
            {seccion.valor.horizontes.map((h) => (
              <li key={h.meses} data-meses={h.meses}>
                <span className="hoja-meses" aria-hidden="true">{h.meses} m</span><span className="hoja-solo-lector">{h.meses} meses</span>{" "}
                <span className="hoja-solo-lector">Mediana:</span>{" "}
                <strong className="hoja-mediana">{cop(h.mediana)}</strong>{" "}
                <span className="hoja-solo-lector">Rango:</span>{" "}
                <span className="hoja-rango">{cop(h.p5)} – {cop(h.p95)}</span>
              </li>
            ))}
          </ul>
          <Abanico p={seccion.valor} />
        </>
      )}
    </details>
  );
}
