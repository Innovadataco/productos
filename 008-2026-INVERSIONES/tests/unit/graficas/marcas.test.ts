// @vitest-environment jsdom
// Marcas y líneas de nivel de la gráfica de tiempo (HOJA-G, hoja de vida de la acción): ▲ compra, ▼ venta y ● dividendo
// en su fecha, con forma y texto (no solo color); líneas horizontales punteadas rotuladas; el detalle al tocar o enfocar.
// Aditivo: sin las props nuevas la gráfica sale idéntica. Datos inventados.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraficaTiempo, type LineaNivel, type LineaVertical, type MarcaEvento, type PropsGraficaTiempo } from "@/app/_graficas";
import { clasificarNiveles, indiceDeRueda, ladoDeVertical, textoMarca, ubicarMarcas, ubicarVerticales } from "@/app/_graficas/marcas";
import { alternar, desenfocar, enfocar, montar, movimiento, tecla, texto, type Montaje } from "./dom";

// 2027-03-06 y 2027-03-07 son sábado y domingo: no hay rueda.
const DIAS = ["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-08"];
const base = (o: Partial<PropsGraficaTiempo> = {}): PropsGraficaTiempo => ({
  titulo: "Cierre de FICTA",
  resumen: "Del 1 al 8 de marzo el cierre pasó de $4613 a $4723.",
  dias: DIAS,
  series: [{ id: "cierre", nombre: "Cierre", tono: "valor", valores: [4613, 4701, 4588, 4659, 4690, 4723] }],
  formatoY: (v) => `$${v}`,
  formatoEje: (v) => `e${v}`,
  formatoDia: (d) => `día ${d}`,
  formatoTick: (d, e) => `${e.tipo}:${d}`,
  ...o,
});

const COMPRA: MarcaEvento = { id: "c1", tipo: "compra", dia: "2027-03-02", cantidad: "100", precio: "$4600" };
const VENTA_SABADO: MarcaEvento = { id: "v1", tipo: "venta", dia: "2027-03-06", cantidad: "40", precio: "$4700", resultado: "+$3500" };
const EX_ANTES: MarcaEvento = { id: "d0", tipo: "dividendo", dia: "2027-02-20", precio: "$12" };
const COMPRA_DESPUES: MarcaEvento = { id: "c2", tipo: "compra", dia: "2027-03-20", cantidad: "5", precio: "$4800" };
const DIVIDENDO: MarcaEvento = { id: "d1", tipo: "dividendo", dia: "2027-03-04", precio: "$12", resultado: "+$1200" };
const TODAS = [COMPRA, VENTA_SABADO, EX_ANTES, COMPRA_DESPUES, DIVIDENDO];

describe("indiceDeRueda · el día del hecho en la serie", () => {
  it("un día con rueda cae en su rueda", () => {
    expect(indiceDeRueda(DIAS, "2027-03-02")).toBe(1);
    expect(indiceDeRueda(DIAS, "2027-03-01")).toBe(0);
    expect(indiceDeRueda(DIAS, "2027-03-08")).toBe(5);
  });
  it("un día sin rueda (sábado o domingo) va a la rueda siguiente", () => {
    expect(indiceDeRueda(DIAS, "2027-03-06")).toBe(5);
    expect(indiceDeRueda(DIAS, "2027-03-07")).toBe(5);
  });
  it("antes de la primera rueda, después de la última, vacío o inválido: fuera (null)", () => {
    expect(indiceDeRueda(DIAS, "2027-02-28")).toBeNull();
    expect(indiceDeRueda(DIAS, "2027-03-09")).toBeNull();
    expect(indiceDeRueda([], "2027-03-02")).toBeNull();
    expect(indiceDeRueda(DIAS, "no es un día")).toBeNull();
    expect(indiceDeRueda(DIAS, "")).toBeNull();
  });
});

describe("ubicarMarcas", () => {
  it("separa las que caen en la serie (con su índice) de las que quedan fuera, en el orden recibido", () => {
    const r = ubicarMarcas(DIAS, TODAS);
    expect(r.ubicadas.map((u) => [u.marca.id, u.indice])).toEqual([["c1", 1], ["v1", 5], ["d1", 3]]);
    expect(r.fuera.map((m) => m.id)).toEqual(["d0", "c2"]);
  });
  it("sin marcas o sin serie no hay nada que ubicar", () => {
    expect(ubicarMarcas(DIAS, undefined)).toEqual({ ubicadas: [], fuera: [] });
    expect(ubicarMarcas([], [COMPRA]).fuera).toEqual([COMPRA]);
  });
});

