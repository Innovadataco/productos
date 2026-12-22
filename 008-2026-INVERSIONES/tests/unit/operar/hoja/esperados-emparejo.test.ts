// INV-SPEC-18 · F4 (ROJO) · seguridad BAJO-4 / code-review INFO-12: `esperadosDeLaHoja` emparejaba `unidos[i]` con `filas[i]` por ÍNDICE. Si alguien filtra o reordena las filas en `aVistaEsperados`,
// el monto de un esperado se pegaría al decreto equivocado, sin error de tipos ni de ejecución. CONTRATO DEL VERDE: la fila de cada decreto se construye DESDE su unido,
//   `aFila(u: EsperadoUnido<EsperadoLeido>, nemotecnicos: ReadonlyMap<string, string>): EsperadoVista`
// exportada (por nombre) desde src/app/dividendos/serializar-esperados.ts, la misma función que usa `aVistaEsperados` por fila (su firma se prueba en esperados-vista.test.ts, sin dobles). Aquí `aVistaEsperados` se dobla (filas al revés, sin la primera, con una de más)
// y la unión se dobla (`@/esperados/unidos`): cada decreto debe recibir SU fila (la de su clave) y nunca la del vecino.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { claveDeDecretoVigente } from "@/app/operar/hoja/vista-plegables";
import { D, dia, FICT_A } from "../../esperados/apoyo";
import { HOY, resultado, unido, type ResultadoUnionF4, type UnidoF4 } from "../../dividendos/apoyo/esperados.ficticio";

type Fila = { clave: string; especie: string; fechaPago: string; acciones: string; neto: string | null; bruto: string | null; etiquetas: readonly string[] };
type Seccion = { tipo: "OK"; filas: readonly Fila[]; aviso: string | null; vacio: string | null } | { tipo: "ERROR"; texto: string };
type VistaDe = (r: ResultadoUnionF4, nemos: ReadonlyMap<string, string>, hoy: Date) => Seccion;

const m = vi.hoisted(() => ({ leer: vi.fn(), vista: vi.fn(), real: undefined as unknown }));
vi.mock("@/esperados/unidos", () => ({ leerEsperadosUnidos: m.leer, leerTodosLosEsperadosUnidos: vi.fn() }));
vi.mock("@/app/dividendos/serializar-esperados", async (original) => {
  const real = await original<typeof import("@/app/dividendos/serializar-esperados")>();
  m.real = real.aVistaEsperados;
  return { ...real, aVistaEsperados: (...a: Parameters<VistaDe>) => m.vista(...a) };
});

import { esperadosDeLaHoja } from "@/app/operar/hoja/esperados";

// El `aVistaEsperados` REAL (el doble de arriba lo envuelve): los dobles de cada prueba lo llaman y le cambian las filas.
const real: VistaDe = (r, nemos, hoy) => (m.real as VistaDe)(r, nemos, hoy);
const DATOS = { instrumento: { id: FICT_A, nemotecnico: "FICT-A", nombre: "Ficticia A" } } as never;

/** Dos esperados de la misma especie, cada uno de SU decreto (id, versión, fechas y valor distintos): sus claves naturales difieren. */
const A = (): UnidoF4 => unido({ decretoId: "fict-dec-A", cuota: 1, fechaAnuncio: dia("2028-02-20"), cantidad: 100n, valorPorAccion: D("17.5"), bruto: D("1750"), brutoCop: D("1750.00"), netoCop: D("1750.00") });
const B = (): UnidoF4 => unido({ decretoId: "fict-dec-B", cuota: 2, fechaAnuncio: dia("2028-02-21"), cantidad: 40n, valorPorAccion: D("30"), bruto: D("1200"), brutoCop: D("1200.00"), netoCop: D("1200.00"), fechaPago: dia("2028-05-19") });
const claveA = (): string => claveDeDecretoVigente("fict-dec-A", 1);
const claveB = (): string => claveDeDecretoVigente("fict-dec-B", 1);

/** Con la unión doblada para devolver `unidos` y `aVistaEsperados` con la `transformacion` dada sobre lo que arma el real. */
async function emparejar(unidos: readonly UnidoF4[], transformacion: (filas: readonly Fila[]) => readonly Fila[] = (f) => f) {
  m.leer.mockResolvedValue(resultado(unidos));
  m.vista.mockImplementation((r: ResultadoUnionF4, nemos: ReadonlyMap<string, string>, hoy: Date) => {
    const s = real(r, nemos, hoy);
    return s.tipo === "OK" ? { ...s, filas: transformacion(s.filas) } : s;
  });
  return (await esperadosDeLaHoja({} as never, DATOS, HOY)) as unknown as ReadonlyMap<string, Fila>;
}

beforeEach(() => {
  m.leer.mockReset();
  m.vista.mockReset();
});

