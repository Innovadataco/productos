/** Las frases de la tabla §4 del contrato, TAL CUAL, y sus bordes. */
import { describe, expect, test } from "vitest";
import type { LecturaAhora } from "@/pantallas/contrato/ahora";
import { fraseDe } from "@/ahora/frase";
import { nivelDe } from "@/ahora/nivel";
import { AGUA, PUENTE, aMedias, alDia, atrasada, conteos, enPausa, hora, resumen, sinConectar, ventana, type Cambios } from "./apoyo";

const frase = (cambios: Cambios, lectura: LecturaAhora = alDia()) => {
  const r = resumen(cambios);
  return fraseDe(r, nivelDe(r, { umbral: 10, lectura }), lectura);
};
const cuentas = (a: number, menciones = a + 3) =>
  ventana(menciones, {
    autoresEnContra: a,
    autoresEnContraOPendientes: a,
    enContra: a,
    temas: [{ nombre: AGUA, autores: a }],
  });
const antes = (n: number | null) => ({ autoresEnContraOPendientes: n });
const cinco = { hoy: conteos(5), ventana: ventana(5) };
const grave = (en: Date, tema: string | null = PUENTE) => ({ en, tema });
const unaGrave = { total: 1, deAyer: 0, recientes: [grave(hora("11:20"))] };

describe("frases de la tabla §4", () => {
  test("calma", () => {
    expect(frase(cinco)).toBe("Va tranquilo: 5 menciones en la última hora y ninguna en contra.");
  });

  test("alerta que sube", () => {
    expect(frase({ ventana: cuentas(17), anterior: antes(4) })).toBe(
      "Subieron las críticas: 17 cuentas en contra en la última hora, la mayoría por el corte de agua.",
    );
  });

  test("alerta que no sube", () => {
    expect(frase({ ventana: cuentas(17), anterior: antes(17) })).toBe(
      "17 cuentas en contra en la última hora, la mayoría por el corte de agua.",
    );
  });

  test("gravedad alta sin alerta", () => {
    expect(frase({ ...cinco, gravedadAlta: unaGrave })).toBe(
      "Hoy llegó 1 mención de gravedad alta, a las 11:20, por la obra del puente. En la última hora, ninguna en contra.",
    );
  });

  test("sin menciones hoy", () => {
    expect(frase({})).toBe("Hoy no ha llegado ninguna mención.");
  });

  test("sin analizar, no cambia el nivel", () => {
    const v = ventana(5, { analizadas: 3, sinAnalizar: 2 });
    expect(frase({ hoy: v, ventana: v })).toBe(
      "Van 5 menciones en la última hora, ninguna en contra entre las 3 que ya analicé.",
    );
  });

  test("sin analizar, podría cambiarlo", () => {
    const v = ventana(16, { analizadas: 2, sinAnalizar: 14, autoresEnContraOPendientes: 14 });
    expect(frase({ hoy: v, ventana: v })).toBe(
      "Llegaron 16 menciones en la última hora y me faltan 14 por analizar.",
    );
  });

  test("por revisar de la última hora: cuentan en el total; las de antes no cambian la frase", () => {
    const v = ventana(7, { analizadas: 5, porRevisar: 2, autoresEnContraOPendientes: 2 });
    const pendientes = { sinAnalizar: 0, masViejaEn: null, porRevisar: 2, vencidas: 4 };
    expect(frase({ hoy: v, ventana: v, pendientes })).toBe(
      "Van 7 menciones en la última hora, ninguna en contra entre las 5 que ya analicé.",
    );
    expect(frase({ hoy: conteos(9, { analizadas: 7, porRevisar: 2 }), ventana: ventana(5), pendientes })).toBe(frase(cinco));
  });

  test("falta configurar", () => {
    const v = ventana(6, { analizadas: 0, sinAnalizar: 6, autoresEnContraOPendientes: 6 });
    expect(frase({ configurado: false, hoy: v, ventana: v })).toBe(
      "Hoy llegaron 6 menciones y todavía no puedo analizarlas.",
    );
  });

  test.each([
    ["pausa con datos", enPausa(hora("11:05")), "11:20", 8, 1, "Hasta las 11:05 iban 8 menciones hoy, 1 en contra."],
    ["pausa por gasto", enPausa(hora("16:40")), "16:50", 12, 3, "Hasta las 16:40 iban 12 menciones hoy, 3 en contra."],
    ["atrasada", atrasada(hora("13:10")), "14:00", 6, 0, "Hasta las 13:10 iban 6 menciones hoy, ninguna en contra."],
    ["desconectada", sinConectar(hora("14:25")), "16:00", 9, 2, "Hasta las 14:25 iban 9 menciones hoy, 2 en contra."],
  ])("%s", (_caso, lectura, ahora, menciones, enContra, esperada) => {
    expect(frase({ ahora: hora(ahora), hoy: conteos(menciones, { enContra }) }, lectura)).toBe(esperada);
  });

  test("desconectada en plena alerta", () => {
    expect(frase({ ahora: hora("14:40"), ventana: cuentas(17), anterior: antes(0) }, sinConectar(hora("14:25")))).toBe(
      "Hasta las 14:25 iban 17 cuentas en contra en la última hora, la mayoría por el corte de agua.",
    );
  });
});