describe("textoMarca", () => {
  const fd = (d: string) => `día ${d}`;
  it("nombra el hecho con su fecha, la cantidad, el precio y el resultado", () => {
    expect(textoMarca(VENTA_SABADO, fd)).toBe("Venta del día 2027-03-06: cantidad 40, precio $4700, resultado +$3500");
    expect(textoMarca(COMPRA, fd)).toBe("Compra del día 2027-03-02: cantidad 100, precio $4600");
    expect(textoMarca(DIVIDENDO, fd)).toBe("Dividendo, fecha ex del día 2027-03-04: precio $12, resultado +$1200");
  });
  it("M2 · con etiquetaPrecio, el valor se rotula con ella (el dividendo es «por acción», no «precio»)", () => {
    const porAccion: MarcaEvento = { ...DIVIDENDO, etiquetaPrecio: "por acción" };
    expect(textoMarca(porAccion, fd)).toBe("Dividendo, fecha ex del día 2027-03-04: por acción $12, resultado +$1200");
    expect(textoMarca({ ...COMPRA, etiquetaPrecio: "precio" }, fd)).toBe(textoMarca(COMPRA, fd));
  });
});

let m: Montaje;
beforeEach(() => {
  movimiento(true);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const toque = () => m.contenedor.querySelector<HTMLElement>("[role=slider]")!;
const marcas = () => [...m.contenedor.querySelectorAll<HTMLButtonElement>("button.g-marca")];
const tip = () => m.contenedor.querySelector(".g-tip-marca");
const normalizar = (html: string) => html.replace(/g(?:_r_[0-9a-z]+_|r[0-9a-z]+)/g, "gID");

describe("GraficaTiempo · sin las props nuevas sale idéntica", () => {
  it("sin marcas ni líneas, con vacías o con undefined, el HTML es el mismo", async () => {
    await m.pintar(createElement(GraficaTiempo, base()));
    const sin = normalizar(m.contenedor.innerHTML);
    await m.pintar(createElement(GraficaTiempo, base({ marcas: undefined, lineas: undefined })));
    expect(normalizar(m.contenedor.innerHTML)).toBe(sin);
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [], lineas: [], verticales: [] })));
    expect(normalizar(m.contenedor.innerHTML)).toBe(sin);
    expect(m.contenedor.querySelector(".g-marca, .g-nivel, .g-nivel-texto, .g-hecho, .g-vertical, .g-vertical-texto, .g-guia, .g-datos-nota")).toBeNull();
    expect(texto(m.contenedor.querySelector("summary"))).toBe("Ver los datos");
  });
});

