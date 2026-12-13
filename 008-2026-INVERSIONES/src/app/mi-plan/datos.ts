/**
 * Qué muestra /mi-plan: la propuesta, calculada SOLO leyendo la versión vigente (nada se guarda al leer), más la última
 * versión (contra ella se guarda) y la programada, si la hay. Solo lectura: ningún `create`, `update` ni `delete`.
 */
import "server-only";
import type { PrismaClient } from "@prisma/client";
import { nivelEs } from "@/plan/edicion/formato";
import { leerVersiones } from "@/plan/lectura";
import { chocaConLaFila } from "@/plan/mi-plan/conflictos";
import { leerReglasDeVersion } from "@/plan/mi-plan/leer-reglas";
import { leerEspecie, leerGeneralesPropuestos } from "@/plan/mi-plan/propuesta";
import { aSerie } from "@/plan/mi-plan/se-quita";
import { fechaEnBogota } from "@/precios/horario";
import { dia } from "../_plan/serializar";
import { vigenteEn } from "../plan/vista";
import { leerEspecies } from "../edicion/lecturas";
import { aFormulario } from "./formulario";
import type { DatosMiPlan, EspecieMiPlan, VersionMiPlan } from "./tipos";

const aVersion = (v: { readonly version: number; readonly vigenteDesde: Date }): VersionMiPlan => ({ numero: v.version, desde: dia(v.vigenteDesde) });

export async function datosMiPlan(db: PrismaClient, hoyDado?: Date): Promise<DatosMiPlan> {
  const hoy = hoyDado ?? fechaEnBogota(new Date());
  const [versiones, instrumentos] = await Promise.all([leerVersiones(db), leerEspecies(db)]);
  const ultima = versiones[0] ?? null; // leerVersiones ordena de la más nueva a la más vieja
  const vigente = vigenteEn(versiones, hoy);
  const reglas = vigente ? await leerReglasDeVersion(db, vigente.id) : [];
  const vigentes = reglas.filter((r) => r.plazoHasta === null || r.plazoHasta.getTime() >= hoy.getTime());
  const generales = leerGeneralesPropuestos(reglas, hoy);
  const especies = instrumentos.map((i): EspecieMiPlan => {
    const l = leerEspecie(i.id, reglas, hoy);
    const propias = vigentes.filter((r) => r.instrumentoId === i.id);
    return {
      id: i.id, nemotecnico: i.nemotecnico, fila: aFormulario(l.fila), origen: l.origen,
      conservadas: l.conservadas.map((r) => ({ texto: r.detalle, choca: chocaConLaFila(r) })),
      conReglas: l.reclamadas.length + l.conservadas.length > 0, otrasReglas: vigentes.length - l.reclamadas.length,
      soloTecnico: l.tecnica, reglas: l.tecnica ? [] : propias.map(aSerie), reglasTexto: l.tecnica ? propias.map((r) => r.detalle) : [],
    };
  });
  return {
    estado: ultima ? "LISTO" : "SIN_PLAN",
    hoy: dia(hoy),
    versionBase: ultima?.version ?? 0,
    vigente: vigente ? aVersion(vigente) : null,
    programada: ultima && ultima.vigenteDesde.getTime() > hoy.getTime() ? aVersion(ultima) : null,
    especies,
    generales: { minimo: generales.generales.minimo === null ? "" : nivelEs(generales.generales.minimo), excepciones: generales.generales.excepciones, sinTopeDePeso: generales.generales.sinTopeDePeso },
    generalesOrigen: generales.origen,
    generalesConservadas: generales.conservadas.map((r) => r.detalle),
    generalesTextoMinimo: generales.textoPropio,
    generalesOtras: vigentes.filter((r) => r.instrumentoId !== null).length,
  };
}
