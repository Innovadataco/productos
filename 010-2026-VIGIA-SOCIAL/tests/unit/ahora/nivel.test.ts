import { describe, expect, test } from "vitest";
import { nivelDe, nivelDeTramo } from "@/ahora/nivel";
import { alDia, atrasada, enPausa, hora, resumen, sinConectar, tramo, ventana } from "./apoyo";

const UMBRAL = 10;
const de = (cambios: Parameters<typeof resumen>[0], lectura = alDia()) =>
  nivelDe(resumen(cambios), { umbral: UMBRAL, lectura });
const autores = (a: number, ap: number | null = a) =>
  ventana(40, { autoresEnContra: a, autoresEnContraOPendientes: ap, enContra: 40 });

const FUERA_DE_AL_DIA = [
  ["en_pausa", enPausa(hora("14:25"))],
  ["atrasada", atrasada(hora("14:25"))],
  ["sin_conectar", sinConectar(hora("14:25"))],
] as const;

describe("nivel", () => {
  test("diez cuentas encienden la alerta; nueve, sin nada pendiente, es calma", () => {
    expect(de({ ventana: autores(10) })).toBe("alerta");
    expect(de({ ventana: autores(9) })).toBe("calma");
  });

  test("se cuentan cuentas, no mensajes: una sola con 40 menciones no enciende", () => {
    expect(de({ ventana: autores(1) })).toBe("calma");
  });

  test("si lo pendiente y por revisar podría alcanzar el umbral, no se puede decir", () => {
    expect(de({ ventana: autores(3, 10) })).toBeNull();
    expect(de({ ventana: autores(3, 9) })).toBe("calma");
  });

  test("sin configurar nunca es calma", () => {
    expect(de({ configurado: false })).toBeNull();
  });

  test("si falta alguna publicación, las cuentas que sí se conocen bastan para la alerta, nunca para la calma", () => {
    expect(de({ ventana: autores(10, null) })).toBe("alerta");
    expect(de({ ventana: autores(9, null) })).toBeNull();
    expect(de({ ventana: ventana(0, { autoresEnContraOPendientes: null }) })).toBeNull();
  });

  test("antes de terminar la primera lectura no se afirma nada", () => {
    expect(de({ ventana: autores(17) }, { tipo: "primera_lectura" })).toBeNull();
  });

  test.each(FUERA_DE_AL_DIA)("%s: la alerta que ya se sostiene con lo leído se mantiene", (_tipo, lectura) => {
    expect(de({ ahora: hora("14:40"), ventana: autores(17) }, lectura)).toBe("alerta");
  });

  test.each(FUERA_DE_AL_DIA)("%s: a los 61 minutos de la última lectura se apaga", (_tipo, lectura) => {
    expect(de({ ahora: hora("15:25"), ventana: autores(17) }, lectura)).toBe("alerta");
    expect(de({ ahora: hora("15:26"), ventana: autores(17) }, lectura)).toBeNull();
  });

  test.each([
    [90, "15:25", "15:26"],
    [30, "14:55", "14:56"],
  ])("con una ventana de %i minutos se apaga al pasarla, y nunca después de una hora", (ventanaMin, sigue, seApaga) => {
    const cambios = { ventanaMin, ventana: autores(17) };
    expect(de({ ...cambios, ahora: hora(sigue) }, enPausa(hora("14:25")))).toBe("alerta");
    expect(de({ ...cambios, ahora: hora(seApaga) }, enPausa(hora("14:25")))).toBeNull();
  });

  test("con una hora que no se puede leer no dice nada", () => {
    const rota = { tipo: "al_dia", ultima: { iso: "basura", etiqueta: "15:20" } } as const;
    expect(nivelDe(resumen(), { umbral: 10, lectura: rota })).toBeNull();
    expect(nivelDeTramo(resumen(), tramo(hora("9:00")), { umbral: 10, lectura: rota })).toBeNull();
  });

  test("aunque diga «al día», con la última lectura de hace más de 30 minutos no es calma", () => {
    const con = (ultima: string) => alDia(hora(ultima));
    expect(de({ ventana: autores(0) }, con("14:51"))).toBe("calma");
    expect(de({ ventana: autores(0) }, con("14:50"))).toBeNull();
    const t = tramo(hora("9:00"));
    expect(nivelDeTramo(resumen(), t, { umbral: UMBRAL, lectura: con("14:51") })).toBe("calma");
    expect(nivelDeTramo(resumen(), t, { umbral: UMBRAL, lectura: con("14:50") })).toBeNull();
  });

  test("y con más de 60, la alerta se apaga", () => {
    expect(de({ ventana: autores(17) }, alDia(hora("14:21")))).toBe("alerta");
    expect(de({ ventana: autores(17) }, alDia(hora("14:20")))).toBeNull();
  });

  test("fuera de «al día» nunca es calma, en ninguna combinación", () => {
    const lecturas = [
      ...FUERA_DE_AL_DIA.map(([, lectura]) => lectura),
      enPausa(null),
      sinConectar(null),
      { tipo: "primera_lectura" } as const,
    ];
    for (const lectura of lecturas) {
      for (const a of [0, 9, 10]) {
        for (const configurado of [true, false]) {
          for (const ahora of [hora("14:26"), hora("23:00")]) {
            const cambios = { configurado, ahora, ventana: autores(a), tramos: [tramo(hora("0:00"))] as const };
            expect(de(cambios, lectura)).not.toBe("calma");
            expect(nivelDeTramo(resumen(cambios), cambios.tramos[0], { umbral: UMBRAL, lectura })).not.toBe("calma");
          }
        }
      }
    }
  });

  test("lo que ya guardó una lectura a medias también sostiene la alerta, nunca la calma", () => {
    const vieja = atrasada(hora("14:06"));
    const con = (a: number, parcialEn: Date | null) => de({ ventana: autores(a), parcialEn }, vieja);
    expect(con(17, null)).toBeNull();
    expect(con(17, hora("15:18"))).toBe("alerta");
    expect(con(17, hora("14:20"))).toBeNull();
    expect(con(9, hora("15:18"))).toBeNull();
    expect(de({ ventana: autores(17), parcialEn: hora("15:18") }, { tipo: "primera_lectura" })).toBeNull();
  });

  test("con la última lectura en el futuro no está al día; unos segundos son la lectura que acaba de terminar", () => {
    expect(de({}, alDia(hora("15:22")))).toBe("calma");
    expect(de({}, alDia(hora("15:40")))).toBeNull();
  });

  test("sin ninguna lectura registrada no hay alerta", () => {
    expect(de({ ventana: autores(17) }, enPausa(null))).toBeNull();
  });
});

