"use client";
/**
 * El botón «Explicar con IA» del resultado del simulador de /operar: lo monta el Simulador SOLO si el dueño lo puede usar
 * (con los dos interruptores) y la simulación mostrada tiene al menos un punto del después. Pide POST /api/operar/explicar
 * con la simulación mostrada y su huella (ocho claves); el servidor la recalcula y, si coincide, la IA describe cómo queda
 * el portafolio después de la operación. La pantalla sondea el resultado (GET ?h=, cada SONDEO_EXPLICAR_MS):
 * - a los 60 s desde que está EN_CURSO (la espera no cuenta) se corta: «tardó más de 60 s», con la lista del paso 1, que
 *   siempre se ve, y el botón libre;
 * - si falla o se rechaza, el motivo en palabras (nunca códigos ni el texto del servidor);
 * - si publica, la explicación (ExplicacionIa), que el servidor ya validó otra vez.
 * `aria-disabled` y no `disabled` (el foco no se pierde); `role=status` y `aria-live=polite` SOLO en el estado del pedido.
 * Un doble clic manda un solo pedido. Los temporizadores se limpian al desmontar y una respuesta tardía no actualiza nada.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { textoEspera } from "../_comun/resumen-ia/textos";
import { ExplicacionIa, type DatosExplicacion } from "./ExplicacionIa";
import { TEXTOS_EXPLICAR as T } from "./textos-simulador";

/** Cada cuánto se lee el resultado mientras la IA trabaja. */
export const SONDEO_EXPLICAR_MS = 3000;
/** Lo que se espera a la IA desde que está EN_CURSO (condición de PI: el pedido no retiene el Mac más de 60 s). */
export const TOPE_EXPLICAR_MS = 60_000;
/** Lo que se espera la respuesta del POST (el servicio responde enseguida): pasado el plazo, el pedido se corta y se dice. */
export const TOPE_PEDIDO_EXPLICAR_MS = 15_000;
/** Lo que se espera cada lectura del resultado (GET): pasado el plazo se corta y cuenta como una falla de lectura. */
export const TOPE_LECTURA_EXPLICAR_MS = 10_000;
/** Un tope al sondeo (~6 min): 1 en curso y 1 en espera de 60 s, con la espera mínima de por medio. */
const MAX_SONDEOS = 120;
const FALLAS_SEGUIDAS = 2;
const SIN_RESULTADO_SEGUIDOS = 3;
const RUTA = "/api/operar/explicar";
const HASH = /^[0-9a-f]{64}$/;

type Fase = "libre" | "pidiendo" | "enCurso" | "enEspera";

type Lectura =
  | { readonly tipo: "EN_CURSO" | "EN_ESPERA" }
  | { readonly tipo: "PUBLICADO"; readonly datos: DatosExplicacion }
  | { readonly tipo: "RECHAZADO"; readonly motivos: readonly string[] }
  | { readonly tipo: "FALLIDO"; readonly motivo: string }
  | { readonly tipo: "SIN_RESULTADO"; readonly termino: "DESCARTADO" | "ERROR" | null }
  | { readonly tipo: "INVALIDA" };

const INVALIDA: Lectura = { tipo: "INVALIDA" };
const esTexto = (v: unknown): v is string => typeof v === "string";
const esListaDeTexto = (v: unknown): v is string[] => Array.isArray(v) && v.every(esTexto);

/** Lo que vuelve de GET ?h=, revisado: una respuesta con otra forma no se muestra. */
function leerLectura(v: unknown): Lectura {
  if (typeof v !== "object" || v === null) return INVALIDA;
  const o = v as Record<string, unknown>;
  switch (o.estado) {
    case "EN_CURSO": return { tipo: "EN_CURSO" };
    case "EN_ESPERA": return { tipo: "EN_ESPERA" };
    case "PUBLICADO": return esListaDeTexto(o.frases) && esListaDeTexto(o.revisar) && esTexto(o.aviso) ? { tipo: "PUBLICADO", datos: { frases: o.frases, revisar: o.revisar, aviso: o.aviso } } : INVALIDA;
    case "RECHAZADO": return esListaDeTexto(o.motivos) ? { tipo: "RECHAZADO", motivos: o.motivos } : INVALIDA;
    case "FALLIDO": return esTexto(o.motivo) ? { tipo: "FALLIDO", motivo: o.motivo } : INVALIDA;
    case "SIN_RESULTADO": return { tipo: "SIN_RESULTADO", termino: o.termino === "DESCARTADO" || o.termino === "ERROR" ? o.termino : null };
    default: return INVALIDA;
  }
}