describe("GraficaTiempo · marcas", () => {
  it("pinta una marca por hecho que cae en la serie, con su forma, y deja fuera las que no caen", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: TODAS })));
    expect(marcas().map((b) => texto(b))).toEqual(["▲", "▼", "●"]);
    expect(marcas().map((b) => b.dataset.tipo)).toEqual(["compra", "venta", "dividendo"]);
  });

  it("el color dice el tipo (verde compra, rojo venta, gris dividendo) y el nombre va en el texto, no solo en el color", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA, VENTA_SABADO, DIVIDENDO] })));
    const [c, v, d] = marcas();
    expect(c!.className).toContain("t-gana");
    expect(v!.className).toContain("t-pierde");
    expect(d!.className).toContain("t-neutro");
    expect(c!.getAttribute("aria-label")).toBe("Compra del día 2027-03-02: cantidad 100, precio $4600");
    expect(v!.getAttribute("aria-label")).toBe("Venta del día 2027-03-06: cantidad 40, precio $4700, resultado +$3500");
    expect(d!.getAttribute("aria-label")).toContain("Dividendo, fecha ex del día 2027-03-04");
  });

  it("una marca en día sin rueda va a la rueda siguiente: el aria-valuetext de esa rueda nombra el hecho", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA, VENTA_SABADO] })));
    await enfocar(toque());
    // El foco deja la mira en la última rueda (2027-03-08), donde cae la venta del sábado.
    expect(toque().getAttribute("aria-valuetext")).toBe("día 2027-03-08 · $4723 Cierre · Venta del día 2027-03-06: cantidad 40, precio $4700, resultado +$3500");
    await tecla(toque(), "Home");
    await tecla(toque(), "ArrowRight");
    expect(toque().getAttribute("aria-valuetext")).toBe("día 2027-03-02 · $4701 Cierre · Compra del día 2027-03-02: cantidad 100, precio $4600");
  });

  it("al enfocar una marca con el teclado se ven la fecha, la cantidad, el precio y el resultado; al salir, se quitan", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA, VENTA_SABADO] })));
    expect(tip()).toBeNull();
    await enfocar(marcas()[1]!);
    expect(texto(tip())).toContain("Venta");
    expect(texto(tip())).toContain("día 2027-03-06");
    expect(texto(tip())).toContain("40");
    expect(texto(tip())).toContain("$4700");
    expect(texto(tip())).toContain("+$3500");
    await desenfocar(marcas()[1]!);
    expect(tip()).toBeNull();
  });

  it("al tocar (clic) una marca se ve su detalle y Escape lo cierra", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA] })));
    await act(async () => marcas()[0]!.click());
    expect(texto(tip())).toContain("Compra");
    expect(texto(tip())).toContain("100");
    await tecla(marcas()[0]!, "Escape");
    expect(tip()).toBeNull();
  });

  it("M2 · el detalle rotula el valor del dividendo «Por acción» y el de compra y venta «Precio»", async () => {
    const porAccion: MarcaEvento = { ...DIVIDENDO, etiquetaPrecio: "por acción" };
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA, porAccion] })));
    await act(async () => marcas()[1]!.click());
    const filas = [...tip()!.querySelectorAll(".g-tip-fila")].map(texto);
    expect(filas).toContain("Por acción $12");
    expect(filas.join("|")).not.toContain("Precio");
    await act(async () => marcas()[0]!.click());
    expect([...tip()!.querySelectorAll(".g-tip-fila")].map(texto)).toContain("Precio $4600");
  });

  it("M2 · en la tabla de hechos fuera de la serie el valor del dividendo dice «por acción»", async () => {
    const exAntes: MarcaEvento = { ...EX_ANTES, etiquetaPrecio: "por acción" };
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [exAntes, COMPRA_DESPUES] })));
    await alternar(m.contenedor.querySelector("details")!, true);
    const filas = [...m.contenedor.querySelectorAll("table")[1]!.querySelectorAll("tbody tr")].map(texto);
    expect(filas[0]).toContain("$12 por acción");
    expect(filas[1]).not.toContain("por acción");
  });

  it("solo se pintan las marcas de la ventana", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA, VENTA_SABADO, DIVIDENDO], ventana: { desde: 3, hasta: 5 } })));
    expect(marcas().map((b) => b.dataset.tipo)).toEqual(["venta", "dividendo"]);
  });

  it("dos hechos en la misma rueda no se montan: cada uno tiene su lugar", async () => {
    const otra: MarcaEvento = { id: "c9", tipo: "compra", dia: "2027-03-02", cantidad: "1", precio: "$4600" };
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA, otra] })));
    const tops = marcas().map((b) => b.style.top);
    expect(new Set(tops).size).toBe(2);
  });
});

describe("GraficaTiempo · tabla «Ver los datos» con las marcas", () => {
  it("cada día de la tabla nombra sus hechos y los de fuera de la serie van en su propia tabla", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: TODAS })));
    await alternar(m.contenedor.querySelector("details")!, true);
    const tablas = [...m.contenedor.querySelectorAll("table")];
    expect(tablas).toHaveLength(2);
    const filas = [...tablas[0]!.querySelectorAll("tbody tr")];
    expect(filas).toHaveLength(6);
    expect(texto(tablas[0]!.querySelectorAll("thead th")[2])).toBe("Hechos");
    expect(texto(filas[1])).toContain("Compra del día 2027-03-02");
    expect(texto(filas[5])).toContain("Venta del día 2027-03-06");
    expect(texto(filas[0])).not.toContain("Compra");
    expect(texto(tablas[1]!.querySelector("caption"))).toBe("Hechos fuera de la serie");
    const fuera = [...tablas[1]!.querySelectorAll("tbody tr")].map(texto);
    expect(fuera).toHaveLength(2);
    expect(fuera[0]).toContain("día 2027-02-20");
    expect(fuera[0]).toContain("Dividendo");
    expect(fuera[1]).toContain("día 2027-03-20");
  });

  it("sin marcas la tabla queda como hoy: una sola tabla y sin columna de hechos", async () => {
    await m.pintar(createElement(GraficaTiempo, base()));
    await alternar(m.contenedor.querySelector("details")!, true);
    expect(m.contenedor.querySelectorAll("table")).toHaveLength(1);
    expect([...m.contenedor.querySelectorAll("thead th")].map(texto)).toEqual(["Día", "Cierre"]);
  });
});