describe("nivel de un tramo", () => {
  const nivel = (a: number, ap: number | null, lectura = alDia(), configurado = true) =>
    nivelDeTramo(resumen({ configurado }), tramo(hora("9:00"), 40, { autoresEnContra: a, autoresEnContraOPendientes: ap }), {
      umbral: UMBRAL,
      lectura,
    });

  test("usa los conteos del propio tramo", () => {
    expect(nivel(10, 10)).toBe("alerta");
    expect(nivel(1, 1)).toBe("calma");
    expect(nivel(3, 10)).toBeNull();
    expect(nivel(0, null)).toBeNull();
    expect(nivel(0, 0, alDia(), false)).toBeNull();
  });

  test("el que empezó después de la última lectura no es calma: de él no se ha leído nada", () => {
    const de0a0h04 = (ultima: Date) =>
      nivelDeTramo(resumen({ ahora: hora("0:04") }), tramo(hora("0:00")), { umbral: UMBRAL, lectura: alDia(ultima) });
    expect(de0a0h04(hora("23:52", 14))).toBeNull();
    expect(de0a0h04(hora("0:01"))).toBe("calma");
  });

  test("un tramo en alerta lo sigue siendo aunque ya no se lea", () => {
    expect(nivel(10, 10, enPausa(hora("9:30")))).toBe("alerta");
  });
});
