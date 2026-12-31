/** R6, R7b y R7c: un mensaje de un tercero no frena la cola ni finge una caída. */
import { describe, expect, test } from "vitest";
import { crearBanco, type Falla } from "./apoyo/banco-clasificar";

const sana = (i: number) => `sana numero ${i} sobre el servicio`;
const VENENO = "veneno sobre el servicio";
type Banco = ReturnType<typeof crearBanco>;

const conVeneno = (falla: Falla) => (dato: string) => (dato.includes("veneno") ? falla : undefined);
const sembrarDiez = (b: Banco) => Array.from({ length: 10 }, (_, i) => b.sembrar(sana(i), i));
const todas = (b: Banco, ids: readonly string[], estado: string) => () => ids.every((id) => b.fila(id).estado === estado);
const intentos = (b: Banco) => b.peticiones.filter((dato) => dato.includes("veneno")).length;
const ultimaCerrada = (b: Banco, ids: readonly string[]) =>
  Math.max(...ids.map((id) => b.segundos(b.fila(id).cerradaEn as Date)));

describe("R6 · reparto entre clientes", () => {
  test("el que tiene 100 pendientes no hace esperar a los otros dos", async () => {
    const b = crearBanco({ clientes: ["cliente-a", "cliente-b", "cliente-c"] });
    const muchas = Array.from({ length: 100 }, (_, i) => b.sembrar(sana(i), i, "cliente-a"));
    const otras = ["cliente-b", "cliente-c"].flatMap((c) => [0, 1].map((i) => b.sembrar(sana(i), i, c)));
    await b.hasta(todas(b, [...muchas, ...otras], "clasificada"));
    expect(ultimaCerrada(b, otras)).toBeLessThan(60);
    expect(b.maximoEnVuelo()).toBe(1);
  });

  test("el orden de inicio rota de una tarea a la siguiente", async () => {
    const b = crearBanco({ clientes: ["cliente-a", "cliente-b"] });
    b.sembrar("primera de a", 0, "cliente-a");
    b.sembrar("primera de b", 0, "cliente-b");
    await b.vuelta();
    b.sembrar("segunda de a", 1, "cliente-a");
    b.sembrar("segunda de b", 1, "cliente-b");
    await b.vuelta();
    const orden = b.peticiones.slice(1).map((dato) => /(primera|segunda) de [ab]/.exec(dato)?.[0]);
    expect(orden).toEqual(["primera de a", "primera de b", "segunda de b", "segunda de a"]);
  });
});

describe("una tanda no dura para siempre", () => {
  test("el que falló una vez vuelve a tener turno aunque otro no deje de recibir", async () => {
    let fallo = false;
    let n = 0;
    const b: Banco = crearBanco({
      clientes: ["cliente-a", "cliente-b"],
      cola: (real) => ({
        ...real,
        tomar: async (cliente, toma) => {
          if (cliente === "cliente-b") b.sembrar(sana(n++), n, "cliente-b");
          if (cliente === "cliente-a" && !fallo) {
            fallo = true;
            throw new Error("corte inventado");
          }
          // Sin el tope, la tanda no termina: se corta aquí para que la prueba falle y no se cuelgue.
          return n > 200 ? null : real.tomar(cliente, toma);
        },
      }),
    });
    const deA = b.sembrar(sana(0), 0, "cliente-a");
    await b.hasta(todas(b, [deA], "clasificada"));
    expect(b.segundos(b.fila(deA).cerradaEn as Date)).toBeLessThan(120);
  });
});

test("si la sonda no pasa, el registro dice por qué", async () => {
  const b = crearBanco({ falla: () => ({ codigo: "MODELO_NO_ENCONTRADO" }) });
  await b.vuelta();
  expect(b.lineas.join("")).toContain("sin_analizar: MODELO_NO_ENCONTRADO");
});