describe("clasificarNiveles", () => {
  const l = (valor: number): LineaNivel => ({ id: `l${valor}`, texto: "t", valor, tono: "neutro" });
  it("dentro, arriba o abajo de lo que se ve; el borde cuenta como dentro", () => {
    expect(clasificarNiveles([l(50), l(100), l(0), l(101), l(-1)], 0, 100).map((c) => c.sitio)).toEqual(["dentro", "dentro", "dentro", "arriba", "abajo"]);
    expect(clasificarNiveles(undefined, 0, 1)).toEqual([]);
  });
  it("B3 · una línea con valor que no es cifra (NaN, ±Infinity) se descarta: no se dibuja ni se rotula", () => {
    const r = clasificarNiveles([l(Number.NaN), l(50), l(Number.POSITIVE_INFINITY), l(Number.NEGATIVE_INFINITY)], 0, 100);
    expect(r.map((c) => [c.linea.valor, c.sitio])).toEqual([[50, "dentro"]]);
  });
});

describe("GraficaTiempo · líneas de nivel", () => {
  const COSTO: LineaNivel = { id: "costo", texto: "Costo promedio $4650", valor: 4650, tono: "neutro" };
  const ALTA: LineaNivel = { id: "regla", texto: "Regla: vender sobre $9000", valor: 9000, tono: "neutro" };
  const BAJA: LineaNivel = { id: "baja", texto: "Regla: comprar bajo $100", valor: 100, tono: "neutro" };
  const rotulos = () => [...m.contenedor.querySelectorAll<HTMLElement>(".g-nivel-texto")];
  const ticksY = () => [...m.contenedor.querySelectorAll(".g-tick-y")].map(texto);

  it("una línea dentro de lo que se ve es una raya horizontal con su rótulo visible, sin leyenda aparte", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ lineas: [COSTO] })));
    expect(m.contenedor.querySelectorAll("svg line.g-nivel")).toHaveLength(1);
    expect(rotulos().map(texto)).toEqual(["Costo promedio $4650"]);
    expect(rotulos()[0]!.dataset.lado).toBe("arriba");
    expect(m.contenedor.querySelector(".g-leyenda")).toBeNull();
  });

  it("una línea fuera del rango NO deforma la escala: el eje Y es el mismo y la raya no se dibuja", async () => {
    await m.pintar(createElement(GraficaTiempo, base()));
    const sin = ticksY();
    await m.pintar(createElement(GraficaTiempo, base({ lineas: [COSTO, ALTA, BAJA] })));
    expect(ticksY()).toEqual(sin);
    expect(m.contenedor.querySelectorAll("svg line.g-nivel")).toHaveLength(1);
  });

  it("M4 · el rótulo lleva su texto completo DENTRO (el CSS lo recorta con puntos suspensivos) y, siendo un span sin role, ni aria-label ni title (H10-REV MEDIO-6: axe prohíbe aria-label ahí y el texto ya lo dice)", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ lineas: [COSTO, ALTA, BAJA] })));
    const por = Object.fromEntries(rotulos().map((r) => [r.dataset.fuera ?? "dentro", r]));
    expect(texto(por.dentro!)).toBe("Costo promedio $4650");
    expect(texto(por.arriba!)).toBe("↑ Regla: vender sobre $9000");
    expect(texto(por.abajo!)).toBe("↓ Regla: comprar bajo $100");
    for (const r of rotulos()) {
      expect(r.hasAttribute("aria-label"), `aria-label en «${texto(r)}»`).toBe(false);
      expect(r.hasAttribute("title"), `title en «${texto(r)}»`).toBe(false);
    }
  });

  it("la de arriba se rotula con ↑ en el borde de arriba y la de abajo con ↓ en el de abajo", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ lineas: [ALTA, BAJA] })));
    const por = Object.fromEntries(rotulos().map((r) => [r.dataset.fuera, texto(r)]));
    expect(por).toEqual({ arriba: "↑ Regla: vender sobre $9000", abajo: "↓ Regla: comprar bajo $100" });
    const arriba = rotulos().find((r) => r.dataset.fuera === "arriba")!;
    const abajo = rotulos().find((r) => r.dataset.fuera === "abajo")!;
    // El borde lo da el grupo (`.g-niveles-borde`), no un `top`/`bottom` a mano en cada rótulo.
    expect(arriba.parentElement?.getAttribute("data-fuera-grupo")).toBe("arriba");
    expect(abajo.parentElement?.getAttribute("data-fuera-grupo")).toBe("abajo");
    expect(arriba.style.top).toBe("");
    expect(abajo.style.bottom).toBe("");
  });

  it("dos rótulos fuera del mismo lado se apilan, no se montan", async () => {
    const otra: LineaNivel = { id: "otra", texto: "Otra $9250", valor: 9250, tono: "neutro" };
    await m.pintar(createElement(GraficaTiempo, base({ lineas: [ALTA, otra] })));
    // Un solo grupo, en el orden recibido: cada rótulo ocupa su altura real (en el navegador no se pisan: tests/e2e/zz-barras-pegadas.spec.ts).
    const grupos = m.contenedor.querySelectorAll('.g-niveles-borde[data-fuera-grupo="arriba"]');
    expect(grupos).toHaveLength(1);
    expect([...grupos[0]!.children].map((r) => texto(r))).toEqual(["↑ Regla: vender sobre $9000", "↑ Otra $9250"]);
  });

  it("el rango que se ve decide: al acercarse a la ventana, una línea que estaba dentro pasa al borde", async () => {
    const intermedia: LineaNivel = { id: "i", texto: "Nivel $4700", valor: 4700, tono: "neutro" };
    await m.pintar(createElement(GraficaTiempo, base({ lineas: [intermedia] })));
    expect(m.contenedor.querySelectorAll("svg line.g-nivel")).toHaveLength(1);
    // En la ventana de los días 2 y 3 los cierres van de 4588 a 4659: 4700 queda por encima.
    await m.pintar(createElement(GraficaTiempo, base({ lineas: [intermedia], ventana: { desde: 2, hasta: 3 } })));
    expect(m.contenedor.querySelectorAll("svg line.g-nivel")).toHaveLength(0);
    expect(texto(rotulos()[0])).toBe("↑ Nivel $4700");
  });

  it("dos rótulos cercanos dentro del rango no se montan: el segundo va debajo de su línea", async () => {
    const cerca: LineaNivel[] = [COSTO, { id: "b", texto: "Regla: $4655", valor: 4655, tono: "neutro" }];
    await m.pintar(createElement(GraficaTiempo, base({ lineas: cerca })));
    expect(new Set(rotulos().map((t) => t.dataset.lado))).toEqual(new Set(["arriba", "abajo"]));
  });

  it("la tabla de datos repite los rótulos de todas las líneas, también las de fuera", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ lineas: [COSTO, ALTA] })));
    await alternar(m.contenedor.querySelector("details")!, true);
    expect(texto(m.contenedor.querySelector(".g-datos-niveles"))).toBe("Costo promedio $4650 · Regla: vender sobre $9000");
  });
});

