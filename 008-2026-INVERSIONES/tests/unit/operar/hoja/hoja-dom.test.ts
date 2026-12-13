// @vitest-environment jsdom
// H10 · la pantalla de la hoja de vida (HojaDeVida): lo que va a la vista, los seis plegados en su orden y cerrados, el botón que
// precarga el simulador, los estados (sin elegir, no encontrada, error con salida, sin posición, datos insuficientes) y la NOTA como texto.
// Se pinta en el servidor (renderToStaticMarkup): el formulario y los plegables funcionan sin JavaScript. Datos inventados.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HojaDeVida } from "@/app/operar/hoja/HojaDeVida";
import { armarVistaHoja, type EstadoHoja } from "@/app/operar/hoja/vista";
import { TOPE_REINTENTO } from "@/app/operar/hoja/reintento";
import { CLASES_DE_CIFRA, cifrasDestacadas } from "./apoyo-cifras";
import { D, decretoHoja } from "./ficticio";
import { calculoDe, datosCerrada, datosCompletos, datosSinCierres, ID, YAHOO } from "./apoyo-vista.ficticio";

const ESPECIES = [{ id: ID, nemotecnico: "FICTICIA-A", cantidad: "60" }, { id: "id-fict-b", nemotecnico: "FICTICIA-B", cantidad: "0" }];
const ID_CUID = "cm0000000000000000000id01";
const PLEGADOS = ["historial", "dividendos", "comportamiento", "plan", "proyeccion", "recomendaciones"];

