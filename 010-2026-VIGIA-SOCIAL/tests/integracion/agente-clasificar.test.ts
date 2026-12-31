/** R22 y R23 · clasificar contra PostgreSQL con el modelo de mentira: contexto, senuelos y con qué datos se guarda. */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { crearTareaClasificar } from "@/agente/clasificar";
import { crearPreparador, leerSelloCon, leerSobre } from "@/agente/preparar-cliente";
import type { Reloj } from "@/agente/reloj";
import { crearColaBase } from "@/analisis/cola-base";
import { guardarPersona, type CuentaConectada } from "@/analisis/persona";
import { abrirLlaveCliente, generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import { conMigrador } from "@/db/migrador";
import type { Proveedor } from "@/ia/contrato";
import { abrirCifradorDeCliente, type CifradorDeCliente } from "@/lectura/cifrar-publicacion";
import { crearRegistro } from "@/registro/log";
import { sembrarAnalisis, TABLAS_DE_ANALISIS } from "./apoyo/analisis";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";

const LLAVERO: Llavero = { activa: "v1", claves: new Map([["v1", Buffer.alloc(32, 7)]]) };
const CUENTA: CuentaConectada = { xId: "700", usuario: "cuenta_ejemplo" };
const AUTOR = "8675309";
const BUENA = '{"postura":"en_contra","tema":"el puente","gravedad":"media","ordenesEscondidas":false}';
const HORA = 3_600_000;

let arranque: PrismaClient;
let agente: PrismaClient;
let cifradores: Map<string, CifradorDeCliente>;

async function conLlave(cliente: string): Promise<void> {
  const { sobre, kidMaestra } = generarLlaveCliente(cliente, 1, LLAVERO);
  await arranque.$executeRaw`INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
    VALUES (${cliente}::text::uuid, 1, ${JSON.stringify(sobre)}::text::jsonb, ${kidMaestra})`;
  cifradores.set(cliente, abrirCifradorDeCliente({ clienteId: cliente, version: 1, sobre, llavero: LLAVERO }));
  const llave = { clienteId: cliente, version: 1, llave: abrirLlaveCliente(cliente, 1, sobre, LLAVERO) };
  const persona = { alias: ["Evaristo Monteluna"], cuentas: [] };
  await conMigrador((tx) => guardarPersona(tx, { llave, cuentaXId: CUENTA.xId, autorId: USUARIO, persona }));
}
const conTemas = (cliente: string) => arranque.$executeRaw`
  INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
  VALUES (${cliente}::text::uuid, 'temas', '["el puente"]'::jsonb, 1, ${USUARIO}::text::uuid, 'prueba')`;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 3);
});
/** Los temas no se quitan, solo se reemplazan: para no tenerlos hay que empezar sin ellos. */
async function empezar(temas = true): Promise<void> {
  cifradores = new Map();
  await sembrarClientes(arranque);
  for (const cliente of [CLIENTE_A, CLIENTE_B]) {
    await conLlave(cliente);
    if (temas) await conTemas(cliente);
  }
}
beforeEach(() => empezar());
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

interface Siembra {
  readonly cliente?: string;
  readonly texto: string;
  readonly origen?: "mencion" | "propia";
  readonly tipo?: "original" | "respuesta" | "cita";
  readonly respondeA?: string;
  readonly danado?: boolean;
}

/** La publicación cifrada de verdad y, si es mención, su fila en la cola. Devuelve el id de esa fila. */
async function sembrar(xId: string, s: Siembra): Promise<string> {
  const cliente = s.cliente ?? CLIENTE_A;
  const id = randomUUID();
  const sobre = cifradores.get(cliente)!.cifrarTexto(s.danado ? randomUUID() : id, s.texto);
  const mencion = s.origen !== "propia";
  const hace = (h: number) => new Date(Date.now() - h * HORA).toISOString();
  const vence = mencion ? hace(-70) : null;
  await arranque.$executeRaw`
    INSERT INTO publicacion (id, cliente_id, x_id, origen, autor_x_id, tipo, responde_a_x_id, creada_en, leida_en, vence_en,
      texto_sobre, llave_version)
    VALUES (${id}::text::uuid, ${cliente}::text::uuid, ${xId}, ${mencion ? "mencion" : "propia"}, ${mencion ? AUTOR : null},
      ${s.tipo ?? "original"}, ${s.respondeA ?? null}, ${hace(2)}::text::timestamptz, ${hace(1)}::text::timestamptz,
      ${vence}::text::timestamptz, ${JSON.stringify(sobre)}::text::jsonb, 1)`;
  if (!mencion) return id;
  return sembrarAnalisis(arranque, cliente, {
    publicacion_id: id, creada_en: hace(2), leida_en: hace(1), vence_en: vence,
  });
}

