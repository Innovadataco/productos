/** Pedir, emitir, escribir y evaluar el código, con sus topes. Por el camino real de la web y del agente. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { huellaDeNumero } from "@/agente/aviso-destino/numero";
import { escribirCodigo, pedirCodigo } from "@/avisos/web";
import { purgarAvisos } from "@/db/con-cliente";
import {
  A, AJENA, B, comoAgente, comoPersona, conectarRoles, confirmar, consultar, contar, contexto, destinos, DOBLE,
  DOBLE_EN_A, emitir, escribir, estado, evaluar, forzar, HUELLA, llaveDeNumero, llavero, OTRA, otroCodigo, pedir,
  apagar, cruzar, emitidaAntes, pedirYEmitir, type Quien, type Roles, sembrarAvisos, soltarRoles, uuid, vaciarAvisos,
} from "./apoyo/avisos";
import { interponer } from "./apoyo/transacciones";
import { nacionalDePrueba, numeroDePrueba, REGLA_DE_PRUEBA } from "../apoyo/numeros";

const DOBLE_EN_B: Quien = { cliente: B.id, usuario: DOBLE };
const OTRA_EN_A: Quien = { cliente: A.id, usuario: OTRA };
const AJENA_EN_B: Quien = { cliente: B.id, usuario: AJENA };

let roles: Roles;

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(() => vaciarAvisos(roles.arranque));
afterAll(() => soltarRoles(roles));

const huella = (n: number) => `decode('${huellaDeNumero(numeroDePrueba(n), llaveDeNumero).toString("hex")}', 'hex')`;

const tope = (n: number, clase: "codigo" | "fallo", veces: number, cuando = "now()") =>
  forzar(roles.arranque, ...Array.from({ length: veces }, () =>
    `INSERT INTO aviso_tope (numero_huella, clase, en) VALUES (${huella(n)}, '${clase}', ${cuando})`));

/** Escribe un código equivocado `veces` veces y las evalúa. */
async function fallar(quien: Quien, solicitud: string, codigo: string | null, veces: number) {
  for (let i = 0; i < veces; i += 1) await escribir(roles, quien, solicitud, otroCodigo(codigo));
  await evaluar(roles, quien.cliente);
}