describe("sin poder decir calma, las críticas ya analizadas no se callan", () => {
  const v = (menciones: number, cambios: Parameters<typeof ventana>[1]) =>
    ventana(menciones, { autoresEnContra: 9, autoresEnContraOPendientes: 10, enContra: 9, ...cambios });
  const deLaVentana = (w: ReturnType<typeof ventana>) => frase({ hoy: w, ventana: w });

  test("la del contrato, tal cual", () => {
    expect(deLaVentana(v(31, { analizadas: 30, sinAnalizar: 1 }))).toBe(
      "Llegaron 31 menciones en la última hora, 9 en contra, y me falta 1 por analizar.",
    );
  });

  test("lo que espera revisión se dice junto a lo que falta por analizar", () => {
    expect(deLaVentana(v(31, { analizadas: 20, sinAnalizar: 1, porRevisar: 10 }))).toBe(
      "Llegaron 31 menciones en la última hora, 9 en contra, y 11 están sin analizar o por revisar.",
    );
    expect(deLaVentana(v(31, { analizadas: 20, sinAnalizar: 1, porRevisar: 10, enContra: 0 }))).toBe(
      "Llegaron 31 menciones en la última hora y 11 están sin analizar o por revisar.",
    );
  });

  test("lo que llegó sin texto no pasa por analizado", () => {
    expect(deLaVentana(v(31, { analizadas: 20, sinAnalizar: 1 }))).toBe(
      "Llegaron 31 menciones en la última hora, 9 en contra entre las 20 que ya analicé, y me falta 1 por analizar.",
    );
    expect(deLaVentana(v(31, { analizadas: 20, sinAnalizar: 1, enContra: 0 }))).toBe(
      "Llegaron 31 menciones en la última hora, ninguna en contra entre las 20 que ya analicé, y me falta 1 por analizar.",
    );
    expect(deLaVentana(v(31, { analizadas: 0, sinAnalizar: 1, enContra: 0 }))).toBe(
      "Llegaron 31 menciones en la última hora, ninguna analizada, y me falta 1 por analizar.",
    );
  });

  test("con una ventana de 15 minutos, una lectura de hace más de 15 no dice que no ha llegado nada", () => {
    expect(frase({ ventanaMin: 15 }, alDia(hora("15:05")))).toBe("Hasta las 15:05 no había llegado ninguna mención hoy.");
  });

  test("sin haber leído al menos media ventana no hay calma, y lo que se dice va fechado", () => {
    const cambios = { ventanaMin: 15, hoy: conteos(3) };
    expect(frase(cambios, alDia(hora("15:14")))).toBe("Va tranquilo: ninguna mención en los últimos 15 minutos.");
    expect(frase(cambios, alDia(hora("15:13")))).toBe("Hasta las 15:13 iban 3 menciones hoy, ninguna en contra.");
  });

  test("sin configurar tampoco", () => {
    const hoy = conteos(8, { analizadas: 5, sinAnalizar: 3, enContra: 2 });
    expect(frase({ configurado: false, hoy })).toBe(
      "Hoy llegaron 8 menciones, 2 en contra entre las 5 que ya analicé, y no puedo analizar las nuevas.",
    );
  });

  test("con una lectura de hace más de 30 minutos, aunque llegue «al día», va fechada y ni «tranquilo» ni «subieron»", () => {
    const vieja = alDia(hora("14:50"));
    expect(frase(cinco, vieja)).toBe("Hasta las 14:50 iban 5 menciones hoy, ninguna en contra.");
    expect(frase({ hoy: conteos(1), gravedadAlta: unaGrave }, vieja)).toMatch(
      /^Hasta las 14:50 iba 1 mención hoy, ninguna en contra\. Hoy llegó 1 mención de gravedad alta/,
    );
    expect(frase({ ventana: cuentas(17), anterior: antes(4) }, vieja)).toBe(
      "Hasta las 14:50 iban 17 cuentas en contra en la última hora, la mayoría por el corte de agua.",
    );
  });
});

