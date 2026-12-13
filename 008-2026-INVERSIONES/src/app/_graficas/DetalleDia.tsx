"use client";
/** El detalle de un día de la gráfica de tiempo: el valor primero y el nombre después; también en texto para anunciarlo (con los hechos del día, si los hay). */
import { FORMA, TONO_MARCA, marcasPorIndice, textoMarca, textoVertical, ubicarMarcas, ubicarVerticales } from "./marcas";
import type { MarcaEvento, PropsGraficaTiempo, Tono } from "./tipos";

interface FilaDia { readonly id: string; readonly tono: Tono; readonly valor: string; readonly nombre: string; readonly banda: boolean }

function filasDelDia(p: PropsGraficaTiempo, i: number): FilaDia[] {
  const series = p.series.flatMap((s) => {
    const v = s.valores[i];
    return v === null || v === undefined ? [] : [{ id: s.id, tono: s.tono, valor: p.formatoY(v), nombre: s.nombre, banda: false }];
  });
  const bandas = (p.bandas ?? []).flatMap((b) => {
    const [bajo, alto] = [b.bajo[i], b.alto[i]];
    if (bajo === null || bajo === undefined || alto === null || alto === undefined) return [];
    return [{ id: b.id, tono: b.tono, valor: `${p.formatoY(bajo)} – ${p.formatoY(alto)}`, nombre: b.nombre, banda: true }];
  });
  return [...series, ...bandas];
}

/** Los hechos (compras, ventas, dividendos) que caen en la rueda `i`; vacío si la gráfica no trae marcas. */
function marcasDelDia(p: PropsGraficaTiempo, i: number): readonly MarcaEvento[] {
  if (!p.marcas || p.marcas.length === 0) return [];
  return marcasPorIndice(ubicarMarcas(p.dias, p.marcas).ubicadas).get(i) ?? [];
}

/** Las líneas verticales (escisión) que caen en la rueda `i`, como texto. */
const verticalesDelDia = (p: PropsGraficaTiempo, i: number): string[] =>
  ubicarVerticales(p.dias, p.verticales).filter((u) => u.indice === i).map((u) => textoVertical(u.vertical, p.formatoDia));

/** Lo que se anuncia al recorrer con el teclado: el día, cada valor con su nombre y la línea extra. */
export function textoDelDia(p: PropsGraficaTiempo, i: number): string {
  const extra = p.extraDetalle?.(i) ?? null;
  return [p.formatoDia(p.dias[i] ?? ""), ...filasDelDia(p, i).map((f) => `${f.valor} ${f.nombre}`), ...marcasDelDia(p, i).map((m) => textoMarca(m, p.formatoDia)), ...verticalesDelDia(p, i), ...(extra ? [extra] : [])].join(" · ");
}

export function DetalleDia({ p, indice, posicion }: { readonly p: PropsGraficaTiempo; readonly indice: number; readonly posicion: number }) {
  const extra = p.extraDetalle?.(indice) ?? null;
  return (
    <div className="g-tip" data-lado={posicion < 50 ? "der" : "izq"} style={{ left: `${posicion}%` }}>
      <div className="g-tip-dia">{p.formatoDia(p.dias[indice] ?? "")}</div>
      {filasDelDia(p, indice).map((f) => (
        <div className="g-tip-fila" key={f.id}>
          <i className={`${f.banda ? "g-clave-banda" : "g-clave"} t-${f.tono}`} aria-hidden="true" /><b>{f.valor}</b> <span>{f.nombre}</span>
        </div>
      ))}
      {marcasDelDia(p, indice).map((m) => (
        <div className="g-tip-fila" key={m.id}>
          <i className={`g-forma t-${TONO_MARCA[m.tipo]}`} aria-hidden="true">{FORMA[m.tipo]}</i> <span>{textoMarca(m, p.formatoDia)}</span>
        </div>
      ))}
      {verticalesDelDia(p, indice).map((t) => <div className="g-tip-fila" key={t}><span>{t}</span></div>)}
      {extra ? <div className="g-tip-extra">{extra}</div> : null}
    </div>
  );
}