describe("R7b · una venenosa, la más nueva, entre diez sanas", () => {
  const CASOS: readonly [string, Falla][] = [
    ["tiempo agotado", { codigo: "TIEMPO_AGOTADO" }],
    ["400", { codigo: "PEDIDO_RECHAZADO" }],
    ["5xx", { codigo: "ERROR_DEL_SERVIDOR" }],
    ["corte de conexión", { codigo: "SIN_CONEXION" }],
    ["excepción", { lanza: "no previsto" }],
    ["respuesta que no sirve", { responde: "{}" }],
    ["proceso muerto", { muere: true }],
  ];

  test.each(CASOS)("%s: las diez salen antes de 200 s y ella acaba por revisar", async (_nombre, falla) => {
    const b = crearBanco({ falla: conVeneno(falla) });
    const sanas = sembrarDiez(b);
    const venenosa = b.sembrar(VENENO, 100);
    await b.hasta(todas(b, sanas, "clasificada"));
    expect(ultimaCerrada(b, sanas)).toBeLessThanOrEqual(200);
    await b.hasta(todas(b, [venenosa], "por_revisar"));
    expect(b.fila(venenosa)).toMatchObject({ motivo: "falla_con_este_texto", fallosPropios: 3, etiquetas: null });
    expect(intentos(b)).toBe(3);
  });

  test("la que deja el modelo caído más que la sonda: al volver salen las diez antes que ella", async () => {
    const b = crearBanco({ falla: conVeneno({ codigo: "SIN_CONEXION", caeMs: 120_000 }) });
    const sanas = sembrarDiez(b);
    const venenosa = b.sembrar(VENENO, 100);
    await b.vuelta();
    expect(b.fila(venenosa)).toMatchObject({ estado: "pendiente", fallosPropios: 1 });
    expect(sanas.map((id) => b.fila(id).fallosPropios)).toEqual(Array(10).fill(0));
    await b.hasta(todas(b, [...sanas], "clasificada"));
    await b.hasta(todas(b, [venenosa], "por_revisar"));
    const orden = b.peticiones.map((d) => (d.includes("veneno") ? "v" : d.includes("sana") ? "s" : "sonda"));
    expect(orden.lastIndexOf("s")).toBeLessThan(orden.indexOf("v", orden.indexOf("v") + 1));
    expect(intentos(b)).toBe(3);
  });

  test("una que ya falló no se adelanta a una sin probar, aunque sea más nueva", async () => {
    const b = crearBanco({ falla: conVeneno({ codigo: "SIN_CONEXION", caeMs: 120_000 }) });
    const vieja = b.sembrar(sana(1), 1);
    const venenosa = b.sembrar(VENENO, 100);
    await b.vuelta();
    b.avanzar(600_000);
    await b.vuelta();
    expect(b.fila(vieja).estado).toBe("clasificada");
    const orden = b.peticiones.filter((d) => /veneno|sana/.test(d)).map((d) => (d.includes("veneno") ? "v" : "s"));
    expect(orden.slice(0, 2)).toEqual(["v", "s"]);
    expect(b.fila(venenosa).estado).toBe("pendiente");
  });
});