describe("falta alguna publicación de las contadas", () => {
  test("la alerta sigue, dice «al menos» y no nombra tema: la mayoría podría ser otra", () => {
    const v = { ...cuentas(17), autoresEnContraOPendientes: null };
    expect(frase({ ventana: v, anterior: antes(4) })).toBe(
      "Subieron las críticas: al menos 17 cuentas en contra en la última hora.",
    );
    expect(frase({ ventana: v, anterior: antes(null) })).toBe(
      "Al menos 17 cuentas en contra en la última hora.",
    );
    expect(frase({ ventana: v }, enPausa(hora("15:00")))).toMatch(/^Hasta las 15:00 iban al menos 17 cuentas en contra/);
  });
});

describe("«subieron» solo si está demostrado", () => {
  test.each([
    ["antes hubo las mismas", antes(17)],
    ["antes hubo más", antes(30)],
    ["no se sabe cuántas hubo", antes(null)],
  ])("%s", (_caso, anterior) => {
    expect(frase({ ventana: cuentas(17), anterior })).not.toContain("Subieron");
  });

  test.each([enPausa(hora("15:00")), atrasada(hora("15:00")), sinConectar(hora("15:00"))])(
    "fuera de «al día» ($tipo) empieza por «Hasta las» y no dice que subieron",
    (lectura) => {
      const texto = frase({ ventana: cuentas(17), anterior: antes(0) }, lectura);
      expect(texto).toMatch(/^Hasta las 15:00 iban 17 cuentas/);
      expect(texto.toLowerCase()).not.toContain("subieron");
    },
  );
});

describe("el tema", () => {
  const con = (temas: { nombre: string; autores: number }[]) => frase({ ventana: { ...cuentas(17), temas } });

  test.each([
    ["hay empate", [{ nombre: AGUA, autores: 9 }, { nombre: PUENTE, autores: 9 }]],
    ["gana «otro»", [{ nombre: AGUA, autores: 5 }, { nombre: "otro", autores: 12 }]],
    ["ninguno reúne a más de la mitad de las cuentas", [{ nombre: AGUA, autores: 8 }, { nombre: PUENTE, autores: 7 }]],
    ["no hay temas", []],
  ])("no se nombra si %s", (_caso, temas) => {
    expect(con(temas)).toBe("Subieron las críticas: 17 cuentas en contra en la última hora.");
  });

  test("la mitad justa no es mayoría", () => {
    const v = { ...cuentas(10), temas: [{ nombre: AGUA, autores: 5 }] };
    expect(frase({ ventana: v, anterior: antes(10) })).toBe("10 cuentas en contra en la última hora.");
  });

  test("sin artículo en la lista del cliente, se cita como tema", () => {
    expect(con([{ nombre: "parques", autores: 9 }])).toBe(
      "Subieron las críticas: 17 cuentas en contra en la última hora, la mayoría por el tema «parques».",
    );
  });
});

