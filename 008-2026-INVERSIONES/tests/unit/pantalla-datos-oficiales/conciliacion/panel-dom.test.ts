// @vitest-environment jsdom
// El detalle de la conciliación con A&V en /datos-oficiales (BORRADO de /conciliacion): un panel PLEGADO y de solo lectura,
// con la misma información de la pantalla que se retira: por especie, fondo y efectivo (A&V contra el sistema, diferencias y
// porqués), lo que queda por liquidar (T+2), el historial de cortes y de dónde y cuándo es cada «Valor sistema». El resumen
// (corte, resultado y si está al día) se ve con el panel cerrado. Datos inventados (FICT…).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PanelConciliacion } from "@/app/datos-oficiales/conciliacion/PanelConciliacion";
import type { DatosConciliacion } from "@/app/datos-oficiales/conciliacion/datos";
import { MOTIVOS } from "@/app/datos-oficiales/conciliacion/motivos";
import { aCortes, aVistaCorte } from "@/app/datos-oficiales/conciliacion/serializar";
import type { LecturaProcedencias } from "@/app/datos-oficiales/conciliacion/calculados";
import { CORTES, D, LECTURA } from "../../conciliacion/ficticio";

const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const CORTE_ACTUAL = "2024-11-22";

const datosCorte = (lectura = LECTURA, leidas?: LecturaProcedencias): DatosConciliacion => ({
  estado: "CORTE", vista: aVistaCorte(lectura, leidas), cortes: aCortes(CORTES, CORTE_ACTUAL),
});

function pintar(datos: DatosConciliacion, abierto = false): HTMLElement {
  const raiz = document.createElement("div");
  raiz.innerHTML = renderToStaticMarkup(createElement(PanelConciliacion, { datos, abierto }));
  return raiz;
}
const panel = (raiz: HTMLElement) => raiz.querySelector("details#conciliacion")!;
const fila = (raiz: HTMLElement, primera: string) => [...raiz.querySelectorAll("tr")].find((tr) => texto(tr.querySelector("th, td")) === primera);

describe("el panel: plegado, con el resumen a la vista", () => {
  it("es un <details> con id «conciliacion» (el enlace del tablero llega ahí), cerrado por omisión, y abierto si se pide", () => {
    const cerrado = panel(pintar(datosCorte()));
    expect(cerrado.getAttribute("data-plegable")).toBe("conciliacion");
    expect(cerrado.hasAttribute("open")).toBe(false);
    expect(panel(pintar(datosCorte(), true)).hasAttribute("open")).toBe(true);
  });

  it("el resumen del <summary>: el corte, el resultado y que está al día", () => {
    expect(texto(panel(pintar(datosCorte())).querySelector("summary"))).toBe("Conciliación con A&V · 22-nov-2024 · No cuadra · al día");
  });

  it.each([
    ["DESACTUALIZADA", "desactualizada"],
    ["NO_SE_PUDO_COMPROBAR", "sin comprobar si está al día"],
  ] as const)("%s: el resumen lo dice con palabras, no solo con color", (frescura, esperado) => {
    expect(texto(panel(pintar(datosCorte({ ...LECTURA, frescura }))).querySelector("summary"))).toBe(`Conciliación con A&V · 22-nov-2024 · No cuadra · ${esperado}`);
  });

  it("sin certificación cargada, sin conciliar y con un corte pedido que no existe: lo dicen", () => {
    expect(texto(panel(pintar({ estado: "SIN_CERTIFICACION" })).querySelector("summary"))).toBe("Conciliación con A&V · todavía no hay certificación cargada");
    expect(texto(panel(pintar(datosCorte({ ...LECTURA, conciliacion: null, frescura: null }))).querySelector("summary"))).toBe("Conciliación con A&V · 22-nov-2024 · todavía sin conciliar");
    const invalido = pintar({ estado: "CORTE_INVALIDO", cortes: aCortes(CORTES, null) }, true);
    expect(texto(panel(invalido).querySelector("summary"))).toBe("Conciliación con A&V · no hay certificación con esa fecha de corte");
    expect(texto(invalido)).toContain("Elija uno de los cortes cargados.");
  });
});