/** El texto fijo de un pedido que no se aceptó, según el código que devolvió la ruta (la espera mínima, con sus segundos, se atiende antes). */
function textoDeRechazo(estado: number, codigo: unknown): string {
  switch (codigo) {
    case "VUELVA_A_SIMULAR": return T.CAMBIO;
    case "ANALISIS_APAGADO": return T.APAGADO;
    case "TAREA_INACTIVA": return T.TAREA_INACTIVA;
    case "OCUPADO": return T.OCUPADO;
    case "SERVICIO_NO_DISPONIBLE":
    case "RESPUESTA_INVALIDA": return T.SIN_SERVICIO;
    default: return estado === 429 ? T.DEMASIADO : T.ERROR;
  }
}

const conLista = (frase: string): string => `${frase} ${T.LISTA_VISIBLE}`;

export function BotonExplicar({ cuerpo, huellaCambios }: { readonly cuerpo: Readonly<Record<string, string>>; readonly huellaCambios: string }) {
  const [fase, setFase] = useState<Fase>("libre");
  const [mensaje, setMensaje] = useState("");
  const [explicacion, setExplicacion] = useState<DatosExplicacion | null>(null);
  const montado = useRef(true);
  const enviando = useRef(false);
  const sondeo = useRef<ReturnType<typeof setInterval> | null>(null);
  const corte = useRef<ReturnType<typeof setTimeout> | null>(null);
  const control = useRef<AbortController | null>(null);
  const plazoPedido = useRef<ReturnType<typeof setTimeout> | null>(null);

  const limpiar = useCallback(() => {
    if (sondeo.current !== null) clearInterval(sondeo.current);
    if (corte.current !== null) clearTimeout(corte.current);
    if (plazoPedido.current !== null) clearTimeout(plazoPedido.current);
    sondeo.current = null;
    corte.current = null;
    plazoPedido.current = null;
    control.current?.abort();
    control.current = null;
  }, []);

  // Al desmontar se sueltan los temporizadores y se corta lo que viaja; una respuesta tardía ya no actualiza nada.
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      limpiar();
    };
  }, [limpiar]);

  /** Termina el sondeo y deja el botón libre, con el texto de cómo terminó. */
  const terminar = useCallback((texto: string, datos: DatosExplicacion | null = null) => {
    limpiar();
    if (!montado.current) return;
    setExplicacion(datos);
    setMensaje(texto);
    setFase("libre");
  }, [limpiar]);

  /** Sondea el resultado de ESTE hash hasta que termine, se pase del plazo o falle la lectura. */
  const sondear = useCallback((hash: string, yaEnCurso: boolean) => {
    let sondeos = 0;
    let leyendo = false;
    let fallas = 0;
    let sinResultado = 0;
    let enCurso = yaEnCurso;
    const iniciarCorte = () => {
      if (enCurso && corte.current === null) corte.current = setTimeout(() => terminar(T.TARDO), TOPE_EXPLICAR_MS);
    };
    iniciarCorte();
    const abortar = new AbortController();
    control.current = abortar;
    sondeo.current = setInterval(() => {
      sondeos += 1;
      if (sondeos > MAX_SONDEOS) {
        terminar(T.TARDO);
        return;
      }
      // Sin solapes: mientras la lectura anterior no responde, este turno no lanza otra.
      if (leyendo) return;
      leyendo = true;
      void leer(hash, abortar.signal).finally(() => { leyendo = false; }).then((l) => {
        // Una respuesta tardía de un sondeo que ya se cerró (terminó, se cortó o se desmontó) no se aplica.
        if (!montado.current || abortar.signal.aborted) return;
        if (l === null) {
          fallas += 1;
          if (fallas >= FALLAS_SEGUIDAS) terminar(T.SIN_ESTADO);
          return;
        }
        fallas = 0;
        switch (l.tipo) {
          case "EN_CURSO":
            sinResultado = 0;
            enCurso = true;
            setFase("enCurso");
            setMensaje(T.EN_CURSO);
            iniciarCorte();
            return;
          case "EN_ESPERA":
            sinResultado = 0;
            setFase("enEspera");
            setMensaje(T.EN_ESPERA);
            return;
          case "PUBLICADO": return terminar(T.LISTA, l.datos);
          case "RECHAZADO": return terminar(conLista(`${T.RECHAZADA} ${l.motivos.join("; ")}.`));
          case "FALLIDO": return terminar(conLista(`${T.FALLIDA} ${l.motivo}.`));
          case "SIN_RESULTADO":
            sinResultado += 1;
            if (l.termino === "DESCARTADO") return terminar(conLista(T.DESCARTADA));
            if (l.termino === "ERROR") return terminar(conLista(T.NO_COMPLETO));
            // Sin la lectura del servicio no se distingue «todavía no» de «ya no»: se insiste un par de veces antes de decirlo.
            if (sinResultado >= SIN_RESULTADO_SEGUIDOS) terminar(conLista(T.SIN_RESULTADO));
            return;
          default: return terminar(T.ERROR);
        }
      });
    }, SONDEO_EXPLICAR_MS);
  }, [terminar]);

  async function pedir(): Promise<void> {
    // `enviando` cubre el hueco entre el clic y la respuesta: dos clics seguidos mandan un solo pedido.
    if (fase !== "libre" || enviando.current) return;
    enviando.current = true;
    try {
      await enviar();
    } finally {
      enviando.current = false;
    }
  }

  async function enviar(): Promise<void> {
    limpiar();
    setExplicacion(null);
    setMensaje(T.PIDIENDO);
    setFase("pidiendo");
    // El controlador se guarda ANTES del `await`: `limpiar()` (al desmontar) también cancela el POST, y un plazo propio lo corta
    // si el servidor no responde (un temporizador, no `AbortSignal.timeout`, para que el reloj de las pruebas lo gobierne).
    const abortar = new AbortController();
    control.current = abortar;
    let vencio = false;
    plazoPedido.current = setTimeout(() => { vencio = true; abortar.abort(); }, TOPE_PEDIDO_EXPLICAR_MS);
    let respuesta: Response;
    try {
      respuesta = await fetch(RUTA, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...cuerpo, huellaCambios }), cache: "no-store", signal: abortar.signal });
    } catch {
      terminar(vencio ? T.PEDIDO_TARDO : T.ERROR);
      return;
    }
    // El plazo corre hasta leer el cuerpo (no solo hasta los encabezados).
    const cuerpoLeido = (await respuesta.json().catch(() => null)) as { readonly estado?: unknown; readonly lugar?: unknown; readonly hash?: unknown; readonly codigo?: unknown; readonly reintentarEnS?: unknown } | null;
    if (plazoPedido.current !== null) clearTimeout(plazoPedido.current);
    plazoPedido.current = null;
    if (vencio) return terminar(T.PEDIDO_TARDO);
    const datos = cuerpoLeido;
    if (!montado.current) return; // la pantalla ya no está: nada que mostrar ni temporizador que poner
    if (respuesta.status === 202) {
      const hash = datos?.hash;
      if (typeof hash !== "string" || !HASH.test(hash) || (datos?.lugar !== "EN_CURSO" && datos?.lugar !== "EN_ESPERA")) {
        terminar(T.ERROR);
        return;
      }
      const enCurso = datos.lugar === "EN_CURSO";
      setFase(enCurso ? "enCurso" : "enEspera");
      setMensaje(enCurso ? T.EN_CURSO : T.EN_ESPERA);
      sondear(hash, enCurso);
      return;
    }
    if (respuesta.status === 200 && datos?.estado === "SIN_PUNTOS") return terminar(T.SIN_PUNTOS);
    if (datos?.codigo === "ESPERA_MINIMA" && typeof datos.reintentarEnS === "number") return terminar(textoEspera(datos.reintentarEnS));
    terminar(textoDeRechazo(respuesta.status, datos?.codigo));
  }

  const ocupado = fase !== "libre";
  return (
    <div className="op-explicar">
      {/* aria-disabled y no disabled: el botón no pierde el foco al empezar; pedir() ya ignora el clic. */}
      <button type="button" className="op-explicar-boton" aria-disabled={ocupado} onClick={() => void pedir()}>
        {T.ETIQUETA}
      </button>
      <p className="nota op-explicar-estado" role="status" aria-live="polite">{mensaje}</p>
      {explicacion === null ? null : <ExplicacionIa {...explicacion} />}
    </div>
  );
}

/** La lectura de GET ?h=; null si la red falla o el servidor no responde bien (nunca se confunde con un resultado). */
async function leer(hash: string, signal: AbortSignal): Promise<Lectura | null> {
  // Cada lectura tiene su plazo y su propio controlador, enlazado al del sondeo (cancelar el sondeo la cancela).
  const propio = new AbortController();
  const cancelar = () => propio.abort();
  signal.addEventListener("abort", cancelar);
  const plazo = setTimeout(cancelar, TOPE_LECTURA_EXPLICAR_MS);
  try {
    const r = await fetch(`${RUTA}?h=${hash}`, { cache: "no-store", signal: propio.signal });
    if (!r.ok) return null;
    return leerLectura(await r.json());
  } catch {
    return null;
  } finally {
    clearTimeout(plazo);
    signal.removeEventListener("abort", cancelar);
  }
}
