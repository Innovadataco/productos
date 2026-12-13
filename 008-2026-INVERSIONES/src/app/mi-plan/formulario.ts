/**
 * Piezas puras de los formularios de «Mi plan»: de la fila del núcleo a lo que se ve (es-CO), de lo que se ve al cuerpo del
 * POST, lo que falta antes de enviar y la frase que resume la fila. Las usan la página (servidor) y los formularios (cliente).
 */
import type { KeyboardEvent } from "react";
import { cantidadEs, nivelEs } from "@/plan/edicion/formato";
import { MAX_TEXTO } from "@/plan/validar";
import { leerFilaDePantalla } from "@/plan/mi-plan/leer-pedido";
import { ladosQueEmpiezanAFrenar } from "@/plan/mi-plan/empieza-a-frenar";
import { deSerie, reglasQueSeQuitan } from "@/plan/mi-plan/se-quita";
import { rotuloConNivel } from "@/plan/mi-plan/textos";
import type { FilaEspecie } from "@/plan/mi-plan/tipos";
import { fecha } from "../edicion/textos";
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { CampoConError } from "../edicion/tipos";
import type { EspecieMiPlan, FilaFormulario } from "./tipos";

export const FILA_LIBRE: FilaFormulario = { comprar: "SI", vender: "SI", cuando: "PRECIO", sentido: "BAJO", nivel: "", cantidadModo: "TODAS", cantidad: "", texto: "", hasta: "", hastaPorDefinir: false, nota: "" };

export function aFormulario(f: FilaEspecie): FilaFormulario {
  const s = f.soloSi;
  const precio = s?.tipo === "PRECIO" ? s : null;
  return {
    ...FILA_LIBRE,
    comprar: f.comprar,
    vender: f.vender,
    ...(precio ? { cuando: "PRECIO" as const, sentido: precio.sentido, nivel: nivelEs(precio.nivel), cantidadModo: precio.cantidad === null ? ("TODAS" as const) : ("NUMERO" as const), cantidad: precio.cantidad === null ? "" : cantidadEs(BigInt(precio.cantidad)) } : {}),
    ...(s?.tipo === "TEXTO" ? { cuando: "TEXTO" as const, texto: s.texto } : {}),
    hasta: f.hasta ?? "",
    hastaPorDefinir: f.hastaPorDefinir,
    nota: f.nota,
  };
}

const SI_NO = { SI: "Sí", NO: "No" } as const;

/** «Comprar: No · Vender: solo si el precio de su orden es menor que $ 1.250 (300 acciones) · hasta el 30-sep-2027». */
export function resumenDeFila(f: FilaFormulario): string {
  const comprar = f.comprar === null ? "por definir" : SI_NO[f.comprar];
  const cuantas = f.cantidadModo === "TODAS" ? "todas" : f.cantidad.trim() === "" ? "falta el número" : `${f.cantidad.trim()} acciones`;
  const solo = f.cuando === "PRECIO" ? `solo ${rotuloConNivel(f.sentido, f.nivel.trim() === "" ? "…" : f.nivel.trim())} (${cuantas})` : `solo si ${f.texto.trim() === "" ? "…" : f.texto.trim()} (sin efecto: el sistema no lo evalúa)`;
  const vender = f.vender === null ? "por definir" : f.vender === "SOLO_SI" ? solo : SI_NO[f.vender];
  const hasta = f.hastaPorDefinir ? " · hasta: por definir" : rigeLaFila(f) && f.hasta !== "" ? ` · hasta el ${fecha(f.hasta)}` : "";
  return `Comprar: ${comprar} · Vender: ${vender}${hasta}`;
}

/** Lo que impide enviar: lo «por definir» y lo que falta (el servidor repite estas reglas). Con los campos del pedido. */
export function faltantes(f: FilaFormulario, fila = "filas[0]"): CampoConError[] {
  const solo = f.vender === "SOLO_SI";
  return [
    ...(f.comprar === null ? [{ campo: `${fila}.comprar`, codigo: "FILA_POR_DEFINIR" }] : []),
    ...(f.vender === null ? [{ campo: `${fila}.vender`, codigo: "FILA_POR_DEFINIR" }] : []),
    ...(f.hastaPorDefinir ? [{ campo: `${fila}.hasta`, codigo: "FILA_POR_DEFINIR" }] : []),
    ...(solo && f.cuando === "PRECIO" && f.nivel.trim() === "" ? [{ campo: `${fila}.soloSi.nivel`, codigo: "NIVEL_FALTA" }] : []),
    ...(solo && f.cuando === "PRECIO" && f.cantidadModo === "NUMERO" && f.cantidad.trim() === "" ? [{ campo: `${fila}.soloSi.cantidad`, codigo: "CANTIDAD_NO_RECONOCIDA" }] : []),
    ...(solo && f.cuando === "TEXTO" && f.texto.trim() === "" ? [{ campo: `${fila}.soloSi.texto`, codigo: "VACIO" }] : []),
    ...(f.nota.length > MAX_TEXTO ? [{ campo: `${fila}.nota`, codigo: "DEMASIADO_LARGO" }] : []),
  ];
}

const IDS_DE_CAMPO: Readonly<Record<string, string>> = { comprar: "comprar", vender: "vender", hasta: "hasta", nota: "nota", soloSi: "condicion", "soloSi.nivel": "nivel", "soloSi.texto": "texto" };

