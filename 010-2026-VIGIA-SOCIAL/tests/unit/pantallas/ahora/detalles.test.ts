/** Cómo va la lectura y qué falta: lo dice la pantalla, con palabras, aunque la esfera no se vea. */
import { describe, expect, test } from "vitest";
import { CASOS_DEL_CONTRATO, DATOS_CALMA, ESCENARIOS } from "@/app/vitrina/ejemplos.ficticio";
import { detallesDe } from "@/pantallas/ahora/detalles";
import { calcularVista } from "@/pantallas/ahora/vista";
import type { LecturaAhora, MotivoPausa, MotivoSinAnalizar, PendientesAhora } from "@/pantallas/contrato/ahora";
import { pintar } from "./apoyo";

const ULTIMA = { iso: "2027-01-15T16:05:00Z", etiqueta: "11:05" };
const HASTA = { iso: "2027-01-15T16:35:00Z", etiqueta: "11:35" };
const NADA: PendientesAhora = { sinAnalizar: null, porRevisar: 0, vencidas: 0 };
const textos = (lectura: LecturaAhora, pendientes = NADA) => detallesDe(lectura, pendientes).map((d) => d.texto);

describe("la lectura", () => {
  test.each<[LecturaAhora, readonly string[]]>([
    [{ tipo: "al_dia", ultima: ULTIMA }, ["Última lectura: 11:05"]],
    [{ tipo: "atrasada", ultima: ULTIMA }, ["La lectura de X va atrasada", "Última lectura: 11:05"]],
    [{ tipo: "primera_lectura" }, ["Estoy leyendo X por primera vez"]],
    [{ tipo: "sin_conectar", ultima: null }, ["Falta conectar su cuenta de X"]],
    [{ tipo: "sin_conectar", ultima: ULTIMA }, ["Su cuenta de X está desconectada", "Última lectura: 11:05"]],
    [
      { tipo: "en_pausa", motivo: "x_no_responde", ultima: ULTIMA, hasta: HASTA },
      ["X no responde", "Última lectura: 11:05 · En pausa hasta: 11:35"],
    ],
    [{ tipo: "en_pausa", motivo: "x_no_responde", ultima: null, hasta: null }, ["X no responde"]],
  ])("%j dice %j", (lectura, esperado) => {
    expect(textos(lectura)).toEqual(esperado);
  });

  test("cada motivo de pausa tiene su texto, y ninguno muestra la clave", () => {
    const motivos: Record<MotivoPausa, true> = {
      x_no_responde: true, x_pide_esperar: true, x_sin_permiso: true, x_sin_creditos: true, tope_de_gasto: true, falta_configurar: true,
    };
    const dichos = (Object.keys(motivos) as MotivoPausa[]).map((motivo) => textos({ tipo: "en_pausa", motivo, ultima: null, hasta: null })[0]);

    expect(new Set(dichos).size).toBe(6);
    expect(dichos.join()).not.toContain("_");
  });
});

describe("lo pendiente", () => {
  const alDia: LecturaAhora = { tipo: "al_dia", ultima: ULTIMA };
  const faltan = (cantidad: number, motivo: MotivoSinAnalizar) => ({ ...NADA, sinAnalizar: { cantidad, desde: ULTIMA, motivo } });

  test.each<[PendientesAhora, readonly string[]]>([
    [NADA, []],
    [faltan(14, "en_cola"), ["Faltan 14 menciones por analizar. La\u00a0más\u00a0vieja:\u00a011:05"]],
    [faltan(1, "en_cola"), ["Falta 1 mención por analizar. Llegó:\u00a011:05"]],
    [faltan(2, "modelo_no_responde"), ["Faltan 2 menciones por analizar. La\u00a0más\u00a0vieja:\u00a011:05", "El análisis no responde"]],
    [faltan(6, "falta_configurar"), ["Faltan 6 menciones por analizar. La\u00a0más\u00a0vieja:\u00a011:05", "Faltan por cargar sus nombres y temas"]],
    [{ ...NADA, porRevisar: 2 }, ["2 menciones esperan la revisión de una persona"]],
    [{ ...NADA, porRevisar: 1 }, ["1 mención espera la revisión de una persona"]],
    [{ ...NADA, vencidas: 4 }, ["4 menciones se borraron sin analizar o sin revisar en las últimas 24 horas"]],
    [{ ...NADA, vencidas: 1 }, ["1 mención se borró sin analizar o sin revisar en las últimas 24 horas"]],
  ])("%j dice %j", (pendientes, esperado) => {
    expect(textos(alDia, pendientes).slice(1)).toEqual(esperado);
  });
});

describe("en la pantalla", () => {
  test("en pausa se lee el motivo y hasta cuándo, sin nivel", () => {
    const html = pintar(CASOS_DEL_CONTRATO.pausa);

    expect(html).toContain("X no responde");
    expect(html).toContain("En pausa hasta: 11:35");
    expect(html).not.toMatch(/En calma|En alerta/);
  });

  test("sin conectar, la pantalla de hoy dice qué falta", () => {
    expect(pintar(ESCENARIOS["sin-datos"])).toContain("Falta conectar su cuenta de X");
  });

  test("al día, sin nada pendiente, solo la última lectura", () => {
    expect(pintar({ tipo: "listo", datos: DATOS_CALMA })).toContain("Última lectura: 15:20");
  });
});

describe("la respuesta y el campo libre", () => {
  test.each(["respuesta", "recarga-fallida-con-respuesta"] as const)("«%s» muestra la pregunta y lo que contesta", (caso) => {
    const html = pintar(CASOS_DEL_CONTRATO[caso]);

    expect(html).toContain("«¿A qué hora hablaron más?»");
    expect(html).toContain("Entre las 9:00 y las 10:00: 21 menciones, 17 en contra.");
  });

  test("el campo para escribir no se ve: en esta entrega el servidor lo rechaza", () => {
    expect(pintar(ESCENARIOS.calma)).not.toContain("<form");
  });
});

describe("un ajuste que no se puede leer", () => {
  const SIGUE = "Un ajuste de su cuenta no se puede leer. Vigía sigue funcionando con el valor habitual. Avise a IDC.";
  const NO_ANALIZA = "Un ajuste de su cuenta no se puede leer y Vigía no está analizando sus menciones. Avise a IDC.";
  const lectura: LecturaAhora = { tipo: "sin_conectar", ultima: null };
  const motivos = (detalles: readonly { texto: string; motivo?: boolean }[]) => detalles.filter((d) => d.motivo).map((d) => d.texto);

  test.each([["con_valor_habitual", SIGUE, NO_ANALIZA], ["sin_analisis", NO_ANALIZA, SIGUE]] as const)(
    "«%s» sale en su renglón, con datos y sin ellos, y nunca con la otra",
    (ajuste, suya, otra) => {
      const conDatos = calcularVista({ tipo: "listo", datos: { ...DATOS_CALMA, ajuste } });
      const sinDatos = calcularVista({ tipo: "sin_datos", lectura, ajuste });
      for (const vista of [conDatos, sinDatos]) {
        expect(motivos(vista.detalles)[0]).toBe(suya);
        expect(vista.detalles.map((d) => d.texto)).not.toContain(otra);
      }
    },
  );

  test("sin ajuste dañado no sale ninguna", () => {
    const dichos = calcularVista({ tipo: "listo", datos: DATOS_CALMA }).detalles.map((d) => d.texto);
    expect(dichos).not.toContain(SIGUE);
    expect(dichos).not.toContain(NO_ANALIZA);
  });
});