describe("del número al destino", () => {
  test("pedida, enviada, confirmada: solo entonces es destino", async () => {
    const solicitud = await pedir(roles, DOBLE_EN_A, 12);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ id: solicitud, estado: "pedida" });
    const enviados = await emitir(roles, A.id);
    expect(enviados).toEqual([{
      solicitudId: solicitud, usuarioId: DOBLE, numero: numeroDePrueba(12), codigo: expect.stringMatching(/^[0-9]{6}$/),
    }]);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "enviada", restantes: 5, ultimos: "12" });
    expect(await destinos(roles, A.id)).toEqual([]);

    await emitidaAntes(roles, solicitud);
    await escribir(roles, DOBLE_EN_A, solicitud, enviados[0]!.codigo);
    expect((await estado(roles, DOBLE_EN_A)).destino).toBeNull();
    expect(await evaluar(roles, A.id)).toBe(1);
    const final = await estado(roles, DOBLE_EN_A);
    expect(final.destino).toMatchObject({ ultimos: "12", horario: null });
    expect(final.solicitud).toMatchObject({ estado: "confirmada" });
    expect(await destinos(roles, A.id)).toEqual([
      { usuarioId: DOBLE, numero: numeroDePrueba(12), horario: null, zona: expect.any(String) },
    ]);
    expect(await consultar(roles.arranque, "SELECT usuario_id::text AS u, accion FROM auditoria_cuenta"))
      .toEqual([{ u: DOBLE, accion: "AVISOS_ENCENDIDOS" }]);
  });

  test("la web acepta y escribe el código sin leer los intentos ni el texto: el texto lo pone la base", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    const intento = await escribir(roles, DOBLE_EN_A, solicitud, codigo!);

    expect(await consultar(roles.arranque, `SELECT a.texto = vs010_aviso_texto(a.texto_version) AS puesto,
      i.id::text AS intento, i.usuario_id::text AS u FROM aviso_solicitud s
      JOIN aviso_aceptacion a ON a.id = s.aceptacion_id JOIN aviso_intento i ON i.solicitud_id = s.id`))
      .toEqual([{ puesto: true, intento, u: DOBLE }]);
    await expect(comoPersona(roles, DOBLE_EN_A, (tx) => tx.$queryRaw`SELECT count(*) FROM aviso_intento`))
      .rejects.toThrow(/permission denied for table aviso_intento/);
  });

  test("el número no queda en claro en ninguna parte", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await confirmar(roles, DOBLE_EN_A, 13);
    for (const tabla of ["aviso_aceptacion", "aviso_solicitud", "aviso_intento", "aviso_destino", "aviso_despedida",
      "aviso_tope", "auditoria", "auditoria_cuenta"]) {
      const filas = await consultar<{ t: string }>(roles.arranque, `SELECT x::text AS t FROM ${tabla} AS x`);
      for (const n of [12, 13]) expect(filas.map((f) => f.t).join(), tabla).not.toContain(nacionalDePrueba(n));
    }
  });

  test.each([
    "evaluar()", "emitir(NULL, NULL, NULL, NULL)", "por_atender()", "destinos()", "despedidas()",
    "despedida_cerrar(NULL)", "purgar()", "despedida_no_abre(NULL)", "texto(1)",
  ])("la web no ejecuta vs010_aviso_%s", async (llamada) => {
    await expect(comoPersona(roles, DOBLE_EN_A, (tx) =>
      tx.$executeRawUnsafe(`SELECT public.vs010_aviso_${llamada}`))).rejects.toThrow(/permission denied for function/);
  });

  test("un intento escrito antes de emitir no cuenta", async () => {
    const solicitud = await pedir(roles, DOBLE_EN_A, 12);
    await escribir(roles, DOBLE_EN_A, solicitud, "000000");
    await emitir(roles, A.id);
    expect(await evaluar(roles, A.id)).toBe(1);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "enviada", restantes: 5 });
  });

  test("lo escrito en un cliente no lo evalúa otro", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    expect(await evaluar(roles, B.id)).toBe(0);
    expect(await destinos(roles, A.id)).toEqual([]);
  });

  test("un cliente no atiende las solicitudes de otro", async () => {
    await pedir(roles, DOBLE_EN_A, 12);
    expect(await emitir(roles, B.id)).toEqual([]);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "pedida" });
  });

  test("pedir otro código usa el mismo número y mata el anterior", async () => {
    const primero = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    const segundo = await pedirYEmitir(roles, DOBLE_EN_A, null);
    await escribir(roles, DOBLE_EN_A, primero.solicitud, primero.codigo!);
    await evaluar(roles, A.id);
    expect(await destinos(roles, A.id)).toEqual([]);
    await escribir(roles, DOBLE_EN_A, segundo.solicitud, segundo.codigo!);
    await evaluar(roles, A.id);
    expect(await destinos(roles, A.id)).toMatchObject([{ numero: numeroDePrueba(12) }]);
  });

  test("al cambiar de número, el anterior sigue hasta confirmar el nuevo", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    const nuevo = await pedirYEmitir(roles, DOBLE_EN_A, 13);
    expect(await destinos(roles, A.id)).toMatchObject([{ numero: numeroDePrueba(12) }]);
    await escribir(roles, DOBLE_EN_A, nuevo.solicitud, nuevo.codigo!);
    await evaluar(roles, A.id);
    expect(await destinos(roles, A.id)).toMatchObject([{ numero: numeroDePrueba(13) }]);
  });
});

const vencer = (solicitud: string, hace: string) =>
  forzar(roles.arranque, `UPDATE aviso_solicitud SET emitida_en = now() - interval '10 minutes' - interval '${hace}',
    vence_en = now() - interval '${hace}' WHERE id = '${solicitud}'`);