function montar(alPedir: () => Promise<void> | void = () => {}) {
  let cuenta: CuentaConectada | null = CUENTA;
  let corrido = 0;
  const reloj: Reloj = { ahora: () => new Date(Date.now() + corrido), esperar: async () => {} };
  const lineas: string[] = [];
  const peticiones: string[] = [];
  const registro = crearRegistro({ nivel: "debug", escribir: (l) => lineas.push(l) });
  const proveedor: Proveedor = {
    nombre: "falso",
    modelo: "modelo-inventado",
    costoMaximo: () => 0,
    async pedir({ dato }) {
      peticiones.push(dato);
      await alPedir();
      return { respuesta: { terminada: true, texto: BUENA }, medida: { costo: 0, duracionMs: 5 } };
    },
  };
  const enCliente = (cliente: string) => comoAgente(agente, cliente);
  const cuentaConectada = async () => cuenta;
  const cola = crearColaBase({
    clientes: async () => [CLIENTE_A, CLIENTE_B],
    enCliente,
    leerSobre,
    leerSello: leerSelloCon(cuentaConectada),
  });
  const tarea = crearTareaClasificar({
    cola,
    preparar: crearPreparador({ enCliente, cuentaConectada, llavero: LLAVERO, proveedor, registro, entorno: {} }),
    sonda: async () => null,
    reloj,
    registro,
    plazoModeloMs: 60_000,
  });
  return {
    lineas,
    peticiones,
    conectar: (otra: CuentaConectada | null) => void (cuenta = otra),
    correr: (ms: number) => void (corrido += ms),
    vuelta: () => tarea(new AbortController().signal),
  };
}

const fila = async (id: string) => {
  const [f] = await arranque.$queryRaw<Array<Record<string, unknown>>>`
    SELECT estado, motivo, contexto, postura, tema, modelo, turno_id, fallos_propios::int AS fallos
    FROM analisis_mencion WHERE id = ${id}::text::uuid`;
  return f!;
};

describe("con qué contexto se clasifica", () => {
  test.each<[string, Omit<Siembra, "texto">, string, boolean]>([
    ["responde a una propia guardada", { tipo: "respuesta", respondeA: "2001" }, "propia", true],
    ["responde a una que no está", { tipo: "respuesta", respondeA: "2999" }, "sin_contexto", false],
    ["responde a la mención de otro", { tipo: "respuesta", respondeA: "3001" }, "sin_contexto", false],
    ["responde a una propia que no se descifra", { tipo: "respuesta", respondeA: "2002" }, "sin_contexto", false],
    ["cita", { tipo: "cita" }, "sin_contexto", false],
    ["suelta", {}, "no_aplica", false],
  ])("%s", async (_nombre, siembra, contexto, viaja) => {
    await sembrar("2001", { origen: "propia", texto: "anuncio sobre horarios nuevos" });
    await sembrar("2002", { origen: "propia", texto: "anuncio sobre horarios nuevos", danado: true });
    await sembrar("3001", { cliente: CLIENTE_A, texto: "anuncio sobre horarios nuevos" });
    const id = await sembrar("1001", { texto: "no sirve para nada", ...siembra });
    const m = montar();
    await m.vuelta();
    expect(await fila(id)).toMatchObject({ estado: "clasificada", contexto, postura: "en_contra", tema: "el puente" });
    const suya = m.peticiones.find((p) => p.includes("no sirve"))!;
    expect(suya.includes("horarios nuevos")).toBe(viaja);
  });

  test("la propia de otro cliente no sirve de contexto", async () => {
    await sembrar("2001", { cliente: CLIENTE_B, origen: "propia", texto: "anuncio sobre horarios nuevos" });
    const id = await sembrar("1001", { texto: "no sirve", tipo: "respuesta", respondeA: "2001" });
    const m = montar();
    await m.vuelta();
    expect(await fila(id)).toMatchObject({ contexto: "sin_contexto" });
    expect(m.peticiones.join("")).not.toContain("horarios nuevos");
  });
});