describe("el detalle", () => {
  const raiz = pintar(datosCorte(), true);

  it("cuándo se calculó, las cuentas y a qué se refieren «A&V» y «Sistema»", () => {
    const todo = texto(raiz);
    expect(todo).toContain("Calculada el 22-nov-2024 a las 22:05 (hora de Colombia).");
    expect(todo).toContain("3 cuadran · 2 no cuadran · 0 por liquidar · 3 no se pudieron verificar");
    expect(todo).toContain("Está al día con los datos que hay hoy en el sistema.");
    expect(todo).toContain("A&V es lo que dice la certificación. Sistema es lo que calcula Inversiones con los archivos cargados, a la fecha del corte.");
  });

  it("una fila por especie con cantidad y valor de A&V frente al sistema, su resultado y el porqué", () => {
    const tabla = raiz.querySelector("table[aria-labelledby='do-conc-acciones']")!;
    expect([...tabla.querySelectorAll("thead th")].map(texto)).toEqual(["Especie", "Cantidad A&V", "Cantidad sistema", "Diferencia", "Valor A&V", "Valor sistema", "Diferencia %", "Resultado", "Por qué"]);
    expect([...fila(raiz, "FICTA")!.querySelectorAll("th, td")].map(texto)).toEqual(["FICTA", "100", "100", "0", "$ 110.000", "$ 110.000", "0,00 %", "Cuadra", ""]);
    expect([...fila(raiz, "FICTC")!.querySelectorAll("th, td")].map(texto).slice(5)).toEqual(["—", "—", "No se pudo verificar", MOTIVOS.sin_precio_al_corte]);
    expect(texto(fila(raiz, "FICTI"))).toContain(MOTIVOS.no_certificada);
    expect(texto(fila(raiz, "Total de acciones"))).toContain("No se pudo verificar");
  });

  it("fondo (por su nombre) y efectivo, con la diferencia con signo", () => {
    expect([...fila(raiz, "Fondo ficticio uno")!.querySelectorAll("th, td")].map(texto)).toEqual(["Fondo ficticio uno", "$ 6.250.000", "—", "—", "—", "No se pudo verificar", MOTIVOS.fondo_sin_unidades]);
    expect([...fila(raiz, "Efectivo")!.querySelectorAll("th, td")].map(texto)).toEqual(["Efectivo", "$ 1.000", "$ 250", "+$ 750", "+75,00 %", "No cuadra", MOTIVOS.partida_sin_fuente]);
  });

  it("lo que queda por liquidar (T+2), con el rótulo de que se lee de las órdenes de hoy", () => {
    expect(texto(raiz)).toContain("según las órdenes que hay hoy en el sistema");
    expect([...fila(raiz, "FICTB")!.querySelectorAll("th, td")].map(texto)).toEqual(["FICTB", "Venta", "20", "21-nov-2024", "25-nov-2024"]);
    expect(texto(pintar(datosCorte({ ...LECTURA, porLiquidar: [] }), true))).toContain("No hay operaciones por liquidar al corte.");
  });

  it("el historial de cortes: un enlace por corte a /datos-oficiales con el resultado, el que se ve marcado, y vuelve al panel", () => {
    const enlaces = [...raiz.querySelectorAll("nav a")];
    expect(enlaces.map((a) => [a.getAttribute("href"), texto(a), a.getAttribute("aria-current")])).toEqual([
      ["/datos-oficiales?corte=2024-11-22#conciliacion", "22-nov-2024 · No cuadra", "page"],
      ["/datos-oficiales?corte=2024-11-14#conciliacion", "14-nov-2024 · Cuadra, con operaciones por liquidar", null],
    ]);
  });

  it("una comprobación que no se sabe mostrar se cuenta, sin jerga", () => {
    const raro = { tipo: "PRECIO", instrumentoId: "a", esperado: null, real: null, diferencia: null, tolerancia: null, resultado: "CUADRA", codigoMotivo: null, detalle: null, instrumento: null } as const;
    const lectura = { ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles: [...LECTURA.conciliacion!.controles, raro] } };
    const todo = texto(pintar(datosCorte(lectura), true));
    expect(todo).toContain("Hay 1 comprobación que esta pantalla todavía no sabe mostrar.");
    expect(todo).not.toMatch(/\bcontrol(es)?\b|base local/);
  });

  it("desactualizada o sin poder comprobarlo: un aviso visible (role=status) y se muestra igual lo guardado", () => {
    let r = pintar(datosCorte({ ...LECTURA, frescura: "DESACTUALIZADA" }), true);
    expect(texto(r.querySelector("[role=status]"))).toBe("Los datos del sistema cambiaron después de este cálculo: el resultado puede no estar al día. Hay que volver a conciliar este corte.");
    expect(fila(r, "FICTA")).toBeDefined();
    r = pintar(datosCorte({ ...LECTURA, frescura: "NO_SE_PUDO_COMPROBAR" }), true);
    expect(texto(r.querySelector("[role=status]"))).toBe("No se pudo comprobar si está al día. Se muestra lo que se calculó.");
  });
});

describe("encabezados (M3)", () => {
  it("dentro del plegable no hay h3 (el <summary> hace de título): sus partes son h2, para no saltar de h1 a h3", () => {
    const r = pintar(datosCorte());
    expect(r.querySelectorAll("h3")).toHaveLength(0);
    expect([...r.querySelectorAll("h2")].map(texto)).toEqual(["Acciones, una por una", "Fondo y efectivo", "Por liquidar al corte (T+2)", "Otros cortes"]);
  });
});