describe("un solo uso, vencimiento y cinco intentos", () => {
  test("escrito después de vencer no sirve, y queda vencida", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await vencer(solicitud, "1 minute");
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    await evaluar(roles, A.id);
    expect(await destinos(roles, A.id)).toEqual([]);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "vencida", restantes: 5 });
  });

  test("escrito a tiempo y evaluado tarde sí sirve", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    await vencer(solicitud, "2 minutes");
    await forzar(roles.arranque, "UPDATE aviso_intento SET escrito_en = now() - interval '3 minutes'");
    await evaluar(roles, A.id);
    expect(await destinos(roles, A.id)).toHaveLength(1);
  });

  test("el mismo código no sirve dos veces ni toca lo confirmado", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    await evaluar(roles, A.id);
    const antes = await estado(roles, DOBLE_EN_A);
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    await evaluar(roles, A.id);
    expect(await estado(roles, DOBLE_EN_A)).toEqual(antes);
    expect(await contar(roles.arranque, "aviso_tope", "clase = 'fallo'")).toBe(0);
  });

  test("cada fallo resta uno; al quinto, ni el correcto sirve", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await fallar(DOBLE_EN_A, solicitud, codigo, 3);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "enviada", restantes: 2 });
    await fallar(DOBLE_EN_A, solicitud, codigo, 2);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "agotada", restantes: 0 });
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    await evaluar(roles, A.id);
    expect(await destinos(roles, A.id)).toEqual([]);
    expect(await contar(roles.arranque, "aviso_tope", "clase = 'fallo'")).toBe(5);
  });
});

/** La fila que ve la web, sin lo que cambia de una solicitud a otra. */
async function visible(quien: Quien) {
  const { id: _id, venceEn, ...resto } = (await estado(roles, quien)).solicitud!;
  return { ...resto, conPlazo: venceEn !== null };
}

/** Solicitudes ya emitidas, sembradas a mano. */
const emitidas = (veces: number, quien: Quien, restantes: number, hace: string, desde: number) =>
  forzar(roles.arranque, ...Array.from({ length: veces }, (_, i) =>
    `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, estado, restantes, pedida_en, emitida_en, vence_en)
     VALUES ('${uuid(desde + i)}', '${quien.cliente}', '${quien.usuario}', 'anulada', ${restantes},
       now() - interval '${hace}', now() - interval '${hace}', now() - interval '${hace}' + interval '10 minutes')`));

describe("topes de la persona: al pasarlos, «muchos»", () => {
  test("la sexta solicitud en una hora, contando todos sus clientes", async () => {
    for (const quien of [DOBLE_EN_A, DOBLE_EN_B, DOBLE_EN_A, DOBLE_EN_B, DOBLE_EN_A]) {
      expect((await pedirYEmitir(roles, quien, 20)).codigo).not.toBeNull();
    }
    expect((await pedirYEmitir(roles, DOBLE_EN_B, 21)).codigo).toBeNull();
    expect((await estado(roles, DOBLE_EN_B)).solicitud).toMatchObject({ estado: "muchos" });
  });

  test("con diez fallos en una hora no salen más", async () => {
    await emitidas(2, DOBLE_EN_A, 0, "20 minutes", 1);
    expect((await pedirYEmitir(roles, DOBLE_EN_B, 25)).codigo).toBeNull();
    expect((await estado(roles, DOBLE_EN_B)).solicitud).toMatchObject({ estado: "muchos" });
  });

  test("el fallo que completa los diez deja inservible el código en ese momento", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 24);
    await emitidas(1, DOBLE_EN_B, 0, "20 minutes", 1);
    await emitidas(1, DOBLE_EN_B, 1, "20 minutes", 2);
    await fallar(DOBLE_EN_A, solicitud, codigo, 1);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "muchos", restantes: 4 });
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    await evaluar(roles, A.id);
    expect(await destinos(roles, A.id)).toEqual([]);
  });

  test("con diez fallos juntados después de emitir, ni el correcto sirve", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_B, 26);
    await emitidas(2, DOBLE_EN_A, 0, "5 minutes", 1);
    await escribir(roles, DOBLE_EN_B, solicitud, codigo!);
    await evaluar(roles, B.id);
    expect(await destinos(roles, B.id)).toEqual([]);
    expect((await estado(roles, DOBLE_EN_B)).solicitud).toMatchObject({ estado: "muchos" });
  });
});

