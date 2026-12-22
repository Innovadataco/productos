import "server-only";
/**
 * INV-SPEC-18 · F4 · Los movimientos esperados de la especie de la hoja de vida, uno por decreto. SOLO lectura y solo para el dueño: `cargarHoja` lo
 * llama DESPUÉS de `datosDeHoja` (que exige al dueño: sin sesión, a /ingresar; la familia, 404), así que un familiar o un dueño sin sesión nunca llega aquí.
 * Lee con `leerEsperadosUnidos` (cada esperado unido a SU decreto vigente; lo que no coincide no sale, y deja su señal en el registro) y arma la fila de cada decreto
 * DESDE su unido con `aFila`, la misma de /dividendos (nunca por posición). La clave del mapa es el id Y la versión del decreto: un esperado de otra versión no se une. Nada se escribe y ningún precio entra aquí.
 */
import type { PrismaClient } from "@prisma/client";
import { leerEsperadosUnidos } from "@/esperados/unidos";
import type { DatosEspecie } from "@/operar/hoja/tipos";
import { registrarDescartes } from "../../dividendos/registrar-descartes";
import { aFila, aVistaEsperados, type EsperadoVista } from "../../dividendos/serializar-esperados";
import type { EsperadosPorDecreto } from "./tipos-vista";
import { claveDeDecretoVigente } from "./vista-plegables";

/** Los esperados de la especie por decreto. Una lectura que falla se propaga: quien llama decide (la carga degrada y sigue). */
export async function esperadosDeLaHoja(db: PrismaClient, datos: DatosEspecie, hoy: Date): Promise<EsperadosPorDecreto> {
  const { instrumento } = datos;
  const unidos = await leerEsperadosUnidos(db, [instrumento.id], hoy);
  registrarDescartes(unidos.descartados);
  const nemotecnicos = new Map([[instrumento.id, instrumento.nemotecnico ?? instrumento.nombre]]);
  // La sección solo decide si hay algo que mostrar (un ERROR no muestra nada); las filas NO salen de ella por posición sino de cada unido.
  if (aVistaEsperados(unidos, nemotecnicos, hoy).tipo !== "OK") return new Map();
  const porDecreto = new Map<string, EsperadoVista>();
  for (const u of unidos.unidos) {
    const clave = claveDeDecretoVigente(u.decreto.id, u.decreto.version);
    if (!porDecreto.has(clave)) porDecreto.set(clave, aFila(u, nemotecnicos));
  }
  return porDecreto;
}