function pintar(estado: EstadoHoja, elegida: string | null = ID, reintento?: number): HTMLElement {
  const raiz = document.createElement("div");
  raiz.innerHTML = renderToStaticMarkup(createElement(HojaDeVida, { estado, especies: ESPECIES, elegida, ...(reintento === undefined ? {} : { reintento }) }));
  return raiz;
}
const ok = (datos = datosCompletos(), yahoo: typeof YAHOO | null = YAHOO): EstadoHoja => ({ tipo: "OK", vista: armarVistaHoja({ datos, yahoo, calculo: calculoDe(datos, yahoo) }) });
const txt = (e: Element | null): string => (e?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("el selector: un formulario GET que funciona sin JavaScript", () => {
  it("método GET hacia /operar, el campo `especie`, las especies como opciones y la elegida marcada; sin tocar el del simulador", () => {
    const r = pintar(ok());
    const f = r.querySelector("form[data-selector-hoja]")!;
    expect(f.getAttribute("method")).toBe("get");
    // Con el ancla: al elegir, el navegador llega a la hoja y no al principio del informe.
    expect(f.getAttribute("action")).toBe("/operar#hoja");
    const s = f.querySelector<HTMLSelectElement>("select[name=especie]")!;
    expect([...s.options].map((o) => [o.value, o.textContent])).toEqual([[ID, "FICTICIA-A"], ["id-fict-b", "FICTICIA-B"]]);
    expect(s.value).toBe(ID);
    expect(r.querySelector("#sim-especie")).toBeNull();
    expect(f.querySelector("label")!.getAttribute("for")).toBe(s.id);
    expect(txt(f.querySelector("button[type=submit]"))).toBe("Ver");
  });
});

describe("a la vista, sin abrir nada", () => {
  const r = pintar(ok());
  it("la línea: acción · precio · hora · variación", () => {
    // H10-REV B7: la variación lleva un texto oculto («sube» o «baja»): la flecha y el color no son la única señal para el lector de pantalla.
    expect(txt(r.querySelector("[data-linea]"))).toBe("FICTICIA-A $ 12,5 15:30 · hoy sube ▲ +4,2 % contra el cierre del 14-jun-2027");
    expect(txt(r.querySelector("[data-variacion] .sr"))).toBe("sube");
    expect(r.querySelector("[data-variacion]")!.classList.contains("hoja-tono-gain")).toBe(true);
  });

  it("dos cifras: resultado total (solo el monto) y costo promedio; y no más de 5 cifras en total", () => {
    expect(txt(r.querySelector("[data-cifra=resultado]"))).toContain("+$ 339");
    expect(txt(r.querySelector("[data-cifra=resultado]"))).not.toMatch(/%/);
    expect(txt(r.querySelector("[data-cifra=costo]"))).toContain("$ 10 sin comisiones · $ 10,07 con comisiones");
    // «5 cifras» = datos destacados, medidos sobre el CSS real y no contando el atributo data-cifra (circular): ver cifras-a-la-vista.test.ts.
    expect(cifrasDestacadas(r, CLASES_DE_CIFRA).length).toBeLessThanOrEqual(5);
  });

  it("la gráfica con su selector de rango propio, antes de los renglones", () => {
    const g = r.querySelector(".g-hoja")!;
    expect(g).not.toBeNull();
    expect(r.querySelector("[data-cifra=costo]")!.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(g.compareDocumentPosition(r.querySelector("[data-renglon=dividendo]")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("tres renglones de una línea, con el rango en gris y aparte", () => {
    expect(txt(r.querySelector("[data-renglon=dividendo]"))).toBe("Próximo dividendo: $ 25 por acción · ex 8-jul-2027");
    expect(txt(r.querySelector("[data-renglon=plan]"))).toBe("Su plan: vender si el cierre queda por debajo de $ 9");
    expect(txt(r.querySelector("[data-renglon=proyeccion]"))).toMatch(/^Proyección 12 m: \$ [\d.]+ \(rango p5–p95: \$ [\d.]+ a \$ [\d.]+\)$/);
    expect(r.querySelector("[data-renglon=proyeccion] .hoja-ren-mediana")).not.toBeNull();
    expect(r.querySelector("[data-renglon=proyeccion] .hoja-ren-rango")).not.toBeNull();
  });

  it("«Simular operación» lleva a la sección del simulador con la acción precargada", () => {
    const a = r.querySelector<HTMLAnchorElement>("a[data-simular]")!;
    expect(txt(a)).toBe("Simular operación");
    expect(a.getAttribute("href")).toBe(`/operar?especie=${ID}&simular=${ID}#simulador`);
  });
});

describe("H10-REV B7 · la variación dice «sube» o «baja» además de la flecha y del color", () => {
  const variacion = (yahoo: typeof YAHOO): HTMLElement => {
    const datos = datosCompletos();
    return pintar({ tipo: "OK", vista: armarVistaHoja({ datos, yahoo, calculo: calculoDe(datos, yahoo) }) }).querySelector<HTMLElement>("[data-variacion]")!;
  };
  it("una alza dice «sube»; una baja, «baja» (el cierre previo es 12)", () => {
    expect(txt(variacion({ precio: D(13), hora: "10:00", viejo: false }).querySelector(".sr"))).toBe("sube");
    expect(txt(variacion({ precio: D(9), hora: "10:00", viejo: false }).querySelector(".sr"))).toBe("baja");
  });
  it("sin cambio (el precio igual al cierre previo): «sin cambio»", () => {
    expect(txt(variacion({ precio: D(12), hora: "10:00", viejo: false }).querySelector(".sr"))).toBe("sin cambio");
  });
  it("el texto oculto va ANTES de la flecha y el dato visible sigue igual", () => {
    const v = variacion({ precio: D(9), hora: "10:00", viejo: false });
    expect(v.firstElementChild!.className).toContain("sr");
    expect(txt(v)).toBe("baja ▼ −25,0 %");
  });
});

describe("los seis plegados, cerrados y en su orden", () => {
  const r = pintar(ok());
  it("historial · dividendos · comportamiento y riesgo · su plan · proyección · recomendaciones de la IA", () => {
    const d = [...r.querySelectorAll("details[data-plegable]")];
    expect(d.map((x) => x.getAttribute("data-plegable"))).toEqual(PLEGADOS);
    expect(d.every((x) => !x.hasAttribute("open"))).toBe(true);
    expect(d.map((x) => txt(x.querySelector("summary")).split(" · ")[0])).toEqual(["Historial", "Dividendos", "Comportamiento y riesgo", "Su plan", "Proyección", "Recomendaciones de la IA"]);
  });

  it("el historial lleva el desglose del resultado total y las filas con su tipo", () => {
    const h = r.querySelector("details[data-plegable=historial]")!;
    expect(txt(h)).toContain("Resultado total");
    expect(txt(h)).toContain("No realizado +$ 120 (+20,0 %)");
    expect([...h.querySelectorAll("tbody tr")].map((f) => txt(f.querySelector("td:nth-child(2)")))).toEqual(["Dividendo", "Venta", "Compra"]);
    expect(h.querySelector("table caption")).not.toBeNull();
    expect([...h.querySelectorAll("th")].every((c) => c.getAttribute("scope") === "col")).toBe(true);
  });

  it("comportamiento y riesgo: la tabla de riesgo de la acción trae «Dividendo 12 m» entre la caída y el aporte al riesgo (BORRADO de /analisis)", () => {
    const c = r.querySelector("details[data-plegable=comportamiento]")!;
    const riesgo = [...c.querySelectorAll("table")].find((t) => txt(t.querySelector("caption")).startsWith("Riesgo de la acción"))!;
    const cabeza = [...riesgo.querySelectorAll("thead th")].map((x) => txt(x));
    expect(cabeza).toEqual(["Peso", "1 m", "3 m", "6 m", "12 m", "Volatilidad", "Caída máx.", "Dividendo 12 m", "Aporte al riesgo"]);
    expect(riesgo.querySelectorAll("tbody tr td")).toHaveLength(cabeza.length);
  });

  it("los dividendos traen la fuente del decreto", () => {
    expect(txt(r.querySelector("details[data-plegable=dividendos]"))).toMatch(/Fuente: SFC/);
  });
});

describe("la NOTA del decreto es texto, nunca HTML", () => {
  it("una nota con etiquetas se ve como texto y no crea elementos", () => {
    const nota = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    const r = pintar(ok(datosCompletos({ decretos: [decretoHoja({ id: "dec-1", nota })] })));
    expect(r.querySelector("img, script")).toBeNull();
    expect(txt(r.querySelector("details[data-plegable=dividendos]"))).toContain(nota);
  });

  it("ningún archivo de la pantalla de la hoja usa dangerouslySetInnerHTML ni innerHTML", () => {
    const dir = join(process.cwd(), "src", "app", "operar", "hoja");
    for (const f of readdirSync(dir).filter((n) => /\.(ts|tsx)$/.test(n))) expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });
});

describe("estados", () => {
  it("sin elegir: solo el selector y una guía; no se carga nada", () => {
    const r = pintar({ tipo: "SIN_ELEGIR" }, null);
    expect(r.querySelector("[data-estado=sin-elegir]")).not.toBeNull();
    expect(r.querySelector("details")).toBeNull();
    expect(r.querySelector("[data-linea]")).toBeNull();
  });

  it("especie no encontrada (inválida o ajena): lo dice, deja el selector y no rompe nada", () => {
    const r = pintar({ tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" }, null);
    expect(txt(r.querySelector("[data-estado=no-encontrada]"))).toContain("Especie no encontrada");
    expect(r.querySelector("select[name=especie]")).not.toBeNull();
  });

  it("error de carga con salida: el texto, «Reintentar» y «Volver al informe»; nunca el mensaje del sistema", () => {
    // El reintento solo lleva un id con la forma de un id (cuid): lo que venga de la URL y no la tenga no llega a un enlace.
    const r = pintar({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" }, ID_CUID);
    const e = r.querySelector("[data-estado=error]")!;
    expect(txt(e)).toContain("No se pudo cargar la hoja de vida");
    expect(e.getAttribute("role")).toBe("alert");
    // H10-REV MEDIO-2: el enlace cambia la URL (`reintento` sube de a uno) para recargar, y lleva el ancla para volver a la hoja y no al principio del informe.
    expect(e.querySelector("a[data-reintentar]")!.getAttribute("href")).toBe(`/operar?especie=${ID_CUID}&reintento=1#hoja`);
    expect(e.querySelector("a[data-salida]")!.getAttribute("href")).toBe("/operar");
    expect(txt(e)).not.toMatch(/prisma|postgres|ECONN|stack/i);
  });

  it("H10-REV MEDIO-2 · cada reintento sube el contador de la URL, vuelve a 1 al llegar al tope y nunca repite la URL actual", () => {
    const href = (n?: number) => pintar({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" }, ID_CUID, n).querySelector("a[data-reintentar]")!.getAttribute("href");
    expect(href(0)).toBe(`/operar?especie=${ID_CUID}&reintento=1#hoja`);
    expect(href(4)).toBe(`/operar?especie=${ID_CUID}&reintento=5#hoja`);
    expect(href(TOPE_REINTENTO - 1)).toBe(`/operar?especie=${ID_CUID}&reintento=${TOPE_REINTENTO}#hoja`);
    expect(href(TOPE_REINTENTO)).toBe(`/operar?especie=${ID_CUID}&reintento=1#hoja`);
    for (const n of [0, 1, 7, TOPE_REINTENTO]) expect(href(n)).not.toContain(`reintento=${n}#`);
  });

  it("un `?especie=` que no tiene la forma de un id no llega al enlace de reintento: solo queda la salida", () => {
    const e = pintar({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" }, '"><script>x</script>').querySelector("[data-estado=error]")!;
    expect(e.querySelector("a[data-reintentar]")).toBeNull();
    expect(e.querySelector("a[data-salida]")).not.toBeNull();
  });

  it("sin posición: el aviso, sin costo promedio, con el resto de la hoja", () => {
    const r = pintar(ok(datosCerrada(), null));
    expect(txt(r.querySelector("[data-estado=sin-posicion]"))).toBe("Sin posición: ya no tiene acciones de FICTICIA-A.");
    // H10-REV B1: el aviso ya dice «Sin posición»; la cifra queda en «—», sin su nota (ni un párrafo vacío).
    expect(txt(r.querySelector("[data-cifra=costo]"))).toBe("Costo promedio—"); // textContent: sin espacio entre los párrafos (el e2e, con innerText, ve «costo promedio —»)
    expect(r.querySelector("[data-cifra=costo] .nota")).toBeNull();
    expect(r.querySelector("[data-cifra=resultado] .nota")).not.toBeNull();
    expect(r.querySelectorAll("details[data-plegable]").length).toBe(6);
  });

  it("datos insuficientes: el aviso y ninguna cifra inventada (ni $ 0)", () => {
    const r = pintar(ok(datosSinCierres(), null));
    expect(txt(r.querySelector("[data-estado=datos-insuficientes]"))).toBe("Datos insuficientes: la acción no tiene cierres todavía.");
    expect(txt(r.querySelector("[data-linea]"))).not.toMatch(/\$/);
    expect(txt(r.querySelector("[data-renglon=proyeccion]"))).toMatch(/datos insuficientes/i);
  });

  it("el turno rechazado: la proyección lo dice en su renglón y en su plegable", () => {
    const datos = datosCompletos();
    const vista = armarVistaHoja({ datos, yahoo: YAHOO, calculo: { tipo: "RECHAZADO", motivo: "OCUPADO", reintentarEnS: 1 } });
    const r = pintar({ tipo: "OK", vista });
    expect(txt(r.querySelector("[data-renglon=proyeccion]"))).toContain("ocupado");
    expect(txt(r.querySelector("details[data-plegable=proyeccion]"))).toContain("ocupado");
  });
});

describe("el costo promedio con las dos cifras (frente simulador-costo)", () => {
  const datos = datosCompletos();
  const conComision = { ...datos, posicion: { ...datos.posicion!, costoVivoConComision: D("604.2") } } as typeof datos;
  const costo = pintar(ok(conComision)).querySelector("[data-cifra=costo]")!;
  it("las dos cifras en una línea, cada una con su rótulo en el texto (el lector de pantalla las lee con él, no como dos números sueltos)", () => {
    expect(txt(costo.querySelector(".hoja-cifra"))).toBe("$ 10 sin comisiones · $ 10,07 con comisiones");
  });
  it("cada cifra con su rótulo es un bloque que no se parte, y el único corte posible es el «·»", () => {
    const partes = [...costo.querySelectorAll(".hoja-cifra [data-costo]")];
    expect(partes.map((p) => [p.getAttribute("data-costo"), txt(p)])).toEqual([["sin", "$ 10 sin comisiones ·"], ["con", "$ 10,07 con comisiones"]]);
  });
});

describe("B1: la hoja sin el costo con comisión (null) no repite la cifra de sin comisiones", () => {
  const datos = datosCompletos();
  const sinComision = { ...datos, posicion: { ...datos.posicion!, costoVivoConComision: null } } as typeof datos;
  const costo = pintar(ok(sinComision)).querySelector("[data-cifra=costo]")!;
  it("la línea dice «$ 10 sin comisiones · — con comisiones»: la segunda cifra es la raya, con su rótulo", () => {
    expect(txt(costo.querySelector(".hoja-cifra"))).toBe("$ 10 sin comisiones · — con comisiones");
  });
  it("sigue en dos bloques que no se parten, el segundo con la raya", () => {
    const partes = [...costo.querySelectorAll(".hoja-cifra [data-costo]")];
    expect(partes.map((p) => [p.getAttribute("data-costo"), txt(p)])).toEqual([["sin", "$ 10 sin comisiones ·"], ["con", "— con comisiones"]]);
  });
});