describe("gravedad alta", () => {
  test("sin hora exacta se cuenta, pero no se le inventa una", () => {
    const g = (total: number, horas: string[], hoy = cinco.hoy) =>
      frase({ ...cinco, hoy, gravedadAlta: { total, deAyer: 0, recientes: horas.map((h) => ({ en: hora(h), tema: null })) } });
    expect(g(1, [])).toContain("Hoy llegó 1 mención de gravedad alta. En la última hora");
    expect(g(3, [])).toContain("Hoy llegaron 3 menciones de gravedad alta. En la última hora");
    expect(g(3, ["11:05"])).toContain("Hoy llegaron 3 menciones de gravedad alta; una de ellas, a las 11:05.");
    expect(g(3, ["11:05", "10:40"])).toContain("de gravedad alta; dos de ellas, a las 10:40 y 11:05.");
    // Pudo perderse una más nueva.
    expect(g(2, ["11:05", "10:40"], aMedias(conteos(5)))).toContain("de gravedad alta; las últimas que me constan, a las 10:40 y 11:05.");
  });

  test("varias: el total y las tres más recientes, en orden de hora", () => {
    const recientes = [grave(hora("11:05")), grave(hora("10:40")), grave(hora("9:12"))];
    expect(frase({ ...cinco, gravedadAlta: { total: 5, deAyer: 0, recientes } })).toContain(
      "Hoy llegaron 5 menciones de gravedad alta; las últimas, a las 9:12, 10:40 y 11:05.",
    );
  });

  test("si alguna fue a la una, cada hora lleva su artículo", () => {
    const con = (...horas: string[]) =>
      frase({ ...cinco, gravedadAlta: { total: horas.length, deAyer: 0, recientes: horas.map((h) => grave(hora(h))) } });
    expect(con("3:00", "2:10", "1:05")).toContain("las últimas, a la 1:05, a las 2:10 y a las 3:00.");
    expect(con("1:20", "1:05")).toContain("las últimas, a la 1:05 y 1:20.");
  });

  test("sin poder asegurar calma, la cola dice entre cuántas", () => {
    const v = ventana(12, { analizadas: 5, porRevisar: 7, autoresEnContraOPendientes: 12 });
    expect(frase({ hoy: v, ventana: v, gravedadAlta: unaGrave })).toMatch(
      /En la última hora, ninguna en contra entre las 5 que ya analicé\.$/,
    );
  });

  test("la cola no dice «ninguna en contra» si toda la última hora espera revisión", () => {
    const v = ventana(2, { analizadas: 0, porRevisar: 2, autoresEnContraOPendientes: 2 });
    expect(frase({ hoy: conteos(3, { porRevisar: 2 }), ventana: v, gravedadAlta: unaGrave })).toMatch(
      /En la última hora llegaron 2 menciones que esperan revisión de una persona\.$/,
    );
  });

  test("la cola dice entre cuántas si hay en contra y falta analizar", () => {
    const v = ventana(5, { analizadas: 3, sinAnalizar: 2, enContra: 1, autoresEnContra: 1, autoresEnContraOPendientes: 3 });
    expect(frase({ hoy: v, ventana: v, gravedadAlta: unaGrave })).toMatch(
      /En la última hora, 1 en contra entre las 3 que ya analicé\.$/,
    );
  });

  test("sin configurar, la gravedad va después de lo que no se puede analizar", () => {
    const hoy = conteos(4, { analizadas: 1, sinAnalizar: 3 });
    expect(frase({ configurado: false, hoy, gravedadAlta: unaGrave })).toMatch(
      /^Hoy llegaron 4 menciones y no puedo analizar las nuevas\. Hoy llegó 1 mención de gravedad alta/,
    );
  });

  test("se nombra la de hoy aunque ya no sea de la última hora", () => {
    expect(frase({ hoy: conteos(1, { enContra: 1 }), gravedadAlta: unaGrave })).toContain("a las 11:20");
  });

  test("con alerta, primero la alerta y sin la cola de la última hora", () => {
    expect(frase({ ventana: cuentas(17), anterior: antes(17), gravedadAlta: unaGrave })).toBe(
      "17 cuentas en contra en la última hora, la mayoría por el corte de agua. Hoy llegó 1 mención de gravedad alta, a las 11:20, por la obra del puente.",
    );
  });

  test("pasada la medianoche, la de anoche sigue como «ayer, 23:50»", () => {
    const gravedadAlta = { total: 1, deAyer: 1, recientes: [grave(hora("23:50", 14), null)] };
    const v = ventana(1, { enContra: 1, autoresEnContra: 1, autoresEnContraOPendientes: 1 });
    expect(frase({ ahora: hora("0:20"), ventana: v, gravedadAlta }, alDia(hora("0:19")))).toBe(
      "En la última hora llegó 1 mención de gravedad alta, ayer, 23:50. En la última hora, 1 mención en contra.",
    );
  });

  test("una de anoche y otra de hoy", () => {
    const recientes = [grave(hora("0:10")), grave(hora("23:50", 14))];
    const texto = frase({ ahora: hora("0:20"), gravedadAlta: { total: 2, deAyer: 1, recientes } }, alDia(hora("0:19")));
    expect(texto).toContain("Entre ayer y hoy llegaron 2 menciones de gravedad alta; las últimas, ayer, 23:50 y a las 0:10.");
  });

  test("en pausa también se nombra", () => {
    expect(frase({ hoy: conteos(1, { enContra: 1 }), gravedadAlta: unaGrave }, enPausa(hora("12:00")))).toBe(
      "Hasta las 12:00 iba 1 mención hoy, 1 en contra. Hoy llegó 1 mención de gravedad alta, a las 11:20, por la obra del puente.",
    );
  });
});

