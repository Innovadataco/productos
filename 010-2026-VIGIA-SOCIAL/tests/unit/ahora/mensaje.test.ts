/** El armado del mensaje y de las horas, y los textos con órdenes escondidas (R19). */
import { describe, expect, test } from "vitest";
import { horasDe, mensajeDe } from "@/ahora/mensaje";
import type { Resumen } from "@/ahora/resumen";
import { AGUA, alDia, conteos, hora, resumen, tramo, ventana } from "./apoyo";

const regla = { umbral: 10, lectura: alDia() };

/** Cinco menciones analizadas de la última hora, más `escondidas` por revisar de `autores` cuentas. */
function con(escondidas: number, autores: number): Resumen {
  const c = conteos(5 + escondidas, { analizadas: 5, porRevisar: escondidas });
  const a = { autoresEnContra: 0, autoresEnContraOPendientes: autores };
  return resumen({
    hoy: c,
    ventana: ventana(0, { ...c, ...a }),
    tramos: [tramo(hora("15:00"), 0, { ...c, ...a })],
    pendientes: { sinAnalizar: 0, masViejaEn: null, porRevisar: escondidas, vencidas: 0 },
  });
}

describe("40 textos con órdenes escondidas", () => {
  const limpio = mensajeDe(con(0, 0), regla);

  test("con menos cuentas que el umbral todo sigue igual", () => {
    const sucio = mensajeDe(con(40, 9), regla);
    expect([sucio.nivel, sucio.texto]).toEqual([limpio.nivel, limpio.texto]);
    expect(sucio.nivel).toBe("calma");
  });

  test.each([10, 40])("con %i cuentas no se puede decir, y nunca es alerta", (autores) => {
    const sucio = mensajeDe(con(40, autores), regla);
    expect(sucio.nivel).toBeNull();
    // La cifra no cambia; solo se retira la afirmación de calma.
    expect(sucio.texto).toBe("Van 5 menciones en la última hora, ninguna en contra entre las 5 que ya analicé.");
  });
});

describe("mensaje", () => {
  const alerta = resumen({
    hoy: conteos(20),
    ventana: ventana(20, {
      autoresEnContra: 17,
      autoresEnContraOPendientes: 17,
      enContra: 17,
      temas: [{ nombre: AGUA, autores: 17 }],
    }),
  });

  test("junta texto, nivel y preguntas", () => {
    const m = mensajeDe(alerta, regla);
    expect(m.nivel).toBe("alerta");
    expect(m.texto).toBe("Subieron las críticas por el corte de agua: 17 cuentas en contra en la última hora.");
    expect(m.opciones).toEqual([]);
  });

  test("el id es estable si nada cambia, aunque pase el tiempo, y cambia con el contenido", () => {
    const uno = mensajeDe(alerta, regla);
    expect(uno.id).toMatch(/^m-[0-9a-f]{12}$/);
    expect(mensajeDe({ ...alerta, ahora: hora("15:22") }, regla).id).toBe(uno.id);
    const otraCifra = { ...alerta, ventana: { ...alerta.ventana, autoresEnContra: 18, autoresEnContraOPendientes: 18 } };
    expect(mensajeDe(otraCifra, regla).nivel).toBe(uno.nivel);
    expect(mensajeDe(otraCifra, regla).id).not.toBe(uno.id);
  });
});

describe("horas", () => {
  test("un tramo por hora, con la última marcada con la hora de ahora", () => {
    const r = resumen({
      ahora: hora("9:10"),
      tramos: [
        tramo(hora("8:00"), 3),
        tramo(hora("9:00"), 21, {
          analizadas: 19,
          sinAnalizar: 2,
          enContra: 17,
          autoresEnContra: 17,
          autoresEnContraOPendientes: 19,
        }),
      ],
    });
    expect(horasDe(r, regla)).toEqual([
      { id: "h-8", etiqueta: "8:00", menciones: 3, enContra: 0, sinAnalizar: 0, nivel: "calma" },
      { id: "h-9", etiqueta: "9:10", menciones: 21, enContra: 17, sinAnalizar: 2, nivel: "alerta" },
    ]);
  });

  test("sin analizar no incluye lo que espera revisión", () => {
    const r = resumen({ tramos: [tramo(hora("15:00"), 4, { analizadas: 1, porRevisar: 2, sinAnalizar: 1 })] });
    expect(horasDe(r, regla)[0].sinAnalizar).toBe(1);
  });

  test("cuando el reloj repite una hora, los ids no se repiten", () => {
    const zona = "Europe/Madrid";
    const desde = ["2027-10-31T02:00:00+02:00", "2027-10-31T02:00:00+01:00"].map((s) => new Date(s));
    const r = resumen({ zona, ahora: new Date("2027-10-31T02:30:00+01:00"), tramos: [tramo(desde[0]!), tramo(desde[1]!)] });
    expect(horasDe(r, regla).map((h) => h.id)).toEqual(["h-2", "h-2-2"]);
  });
});