describe("R7c · venenosas seguidas y caídas de verdad", () => {
  test("tres venenosas y ninguna sana: no se detiene y nadie queda marcado", async () => {
    const b = crearBanco({ falla: conVeneno({ codigo: "ERROR_DEL_SERVIDOR" }) });
    const ids = [1, 2, 3].map((i) => b.sembrar(`${VENENO} ${i}`, i));
    await b.vuelta();
    expect(ids.map((id) => b.fila(id).fallosPropios)).toEqual([1, 1, 1]);
    expect(b.marcadas()).toEqual([]);
    expect(b.lineas.join("")).not.toContain("se detiene");
    await b.hasta(todas(b, ids, "por_revisar"));
  });

  test("caída larga: para, solo la que estaba en el aire gasta un intento, y al volver clasifica todo", async () => {
    let caido = false;
    const b = crearBanco({ falla: () => (caido ? { codigo: "SIN_CONEXION" } : undefined) });
    b.sembrar(sana(0), 0);
    await b.vuelta();
    caido = true;
    const ids = sembrarDiez(b);
    for (let i = 0; i < 200; i += 1) await b.vuelta();
    expect(ids.map((id) => b.fila(id).fallosPropios).reduce((a, n) => a + n, 0)).toBe(1);
    expect(b.marcadas()).toHaveLength(1);
    caido = false;
    await b.hasta(todas(b, ids, "clasificada"), 10_000);
    expect(b.marcadas()).toEqual([]);
  });

  test("las esperas crecen: 30 s, 60 s, y vuelven a empezar al pasar la sonda", async () => {
    let caido = true;
    const b = crearBanco({ falla: () => (caido ? { codigo: "SIN_CONEXION" } : undefined) });
    const pruebas = () => b.peticiones.length;
    await b.vuelta();
    b.avanzar(9_000);
    await b.vuelta();
    expect(pruebas()).toBe(1);
    b.avanzar(20_000);
    await b.vuelta();
    expect(pruebas()).toBe(2);
    b.avanzar(30_000);
    await b.vuelta();
    expect(pruebas()).toBe(2);
    b.avanzar(30_000);
    caido = false;
    await b.vuelta();
    expect(pruebas()).toBe(3);
    await b.vuelta();
    expect(pruebas()).toBe(3);
    // Cae otra vez, con una mención en el aire: la espera es de nuevo la primera, no la tercera.
    caido = true;
    b.sembrar(sana(1), 1);
    await b.vuelta();
    const alCaer = pruebas();
    b.avanzar(31_000);
    await b.vuelta();
    expect(pruebas()).toBe(alCaer + 1);
  });

  test("si la hora del equipo retrocede, no espera de más", async () => {
    const b = crearBanco({ falla: () => ({ codigo: "SIN_CONEXION" }) });
    await b.vuelta();
    b.avanzar(-3_600_000);
    await b.vuelta();
    expect(b.peticiones).toHaveLength(2);
  });

  test("si se apaga mientras prepara a un cliente, no toma ninguna", async () => {
    const corte = new AbortController();
    let tomas = 0;
    const b = crearBanco({
      cola: (real) => ({
        ...real,
        barrerTurnosVencidos: async (cliente, ahora) => {
          corte.abort();
          return real.barrerTurnosVencidos(cliente, ahora);
        },
        tomar: async (cliente, toma) => {
          tomas += 1;
          return real.tomar(cliente, toma);
        },
      }),
    });
    b.sembrar(sana(1), 1);
    await b.vuelta(corte.signal);
    expect(tomas).toBe(0);
  });

  test("al arrancar con el modelo caído no se toma ninguna y se marcan los dos clientes", async () => {
    const b = crearBanco({ clientes: ["cliente-a", "cliente-b"], falla: () => ({ codigo: "SIN_CONEXION" }) });
    b.sembrar(sana(1), 1, "cliente-a");
    b.sembrar(sana(2), 2, "cliente-b");
    await b.vuelta();
    expect(b.peticiones).toHaveLength(1);
    expect(b.peticiones[0]).not.toContain("sana");
    expect(b.filas().map((f) => [f.turnoId, f.fallosPropios])).toEqual([[null, 0], [null, 0]]);
    expect(b.marcadas().map((f) => f.cliente).sort()).toEqual(["cliente-a", "cliente-b"]);
  });

  test("al volver se prueba antes de tomar nada", async () => {
    let caido = true;
    const b = crearBanco({ falla: () => (caido ? { codigo: "SIN_CONEXION" } : undefined) });
    b.sembrar(sana(1), 1);
    await b.vuelta();
    b.avanzar(30_000);
    await b.vuelta();
    expect(b.peticiones.some((d) => d.includes("sana"))).toBe(false);
    caido = false;
    b.avanzar(60_000);
    await b.vuelta();
    expect(b.peticiones.at(-1)).toContain("sana");
  });

  test("al volver nadie queda marcado, tampoco quien solo tiene una en espera de reintento", async () => {
    const b = crearBanco({
      clientes: ["cliente-a", "cliente-b"],
      falla: conVeneno({ codigo: "SIN_CONEXION", caeMs: 40_000 }),
    });
    const sola = b.sembrar(VENENO, 1, "cliente-b");
    await b.vuelta();
    expect(b.fila(sola).motivo).toBe("modelo_no_responde");
    const otra = b.sembrar(sana(1), 1, "cliente-a");
    b.avanzar(40_000);
    await b.vuelta();
    expect(b.fila(otra).estado).toBe("clasificada");
    expect(b.fila(sola)).toMatchObject({ estado: "pendiente", motivo: null, fallosPropios: 1 });
  });
});
