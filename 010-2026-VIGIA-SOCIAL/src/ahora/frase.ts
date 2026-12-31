/**
 * La frase de «Ahora»: código, no modelo. Lo que no está analizado no se afirma, y fuera de «al día» todo va fechado con
 * la última lectura.
 */
import type { LecturaAhora, NivelAhora } from "@/pantallas/contrato/ahora";
import { fraseDeGravedad } from "./frase-gravedad";
import type { Conteos, Resumen } from "./resumen";
import * as t from "./textos";
import { desdeLas, diasDesde, hastaLas } from "./tiempo";
import { lecturaVigente } from "./vigencia";

/** Lo guardado después de la última lectura terminada no se fecha con ella: se dice que falta. `null` si no hay. */
export function soloUnaParte(r: Resumen, ultima: Date): string | null {
  if (diasDesde(ultima, r.ahora, r.zona) < 0 && r.hoy.menciones > 0) return t.DE_HOY_UNA_PARTE;
  return r.parcialEn ? t.DESPUES_UNA_PARTE : null;
}

function fraseDeAlerta(r: Resumen, lectura: LecturaAhora): string {
  const { autoresEnContra: a, autoresEnContraOPendientes: completo, temas } = r.ventana;
  // Sin todas las cuentas, la mayoría podría ser de otro tema.
  const tema = completo === null ? null : t.temaDominante(temas, a);
  const ultima = "ultima" in lectura && lectura.ultima ? new Date(lectura.ultima.iso) : null;
  const parte = lectura.tipo !== "al_dia" && ultima !== null && soloUnaParte(r, ultima) !== null;
  const cifra = `${completo === null || parte ? "al menos " : ""}${t.cuentas(a)} en contra ${t.enLaVentana(r.ventanaMin)}`;
  // Se nombra con más de la mitad de las cuentas, no con todas.
  const colaDeTema = tema ? `, la mayoría ${t.porTema(tema)}` : "";
  if (lectura.tipo !== "al_dia") {
    // Aquí va primero la alerta (contrato, §4).
    if (parte) return `${t.conMayuscula(`${cifra}${colaDeTema}`)}. ${desdeLas(ultima, r.ahora, r.zona)} tengo solo una parte.`;
    const desde = ultima ? `${hastaLas(ultima, r.ahora, r.zona)} ${t.iban(a)} ` : "";
    return t.conMayuscula(`${desde}${cifra}${colaDeTema}.`);
  }
  const antes = r.anterior.autoresEnContraOPendientes;
  return antes !== null && antes < a ? `Subieron las críticas: ${cifra}${colaDeTema}.` : t.conMayuscula(`${cifra}${colaDeTema}.`);
}

/** Pasada la medianoche, las críticas de anoche se dicen mientras sigan en la ventana. */
function terminadaAyer({ ventana: v, ventanaMin, hoy, parcialEn }: Resumen): string {
  if (hoy.menciones > 0) {
    const detalle = (c: Conteos) => `${t.menciones(c.menciones)}, ${c.analizadas === 0 ? t.sinAnalisis(c) : t.enContraDe(c)}.`;
    return v.menciones > hoy.menciones && v.enContra > 0
      ? `${t.DE_HOY_UNA_PARTE}. ${t.conMayuscula(t.enLaVentana(ventanaMin))}, ${detalle(v)}`
      : `${t.DE_HOY_UNA_PARTE}: ${detalle(hoy)}`;
  }
  if (v.enContra === 0) return t.NADA_DE_HOY;
  const donde = t.enLaVentana(ventanaMin);
  const cuantas = t.menciones(v.menciones);
  return t.nadaDeHoyPero(
    parcialEn
      ? `${t.DESPUES_UNA_PARTE}. ${t.conMayuscula(donde)}, ${cuantas}, ${t.enContraDe(v)}`
      : `${t.iban(v.menciones)} ${cuantas} ${donde}, ${t.enContraDe(v)}`,
  );
}

function fraseSinEstarAlDia(r: Resumen, lectura: Exclude<LecturaAhora, { tipo: "al_dia" }>): string {
  if (lectura.tipo === "primera_lectura") return t.PRIMERA_LECTURA;
  if (!lectura.ultima) return t.SIN_LEER;
  const ultima = new Date(lectura.ultima.iso);
  const hasta = hastaLas(ultima, r.ahora, r.zona);
  if (diasDesde(ultima, r.ahora, r.zona) < 0) return `${hasta} ${terminadaAyer(r)}`;
  const { hoy } = r;
  const n = hoy.menciones;
  const parte = soloUnaParte(r, ultima);
  if (n === 0) {
    if (parte) return `${hasta} ${parte}. ${t.HOY_NO_CONSTA}`;
    return `${hasta} no ${hoy.completo ? "había llegado" : "me constaba"} ninguna mención hoy.`;
  }
  const detalle = hoy.analizadas === 0 ? t.sinAnalisis(hoy) : t.enContraDe(hoy, parte !== null || !hoy.completo || t.falta(hoy));
  if (parte) return `${hasta} ${parte}. Hoy ${n === 1 ? "va" : "van"} ${t.menciones(n)}, ${detalle}.`;
  return `${hasta} ${t.iban(n)} ${t.menciones(n)} hoy, ${detalle}.`;
}