describe("controles positivos (el emparejo de hoy, con `aVistaEsperados` real)", () => {
  it("cada decreto trae la fila de su esperado: la clave del esperado A en el decreto A y la del B en el B", async () => {
    const porDecreto = await emparejar([A(), B()]);
    expect([...porDecreto.keys()].sort()).toEqual([claveA(), claveB()].sort());
    expect(porDecreto.get(claveA())!.clave).toBe(A().esperado.clave);
    expect(porDecreto.get(claveB())!.clave).toBe(B().esperado.clave);
    expect(A().esperado.clave).not.toBe(B().esperado.clave);
  });

  it("el valor de cada fila es el de SU esperado (1.750 el A, 1.200 el B)", async () => {
    const porDecreto = await emparejar([A(), B()]);
    expect(porDecreto.get(claveA())!.neto).toContain("1.750");
    expect(porDecreto.get(claveB())!.neto).toContain("1.200");
  });

  it("sin unidos: mapa vacío; y la unión recibe la especie de la hoja", async () => {
    expect((await emparejar([])).size).toBe(0);
    expect(m.leer).toHaveBeenCalledWith(expect.anything(), [FICT_A], HOY);
  });
});

describe("el emparejo ya no depende del orden ni de la cantidad de las filas de `aVistaEsperados`", () => {
  it("con las filas al REVÉS, cada decreto sigue recibiendo la fila de su esperado (nunca la del vecino)", async () => {
    const porDecreto = await emparejar([A(), B()], (filas) => [...filas].reverse());
    expect(porDecreto.get(claveA())?.clave, "el decreto A").toBe(A().esperado.clave);
    expect(porDecreto.get(claveB())?.clave, "el decreto B").toBe(B().esperado.clave);
    expect(porDecreto.get(claveA())?.neto).toContain("1.750");
    expect(porDecreto.get(claveB())?.neto).toContain("1.200");
  });

  it("si `aVistaEsperados` filtra la PRIMERA fila, el decreto B no recibe la fila del A ni queda con `undefined`", async () => {
    const porDecreto = await emparejar([A(), B()], (filas) => filas.slice(1));
    expect(porDecreto.get(claveB())?.clave).toBe(B().esperado.clave);
    expect(porDecreto.get(claveA())?.clave).toBe(A().esperado.clave);
    for (const [k, f] of porDecreto) expect(f, `el decreto ${k} no puede quedar sin fila`).toBeDefined();
  });

  it("si `aVistaEsperados` agrega una fila al frente, ninguna se corre: A sigue con A y B con B", async () => {
    const intrusa: Fila = { clave: "fila-intrusa", especie: "FICT-X", fechaPago: "1-ene-2028", acciones: "1", neto: "$ 1", bruto: "$ 1", etiquetas: [] };
    const porDecreto = await emparejar([A(), B()], (filas) => [intrusa, ...filas]);
    expect(porDecreto.get(claveA())?.clave).toBe(A().esperado.clave);
    expect(porDecreto.get(claveB())?.clave).toBe(B().esperado.clave);
    expect([...porDecreto.values()].map((f) => f.clave)).not.toContain("fila-intrusa");
  });

  it("con las filas VACÍAS (un doble que no devuelve ninguna) tampoco se pega nada: cada decreto trae su fila o no sale", async () => {
    const porDecreto = await emparejar([A(), B()], () => []);
    for (const [k, f] of porDecreto) {
      expect(f, `el decreto ${k}`).toBeDefined();
      expect([A().esperado.clave, B().esperado.clave]).toContain(f.clave);
    }
    expect(porDecreto.get(claveA())?.clave ?? A().esperado.clave).toBe(A().esperado.clave);
    expect(porDecreto.get(claveB())?.clave ?? B().esperado.clave).toBe(B().esperado.clave);
  });

  it("dos esperados del MISMO decreto: queda el primero (como hoy) y es el suyo, no el de la fila vecina", async () => {
    const primero = A();
    // El segundo, del mismo decreto, tiene OTRA cantidad (10 acciones: 175): su clave natural es la misma, pero su fila se distingue por el valor.
    const segundo = unido({ decretoId: "fict-dec-A", cuota: 1, fechaAnuncio: dia("2028-02-20"), cantidad: 10n, valorPorAccion: D("17.5"), bruto: D("175"), brutoCop: D("175.00"), netoCop: D("175.00") });
    const porDecreto = await emparejar([primero, segundo], (filas) => [...filas].reverse());
    expect(porDecreto.size).toBe(1);
    expect(porDecreto.get(claveA())?.neto, "queda la fila del primero (1.750), no la del segundo (175)").toContain("1.750");
  });
});

describe("lo que no cambia", () => {
  it("la sección que no es OK (un doble que devuelve ERROR) sigue dando un mapa vacío", async () => {
    m.leer.mockResolvedValue(resultado([A()]));
    m.vista.mockReturnValue({ tipo: "ERROR", texto: "x" });
    expect((await esperadosDeLaHoja({} as never, DATOS, HOY)).size).toBe(0);
  });

  it("una lectura que falla se propaga (quien llama decide)", async () => {
    m.leer.mockRejectedValue(new Error("falla de prueba"));
    await expect(esperadosDeLaHoja({} as never, DATOS, HOY)).rejects.toThrow("falla de prueba");
  });

  it("sin nemotécnico, la especie sale con el nombre del instrumento", async () => {
    m.leer.mockResolvedValue(resultado([A()]));
    m.vista.mockImplementation((r: ResultadoUnionF4, n: ReadonlyMap<string, string>, h: Date) => real(r, n, h));
    const porDecreto = await esperadosDeLaHoja({} as never, { instrumento: { id: FICT_A, nemotecnico: null, nombre: "Nombre Ficticio" } } as never, HOY);
    expect((porDecreto.get(claveA()) as unknown as Fila).especie).toBe("Nombre Ficticio");
  });
});