describe("lo que no se puede abrir", () => {
  test("un texto que no se descifra va a revisión y las demás siguen", async () => {
    const mala = await sembrar("1002", { texto: "x", danado: true });
    const buena = await sembrar("1001", { texto: "no sirve" });
    const m = montar();
    await m.vuelta();
    expect(await fila(mala)).toMatchObject({ estado: "por_revisar", motivo: "ilegible" });
    expect(await fila(buena)).toMatchObject({ estado: "clasificada" });
  });

  test("una publicación que ya no está no detiene la cola", async () => {
    const id = await sembrar("1002", { texto: "x" });
    const otra = await sembrar("1001", { texto: "no sirve" });
    await arranque.$executeRaw`DELETE FROM publicacion WHERE x_id = '1002'`;
    await montar().vuelta();
    expect((await fila(id)).estado).toBe("por_revisar");
    expect((await fila(otra)).estado).toBe("clasificada");
  });

  test("sin la llave de un cliente siguen los demás", async () => {
    const suya = await sembrar("1001", { texto: "no sirve" });
    const otra = await sembrar("1001", { cliente: CLIENTE_B, texto: "no sirve" });
    await arranque.$executeRaw`
      UPDATE llave_cliente SET sobre = NULL, destruida_en = now() WHERE cliente_id = ${CLIENTE_A}::text::uuid`;
    await montar().vuelta();
    expect(await fila(suya)).toMatchObject({ estado: "pendiente", turno_id: null, fallos: 0 });
    expect((await fila(otra)).estado).toBe("clasificada");
  });
});

describe("falta configurar: no se toma nada ni se llama al modelo", () => {
  test.each<[string, (m: ReturnType<typeof montar>) => unknown]>([
    ["sin temas", () => empezar(false)],
    ["sin nombres", () => arranque.$executeRaw`DELETE FROM persona_vigilada`],
    ["sin cuenta conectada", (m) => m.conectar(null)],
    ["con otra cuenta conectada", (m) => m.conectar({ xId: "701", usuario: "otra_ejemplo" })],
  ])("%s", async (_nombre, quitar) => {
    const m = montar();
    await quitar(m);
    const id = await sembrar("1001", { texto: "no sirve" });
    await m.vuelta();
    expect(m.peticiones).toEqual([]);
    expect(await fila(id)).toMatchObject({ estado: "pendiente", turno_id: null });
  });
});

describe("si algo cambia mientras el modelo responde, el resultado se descarta", () => {
  test("otra cuenta conectada", async () => {
    const id = await sembrar("1001", { texto: "no sirve" });
    const m = montar(() => m.conectar({ xId: "701", usuario: "otra_ejemplo" }));
    await m.vuelta();
    expect(m.peticiones).toHaveLength(1);
    expect(await fila(id)).toMatchObject({ estado: "pendiente", turno_id: null, fallos: 0, postura: null });
  });

  test("otros nombres: vuelve a salir y se clasifica con los nuevos", async () => {
    const id = await sembrar("1001", { texto: "Rosalinda no sirve" });
    let cambiada = false;
    const m = montar(async () => {
      if (cambiada) return;
      cambiada = true;
      const [l] = await arranque.$queryRaw<Array<{ sobre: unknown }>>`
        SELECT sobre FROM llave_cliente WHERE cliente_id = ${CLIENTE_A}::text::uuid`;
      const llave = { clienteId: CLIENTE_A, version: 1, llave: abrirLlaveCliente(CLIENTE_A, 1, l!.sobre, LLAVERO) };
      const persona = { alias: ["Rosalinda"], cuentas: [] };
      await conMigrador((tx) => guardarPersona(tx, { llave, cuentaXId: CUENTA.xId, autorId: USUARIO, persona }));
    });
    await m.vuelta();
    expect((await fila(id)).estado).toBe("pendiente");
    m.correr(5_000);
    await m.vuelta();
    expect((await fila(id)).estado).toBe("clasificada");
    expect(m.peticiones.map((p) => p.includes("Rosalinda"))).toEqual([true, false]);
  });
});

test("ni el texto, ni el autor, ni usuarios o nombres quedan en el registro ni en mis tablas", async () => {
  const senuelos = ["zarzaparrilla", "usuario_senuelo", "Monteluna", "cuenta_ejemplo", AUTOR];
  await sembrar("2001", { origen: "propia", texto: "zarzaparrilla propia" });
  await sembrar("1001", {
    texto: "@usuario_senuelo @cuenta_ejemplo zarzaparrilla de Evaristo Monteluna", tipo: "respuesta", respondeA: "2001",
  });
  await sembrar("1002", { texto: "zarzaparrilla", danado: true });
  const m = montar();
  await m.vuelta();
  const volcados = await Promise.all(
    TABLAS_DE_ANALISIS.map((t) =>
      arranque.$queryRawUnsafe<Array<{ f: string }>>(`SELECT to_jsonb(t)::text AS f FROM ${t} t`)),
  );
  const guardado = volcados.flat().map((v) => v.f).join("\n");
  expect(guardado).toContain("en_contra");
  for (const senuelo of senuelos) {
    expect(guardado).not.toContain(senuelo);
    expect(m.lineas.join("\n")).not.toContain(senuelo);
  }
  // Al modelo sí llega el texto, pero ya sin nombres ni cuentas.
  expect(m.peticiones.join("\n")).not.toMatch(/usuario_senuelo|Monteluna|cuenta_ejemplo/);
});
