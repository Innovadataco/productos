// Campos opcionales · CANDADO de una sola fuente para los campos de precio del formulario de /operar. El normalizador único es `leerMontoEs`
// (con `precioOpcionalEs` de envoltorio del precio opcional). Dos partes: (1) paridad de conducta, una matriz pasa por cada punto de entrada y tiene que
// dar lo mismo que el normalizador; (2) registro de campos, los `<input inputMode="decimal">` del Simulador son justo los que cubre la paridad.
// Cada parte lleva su control positivo (un parser divergente; un input sin registrar). D-039: el saldo del comisionista ya no se escribe; su campo sale del formulario y del registro (control: un input `sim-saldo` que reaparezca TIENE que reportarse).
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { avisoDePrecio } from "@/operar/pantalla/aviso-precio";
import { leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { precioSugerido } from "@/operar/pantalla/precio-sugerido";
import { leerPunta } from "@/operar/pantalla/punta";
import { MAX_LARGO_NUMERO } from "@/operar/pantalla/precio-es";
import { leerMontoEs } from "@/plan/importar/valores-es";

const fuente = (ruta: string): string => readFileSync(resolve(process.cwd(), ruta), "utf8");

/** Todas dentro de lo que el precio acepta (mayor que cero, hasta 1.000.000, dos decimales): ahí el normalizador no discrimina por rango. */
const MATRIZ = ["$ 18.900,0", "$ 1.005,0", "$ 995,0", "18.900", "$ 18.900,0", "$18.900", "995", "1.295", "1.305,5", "0,5 M", "$ 0,5 M", "  995  ",
  "18.9", "1.2.3", "abc", "$$18.900", "US$ 18.900", "18.900 $", "", "1e3", "1295.5", "-995", "+995",
  "$\u00a0995,0", "0,5 m", "$ 0,5 m", "1".repeat(33), `${" ".repeat(27)}$ 995,0`, `${" ".repeat(26)}$ 995,0`, "１８．９００", "$\u200b18.900,0", "$ 18.900,0\u200b"];

const REFERENCIA = "18.900";
/** El normalizador único, con la regla de largo que el servidor aplica al texto CRUDO (antes de recortar). */
const norma = (t: string): string | null => (t.length > MAX_LARGO_NUMERO ? null : leerMontoEs(t.trim()));
const valor = (d: { toFixed(): string } | null | undefined): string | null => (d === null || d === undefined ? null : d.toFixed());

interface Punto {
  readonly nombre: string;
  /** El resultado del punto para el texto: el valor leído como texto, o null si no lo lee. */
  readonly lee: (texto: string) => string | null;
}

const cuerpo = (cambios: Record<string, unknown>) => ({
  instrumentoId: "id-ficticia-a", lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "", ...cambios,
});
const campoDelPedido = (campo: "precioLimite" | "precioActual"): Punto["lee"] => (t) => {
  const r = leerPedidoSimulacion(cuerpo({ [campo]: t }));
  if (r === null || !r.ok) return null;
  return valor(campo === "precioLimite" ? r.valor.operacion.precioLimite : r.valor.precioActual);
};
/** El aviso no devuelve el valor: «avisa» o «no avisa» contra la referencia fija; el esperado se deriva del normalizador. */
const avisa = (hay: boolean): string => (hay ? "avisa" : "no avisa");
const seAleja = (v: string | null): boolean => v !== null && Math.abs(Number(v) - 18900) > 18900 * 0.2;

const PUNTOS_PEDIDO: Readonly<Record<string, Punto>> = {
  "pedido.precioLimite": { nombre: "pedido.precioLimite", lee: campoDelPedido("precioLimite") },
  "pedido.precioActual": { nombre: "pedido.precioActual", lee: campoDelPedido("precioActual") },
};
const puntaCompra = (leerLa: typeof leerPunta): Punto["lee"] => (t) => { const r = leerLa(t, "1.000.000", ""); return r?.estado === "OK" ? valor(r.punta.compra) : null; };
const puntaVenta = (leerLa: typeof leerPunta): Punto["lee"] => (t) => { const r = leerLa("1", t, ""); return r?.estado === "OK" ? valor(r.punta.venta) : null; };

type Registro = Readonly<Record<string, { readonly tipo: "PRECIO"; readonly puntos: readonly Punto[] } | { readonly tipo: "OTRO"; readonly lector: string; readonly razon: string }>>;
/** El registro: cada `id` de un `<input>` de texto de src/app/operar/, como PRECIO (con los puntos de entrada que lo leen) u OTRO (con su lector y su razón). */
const REGISTRO: Registro = {
  "sim-cantidad": { tipo: "OTRO", lector: "leerEnteroEs", razon: "la cantidad de acciones es un entero, no un precio" },
  "sim-precio": { tipo: "PRECIO", puntos: [PUNTOS_PEDIDO["pedido.precioLimite"]!, { nombre: "aviso.precio", lee: (t) => avisa(avisoDePrecio({ precio: t, cantidad: "10", referencia: { valor: REFERENCIA, fuente: "trii" } }) !== null) }] },
  "sim-precio-actual": { tipo: "PRECIO", puntos: [
    PUNTOS_PEDIDO["pedido.precioActual"]!,
    { nombre: "sugerido.escritoActual", lee: (t) => (precioSugerido({ escritoActual: t })?.fuente === "trii" ? norma(t) : null) },
    { nombre: "aviso.referencia", lee: (t) => avisa(avisoDePrecio({ precio: "18.900", cantidad: "10", referencia: { valor: t, fuente: "trii" } }) !== null) },
  ] },
  "sim-punta-compra": { tipo: "PRECIO", puntos: [{ nombre: "punta.compra", lee: puntaCompra(leerPunta) }] },
  "sim-punta-venta": { tipo: "PRECIO", puntos: [{ nombre: "punta.venta", lee: puntaVenta(leerPunta) }] },
  "sim-punta-hora": { tipo: "OTRO", lector: "horaDe", razon: "la hora «H:MM» de la punta no es un precio" },
};

/** Lo que el normalizador único dice que cada punto debería dar. */
function esperadoDe(punto: string, texto: string): string | null {
  const n = norma(texto);
  if (punto === "aviso.precio") return avisa(seAleja(n));
  if (punto === "aviso.referencia") return avisa(n !== null && Math.abs(18900 - Number(n)) > Number(n) * 0.2);
  return n;
}
const sinCeros = (v: string | null): string | null => (v === null || !v.includes(".") ? v : v.replace(/\.?0+$/, ""));

/** Cada diferencia entre lo que da un punto y lo que da el normalizador, para toda la matriz. */
function diferencias(puntos: readonly Punto[], matriz: readonly string[]): string[] {
  return puntos.flatMap((p) => matriz.flatMap((t) => {
    const dado = sinCeros(p.lee(t));
    const esperado = sinCeros(esperadoDe(p.nombre, t));
    return dado === esperado ? [] : [`${p.nombre} · ${JSON.stringify(t)} · dio ${String(dado)} y el normalizador ${String(esperado)}`];
  }));
}

const TIPOS_DE_TEXTO = ["text", "search", "tel", "number"];
interface Fuente { readonly ruta: string; readonly tsx: string }

/** Lee el JSX con el compilador de TypeScript (no con una regex) y devuelve los `<input>` con su id, su tipo y su inputMode, o el motivo si no son literales. */
function inputsDe({ ruta, tsx }: Fuente): { ids: string[]; problemas: string[] } {
  const ids: string[] = [];
  const problemas: string[] = [];
  const sf = ts.createSourceFile(ruta, tsx, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const literal = (a: ts.JsxAttribute | undefined): string | null | undefined => {
    if (a === undefined) return undefined;
    const i = a.initializer;
    if (i !== undefined && ts.isStringLiteral(i)) return i.text;
    if (i !== undefined && ts.isJsxExpression(i) && i.expression !== undefined && ts.isStringLiteralLike(i.expression)) return i.expression.text;
    return null;
  };
  const visitar = (n: ts.Node): void => {
    const el = ts.isJsxSelfClosingElement(n) ? n : ts.isJsxOpeningElement(n) ? n : null;
    if (el !== null && el.tagName.getText(sf) === "input") {
      const attrs = el.attributes.properties;
      const nombre = (x: ts.JsxAttributeLike): string => (ts.isJsxAttribute(x) ? x.name.getText(sf) : "...");
      const attr = (nom: string): ts.JsxAttribute | undefined => attrs.find((x): x is ts.JsxAttribute => ts.isJsxAttribute(x) && nombre(x) === nom);
      const donde = `${ruta}:${sf.getLineAndCharacterOfPosition(el.getStart(sf)).line + 1}`;
      const tipo = literal(attr("type"));
      const modo = literal(attr("inputMode"));
      const id = literal(attr("id"));
      const deTexto = tipo === undefined || (tipo !== null && TIPOS_DE_TEXTO.includes(tipo));
      if (tipo === null) problemas.push(`${donde} · el type de un <input> no es un literal: no se puede verificar`);
      if (modo === null) problemas.push(`${donde} · el inputMode de un <input> no es un literal: no se puede verificar`);
      if (deTexto || tipo === null) {
        if (typeof id !== "string") problemas.push(`${donde} · el id de un <input> de texto no es un literal (o falta): no se puede verificar`);
        else ids.push(modo === "decimal" ? `${id}|decimal` : id);
      }
    }
    ts.forEachChild(n, visitar);
  };
  visitar(sf);
  return { ids, problemas };
}

/** Todo lo que el candado reclama de los `<input>` de texto de las fuentes dadas frente al registro; vacío si todo está en regla. */
export function auditarInputs(fuentes: readonly Fuente[], registro: Registro): string[] {
  const vistos = new Set<string>();
  const problemas: string[] = [];
  for (const f of fuentes) {
    const r = inputsDe(f);
    problemas.push(...r.problemas);
    for (const marca of r.ids) {
      const [id, modo] = marca.split("|") as [string, string | undefined];
      vistos.add(id);
      const reg = registro[id];
      if (reg === undefined) problemas.push(`${f.ruta} · <input id="${id}"> de texto sin registrar`);
      else if (modo === "decimal" && reg.tipo !== "PRECIO") problemas.push(`${f.ruta} · <input id="${id}"> es decimal y está registrado como OTRO`);
    }
  }
  for (const [id, reg] of Object.entries(registro)) {
    if (!vistos.has(id)) problemas.push(`el id registrado «${id}» ya no existe en los <input> de texto`);
    if (reg.tipo === "PRECIO" && reg.puntos.length === 0) problemas.push(`«${id}» es PRECIO y no tiene ningún punto del normalizador`);
    if (reg.tipo === "OTRO" && (reg.lector.trim() === "" || reg.razon.trim() === "")) problemas.push(`«${id}» es OTRO y le falta su lector o su razón`);
  }
  return problemas;
}

const tsxDe = (dir: string): Fuente[] =>
  (readdirSync(resolve(process.cwd(), dir), { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx")).sort().map((f) => ({ ruta: `${dir}/${f}`, tsx: fuente(`${dir}/${f}`) }));

describe("paridad de conducta · todos los puntos de entrada de un precio dan lo que el normalizador", () => {
  it.each(Object.entries(REGISTRO).filter(([, r]) => r.tipo === "PRECIO").map(([id]) => id))("%s no difiere del normalizador en ninguna entrada de la matriz", (id) => {
    const r = REGISTRO[id]!;
    expect(r.tipo === "PRECIO" ? diferencias(r.puntos, MATRIZ) : []).toEqual([]);
  });
  it("control positivo: la compuerta vieja SOLO_CIFRAS delante de la punta TIENE que reportar la diferencia", () => {
    const vieja = (t: string) => (/^[0-9.,]+$/.test(t.trim()) ? leerPunta(t, "1.000.000", "") : null);
    const divergente: Punto = { nombre: "punta.compra", lee: (t) => { const r = vieja(t); return r?.estado === "OK" ? valor(r.punta.compra) : null; } };
    const d = diferencias([divergente], MATRIZ);
    expect(d.length).toBeGreaterThan(0);
    expect(d.some((l) => l.includes("$ 995,0"))).toBe(true);
  });
  it("el arnés también ve un parser que da 189000 donde el normalizador da 18900", () => {
    const d = diferencias([{ nombre: "punta.compra", lee: (t) => (t === "18.900" ? "189000" : norma(t)) }], MATRIZ);
    expect(d).toHaveLength(1);
  });
});

/** Lo que NO está en la matriz principal: topes y ceros, donde el precio opcional (precio actual, punta, sugerencia) rechaza y el saldo o el límite no. */
const MATRIZ_TOPES = [...MATRIZ, "1.000.000", "$ 1.000.000,0", "1.000.001", "1,5 M", "$ 1,5 M", "0,5 M", "0", "0,00", "0,005", "1.295,555", "0,0000000001 M", "999.999,99"];

describe("paridad del cliente · la sugerencia acepta el precio escrito exactamente cuando lo acepta el servidor", () => {
  const servidorActual = (t: string): boolean => { const r = leerPedidoSimulacion(cuerpo({ precioActual: t })); return r !== null && r.ok && r.valor.precioActual !== null; };
  const sugiere = (t: string): boolean => precioSugerido({ escritoActual: t })?.fuente === "trii";
  it("para toda la matriz (con topes, ceros y «M»), precioSugerido y el precio actual del pedido aceptan lo mismo", () => {
    const distintos = MATRIZ_TOPES.filter((t) => t.trim() !== "" && sugiere(t) !== servidorActual(t));
    expect(distintos).toEqual([]);
    expect(MATRIZ_TOPES.filter((t) => sugiere(t)).length).toBeGreaterThan(5);
    expect(MATRIZ_TOPES.filter((t) => t.trim() !== "" && !sugiere(t)).length).toBeGreaterThan(5);
  });
  it("devuelve el texto tal cual, sin reescribirlo", () => {
    expect(precioSugerido({ escritoActual: "$ 18.900,0" })).toMatchObject({ fuente: "trii", valor: "$ 18.900,0" });
  });
  it("la punta acepta lo mismo que el precio actual, con el mismo tope (también «M»)", () => {
    const punta = (t: string): boolean => leerPunta(t, "1.000.000", "")?.estado === "OK" && leerPunta("1", t, "")?.estado === "OK";
    const distintos = MATRIZ_TOPES.filter((t) => t.trim() !== "" && punta(t) !== servidorActual(t));
    // la compra no puede pasar de la venta: con venta 1.000.000 y compra 1 no hay choque salvo el valor mismo
    expect(distintos).toEqual([]);
  });
  it("control positivo: un cliente con una regla propia (sin tope) TIENE que diferir del servidor", () => {
    const propia = (t: string): boolean => leerMontoEs(t) !== null;
    expect(MATRIZ_TOPES.filter((t) => t.trim() !== "" && propia(t) !== servidorActual(t)).length).toBeGreaterThan(0);
  });
});

describe("registro de campos · todo <input> de texto de src/app/operar/ está registrado", () => {
  const reales = tsxDe("src/app/operar");
  const simulador = reales.find((f) => f.ruta.endsWith("/Simulador.tsx"))!;
  const base = (): Fuente[] => [simulador];
  const con = (nuevo: Fuente | null, cambio: (t: string) => string = (t) => t): Fuente[] => [{ ...simulador, tsx: cambio(simulador.tsx) }, ...(nuevo === null ? [] : [nuevo])];

  it("recorre todos los .tsx de src/app/operar y no hay problemas: ningún input sin registrar, ningún id perdido, ningún PRECIO vacío", () => {
    expect(reales.length).toBeGreaterThan(1);
    expect(reales.filter((f) => f.tsx.includes("<input")).map((f) => f.ruta)).toEqual(["src/app/operar/Simulador.tsx"]);
    expect(inputsDe(simulador).ids).toHaveLength(6);
    expect(auditarInputs(reales, REGISTRO)).toEqual([]);
  });
  it("(a) control: un handler con «=>» antes de inputMode=\"decimal\" y sin registrar TIENE que reportarse (la regex vieja no lo veía)", () => {
    const malo = simulador.tsx.replace("</form>", '<input id="sim-flecha" onChange={(e) => f(e.target.value)} inputMode="decimal" /></form>');
    expect(malo).not.toBe(simulador.tsx);
    expect(auditarInputs(con(null, () => malo), REGISTRO)).toEqual([expect.stringContaining('<input id="sim-flecha"> de texto sin registrar')]);
  });
  it("(b) control: un segundo .tsx, un hijo, con un input decimal sin registrar TIENE que reportarse", () => {
    const hijo: Fuente = { ruta: "src/app/operar/Hijo.tsx", tsx: 'export const H = () => <input id="hijo-precio" type="text" inputMode="decimal" />;' };
    expect(auditarInputs(con(hijo), REGISTRO)).toEqual([expect.stringMatching(/Hijo\.tsx · <input id="hijo-precio"> de texto sin registrar/)]);
  });
  it("(c) control: un PRECIO con la lista de puntos vacía TIENE que reportarse", () => {
    const vacio: Registro = { ...REGISTRO, "sim-precio": { tipo: "PRECIO", puntos: [] } };
    expect(auditarInputs(base(), vacio)).toEqual(["«sim-precio» es PRECIO y no tiene ningún punto del normalizador"]);
  });
  it("(d) control: inputMode={modo} (no literal) TIENE que reportarse", () => {
    const malo = simulador.tsx.replace("</form>", '<input id="sim-precio" inputMode={modo} /></form>');
    expect(auditarInputs(con(null, () => malo), REGISTRO)).toEqual([expect.stringContaining("el inputMode de un <input> no es un literal")]);
  });
  it("D-039 · el campo del saldo ya no está en el formulario, y su reaparición TIENE que reportarse (control positivo)", () => {
    expect(inputsDe(simulador).ids).not.toContain("sim-saldo");
    expect(simulador.tsx).not.toContain("sim-saldo");
    const vuelve = simulador.tsx.replace("</form>", '<input id="sim-saldo" type="text" inputMode="decimal" /></form>');
    expect(vuelve).not.toBe(simulador.tsx);
    expect(auditarInputs(con(null, () => vuelve), REGISTRO)).toEqual([expect.stringContaining('<input id="sim-saldo"> de texto sin registrar')]);
  });
  it("(d2) control: un id que no es literal TIENE que reportarse", () => {
    const malo = simulador.tsx.replace("</form>", "<input id={ident} inputMode=\"decimal\" /></form>");
    expect(auditarInputs(con(null, () => malo), REGISTRO)).toEqual([expect.stringContaining("el id de un <input> de texto no es un literal")]);
  });
  it("(e) control: un input type=\"text\" sin registrar TIENE que reportarse; uno sin type también; uno checkbox no", () => {
    const hijo = (t: string): Fuente => ({ ruta: "src/app/operar/Hijo.tsx", tsx: `export const H = () => ${t};` });
    expect(auditarInputs(con(hijo('<input id="hijo-texto" type="text" />')), REGISTRO)).toEqual([expect.stringContaining('<input id="hijo-texto"> de texto sin registrar')]);
    expect(auditarInputs(con(hijo('<input id="hijo-sin-tipo" />')), REGISTRO)).toEqual([expect.stringContaining('<input id="hijo-sin-tipo"> de texto sin registrar')]);
    expect(auditarInputs(con(hijo('<input id="hijo-check" type="checkbox" />')), REGISTRO)).toEqual([]);
  });
  it("(f) control: un input decimal de más sin registrar, y un id registrado que ya no existe, TIENEN que reportarse", () => {
    const deMas = simulador.tsx.replace("</form>", '<input id="sim-nuevo" type="text" inputMode="decimal" /></form>');
    expect(auditarInputs(con(null, () => deMas), REGISTRO)).toEqual([expect.stringContaining('<input id="sim-nuevo"> de texto sin registrar')]);
    expect(auditarInputs(con(null, (t) => t.replace('id="sim-precio"', 'id="sim-otro"')), REGISTRO)).toEqual([
      expect.stringContaining('<input id="sim-otro"> de texto sin registrar'),
      "el id registrado «sim-precio» ya no existe en los <input> de texto",
    ]);
  });
  it("control: un input decimal registrado como OTRO (para escapar de la paridad) TIENE que reportarse", () => {
    const escapa: Registro = { ...REGISTRO, "sim-precio": { tipo: "OTRO", lector: "leerEnteroEs", razon: "x" } };
    expect(auditarInputs(base(), escapa)).toEqual([expect.stringContaining('<input id="sim-precio"> es decimal y está registrado como OTRO')]);
  });
});

describe("una sola fuente en el código: ni la punta, ni la sugerencia ni el aviso leen el precio escrito por otro camino", () => {
  it("punta.ts no tiene su propia regex de cifras", () => {
    expect(fuente("src/operar/pantalla/punta.ts")).not.toMatch(/SOLO_CIFRAS/);
  });
  it.each(["src/operar/pantalla/precio-sugerido.ts", "src/operar/pantalla/aviso-precio.ts"])("%s no lee el precio escrito con decimalDeFicha", (ruta) => {
    expect(fuente(ruta)).not.toMatch(/decimalDeFicha/);
  });
});