const esperanRevision = (donde: string, n: number): string =>
  `${donde} ${t.llegaron(n)} ${t.menciones(n)} que ${n === 1 ? "espera" : "esperan"} revisión de una persona.`;

function fraseSinConfigurar(r: Resumen): string {
  // Pasada la medianoche puede no haber ninguna de hoy y sí de anoche, dentro de la ventana.
  const [donde, c] = r.hoy.menciones > 0 ? ["Hoy", r.hoy] : [t.conMayuscula(t.enLaVentana(r.ventanaMin)), r.ventana];
  const n = c.menciones;
  if (t.todoPorRevisar(c)) return esperanRevision(donde, n);
  const inicio = `${donde} ${t.llegaron(n)} ${t.menciones(n)}`;
  if (c.enContra > 0) return `${inicio}, ${t.enContraDe(c)}, y no puedo analizar las nuevas.`;
  if (c.analizadas > 0) return `${inicio} y no puedo analizar las nuevas.`;
  if (c.porRevisar > 0) return `${inicio}, ${t.sinAnalisis(c)}, y no puedo analizar las nuevas.`;
  return `${inicio} y todavía no puedo ${n === 1 ? "analizarla" : "analizarlas"}.`;
}

/** La ventana sin nada que contar: o no llegó nada, o todo espera revisión. */
function fraseSinContar(r: Resumen, nivel: NivelAhora | null): string {
  const donde = t.enLaVentana(r.ventanaMin);
  const n = r.ventana.menciones;
  if (n > 0) return esperanRevision(t.conMayuscula(donde), n);
  return nivel === "calma"
    ? `Va tranquilo: ninguna mención ${donde}.`
    : `${t.conMayuscula(donde)} no ${r.ventana.autoresEnContraOPendientes === null ? "me consta" : "ha llegado"} ninguna mención.`;
}

/** Lo que falta manda en la frase; lo que ya se sabe en contra no se calla. */
function fraseConFaltantes(v: Conteos, donde: string): string {
  const inicio = `${t.conMayuscula(t.llegaron(v.menciones))} ${t.menciones(v.menciones)} ${donde}`;
  if (v.analizadas === 0 && v.porRevisar > 0) return `${inicio}, ${t.sinAnalisis(v)}.`;
  // Lo demás se da por analizado, salvo que algo llegara sin texto: entonces se dice entre cuántas.
  const restan = t.hayPerdidas(v);
  const criticas = v.enContra > 0 || restan ? `, ${t.enContraDe(v, restan)},` : "";
  const faltan =
    v.porRevisar > 0
      ? `${v.sinAnalizar + v.porRevisar} están ${t.SIN_ANALIZAR_O_REVISAR}`
      : `me ${v.sinAnalizar === 1 ? "falta" : "faltan"} ${v.sinAnalizar} por analizar`;
  return `${inicio}${criticas} y ${faltan}.`;
}

function fraseDeLaVentana(r: Resumen, nivel: NivelAhora | null): string {
  const v = r.ventana;
  const n = v.menciones;
  if (n === 0 || t.todoPorRevisar(v)) return fraseSinContar(r, nivel);
  const donde = t.enLaVentana(r.ventanaMin);
  if (v.sinAnalizar > 0 && (nivel === null || v.analizadas === 0)) return fraseConFaltantes(v, donde);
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
  if (v.menciones === 0 && nivel === "calma") return `${donde}, ninguna en contra.`;
  if (v.menciones === 0 || t.todoPorRevisar(v)) return fraseSinContar(r, nivel);
  if (nivel === null) return `${donde}, ${t.enContraDe(v, true)}.`;
  if (v.enContra > 0 && !t.falta(v)) return `${donde}, ${t.menciones(v.enContra)} en contra.`;
  return `${donde}, ${t.enContraDe(v)}.`;
}

function frasePrincipal(r: Resumen, nivel: NivelAhora | null): string {
  if (r.hoy.menciones === 0 && r.ventana.menciones === 0) {
    if (r.hoy.completo) return t.HOY_SIN_MENCIONES;
    // De todo el día no se sabe; de la ventana, sí.
    return nivel === "calma" ? fraseSinContar(r, nivel) : t.HOY_NO_CONSTA;
  }
  if (!r.configurado) return fraseSinConfigurar(r);
  return fraseDeLaVentana(r, nivel);
}

export function fraseDe(r: Resumen, nivel: NivelAhora | null, recibida: LecturaAhora): string {
  const lectura = lecturaVigente(r, recibida);
  const gravedad = fraseDeGravedad(r);
  const unir = (frase: string) => (gravedad ? `${frase} ${gravedad}` : frase);
  if (nivel === "alerta") return unir(fraseDeAlerta(r, lectura));
  if (lectura.tipo !== "al_dia") return unir(fraseSinEstarAlDia(r, lectura));
  if (gravedad && r.configurado) return `${gravedad} ${colaDeLaVentana(r, nivel)}`;
  return unir(frasePrincipal(r, nivel));
}