describe("lo no analizado nunca pasa por «ninguna en contra»", () => {
  test("pausa sin nada analizado", () => {
    const hoy = conteos(8, { analizadas: 0, sinAnalizar: 8 });
    expect(frase({ hoy }, enPausa(hora("11:05")))).toBe("Hasta las 11:05 iban 8 menciones hoy, todavía sin analizar.");
  });

  test("pausa con parte analizada", () => {
    const hoy = conteos(8, { analizadas: 3, sinAnalizar: 5 });
    expect(frase({ hoy }, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05 iban 8 menciones hoy, ninguna en contra entre las 3 que ya analicé.",
    );
  });

  test("sin nada analizado, lo que espera revisión no se da por «sin analizar»", () => {
    const mixta = { analizadas: 0, sinAnalizar: 1, porRevisar: 2, autoresEnContraOPendientes: 3 };
    const v = ventana(3, mixta);
    expect(frase({ hoy: v, ventana: v })).toBe(
      "Llegaron 3 menciones en la última hora, todavía sin analizar o por revisar.",
    );
    expect(frase({ hoy: v }, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05 iban 3 menciones hoy, todavía sin analizar o por revisar.",
    );
    expect(frase({ configurado: false, hoy: v })).toBe(
      "Hoy llegaron 3 menciones, todavía sin analizar o por revisar, y no puedo analizar las nuevas.",
    );
  });

  test("en pausa, lo que espera revisión cuenta en el total", () => {
    const hoy = conteos(10, { analizadas: 6, porRevisar: 4, enContra: 1 });
    expect(frase({ hoy }, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05 iban 10 menciones hoy, 1 en contra entre las 6 que ya analicé.",
    );
  });

  test("en calma y sin nada analizado, dice cuánto falta", () => {
    const v = ventana(2, { analizadas: 0, sinAnalizar: 2, autoresEnContraOPendientes: 2 });
    expect(frase({ hoy: v, ventana: v })).toBe("Llegaron 2 menciones en la última hora y me faltan 2 por analizar.");
  });

  test("una sola analizada", () => {
    const v = ventana(2, { analizadas: 1, sinAnalizar: 1 });
    expect(frase({ hoy: v, ventana: v })).toBe(
      "Van 2 menciones en la última hora, ninguna en contra en la única que ya analicé.",
    );
  });

  test("lo que llegó sin texto tampoco cuenta como analizado", () => {
    const v = ventana(5, { analizadas: 3 });
    expect(frase({ hoy: v, ventana: v })).toContain("entre las 3 que ya analicé");
  });

  test("calma con alguna en contra no se llama «tranquilo»", () => {
    const v = ventana(5, { enContra: 2, autoresEnContra: 1, autoresEnContraOPendientes: 1 });
    expect(frase({ hoy: v, ventana: v })).toBe("Van 5 menciones en la última hora, 2 en contra.");
  });

  test("solo por revisar no es «ninguna mención»", () => {
    const v = ventana(2, { analizadas: 0, porRevisar: 2 });
    expect(frase({ hoy: v, ventana: v })).toBe(
      "En la última hora llegaron 2 menciones que esperan revisión de una persona.",
    );
    expect(frase({ hoy: v, ventana: v }, enPausa(hora("15:00")))).toBe(
      "Hasta las 15:00 iban 2 menciones hoy, en espera de revisión de una persona.",
    );
  });

  test("hubo menciones hoy pero ninguna en la última hora", () => {
    expect(frase({ hoy: conteos(4) })).toBe("Va tranquilo: ninguna mención en la última hora.");
    expect(frase({ hoy: conteos(4), ventana: ventana(0, { autoresEnContraOPendientes: null }) })).toBe(
      "En la última hora no me consta ninguna mención.",
    );
  });

  test("sin configurar, con algo ya analizado antes", () => {
    const hoy = conteos(8, { analizadas: 5, sinAnalizar: 3 });
    expect(frase({ configurado: false, hoy })).toBe("Hoy llegaron 8 menciones y no puedo analizar las nuevas.");
    expect(frase({ configurado: false, hoy: conteos(1, { analizadas: 0, sinAnalizar: 1 }) })).toBe(
      "Hoy llegó 1 mención y todavía no puedo analizarla.",
    );
    expect(frase({ configurado: false })).toBe("Hoy no ha llegado ninguna mención.");
  });

  test("sin configurar nunca dice «0 menciones»", () => {
    const revision = conteos(3, { analizadas: 0, porRevisar: 3 });
    expect(frase({ configurado: false, hoy: revision })).toBe(
      "Hoy llegaron 3 menciones que esperan revisión de una persona.",
    );
    const deAnoche = ventana(4, { analizadas: 0, sinAnalizar: 4, autoresEnContraOPendientes: 4 });
    expect(frase({ configurado: false, ahora: hora("0:20"), ventana: deAnoche }, alDia(hora("0:19")))).toBe(
      "En la última hora llegaron 4 menciones y todavía no puedo analizarlas.",
    );
  });

  test("en pausa, lo que llegó sin texto no promete un análisis", () => {
    expect(frase({ hoy: conteos(2, { analizadas: 0 }) }, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05 iban 2 menciones hoy, ninguna analizada.",
    );
    expect(frase({ hoy: conteos(10, { analizadas: 0, sinAnalizar: 1 }) }, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05 iban 10 menciones hoy, ninguna analizada.",
    );
  });
});

describe("lectura vieja o que aún no existe", () => {
  test("la última lectura fue ayer: no se dice «iban … hoy»", () => {
    expect(frase({ ahora: hora("8:00") }, enPausa(hora("23:50", 14)))).toBe(
      "Hasta las 23:50 de ayer alcancé a leer; de hoy no tengo ninguna mención.",
    );
  });

  test("pasada la medianoche, las críticas de anoche no se callan mientras sigan en la ventana", () => {
    const deAnoche = { ahora: hora("0:20"), ventana: ventana(12, { enContra: 9, autoresEnContra: 9, autoresEnContraOPendientes: 9 }) };
    expect(frase(deAnoche, enPausa(hora("23:55", 14)))).toBe(
      "Hasta las 23:55 de ayer iban 12 menciones en la última hora, 9 en contra; de hoy no tengo ninguna.",
    );
    const una = { ...deAnoche, ventana: ventana(3, { analizadas: 2, enContra: 1, autoresEnContra: 1 }) };
    expect(frase(una, enPausa(hora("23:55", 14)))).toBe(
      "Hasta las 23:55 de ayer iban 3 menciones en la última hora, 1 en contra entre las 2 que ya analicé; de hoy no tengo ninguna.",
    );
  });

  test("con la última terminada ayer y parte de hoy ya guardada, no dice que de hoy no hay ninguna", () => {
    const deHoy = conteos(3, { enContra: 2 });
    const lectura = enPausa(hora("23:55", 14));
    expect(frase({ ahora: hora("10:00"), hoy: deHoy, ventana: ventana(1) }, lectura)).toBe(
      "Hasta las 23:55 de ayer llega la última lectura terminada; de hoy tengo solo una parte: 3 menciones, 2 en contra.",
    );
    // Lo de anoche sigue en la ventana: se cuenta entera.
    const v = ventana(5, { enContra: 4, autoresEnContra: 4 });
    expect(frase({ ahora: hora("0:20"), hoy: conteos(1), ventana: v }, lectura)).toBe(
      "Hasta las 23:55 de ayer llega la última lectura terminada; de hoy tengo solo una parte. En la última hora, 5 menciones, 4 en contra.",
    );
    expect(frase({ ahora: hora("0:20"), hoy: conteos(2, { analizadas: 0, sinAnalizar: 2 }), ventana: ventana(2) }, lectura)).toMatch(
      /una parte: 2 menciones, todavía sin analizar\.$/,
    );
  });

  test("si pudo perderse alguna, no afirma que no llegó ninguna", () => {
    const v = ventana(0, { autoresEnContraOPendientes: null });
    expect(frase({ hoy: aMedias(), ventana: v })).toBe("Hoy no me consta ninguna mención.");
    expect(frase({ hoy: conteos(2), ventana: v })).toBe("En la última hora no me consta ninguna mención.");
    expect(frase({ hoy: aMedias(), ventana: v }, atrasada(hora("13:10")))).toBe("Hasta las 13:10 no me constaba ninguna mención hoy.");
  });

  test("lo de hoy lo decide el día, no la ventana: una completa no tapa lo que se perdió por la mañana", () => {
    // La última hora sí se leyó entera: eso es lo que se afirma.
    expect(frase({ hoy: aMedias() })).toBe("Va tranquilo: ninguna mención en la última hora.");
    expect(frase({ configurado: false, hoy: aMedias() })).toBe("Hoy no me consta ninguna mención.");
    expect(frase({ hoy: aMedias() }, atrasada(hora("13:10")))).toBe("Hasta las 13:10 no me constaba ninguna mención hoy.");
    expect(frase({ hoy: aMedias(conteos(5)) }, atrasada(hora("13:10")))).toBe(
      "Hasta las 13:10 iban 5 menciones hoy, ninguna en contra entre las 5 que ya analicé.",
    );
    // Pasada la medianoche: lo perdido es de anoche.
    const deAnoche = ventana(0, { autoresEnContraOPendientes: null });
    expect(frase({ ahora: hora("0:20"), ventana: deAnoche }, alDia(hora("0:19")))).toBe("Hoy no ha llegado ninguna mención.");
  });

  test("una alerta con cuentas de hoy no se fecha con la lectura que terminó ayer", () => {
    const v = ventana(12, { enContra: 12, autoresEnContra: 12, autoresEnContraOPendientes: 12 });
    const ayer = atrasada(hora("23:55", 14));
    expect(frase({ ahora: hora("0:20"), hoy: conteos(12, { enContra: 12 }), ventana: v }, ayer)).toBe(
      "Al menos 12 cuentas en contra en la última hora. Desde las 23:55 de ayer tengo solo una parte.",
    );
    expect(frase({ ahora: hora("0:20"), ventana: v }, ayer)).toBe("Hasta las 23:55 de ayer iban 12 cuentas en contra en la última hora.");
  });

  describe("con una lectura a medias, lo guardado después no se fecha con la que terminó", () => {
    const parte = "Hasta las 14:06 llega la última lectura terminada; de ahí en adelante tengo solo una parte.";
    const vieja = atrasada(hora("14:06"));
    const parcialEn = hora("15:18");

    test("la alerta se sostiene con lo ya guardado, y dice que es una parte", () => {
      const v = ventana(40, { enContra: 40, autoresEnContra: 40, autoresEnContraOPendientes: null });
      expect(frase({ hoy: conteos(40, { enContra: 40 }), ventana: v, parcialEn }, vieja)).toBe(
        "Al menos 40 cuentas en contra en la última hora. Desde las 14:06 tengo solo una parte.",
      );
    });

    test("tampoco pasada la medianoche, sin ninguna de hoy", () => {
      const r = { ahora: hora("0:20"), ventana: ventana(5, { enContra: 4 }), parcialEn: hora("23:50", 14) };
      expect(frase(r, atrasada(hora("23:40", 14)))).toBe(
        "Hasta las 23:40 de ayer llega la última lectura terminada; de ahí en adelante tengo solo una parte. " +
          "En la última hora, 5 menciones, 4 en contra; de hoy no tengo ninguna.",
      );
    });

    test("sin alerta", () => {
      const con = (hoy: Cambios["hoy"]) => frase({ hoy, parcialEn }, vieja);
      expect(con(conteos(400, { enContra: 2 }))).toBe(`${parte} Hoy van 400 menciones, 2 en contra entre las 400 que ya analicé.`);
      expect(con(conteos(1, { analizadas: 0, sinAnalizar: 1 }))).toBe(`${parte} Hoy va 1 mención, todavía sin analizar.`);
      expect(con(aMedias())).toBe(`${parte} Hoy no me consta ninguna mención.`);
    });
  });

  test("leído hoy y sin menciones", () => {
    expect(frase({}, atrasada(hora("13:10")))).toBe("Hasta las 13:10 no había llegado ninguna mención hoy.");
  });

  test("nunca se leyó", () => {
    expect(frase({}, enPausa(null))).toBe("Todavía no he podido leer.");
    expect(frase({}, { tipo: "primera_lectura" })).toBe("Todavía no he terminado la primera lectura.");
  });
});

describe("ventana distinta de 60 y singulares", () => {
  test("dice los minutos, no «la última hora»", () => {
    const texto = frase({ ...cinco, ventanaMin: 90 });
    expect(texto).toBe("Va tranquilo: 5 menciones en los últimos 90 minutos y ninguna en contra.");
    expect(frase({ ventana: cuentas(17), anterior: antes(17), ventanaMin: 15 })).toContain(
      "en los últimos 15 minutos",
    );
    expect(frase({ ...cinco, gravedadAlta: unaGrave, ventanaMin: 90 })).toContain(
      "En los últimos 90 minutos, ninguna en contra.",
    );
  });

  test("una mención y una cuenta", () => {
    expect(frase({ hoy: conteos(1), ventana: ventana(1) })).toBe(
      "Va tranquilo: 1 mención en la última hora y ninguna en contra.",
    );
    const r = resumen({ ventana: { ...cuentas(1), temas: [] }, anterior: antes(1) });
    expect(fraseDe(r, "alerta", alDia())).toBe("1 cuenta en contra en la última hora.");
    expect(fraseDe(r, "alerta", enPausa(hora("15:00")))).toMatch(/^Hasta las 15:00 iba 1 cuenta en contra/);
  });
});

describe("ninguna analizada (lo que llegó no tenía texto)", () => {
  const v = ventana(2, { analizadas: 0 });

  test("no se dice «ninguna en contra»", () => {
    expect(frase({ hoy: v, ventana: v })).toBe("Van 2 menciones en la última hora, ninguna analizada.");
    expect(frase({ hoy: v, ventana: v, gravedadAlta: unaGrave })).toContain("En la última hora, ninguna analizada.");
  });
});