describe("topes del número, del cliente y global: señuelo, igual a la vista", () => {
  async function real() {
    await pedirYEmitir(roles, OTRA_EN_A, 40);
    return { ...(await visible(OTRA_EN_A)), ultimos: "30" };
  }

  /** Igual que una real en todo lo que la web ve, pero no sale. */
  async function esSenuelo(quien: Quien, modelo: unknown) {
    expect((await pedirYEmitir(roles, quien, 30)).codigo).toBeNull();
    expect(await visible(quien)).toEqual(modelo);
  }

  test("cinco códigos al mismo número en un día, de quien sea", async () => {
    const modelo = await real();
    await tope(30, "codigo", 4);
    expect((await pedirYEmitir(roles, AJENA_EN_B, 30)).codigo).not.toBeNull();
    await esSenuelo(DOBLE_EN_A, modelo);
  });

  test("lo de más de un día no cuenta", async () => {
    await tope(30, "codigo", 5, "now() - interval '25 hours'");
    await tope(30, "fallo", 15, "now() - interval '25 hours'");
    expect((await pedirYEmitir(roles, DOBLE_EN_A, 30)).codigo).not.toBeNull();
  });

  test("con quince fallos al número en un día no sale", async () => {
    const modelo = await real();
    await tope(30, "fallo", 15);
    await esSenuelo(DOBLE_EN_A, modelo);
  });

  test("y el que ya había salido no sirve; para la web es un fallo más", async () => {
    const abierta = await pedirYEmitir(roles, AJENA_EN_B, 30);
    await tope(30, "fallo", 15);
    await escribir(roles, AJENA_EN_B, abierta.solicitud, abierta.codigo!);
    await evaluar(roles, B.id);
    expect(await destinos(roles, B.id)).toEqual([]);
    expect((await estado(roles, AJENA_EN_B)).solicitud).toMatchObject({ estado: "enviada", restantes: 4 });
  });

  test("veinte códigos de un cliente en un día", async () => {
    const modelo = await real();
    await emitidas(19, OTRA_EN_A, 5, "2 hours", 500);
    await esSenuelo(DOBLE_EN_A, modelo);
    expect((await pedirYEmitir(roles, AJENA_EN_B, 31)).codigo).not.toBeNull();
  });

  test("cien códigos en total en un día", async () => {
    const modelo = await real();
    await tope(41, "codigo", 99);
    await esSenuelo(DOBLE_EN_A, modelo);
  });

  test("un sobre que no abre tampoco se envía ni se distingue", async () => {
    const modelo = { ...(await real()), ultimos: null };
    const solicitud = await pedir(roles, DOBLE_EN_A, 30);
    await forzar(roles.arranque, `UPDATE aviso_solicitud
      SET numero_sobre = numero_sobre || '{"tag":"AAAAAAAAAAAAAAAAAAAAAA=="}'::jsonb WHERE id = '${solicitud}'`);
    expect(await emitir(roles, A.id)).toEqual([]);
    expect(await visible(DOBLE_EN_A)).toEqual(modelo);
    await escribir(roles, DOBLE_EN_A, solicitud, "000000");
    await evaluar(roles, A.id);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "enviada", restantes: 4 });
  });

  test("el código de un señuelo nunca abre, ni acertando el que se generó", async () => {
    await tope(30, "codigo", 5);
    const solicitud = await pedir(roles, DOBLE_EN_A, 30);
    const h1 = HUELLA("a");
    await comoAgente(roles, A.id, (tx) => tx.$executeRawUnsafe(
      `SELECT public.vs010_aviso_emitir('${solicitud}', ${huella(30)}, '30', ${h1})`));
    await forzar(roles.arranque, `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella)
      VALUES ('${uuid(3)}', '${A.id}', '${DOBLE}', '${solicitud}', ${h1})`);
    await evaluar(roles, A.id);
    expect(await destinos(roles, A.id)).toEqual([]);
  });
});

describe("el mismo número en dos clientes", () => {
  test("los dos lo confirman", async () => {
    await confirmar(roles, DOBLE_EN_A, 50);
    await confirmar(roles, AJENA_EN_B, 50);
    expect(await destinos(roles, A.id)).toMatchObject([{ numero: numeroDePrueba(50) }]);
    expect(await destinos(roles, B.id)).toMatchObject([{ numero: numeroDePrueba(50) }]);
  });

  test("pedirlo no deja saber que ya está: mismas sentencias, mismo resultado", async () => {
    await confirmar(roles, AJENA_EN_B, 50);
    const sentencias = async (quien: Quien, n: number) => {
      const vistas: string[] = [];
      await comoPersona(roles, quien, (tx) =>
        pedirCodigo(interponer(tx, { antes: async (sql) => void vistas.push(sql) }), contexto(quien), llavero,
          numeroDePrueba(n), REGLA_DE_PRUEBA));
      return vistas;
    };
    const repetido = await sentencias(DOBLE_EN_A, 50);
    const nuevo = await sentencias(OTRA_EN_A, 51);
    expect(repetido).toEqual(nuevo);
    expect(repetido.join()).not.toMatch(/numero_huella|aviso_destino/);
    const enviados = await emitir(roles, A.id);
    expect(enviados.map((e) => e.usuarioId).sort()).toEqual([DOBLE, OTRA].sort());
    const [x, y] = [await visible(DOBLE_EN_A), await visible(OTRA_EN_A)];
    expect({ ...x, ultimos: "" }).toEqual({ ...y, ultimos: "" });
  });
});

