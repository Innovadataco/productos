import { describe, expect, test } from "vitest";
import type { LecturaAhora } from "@/pantallas/contrato/ahora";
import type { TemaDeHoy } from "@/ahora/resumen";
import { responder } from "@/ahora/respuestas";
import { AGUA, PUENTE, aMedias, alDia, conteos, enPausa, hora, resumen, tramo, type Cambios } from "./apoyo";

const texto = (opcionId: string, cambios: Cambios = {}, lectura: LecturaAhora = alDia()) =>
  responder(resumen(cambios), { opcionId, lectura })?.texto;
const agua = (enContra: number, cambios: Partial<TemaDeHoy> = {}) => ({
  temas: [{ nombre: AGUA, enContra, enContraGravedadAlta: 0, autores: enContra, ...cambios }],
});
const TEMA = "tema:corte-de-agua";

describe("respuesta por tema", () => {
  test("la del contrato, tal cual", () => {
    expect(texto(TEMA, agua(23, { autores: 19, enContraGravedadAlta: 2 }))).toBe(
      "Hoy van 23 menciones en contra por el corte de agua, de 19 cuentas distintas. Dos son de gravedad alta.",
    );
  });

  test("si ya se borró alguna publicación contada, no dice cuántas cuentas", () => {
    expect(texto(TEMA, agua(23, { autores: null }))).toBe("Hoy van 23 menciones en contra por el corte de agua.");
  });

  test("singulares", () => {
    expect(texto(TEMA, agua(1, { enContraGravedadAlta: 1 }))).toBe(
      "Hoy va 1 mención en contra por el corte de agua, de 1 cuenta distinta. Una es de gravedad alta.",
    );
  });

  test("un tema de la lista se responde aunque hoy tenga cero", () => {
    expect(texto("tema:obra-del-puente")).toBe("Hoy no hay menciones en contra por la obra del puente.");
  });

  test("cero con algo sin analizar no es «ninguna»", () => {
    const hoy = conteos(5, { analizadas: 3, sinAnalizar: 2 });
    expect(texto(TEMA, { hoy })).toBe(
      "Hoy no hay menciones en contra por el corte de agua entre las 3 que ya analicé.",
    );
    expect(texto(TEMA, { hoy: conteos(2, { analizadas: 0, sinAnalizar: 2 }) })).toBe(
      "Todavía no he analizado las menciones de hoy.",
    );
  });

  test("lo que espera revisión tampoco deja decir «no hay»", () => {
    expect(texto(TEMA, { hoy: conteos(25, { analizadas: 5, porRevisar: 20 }) })).toBe(
      "Hoy no hay menciones en contra por el corte de agua entre las 5 que ya analicé.",
    );
    expect(texto(TEMA, { hoy: conteos(12, { analizadas: 0, porRevisar: 12 }) })).toBe(
      "Las menciones de hoy esperan revisión de una persona.",
    );
    expect(texto(TEMA, { hoy: conteos(3, { analizadas: 0 }) })).toBe("De hoy no he podido analizar ninguna mención.");
    expect(texto(TEMA, { hoy: conteos(3, { analizadas: 1, porRevisar: 2 }) })).toBe(
      "Hoy no hay menciones en contra por el corte de agua en la única que ya analicé.",
    );
  });

  test("con críticas y algo sin analizar o por revisar hoy, dice entre cuántas", () => {
    const con = (hoy: ReturnType<typeof conteos>, tema = agua(3)) => texto(TEMA, { ...tema, hoy });
    const esperada = "Hoy van 3 menciones en contra por el corte de agua, de 3 cuentas distintas, entre las 3 que ya analicé.";
    expect(con(conteos(23, { analizadas: 3, sinAnalizar: 20 }))).toBe(esperada);
    expect(con(conteos(23, { analizadas: 3, porRevisar: 20 }))).toBe(esperada);
    expect(con(conteos(9, { analizadas: 8, sinAnalizar: 1 }), agua(3, { autores: null, enContraGravedadAlta: 1 }))).toBe(
      "Hoy van 3 menciones en contra por el corte de agua, entre las 8 que ya analicé. Una es de gravedad alta.",
    );
    expect(texto(TEMA, { ...agua(3), hoy: conteos(9, { analizadas: 8, sinAnalizar: 1 }) }, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05 iban 3 menciones en contra por el corte de agua, de 3 cuentas distintas, entre las 8 que ya analicé.",
    );
  });

  test("con una lectura de hace más de 30 minutos, aunque llegue «al día», va fechada", () => {
    const vieja = alDia(hora("14:50"));
    expect(texto(TEMA, agua(3), vieja)).toMatch(/^Hasta las 14:50 iban 3 menciones/);
    expect(texto("pendientes", {}, vieja)).toBe("Hasta las 14:50 no me quedaba nada por analizar.");
  });

  test("con las dos cosas y nada analizado, «sin analizar o por revisar»", () => {
    const hoy = conteos(5, { analizadas: 0, sinAnalizar: 2, porRevisar: 3 });
    expect(texto(TEMA, { hoy })).toBe("Las menciones de hoy están sin analizar o por revisar.");
    expect(texto(TEMA, { hoy }, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05, las menciones de hoy estaban sin analizar o por revisar.",
    );
  });

  test("si algo llegó sin texto, no promete analizarlo", () => {
    expect(texto(TEMA, { hoy: conteos(10, { analizadas: 0, sinAnalizar: 1 }) })).toBe("De hoy no he podido analizar ninguna mención.");
  });

  test("sin estar al día, va fechada con la última lectura", () => {
    expect(texto(TEMA, agua(3), enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05 iban 3 menciones en contra por el corte de agua, de 3 cuentas distintas.",
    );
    expect(texto(TEMA, {}, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05 no había menciones en contra por el corte de agua.",
    );
  });

  test.each([
    [{ sinAnalizar: 3 }, "Hasta las 11:05 no había analizado ninguna mención de hoy."],
    [{ sinAnalizar: 1 }, "Hasta las 11:05 no había podido analizar ninguna mención de hoy."],
    [{ sinAnalizar: 1, porRevisar: 1 }, "Hasta las 11:05 no había podido analizar ninguna mención de hoy."],
    [{ porRevisar: 3 }, "Hasta las 11:05, las menciones de hoy esperaban revisión de una persona."],
    [{}, "Hasta las 11:05 no había podido analizar ninguna mención de hoy."],
  ])("sin estar al día y sin nada analizado (%o), también va fechada", (cambios, esperada) => {
    expect(texto(TEMA, { hoy: conteos(3, { analizadas: 0, ...cambios }) }, enPausa(hora("11:05")))).toBe(esperada);
  });
});

describe("hora pico", () => {
  const tramos = (menciones: number, cambios: object = {}) =>
    [tramo(hora("8:00"), 3), tramo(hora("9:00"), menciones, cambios), tramo(hora("10:00"), 2)] as const;

  test("la del contrato, tal cual", () => {
    expect(texto("hora-pico", { tramos: tramos(21, { enContra: 17 }) })).toBe(
      "Entre las 9:00 y las 10:00: 21 menciones, 17 en contra.",
    );
  });

  test("con algo sin analizar, dice entre cuántas", () => {
    expect(texto("hora-pico", { tramos: tramos(21, { analizadas: 19, sinAnalizar: 2 }) })).toBe(
      "Entre las 9:00 y las 10:00: 21 menciones, ninguna en contra entre las 19 que ya analicé.",
    );
    expect(texto("hora-pico", { tramos: tramos(21, { analizadas: 0, sinAnalizar: 21 }) })).toBe(
      "Entre las 9:00 y las 10:00: 21 menciones, todavía sin analizar.",
    );
    expect(texto("hora-pico", { tramos: tramos(21, { analizadas: 0, sinAnalizar: 1 }) })).toBe(
      "Entre las 9:00 y las 10:00: 21 menciones, ninguna analizada.",
    );
    expect(texto("hora-pico", { tramos: tramos(21, { analizadas: 0, sinAnalizar: 1, porRevisar: 20 }) })).toBe(
      "Entre las 9:00 y las 10:00: 21 menciones, todavía sin analizar o por revisar.",
    );
  });

  test("lo que espera revisión o no traía texto no promete un análisis", () => {
    expect(texto("hora-pico", { tramos: tramos(21, { analizadas: 5, porRevisar: 16 }) })).toBe(
      "Entre las 9:00 y las 10:00: 21 menciones, ninguna en contra entre las 5 que ya analicé.",
    );
    expect(texto("hora-pico", { tramos: tramos(21, { analizadas: 0, porRevisar: 21 }) })).toBe(
      "Entre las 9:00 y las 10:00: 21 menciones, en espera de revisión de una persona.",
    );
    expect(texto("hora-pico", { tramos: tramos(21, { analizadas: 0 }) })).toBe(
      "Entre las 9:00 y las 10:00: 21 menciones, ninguna analizada.",
    );
  });

  test("en el primer minuto de la hora no dice «entre las 9:00 y las 9:00»", () => {
    const r = { ahora: hora("9:00"), tramos: [tramo(hora("8:00"), 1), tramo(hora("9:00"), 4)] as const };
    expect(texto("hora-pico", r, alDia(r.ahora))).toBe("Desde las 9:00: 4 menciones, ninguna en contra.");
  });

  test("la hora que corre termina en «ahora», y la 1 lleva «la»", () => {
    const r = { ahora: hora("1:20"), tramos: [tramo(hora("0:00"), 1), tramo(hora("1:00"), 4)] as const };
    expect(texto("hora-pico", r, alDia(r.ahora))).toBe("Entre la 1:00 y la 1:20: 4 menciones, ninguna en contra.");
  });

  test("si pudo perderse algo de hoy, la hora pico es la que consta", () => {
    const r = { tramos: tramos(21, { enContra: 17 }), hoy: aMedias(conteos(26, { enContra: 17 })) };
    expect(texto("hora-pico", r)).toBe("Que me conste, entre las 9:00 y las 10:00: 21 menciones, 17 en contra.");
    expect(texto("hora-pico", r, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05, que me conste, entre las 9:00 y las 10:00: 21 menciones, 17 en contra.",
    );
  });

  test("con solo una parte de hoy, ni la hora pico ni el tema niegan en seco", () => {
    const r = { ahora: hora("0:20"), hoy: conteos(4), tramos: [tramo(hora("0:00"), 4)] as const };
    const parte = "Hasta las 23:55 de ayer llega la última lectura terminada; de hoy tengo solo una parte.";
    const ayer = enPausa(hora("23:55", 14));
    expect(texto("hora-pico", r, ayer)).toBe(`${parte} Que me conste, entre las 0:00 y las 0:20: 4 menciones, ninguna en contra.`);
    expect(texto(TEMA, r, ayer)).toBe(`${parte} Hoy no hay menciones en contra por el corte de agua entre las 4 que ya analicé.`);
  });

  test("con una lectura a medias, no se fecha con la que terminó", () => {
    const r = { hoy: conteos(26, { enContra: 17 }), tramos: tramos(21, { enContra: 17 }), parcialEn: hora("15:18"), ...agua(17) };
    const parte = "Hasta las 14:06 llega la última lectura terminada; de ahí en adelante tengo solo una parte.";
    const vieja = enPausa(hora("14:06"));
    expect(texto("hora-pico", r, vieja)).toBe(`${parte} Que me conste, entre las 9:00 y las 10:00: 21 menciones, 17 en contra.`);
    expect(texto(TEMA, r, vieja)).toBe(
      `${parte} Hoy van 17 menciones en contra por el corte de agua, de 17 cuentas distintas, entre las 26 que ya analicé.`,
    );
    expect(texto("pendientes", r, vieja)).toBe("De lo que tengo no me falta nada por analizar.");
  });

  test("con empate, la más reciente y se dice", () => {
    const r = { tramos: [tramo(hora("8:00"), 4), tramo(hora("9:00"), 4), tramo(hora("10:00"), 1)] as const };
    expect(texto("hora-pico", r)).toBe(
      "Entre las 9:00 y las 10:00: 4 menciones, ninguna en contra. Otra hora tuvo las mismas.",
    );
    const tres = [tramo(hora("7:00"), 4), ...r.tramos] as const;
    expect(texto("hora-pico", { tramos: tres })).toMatch(/Otras 2 horas tuvieron las mismas\.$/);
  });

  test("sin menciones", () => {
    expect(texto("hora-pico")).toBe("Hoy no ha llegado ninguna mención.");
    expect(texto("hora-pico", {}, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05 no había llegado ninguna mención hoy.",
    );
  });

  test("sin estar al día, la hora que corre no termina después de la última lectura", () => {
    const r = { ahora: hora("14:40"), tramos: [tramo(hora("13:00"), 1), tramo(hora("14:00"), 2)] as const };
    expect(texto("hora-pico", r, enPausa(hora("14:25")))).toBe(
      "Hasta las 14:25, desde las 14:00: 2 menciones, ninguna en contra.",
    );
  });

  test("tampoco si la última lectura cayó dentro de una hora que ya cerró", () => {
    const r = {
      ahora: hora("14:40"),
      tramos: [tramo(hora("12:00"), 1), tramo(hora("13:00"), 2), tramo(hora("14:00"), 0)] as const,
    };
    expect(texto("hora-pico", r, enPausa(hora("13:30")))).toBe(
      "Hasta las 13:30, desde las 13:00: 2 menciones, ninguna en contra.",
    );
    expect(texto("hora-pico", r, enPausa(hora("14:00")))).toBe(
      "Hasta las 14:00, entre las 13:00 y las 14:00: 2 menciones, ninguna en contra.",
    );
  });

  test("si el reloj repite las 23:00, la primera termina a las 0:00", () => {
    const desde = ["2027-04-03T23:00:00-03:00", "2027-04-03T23:00:00-04:00"].map((s) => new Date(s));
    const r = {
      zona: "America/Santiago",
      ahora: new Date("2027-04-03T23:30:00-04:00"),
      tramos: [tramo(desde[0]!, 2), tramo(desde[1]!, 1)] as const,
    };
    expect(texto("hora-pico", r, alDia(r.ahora))).toBe("Entre las 23:00 y las 0:00: 2 menciones, ninguna en contra.");
  });

  test("sin estar al día, va fechada", () => {
    expect(texto("hora-pico", { tramos: tramos(21, { enContra: 17 }) }, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05, entre las 9:00 y las 10:00: 21 menciones, 17 en contra.",
    );
  });
});

describe("lo pendiente", () => {
  const con = (sinAnalizar: number, porRevisar: number, masViejaEn: Date | null = hora("9:40")) => ({
    pendientes: { sinAnalizar, porRevisar, vencidas: 0, masViejaEn: sinAnalizar ? masViejaEn : null },
  });

  test.each([
    [6, 2, "Me faltan 6 por analizar; la más vieja llegó a las 9:40. Otras 2 esperan revisión de una persona."],
    [1, 1, "Me falta 1 por analizar; llegó a las 9:40. Otra espera revisión de una persona."],
    [0, 2, "2 esperan revisión de una persona."],
    [0, 1, "1 espera revisión de una persona."],
    [0, 0, "Ahora no me falta nada por leer."],
  ])("faltan %i y por revisar %i", (sinAnalizar, porRevisar, esperada) => {
    expect(texto("pendientes", con(sinAnalizar, porRevisar))).toBe(esperada);
  });

  test("la más vieja de ayer", () => {
    expect(texto("pendientes", con(2, 0, hora("23:50", 14)))).toBe(
      "Me faltan 2 por analizar; la más vieja llegó ayer, 23:50.",
    );
  });

  test("la más vieja de antes de ayer lleva «el»", () => {
    expect(texto("pendientes", con(2, 0, hora("9:10", 12)))).toBe(
      "Me faltan 2 por analizar; la más vieja llegó el 12 de enero, 9:10.",
    );
  });

  test("sin la hora de la más vieja, igual dice que faltan", () => {
    expect(texto("pendientes", con(2, 0, null))).toBe("Me faltan 2 por analizar.");
    expect(texto("pendientes", con(1, 0, null))).toBe("Me falta 1 por analizar.");
  });

  test("con la última lectura de ayer, lo pendiente se dice igual: no es por día", () => {
    expect(texto("pendientes", { ahora: hora("8:00"), ...con(2, 0, hora("23:40", 14)) }, enPausa(hora("23:50", 14)))).toBe(
      "Me faltan 2 por analizar; la más vieja llegó ayer, 23:40.",
    );
  });

  test("sin estar al día no se dice que no falta nada", () => {
    expect(texto("pendientes", {}, enPausa(hora("11:05")))).toBe(
      "Hasta las 11:05 no me quedaba nada por analizar.",
    );
    expect(texto("pendientes", {}, enPausa(null))).toBe("Todavía no he podido leer.");
    expect(texto("pendientes", {}, { tipo: "primera_lectura" })).toBe("Todavía no he terminado la primera lectura.");
  });
});

describe("la respuesta entera", () => {
  test("lleva la pregunta del servidor, la hora del cálculo y un id que cambia con cada una", () => {
    const uno = responder(resumen(), { opcionId: "pendientes", lectura: alDia() })!;
    expect(uno.pregunta).toEqual({ origen: "opcion", opcionId: "pendientes", texto: "¿Qué le falta por leer?" });
    expect(uno.calculada).toEqual({ iso: "2027-01-15T20:21:00.000Z", etiqueta: "15:21" });
    const otro = responder(resumen({ ahora: hora("15:22") }), { opcionId: "pendientes", lectura: alDia() })!;
    expect(otro.id).not.toBe(uno.id);
  });

  test.each(["", "tema:", "tema:otro", "tema:no-existe", "toString", "__proto__", "hora-pico ", "'; DROP TABLE x; --"])(
    "«%s» no está en el catálogo",
    (opcionId) => {
      expect(responder(resumen({ temas: [] }), { opcionId, lectura: alDia() })).toBeNull();
      expect(responder(resumen(), { opcionId, lectura: alDia() })).toBeNull();
    },
  );
});

test("el tema sin artículo se cita también en la respuesta", () => {
  const temas = [{ nombre: "parques", enContra: 0, enContraGravedadAlta: 0, autores: 0 }, { nombre: PUENTE, enContra: 0, enContraGravedadAlta: 0, autores: 0 }];
  expect(texto("tema:parques", { temas })).toBe("Hoy no hay menciones en contra por el tema «parques».");
});

test("con la última terminada ayer y parte de hoy ya guardada, contesta con lo de hoy y dice que es una parte", () => {
  const temas = [{ nombre: AGUA, enContra: 4, enContraGravedadAlta: 0, autores: 3 }];
  const hoy = conteos(4, { enContra: 4 });
  expect(texto(TEMA, { ahora: hora("0:20"), hoy, temas }, enPausa(hora("23:55", 14)))).toBe(
    "Hasta las 23:55 de ayer llega la última lectura terminada; de hoy tengo solo una parte. Hoy van 4 menciones en contra por el corte de agua, de 3 cuentas distintas, entre las 4 que ya analicé.",
  );
});

test("si pudo perderse algo de hoy, ni el tema ni lo pendiente lo afirman sin reserva", () => {
  const con = (enContra: number, hoy = conteos(5, { enContra })) => texto(TEMA, { ...agua(enContra, { autores: null }), hoy: aMedias(hoy) });
  expect(con(3)).toBe("Hoy van 3 menciones en contra por el corte de agua, entre las 5 que ya analicé.");
  expect(con(0)).toBe("Hoy no hay menciones en contra por el corte de agua entre las 5 que ya analicé.");
  expect(con(0, conteos())).toBe("Hoy no me consta ninguna mención.");
  expect(texto("hora-pico", { hoy: aMedias() })).toBe("Hoy no me consta ninguna mención.");
  expect(texto("pendientes", { hoy: aMedias() })).toBe("De lo que tengo no me falta nada por analizar.");
  expect(texto("pendientes")).toBe("Ahora no me falta nada por leer.");
});

test("si pudo perderse alguna, no niega en seco", () => {
  const temas = [{ nombre: AGUA, enContra: 0, enContraGravedadAlta: 0, autores: null }];
  expect(texto(TEMA, { temas, hoy: conteos(3) })).toBe("Hoy no hay menciones en contra por el corte de agua entre las 3 que ya analicé.");
  expect(texto(TEMA, { temas })).toBe("Hoy no me consta ninguna mención.");
});

test.each([TEMA, "hora-pico"])("«%s» con la última lectura de ayer no habla de cifras de ayer", (opcionId) => {
  expect(texto(opcionId, { ahora: hora("8:00") }, enPausa(hora("23:50", 14)))).toBe(
    "Hasta las 23:50 de ayer alcancé a leer; de hoy no tengo ninguna mención.",
  );
});