describe("solo lectura, accesibilidad y lenguaje", () => {
  const raiz = pintar(datosCorte(), true);

  it("sin formularios, botones ni campos: el panel solo muestra", () => {
    expect(raiz.querySelectorAll("form, button, input, select, textarea")).toHaveLength(0);
  });

  it("cada tabla va en una caja desplazable con nombre que el teclado puede enfocar", () => {
    const tablas = [...raiz.querySelectorAll("table")];
    expect(tablas).toHaveLength(3);
    for (const t of tablas) {
      const caja = t.parentElement!;
      expect(caja.getAttribute("role")).toBe("region");
      expect(caja.getAttribute("tabindex")).toBe("0");
      expect(caja.getAttribute("aria-labelledby")).toBe(t.getAttribute("aria-labelledby"));
    }
  });

  it("los ids de los títulos no chocan con los de la pantalla (prefijo do-conc-)", () => {
    const ids = [...raiz.querySelectorAll("[id]")].map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining(["conciliacion", "do-conc-acciones", "do-conc-montos", "do-conc-liquidar", "do-conc-cortes"]));
    expect(ids.filter((i) => i !== "conciliacion").every((i) => i.startsWith("do-conc-"))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("sin comandos ni jerga, y nunca recomienda comprar ni vender", () => {
    for (const lectura of [LECTURA, { ...LECTURA, frescura: "DESACTUALIZADA" as const }, { ...LECTURA, conciliacion: null, frescura: null }]) {
      const html = pintar(datosCorte(lectura), true).innerHTML;
      expect(html).not.toMatch(/npm|npx|tsx|scripts\/|--fecha|conciliar-certificacion|precios:actualizar/);
      expect(html).not.toMatch(/\b(compre|compren|venda|vendan|recomendamos)\b/i);
    }
  });

  it("dos operaciones por liquidar idénticas y dos fondos sin instrumento no repiten llave y conservan todas sus filas", () => {
    const venta = { nemotecnico: "FICTB", operacion: "VENTA" as const, cantidad: 20n, fechaOperacion: LECTURA.porLiquidar[0]!.fechaOperacion, fechaLiquidacion: LECTURA.porLiquidar[0]!.fechaLiquidacion };
    const fondo = LECTURA.conciliacion!.controles.find((c) => c.tipo === "FONDO")!;
    const controles = [...LECTURA.conciliacion!.controles.filter((c) => c !== fondo), { ...fondo, instrumentoId: null, instrumento: null }, { ...fondo, instrumentoId: null, instrumento: null }];
    const r = pintar(datosCorte({ ...LECTURA, conciliacion: { ...LECTURA.conciliacion!, controles }, porLiquidar: [venta, venta] }), true);
    const filas = (n: string) => [...r.querySelectorAll("tr")].filter((tr) => tr.querySelector("th")?.textContent === n);
    expect(filas("FICTB")).toHaveLength(2);
    expect(filas("Fondo")).toHaveLength(2);
  });
});

describe("de dónde y de cuándo es cada «Valor sistema»", () => {
  const calculada = {
    ...LECTURA,
    conciliacion: {
      ...LECTURA.conciliacion!,
      controles: LECTURA.conciliacion!.controles.map((c) =>
        c.tipo === "FONDO" ? { ...c, esperado: D("6250000"), diferencia: D("0"), resultado: "CUADRA" as const, codigoMotivo: null }
          : c.tipo === "VALOR" && c.instrumentoId === null ? { ...c, esperado: D("115050"), diferencia: D("0"), resultado: "CUADRA" as const, codigoMotivo: null } : c),
    },
  };
  const leidas: LecturaProcedencias = {
    cierres: new Map([["a", { fuente: "yahoo", traidoEn: new Date("2027-01-13T23:41:00Z") }]]),
    fondos: new Map([["f", { fuente: "sfc:qhpu-8ixx", traidoEn: new Date("2027-01-14T12:07:00Z") }]]),
  };
  const notas = (tr: Element | undefined) => [...(tr?.querySelectorAll(".fecha-dato-linea") ?? [])].map(texto);
  const raiz = pintar(datosCorte(calculada, leidas), true);

  it("cada especie: el cierre del corte, cuándo lo trajo 008 y la fuente; el total, con el cierre más viejo; el fondo, con su valor de unidad", () => {
    expect(notas(fila(raiz, "FICTA"))).toEqual(["Cierre 22-nov-2024 · Yahoo (BVC) · traído 13-ene-2027 18:41"]);
    expect(notas(fila(raiz, "Total de acciones"))).toEqual(["Cierre 22-nov-2024 · Yahoo (BVC) · traído 13-ene-2027 18:41"]);
    expect(notas(fila(raiz, "Fondo ficticio uno"))).toEqual(["Valor de unidad 22-nov-2024 · SFC · traído 14-ene-2027 07:07"]);
    expect(notas(fila(raiz, "Efectivo"))).toEqual([]);
  });

  it("sin conciliar no hay valores del sistema ni procedencias", () => {
    expect(pintar(datosCorte({ ...LECTURA, conciliacion: null, frescura: null }), true).querySelector(".fecha-dato")).toBeNull();
  });
});