/** La base sola, sin la purga que hace el agente antes: así la ventana de cada tope se prueba por sí misma. */
const emitirSuelta = (solicitud: string) =>
  comoAgente(roles, A.id, async (tx) => {
    const [fila] = await tx.$queryRawUnsafe<Array<{ sale: boolean }>>(
      `SELECT public.vs010_aviso_emitir('${solicitud}', ${huella(30)}, '30', ${HUELLA("a")}) AS sale`);
    return fila!.sale;
  });

describe("fuera de su ventana ya no cuentan", () => {
  test("cinco solicitudes de hace 61 minutos", async () => {
    await emitidas(5, DOBLE_EN_A, 5, "61 minutes", 1);
    expect((await pedirYEmitir(roles, DOBLE_EN_A, 30)).codigo).not.toBeNull();
  });

  test("diez fallos de hace 61 minutos, al emitir", async () => {
    await emitidas(2, DOBLE_EN_A, 0, "61 minutes", 1);
    expect((await pedirYEmitir(roles, DOBLE_EN_A, 30)).codigo).not.toBeNull();
  });

  test("diez fallos de hace 61 minutos, al evaluar", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 30);
    await emitidas(2, DOBLE_EN_B, 0, "61 minutes", 1);
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    await evaluar(roles, A.id);
    expect(await destinos(roles, A.id)).toHaveLength(1);
  });

  test("veinte códigos del cliente de hace 25 horas", async () => {
    await emitidas(20, OTRA_EN_A, 5, "25 hours", 500);
    expect(await emitirSuelta(await pedir(roles, DOBLE_EN_A, 30))).toBe(true);
  });

  test("cien códigos en total de hace 25 horas", async () => {
    await tope(41, "codigo", 100, "now() - interval '25 hours'");
    expect(await emitirSuelta(await pedir(roles, DOBLE_EN_A, 30))).toBe(true);
  });
});

test("la huella del código incluye la del número: con otra, el código correcto no abre", async () => {
  const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
  await forzar(roles.arranque, `UPDATE aviso_solicitud SET numero_huella = ${HUELLA("a")} WHERE id = '${solicitud}'`);
  await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
  await evaluar(roles, A.id);
  expect(await destinos(roles, A.id)).toEqual([]);
});

test("apagar no devuelve intentos", async () => {
  const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
  await fallar(DOBLE_EN_A, solicitud, codigo, 2);
  await apagar(roles, DOBLE_EN_A);
  expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "anulada", restantes: 3 });
});

test("un número que abre pero no pasa la regla se registra solo con ids", async () => {
  await pedir(roles, DOBLE_EN_A, 12);
  const registrado: unknown[] = [];
  expect(await emitir(roles, A.id, {
    regla: { prefijo: "+999", nacional: /^111$/ },
    registrar: (...args) => void registrado.push(args),
  })).toEqual([]);
  expect(registrado).toEqual([["aviso_numero_no_admitido", { cliente: A.id, usuario: DOBLE }]]);
});

test("si una emisión falla, las demás salen y la suya sale después", async () => {
  await pedir(roles, DOBLE_EN_A, 12);
  await pedir(roles, OTRA_EN_A, 13);
  let transacciones = 0;
  const registrado: unknown[] = [];
  const db = {
    // La primera atiende y la segunda abre las llaves; la tercera es la primera emisión.
    $transaction: ((fn: never, opciones: never) =>
      (transacciones += 1) === 3 ? Promise.reject(new Error("caída")) : roles.agente.$transaction(fn, opciones)) as never,
  };
  expect(await emitir(roles, A.id, { db, registrar: (...args) => void registrado.push(args) }))
    .toMatchObject([{ usuarioId: OTRA }]);
  expect(registrado).toEqual([["aviso_no_se_emitio", { cliente: A.id, usuario: DOBLE, error: "Error" }]]);
  expect(await emitir(roles, A.id)).toMatchObject([{ usuarioId: DOBLE }]);
});

