/**
 * La frase de «Ahora»: código, no modelo. Lo que no está analizado no se afirma, y fuera de «al día» todo va fechado con
 * la última lectura.
 */
import type { LecturaAhora, NivelAhora } from "@/pantallas/contrato/ahora";
import { fraseDeGravedad } from "./frase-gravedad";
import type { Resumen } from "./resumen";
import * as t from "./textos";
import { diasDesde, hastaLas } from "./tiempo";

function fraseDeAlerta(r: Resumen, lectura: LecturaAhora): string {
  const { autoresEnContra: a, autoresEnContraOPendientes: completo, temas } = r.ventana;
  // Sin todas las cuentas, la mayoría podría ser de otro tema.
  const tema = completo === null ? null : t.temaDominante(temas, a);
  const porQue = tema ? ` ${t.porTema(tema)}` : "";
  const cifra = `${completo === null ? "al menos " : ""}${t.cuentas(a)} en contra ${t.enLaVentana(r.ventanaMin)}`;
  const colaDeTema = tema ? `, ${t.porTema(tema)}` : "";
  if (lectura.tipo !== "al_dia") {
    const ultima = "ultima" in lectura ? lectura.ultima : null;
    const desde = ultima ? `${hastaLas(new Date(ultima.iso), r.ahora, r.zona)} ${t.iban(a)} ` : "";
    return t.conMayuscula(`${desde}${cifra}${colaDeTema}.`);
  }
  const antes = r.anterior.autoresEnContraOPendientes;
  return antes !== null && antes < a ? `Subieron las críticas${porQue}: ${cifra}.` : t.conMayuscula(`${cifra}${colaDeTema}.`);
}

function fraseSinEstarAlDia(r: Resumen, lectura: Exclude<LecturaAhora, { tipo: "al_dia" }>): string {
  if (lectura.tipo === "primera_lectura") return t.PRIMERA_LECTURA;
  if (!lectura.ultima) return t.SIN_LEER;
  const ultima = new Date(lectura.ultima.iso);
  const hasta = hastaLas(ultima, r.ahora, r.zona);
  if (diasDesde(ultima, r.ahora, r.zona) < 0) return `${hasta} ${t.NADA_DE_HOY}`;
  const { hoy } = r;
  if (hoy.menciones === 0) return `${hasta} no había llegado ninguna mención hoy.`;
  const n = t.contables(hoy);
  if (n === 0) {
    const total = hoy.menciones;
    return `${hasta} ${t.iban(total)} ${t.menciones(total)} hoy, ${t.EN_REVISION}.`;
  }
  const detalle = hoy.analizadas === 0 ? t.sinAnalisis(hoy) : t.enContraDe(hoy);
  return `${hasta} ${t.iban(n)} ${t.menciones(n)} hoy, ${detalle}.`;
}

const esperanRevision = (donde: string, n: number): string =>
  `${donde} ${t.llegaron(n)} ${t.menciones(n)} que ${n === 1 ? "espera" : "esperan"} revisión de una persona.`;

function fraseSinConfigurar(r: Resumen): string {
  // Pasada la medianoche puede no haber ninguna de hoy y sí de anoche, dentro de la ventana.
  const [donde, c] = r.hoy.menciones > 0 ? ["Hoy", r.hoy] : [t.conMayuscula(t.enLaVentana(r.ventanaMin)), r.ventana];
  const n = t.contables(c);
  if (n === 0) return esperanRevision(donde, c.menciones);
  const inicio = `${donde} ${t.llegaron(n)} ${t.menciones(n)}`;
  if (c.analizadas > 0) return `${inicio} y no puedo analizar las nuevas.`;
  return `${inicio} y todavía no puedo ${n === 1 ? "analizarla" : "analizarlas"}.`;
}

/** La ventana sin nada que contar: o no llegó nada, o todo espera revisión. */
function fraseSinContables(r: Resumen, nivel: NivelAhora | null): string {
  const donde = t.enLaVentana(r.ventanaMin);
  const n = r.ventana.menciones;
  if (n > 0) return esperanRevision(t.conMayuscula(donde), n);
  return nivel === "calma"
    ? `Va tranquilo: ninguna mención ${donde}.`
    : `${t.conMayuscula(donde)} no ha llegado ninguna mención.`;
}

function fraseDeLaVentana(r: Resumen, nivel: NivelAhora | null): string {
  const v = r.ventana;
  const n = t.contables(v);
  if (n === 0) return fraseSinContables(r, nivel);
  const donde = t.enLaVentana(r.ventanaMin);
  if (v.sinAnalizar > 0 && (nivel === null || v.analizadas === 0)) {
    const faltan = `me ${v.sinAnalizar === 1 ? "falta" : "faltan"} ${v.sinAnalizar} por analizar`;
    return `${t.conMayuscula(t.llegaron(n))} ${t.menciones(n)} ${donde} y ${faltan}.`;
  }
  const van = `${n === 1 ? "Va" : "Van"} ${t.menciones(n)} ${donde}`;
  // Sin poder decir «calma» (p. ej., hay mucho por revisar) se dice entre cuántas se sabe.
  if (nivel === null) return `${van}, ${t.enContraDe(v, true)}.`;
  if (t.falta(v) || v.enContra > 0) return `${van}, ${t.enContraDe(v)}.`;
  return `Va tranquilo: ${t.menciones(n)} ${donde} y ninguna en contra.`;
}

/** Tras la gravedad alta, cómo va la ventana. */
function colaDeLaVentana(r: Resumen, nivel: NivelAhora | null): string {
  const v = r.ventana;
  const donde = t.conMayuscula(t.enLaVentana(r.ventanaMin));
  if (t.contables(v) === 0) {
    return v.porRevisar === 0 ? `${donde}, ninguna en contra.` : fraseSinContables(r, nivel);
  }
  if (nivel === null) return `${donde}, ${t.enContraDe(v, true)}.`;
  if (v.enContra > 0 && !t.falta(v)) return `${donde}, ${t.menciones(v.enContra)} en contra.`;
  return `${donde}, ${t.enContraDe(v)}.`;
}

function frasePrincipal(r: Resumen, nivel: NivelAhora | null): string {
  if (r.hoy.menciones === 0 && r.ventana.menciones === 0) return t.HOY_SIN_MENCIONES;
  if (!r.configurado) return fraseSinConfigurar(r);
  return fraseDeLaVentana(r, nivel);
}

export function fraseDe(r: Resumen, nivel: NivelAhora | null, lectura: LecturaAhora): string {
  const gravedad = fraseDeGravedad(r);
  const unir = (frase: string) => (gravedad ? `${frase} ${gravedad}` : frase);
  if (nivel === "alerta") return unir(fraseDeAlerta(r, lectura));
  if (lectura.tipo !== "al_dia") return unir(fraseSinEstarAlDia(r, lectura));
  if (gravedad && r.configurado) return `${gravedad} ${colaDeLaVentana(r, nivel)}`;
  return unir(frasePrincipal(r, nivel));
}
