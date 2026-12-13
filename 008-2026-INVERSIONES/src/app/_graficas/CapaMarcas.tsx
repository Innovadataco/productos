"use client";
/**
 * Los hechos de la ventana como botones sobre la serie (▲ compra, ▼ venta, ● dividendo) y el detalle del que se toca o se enfoca.
 * - Tocar la misma marca la alterna; un pointerdown fuera o Escape (aunque solo haya hover) la cierran, con UN oyente en el
 *   documento mientras hay un detalle abierto. Abrir una marca limpia el día del deslizador: nunca dos detalles.
 * - Con el puntero (no el dedo) el detalle se puede recorrer (WCAG 1.4.13): al salir de la marca o del detalle se cierra tras un respiro corto, y mientras el puntero esté sobre el
 *   detalle sigue abierto. Escape lo cierra siempre.
 * - El foco de teclado manda: mientras el foco esté en la marca abierta, ni el respiro del puntero cierra el detalle (solo Tab/blur, Escape o tocar fuera).
 * - A menos de 24 px en x varios hechos se juntan en una marca con contador («2 hechos») que, al tocarla, los lista.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAnchoDelPadre } from "./ancho";
import { pct, px } from "./formato-px";
import type { Escalas } from "./geometria";
import { FORMA, TONO_MARCA, agruparMarcas, etiquetaDetalle, nombreMarca, textoMarca, ubicarMarcas, type GrupoMarcas, type MarcaVisible } from "./marcas";
import type { DiaIso, PropsGraficaTiempo, Ventana } from "./tipos";

/** Cuánto espera el detalle, tras salir el puntero de la marca o de él, antes de cerrarse: lo que se tarda en llevar el puntero de la marca a su detalle. */
const RESPIRO_MS = 300;

/** Cierra el detalle con un pointerdown fuera de las marcas y de su detalle o con Escape; los oyentes solo existen mientras hay uno abierto. */
function useCierreAfuera(abierto: boolean, cerrar: () => void): void {
  useEffect(() => {
    if (!abierto) return undefined;
    const alPuntero = (ev: PointerEvent) => { if (!(ev.target instanceof Element) || !ev.target.closest(".g-marca, .g-tip-marca")) cerrar(); };
    const alTeclado = (ev: KeyboardEvent) => { if (ev.key === "Escape") cerrar(); };
    document.addEventListener("pointerdown", alPuntero);
    document.addEventListener("keydown", alTeclado);
    return () => {
      document.removeEventListener("pointerdown", alPuntero);
      document.removeEventListener("keydown", alTeclado);
    };
  }, [abierto, cerrar]);
}

/** Las marcas que caen dentro de la ventana, con su sitio sobre la serie. */
function visiblesEn(p: PropsGraficaTiempo, xs: readonly number[], e: Escalas, v: Ventana): MarcaVisible[] {
  const serie = p.series[0];
  const enRueda = new Map<number, number>();
  return ubicarMarcas(p.dias, p.marcas).ubicadas.flatMap((u) => {
    const valor = serie?.valores[u.indice];
    if (u.indice < v.desde || u.indice > v.hasta || valor === null || valor === undefined) return [];
    const apilado = enRueda.get(u.indice) ?? 0;
    enRueda.set(u.indice, apilado + 1);
    return [{ ...u, x: pct(e.x.a(xs[u.indice]!)), y: e.y.a(valor), apilado }];
  });
}

const textoGrupo = (g: GrupoMarcas, formatoDia: (dia: DiaIso) => string): string =>
  g.marcas.length === 1 ? textoMarca(g.marcas[0]!.marca, formatoDia) : `${g.marcas.length} hechos: ${g.marcas.map((u) => textoMarca(u.marca, formatoDia)).join("; ")}`;

interface PropsBoton {
  readonly g: GrupoMarcas; readonly formatoDia: (dia: DiaIso) => string;
  readonly abrir: (id: string) => void; readonly alEnfocar: (id: string) => void; readonly alDesenfocar: () => void; readonly cerrarConRespiro: () => void; readonly alternar: (id: string) => void; readonly alTocar: (id: string | null) => void;
}

function BotonMarca({ g, formatoDia, abrir, alEnfocar, alDesenfocar, cerrarConRespiro, alternar, alTocar }: PropsBoton) {
  const una = g.marcas.length === 1 ? g.marcas[0]!.marca : null;
  const clase = una ? `g-marca t-${TONO_MARCA[una.tipo]}` : "g-marca g-marca-grupo t-neutro";
  return (
    <button
      type="button" className={clase} data-tipo={una ? una.tipo : "grupo"} style={{ left: `${g.x}%`, top: px(g.y) }} aria-label={textoGrupo(g, formatoDia)}
      onPointerDown={() => alTocar(g.id)} onKeyDown={() => alTocar(null)} onFocus={() => alEnfocar(g.id)} onBlur={alDesenfocar} onClick={() => alternar(g.id)}
      onPointerEnter={(ev) => { if (ev.pointerType !== "touch") abrir(g.id); }}
      onPointerLeave={(ev) => { if (ev.pointerType !== "touch") cerrarConRespiro(); }}
    ><span aria-hidden="true">{una ? FORMA[una.tipo] : g.marcas.length}</span></button>
  );
}