test("un cliente no recibe de la base lo pendiente de otro", async () => {
  await pedir(roles, DOBLE_EN_A, 12);
  expect(await comoAgente(roles, B.id, (tx) =>
    tx.$queryRawUnsafe("SELECT usuario::text AS u FROM public.vs010_aviso_por_atender()"))).toEqual([]);
});

const escribirVarias = async (quien: Quien, solicitud: string, veces: number) => {
  for (let i = 0; i < veces; i += 1) await escribir(roles, quien, solicitud, "000000");
};

describe("a lo más cinco intentos sin revisar por persona y cliente", () => {
  test("el sexto se rechaza; ya revisados, se puede escribir otra vez", async () => {
    const { solicitud } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribirVarias(DOBLE_EN_A, solicitud, 5);
    await expect(escribir(roles, DOBLE_EN_A, solicitud, "000000")).rejects.toThrow(/aviso_espere/);
    await evaluar(roles, A.id);
    await escribir(roles, DOBLE_EN_A, solicitud, "000000");
    expect(await contar(roles.arranque, "aviso_intento")).toBe(6);
  });

  test("pedir otro código no abre cupo; el de la misma persona en otro cliente es aparte", async () => {
    await escribirVarias(DOBLE_EN_A, await pedir(roles, DOBLE_EN_A, 12), 5);
    const otra = await pedir(roles, DOBLE_EN_A, null);
    await expect(escribir(roles, DOBLE_EN_A, otra, "000000")).rejects.toThrow(/aviso_espere/);
    await escribir(roles, DOBLE_EN_B, await pedir(roles, DOBLE_EN_B, 13), "000000");
    await evaluar(roles, A.id);
    await escribir(roles, DOBLE_EN_A, otra, "000000");
  });

  test("tampoco entran seis en una sola sentencia", async () => {
    const { solicitud } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await expect(comoPersona(roles, DOBLE_EN_A, (tx) => tx.$executeRawUnsafe(
      `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella)
       SELECT gen_random_uuid(), '${A.id}', '${DOBLE}', '${solicitud}', ${HUELLA("c")} FROM generate_series(1, 6)`)))
      .rejects.toThrow(/aviso_espere/);
    expect(await contar(roles.arranque, "aviso_intento")).toBe(0);
  });

  test("dos altas a la vez no se lo saltan", async () => {
    const { solicitud } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribirVarias(DOBLE_EN_A, solicitud, 4);
    let rechazo = "";
    const espero = await cruzar(
      (sostener) => comoPersona(roles, DOBLE_EN_A, async (tx) => {
        await escribirCodigo(tx, contexto(DOBLE_EN_A), llavero, solicitud, "000000");
        await sostener();
      }),
      () => escribir(roles, DOBLE_EN_A, solicitud, "000000").catch((e) => (rechazo = String(e))),
    );
    expect(espero).toBe(true);
    expect(rechazo).toMatch(/aviso_espere/);
    expect(await contar(roles.arranque, "aviso_intento")).toBe(5);
  });
});

/** Deja un alta de la web sin confirmar mientras corre `agente`. Devuelve si tuvo que esperar. */
const conAltaAbierta = (solicitud: string, agente: () => Promise<unknown>) =>
  cruzar(
    (sostener) => comoPersona(roles, DOBLE_EN_A, async (tx) => {
      await escribirCodigo(tx, contexto(DOBLE_EN_A), llavero, solicitud, "000000");
      await sostener();
    }),
    agente,
  );

describe("un alta abierta de la web no detiene al agente: salta esa solicitud y la toma después", () => {
  test("al evaluar", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    let primera = -1;
    expect(await conAltaAbierta(solicitud, async () => (primera = await evaluar(roles, A.id)))).toBe(false);
    expect(primera).toBe(0);
    expect(await evaluar(roles, A.id)).toBe(2);
    expect(await destinos(roles, A.id)).toHaveLength(1);
  });

  test("al vencer", async () => {
    const { solicitud } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await vencer(solicitud, "1 minute");
    expect(await conAltaAbierta(solicitud, () => evaluar(roles, A.id))).toBe(false);
  });

  test("al emitir", async () => {
    const solicitud = await pedir(roles, DOBLE_EN_A, 12);
    let primera: unknown;
    expect(await conAltaAbierta(solicitud, async () => (primera = await emitir(roles, A.id)))).toBe(false);
    expect(primera).toEqual([]);
    expect(await emitir(roles, A.id)).toHaveLength(1);
  });
});