describe("GraficaTiempo · líneas verticales (la escisión)", () => {
  const SPLIT: LineaVertical = { id: "s1", dia: "2027-03-06", texto: "escisión" }; // sábado → rueda del 8
  const SPLIT_FUERA: LineaVertical = { id: "s0", dia: "2027-01-10", texto: "escisión" };

  it("ubicarVerticales: la de un día sin rueda va a la siguiente y la de fuera de la serie no se ubica", () => {
    expect(ubicarVerticales(DIAS, [SPLIT, SPLIT_FUERA]).map((u) => [u.vertical.id, u.indice])).toEqual([["s1", 5]]);
    expect(ubicarVerticales(DIAS, undefined)).toEqual([]);
  });

  it("es una raya gris con su palabra, no un botón", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ verticales: [SPLIT, SPLIT_FUERA] })));
    expect(m.contenedor.querySelectorAll("svg line.g-vertical")).toHaveLength(1);
    expect([...m.contenedor.querySelectorAll(".g-vertical-texto")].map(texto)).toEqual(["escisión"]);
    expect(m.contenedor.querySelector("button.g-marca")).toBeNull();
  });

  it("el aria-valuetext de la rueda nombra la escisión con su fecha real", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ verticales: [SPLIT] })));
    await enfocar(toque());
    expect(toque().getAttribute("aria-valuetext")).toBe("día 2027-03-08 · $4723 Cierre · escisión del día 2027-03-06");
  });

  it("M4 · ladoDeVertical: a la derecha de su raya, y a la izquierda cerca del borde derecho", () => {
    expect([0, 20, 50, 75].map(ladoDeVertical)).toEqual(["der", "der", "der", "der"]);
    expect([75.01, 90, 100].map(ladoDeVertical)).toEqual(["izq", "izq", "izq"]);
  });

  it("M4 · la palabra de una vertical cerca del borde derecho se voltea a la izquierda (data-lado), como el detalle", async () => {
    const TEMPRANA: LineaVertical = { id: "s2", dia: "2027-03-02", texto: "escisión" };
    await m.pintar(createElement(GraficaTiempo, base({ verticales: [TEMPRANA, SPLIT] })));
    const lados = [...m.contenedor.querySelectorAll<HTMLElement>(".g-vertical-texto")].map((t) => t.dataset.lado);
    expect(lados).toEqual(["der", "izq"]);
  });

  it("solo se dibuja la de la ventana; la tabla las nombra todas", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ verticales: [SPLIT, SPLIT_FUERA], ventana: { desde: 0, hasta: 3 } })));
    expect(m.contenedor.querySelector("svg line.g-vertical")).toBeNull();
    await alternar(m.contenedor.querySelector("details")!, true);
    expect(texto(m.contenedor.querySelector(".g-datos-verticales"))).toBe("escisión del día 2027-03-06 · escisión del día 2027-01-10");
  });
});

