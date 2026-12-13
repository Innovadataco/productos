// Datos inventados de las pruebas de /edicion/decretos (D1, R7). No es una prueba (no termina en .test.ts).
import type { DatosEdicionDecretos, DecretoEditable, VersionVista } from "@/app/edicion/decretos/tipos-decretos";

export const ESPECIES = [
  { id: "i-a", nemotecnico: "FICTICIAA" },
  { id: "i-b", nemotecnico: "FICTICIAB" },
  { id: "i-c", nemotecnico: "FICTICIAC" },
] as const;

export const VACIO: DecretoEditable = {
  especie: "", tipo: "ORDINARIO", fechaAnuncio: "", moneda: "COP", referencia: "", nota: "", existente: false, reservadas: [],
  cuotas: [{ cuota: 1, valor: "", fechaEx: "", fechaPago: "", versionBase: 0 }],
};

/** Un decreto ya guardado de 2 cuotas (v2 y v1), cargado para su versión siguiente. */
export const GUARDADO: DecretoEditable = {
  especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-000001", nota: "primera nota", existente: true, reservadas: [3],
  cuotas: [
    { cuota: 1, valor: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 2 },
    { cuota: 2, valor: "1.234,5", fechaEx: "2027-12-14", fechaPago: "2027-12-28", versionBase: 1 },
  ],
};

export const HISTORIAL: readonly VersionVista[] = [
  { id: "h1", etiqueta: "FICTICIAA ord. 1 · v1", estado: "REEMPLAZADA", reemplazadaEl: "20-ene-2027", valor: "$ 40", fechaEx: "15-mar-2027", registrada: "12-ene-2027 09:10", por: "Dueño", nota: null, cargar: null },
  { id: "h2", etiqueta: "FICTICIAA ord. 1 · v2", estado: "VIGENTE", reemplazadaEl: null, valor: "$ 44", fechaEx: "15-mar-2027", registrada: "20-ene-2027 16:42", por: "Dueño", nota: "sfc:ficticio-000001", cargar: "FICTICIAA|ORDINARIO|2027-01-12" },
  { id: "h3", etiqueta: "FICTICIAB extra. 1 · v3", estado: "ANULADA", reemplazadaEl: null, valor: "$ 120", fechaEx: "2-mar-2027", registrada: "20-ene-2027 16:42", por: "—", nota: "duplicado", cargar: null },
];

export const DATOS: DatosEdicionDecretos = {
  especies: ESPECIES,
  formulario: VACIO,
  historial: HISTORIAL,
  anulables: [
    {
      id: "a1", etiqueta: "FICTICIAA ord. 1 · v2",
      decreto: { especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-000001" },
      cuota: { cuota: 1, valor: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 2 },
    },
  ],
  guardada: null,
};

/** Un decreto ficticio en USD ya guardado, cargado para su versión siguiente (DIV-USD). */
export const GUARDADO_USD: DecretoEditable = {
  especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "USD", referencia: "sfc:ficticio-usd-1", nota: "", existente: true, reservadas: [],
  cuotas: [{ cuota: 1, valor: "0,2", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 1 }],
};