test("cada pasada evalúa a lo más 200; lo que sobra no vence y sale en la siguiente", async () => {
  const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
  await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
  await vencer(solicitud, "2 minutes");
  // Los de relleno son de antes de emitir: se revisan y no cuentan.
  await forzar(roles.arranque, "UPDATE aviso_intento SET escrito_en = now() - interval '3 minutes'",
    `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella, escrito_en)
     SELECT gen_random_uuid(), '${A.id}', '${DOBLE}', '${solicitud}', ${HUELLA("c")}, now() - interval '30 minutes'
     FROM generate_series(1, 200)`);
  expect(await evaluar(roles, A.id)).toBe(200);
  expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "enviada" });
  expect(await evaluar(roles, A.id)).toBe(1);
  expect(await destinos(roles, A.id)).toHaveLength(1);
});

describe("diez códigos por persona en 24 h, sumando sus clientes", () => {
  const sale = async (quien: Quien, n: number) => (await pedirYEmitir(roles, quien, n)).codigo !== null;

  test("el décimo sale y el undécimo queda en «muchos»", async () => {
    await emitidas(9, DOBLE_EN_A, 5, "2 hours", 1);
    expect(await sale(DOBLE_EN_A, 30)).toBe(true);
    expect(await sale(DOBLE_EN_A, 31)).toBe(false);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "muchos" });
  });

  test("repartidos en dos clientes también suman", async () => {
    await emitidas(5, DOBLE_EN_A, 5, "2 hours", 1);
    await emitidas(5, DOBLE_EN_B, 5, "3 hours", 20);
    expect(await sale(DOBLE_EN_A, 30)).toBe(false);
  });

  test("un señuelo también cuenta", async () => {
    await emitidas(9, DOBLE_EN_A, 5, "2 hours", 1);
    await tope(30, "codigo", 5);
    expect(await sale(DOBLE_EN_A, 30)).toBe(false);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "enviada" });
    expect(await sale(DOBLE_EN_A, 31)).toBe(false);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "muchos" });
  });

  test("a las 24 h deja de contar", async () => {
    await emitidas(10, DOBLE_EN_A, 5, "25 hours", 1);
    expect(await emitirSuelta(await pedir(roles, DOBLE_EN_A, 30))).toBe(true);
  });

  test("otra persona del mismo cliente sí puede", async () => {
    await emitidas(10, DOBLE_EN_A, 5, "2 hours", 1);
    expect(await sale(OTRA_EN_A, 30)).toBe(true);
  });

  test("apagar no lo reinicia", async () => {
    await emitidas(10, DOBLE_EN_A, 5, "2 hours", 1);
    await apagar(roles, DOBLE_EN_A);
    expect(await sale(DOBLE_EN_A, 30)).toBe(false);
  });

  test("la purga no borra lo que todavía cuenta: manda la hora en que se emitió", async () => {
    await forzar(roles.arranque, ...Array.from({ length: 10 }, (_, i) =>
      `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, estado, pedida_en, emitida_en, vence_en)
       VALUES ('${uuid(700 + i)}', '${A.id}', '${DOBLE}', 'anulada', now() - interval '25 hours',
         now() - interval '23 hours', now() - interval '23 hours' + interval '10 minutes')`));
    await purgarAvisos(roles.agente);
    expect(await sale(DOBLE_EN_A, 30)).toBe(false);
    expect(await contar(roles.arranque, "aviso_solicitud")).toBe(11);
  });
});

test("un número confirmado sigue siendo destino aunque se agoten sus códigos y sus fallos", async () => {
  await confirmar(roles, DOBLE_EN_A, 12);
  await tope(12, "codigo", 5);
  await tope(12, "fallo", 15);
  for (const quien of [DOBLE_EN_A, AJENA_EN_B]) {
    const { solicitud, codigo } = await pedirYEmitir(roles, quien, 12);
    expect(codigo).toBeNull();
    await fallar(quien, solicitud, codigo, 5);
  }
  expect(await destinos(roles, A.id)).toMatchObject([{ numero: numeroDePrueba(12) }]);
});