describe("GraficaTiempo · guía bajo la gráfica y plegable de datos", () => {
  it("la guía es una sola línea bajo la gráfica y el plegable puede llamarse distinto y traer su nota adentro", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA], guia: "Toque una marca para ver el detalle", tituloDatos: "Datos de la gráfica", notaDatos: "Precio sin ajustar." })));
    expect([...m.contenedor.querySelectorAll(".g-guia")].map(texto)).toEqual(["Toque una marca para ver el detalle"]);
    expect(texto(m.contenedor.querySelector("summary"))).toBe("Datos de la gráfica");
    // La nota no está a la vista: solo aparece al abrir el plegable.
    expect(m.contenedor.querySelector(".g-datos-nota")).toBeNull();
    expect(m.contenedor.textContent).not.toContain("Precio sin ajustar.");
    await alternar(m.contenedor.querySelector("details")!, true);
    expect(texto(m.contenedor.querySelector("details .g-datos-nota"))).toBe("Precio sin ajustar.");
  });
});

describe("graficas.css · lo que no se puede probar con jsdom", () => {
  const css = readFileSync(resolve(process.cwd(), "src/app/_graficas/graficas.css"), "utf8");
  it("la línea de nivel es punteada y el rótulo va al borde derecho", () => {
    expect(css).toMatch(/\.g-nivel \{[^}]*stroke-dasharray/);
    expect(css).toMatch(/\.g-nivel-texto \{[^}]*right: 0/);
  });
  it("M4 · el rótulo de nivel tiene tope de ancho y se parte en líneas (A11Y-7: ya no se recorta) y la palabra de la vertical se voltea a la izquierda", () => {
    expect(css).toMatch(/\.g-nivel-texto \{[^}]*max-width[^}]*overflow-wrap: anywhere/);
    expect(css).not.toMatch(/\.g-nivel-texto \{[^}]*text-overflow: ellipsis/);
    expect(css).toMatch(/\.g-vertical-texto\[data-lado="izq"\] \{[^}]*translateX\(calc\(-100%/);
  });
  it("la marca tiene un área de toque de 24 px y foco visible", () => {
    expect(css).toMatch(/\.g-marca \{[^}]*min-width: 24px/);
    expect(css).toMatch(/\.g-marca:focus-visible/);
  });
  it("la raya vertical es gris y punteada y la guía no es un adorno", () => {
    expect(css).toMatch(/\.g-vertical \{[^}]*var\(--muted\)[^}]*stroke-dasharray/);
    expect(css).toMatch(/\.g-guia \{/);
  });
  it("el modo fino (hoja) solo adelgaza la línea, sin cambiar el modo normal", () => {
    expect(css).toMatch(/\.g-fino \.g-linea \{[^}]*stroke-width/);
  });
});