/** El detalle: una marca con sus cifras, o la lista de los hechos de un grupo. */
function Detalle({ g, formatoDia, conservar, cerrarConRespiro }: {
  readonly g: GrupoMarcas; readonly formatoDia: (dia: DiaIso) => string; readonly conservar: () => void; readonly cerrarConRespiro: () => void;
}) {
  // El puntero (no el dedo) sobre el detalle lo mantiene abierto; al salir de él se cierra con el mismo respiro.
  const alPuntero = {
    onPointerEnter: (ev: { pointerType: string }) => { if (ev.pointerType !== "touch") conservar(); },
    onPointerLeave: (ev: { pointerType: string }) => { if (ev.pointerType !== "touch") cerrarConRespiro(); },
  };
  const lado = g.x < 50 ? "der" : "izq";
  if (g.marcas.length > 1) {
    return (
      <div className="g-tip g-tip-marca" data-lado={lado} style={{ left: `${g.x}%` }} aria-hidden="true" {...alPuntero}>
        <div className="g-tip-dia">{g.marcas.length} hechos</div>
        {g.marcas.map((u) => <div className="g-tip-fila" key={u.marca.id}><span>{FORMA[u.marca.tipo]} {textoMarca(u.marca, formatoDia)}</span></div>)}
      </div>
    );
  }
  const m = g.marcas[0]!.marca;
  return (
    <div className="g-tip g-tip-marca" data-lado={lado} style={{ left: `${g.x}%` }} aria-hidden="true" {...alPuntero}>
      <div className="g-tip-dia">{nombreMarca(m.tipo)} · {formatoDia(m.dia)}</div>
      {m.cantidad === undefined ? null : <div className="g-tip-fila"><span>Cantidad</span> <b>{m.cantidad}</b></div>}
      {m.precio === undefined ? null : <div className="g-tip-fila"><span>{etiquetaDetalle(m)}</span> <b>{m.precio}</b></div>}
      {m.resultado === undefined ? null : <div className="g-tip-fila"><span>Resultado</span> <b>{m.resultado}</b></div>}
    </div>
  );
}

interface PropsCapa { readonly p: PropsGraficaTiempo; readonly xs: readonly number[]; readonly e: Escalas; readonly v: Ventana; readonly alAbrir: () => void }

export function CapaMarcas({ p, xs, e, v, alAbrir }: PropsCapa) {
  const [activa, setActiva] = useState<string | null>(null);
  const antesDeTocar = useRef<boolean | null>(null);
  const { ref, ancho } = useAnchoDelPadre();
  const grupos = agruparMarcas(visiblesEn(p, xs, e, v), ancho);
  const elegida = grupos.find((g) => g.id === activa) ?? null;
  // La elegida sale de lo visible: si la ventana o el ancho la dejaron fuera, se olvida (no reaparece al volver).
  const respiro = useRef<ReturnType<typeof setTimeout> | null>(null);
  // La marca que tiene el foco de teclado (null si ninguna): el respiro del puntero no cierra ESA marca.
  const enfocada = useRef<string | null>(null);
  if (activa !== null && elegida === null) {
    // Si salió con el foco puesto, su botón se desmontó sin blur: el id vencido no debe frenar el respiro de otra marca con el mismo id.
    enfocada.current = null;
    setActiva(null);
  }
  const conservar = useCallback(() => {
    if (respiro.current !== null) clearTimeout(respiro.current);
    respiro.current = null;
  }, []);
  const cerrar = useCallback(() => { conservar(); setActiva(null); }, [conservar]);
  const cerrarConRespiro = useCallback(() => {
    conservar();
    respiro.current = setTimeout(() => { respiro.current = null; setActiva((a) => (a !== null && a === enfocada.current ? a : null)); }, RESPIRO_MS);
  }, [conservar]);
  useEffect(() => conservar, [conservar]);
  const abrir = (id: string) => { conservar(); setActiva(id); alAbrir(); };
  const alEnfocar = (id: string) => { enfocada.current = id; abrir(id); };
  const alDesenfocar = () => { enfocada.current = null; cerrar(); };
  // Con el dedo el foco abre antes del clic: se recuerda si ya estaba abierta al empezar el toque (una tecla lo olvida).
  const alTocar = (id: string | null) => { antesDeTocar.current = id === null ? null : activa === id; };
  const alternar = (id: string) => {
    const estabaAbierta = antesDeTocar.current ?? activa === id;
    antesDeTocar.current = null;
    if (estabaAbierta) cerrar();
    else abrir(id);
  };
  useCierreAfuera(activa !== null, cerrar);
  return (
    <>
      <span ref={ref} className="g-medida" aria-hidden="true" />
      {grupos.map((g) => <BotonMarca key={g.id} g={g} formatoDia={p.formatoDia} abrir={abrir} alEnfocar={alEnfocar} alDesenfocar={alDesenfocar} cerrarConRespiro={cerrarConRespiro} alternar={alternar} alTocar={alTocar} />)}
      {elegida ? <Detalle g={elegida} formatoDia={p.formatoDia} conservar={conservar} cerrarConRespiro={cerrarConRespiro} /> : null}
    </>
  );
}