/** El id del control de una fila para un campo del pedido («soloSi.nivel» → «mp-<especie>-nivel»); sin él, el error no enlaza. */
export function idDeCampo(especieId: string, campo: string, modo: FilaFormulario["cantidadModo"]): string | undefined {
  const control = campo === "soloSi.cantidad" ? (modo === "NUMERO" ? "cuantas" : "cantidad") : IDS_DE_CAMPO[campo];
  return control === undefined ? undefined : `mp-${especieId}-${control}`;
}

/** La fila tiene un «No» o un «solo si»: solo entonces el «Hasta» rige algo (si no, el campo ni se ve). */
export const rigeLaFila = (f: FilaFormulario): boolean => f.comprar === "NO" || f.vender === "NO" || f.vender === "SOLO_SI";

/** La fila no escribe ninguna regla de la especie: Sí · Sí y sin nota. */
export const sinReglasDeEspecie = (f: FilaFormulario): boolean => f.comprar === "SI" && f.vender === "SI" && f.nota.trim() === "";

/** B3: Enter en un campo de una sola línea no envía el formulario (se guarda solo con el clic en el botón). */
export function bloquearEnter(evento: KeyboardEvent<HTMLElement>): void {
  if (evento.key === "Enter" && evento.target instanceof HTMLInputElement) evento.preventDefault();
}

/** La fila como la lee la ruta: sin enums de la base; el «Hasta» oculto va vacío (B5). */
export function cuerpoDeFila(f: FilaFormulario): Record<string, unknown> {
  const soloSi = f.vender !== "SOLO_SI" ? null : f.cuando === "TEXTO" ? { tipo: "TEXTO", texto: f.texto } : { tipo: "PRECIO", sentido: f.sentido, nivel: f.nivel, cantidad: f.cantidadModo === "TODAS" ? "" : f.cantidad };
  return { comprar: f.comprar, vender: f.vender, soloSi, hasta: rigeLaFila(f) ? f.hasta : "", hastaPorDefinir: f.hastaPorDefinir, nota: f.nota };
}

/** El cuerpo de POST /api/plan/mi-plan para una especie. */
export const cuerpoDeEspecie = (f: FilaFormulario, especie: string, versionBase: number): unknown => ({ versionBase, especie, filas: [cuerpoDeFila(f)], generales: null });

/** El cuerpo de «Guardar todo»: todas las filas, cada una con su especie, y los generales; sin `especie` (una sola versión). */
export function cuerpoDeTodo(versionBase: number, filas: readonly { readonly id: string; readonly fila: FilaFormulario }[], generales: unknown): unknown {
  return { versionBase, especie: null, filas: filas.map((e) => ({ especie: e.id, ...cuerpoDeFila(e.fila) })), generales };
}

/** El cuerpo de POST /api/plan/mi-plan para las reglas generales (sin especie ni filas). */
export function cuerpoDeGenerales(versionBase: number, minimo: string, excepciones: readonly string[], sinTopeDePeso: boolean): unknown {
  return { versionBase, especie: null, filas: [], generales: { minimo, excepciones: excepciones.map((t) => t.trim()).filter((t) => t !== ""), sinTopeDePeso } };
}

/**
 * Lo que impide «Guardar todo» (se dice ANTES de pedir la confirmación): lo «por definir» de cada fila, con el índice de la fila
 * en el pedido, y el plan que quedaría sin ninguna regla (`hayOtras`: generales escritos o reglas conservadas).
 */
export function problemasDeTodo(filas: readonly { readonly id: string; readonly fila: FilaFormulario }[], hayOtras: boolean): CampoConError[] {
  const faltan = filas.flatMap((e, i) => faltantes(e.fila, `filas[${i}]`));
  if (faltan.length > 0) return faltan;
  return hayOtras || filas.some((e) => !sinReglasDeEspecie(e.fila)) ? [] : [{ campo: "filas", codigo: "PLAN_SIN_NINGUNA" }];
}

/**
 * Lo que guardar esta fila quita de la especie (el texto de cada condicional o prohibición que existía y la fila ya no escribe).
 * Es la MISMA función pura que usa el servidor (`reglasQueSeQuitan`) sobre la fila como la leerá la ruta (`cuerpoDeFila`), así
 * la pantalla dice exactamente lo que el servidor hará. Una especie de solo lectura no quita nada.
 */
export function seQuitaDe(especie: EspecieMiPlan, hoy: string, fila: FilaFormulario): string[] {
  if (especie.soloTecnico) return [];
  const leida = leerFilaDePantalla(cuerpoDeFila(fila), especie.id);
  if (leida === null) return [];
  return reglasQueSeQuitan(especie.id, especie.reglas.map(deSerie), new Date(`${hoy}T00:00:00Z`), leida).map((r) => r.detalle);
}

/**
 * Las líneas del diálogo de confirmación de una especie: primero cada «Se quita: …» y debajo cada «Empieza a frenar: <especie> · <lado>».
 * Vacío = guardar no quita ni empieza a frenar nada (una especie se guarda sin diálogo). Las dos salen de funciones puras del servidor.
 */
export function lineasDeConfirmacion(especie: EspecieMiPlan, hoy: string, fila: FilaFormulario): string[] {
  const quita = seQuitaDe(especie, hoy, fila).map(T.SE_QUITA);
  if (especie.soloTecnico) return quita;
  const leida = leerFilaDePantalla(cuerpoDeFila(fila), especie.id);
  if (leida === null) return quita;
  const frena = ladosQueEmpiezanAFrenar(especie.id, especie.reglas.map(deSerie), new Date(`${hoy}T00:00:00Z`), leida);
  return [...quita, ...frena.map((lado) => T.EMPIEZA_A_FRENAR(especie.nemotecnico, lado === "COMPRA" ? "compra" : "venta"))];
}
