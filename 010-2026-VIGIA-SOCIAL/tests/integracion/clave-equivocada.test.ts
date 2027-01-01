/**
 * La clave maestra equivocada (misma versión, otro valor) con el agente entero y las funciones de avisos: pasan más de
 * 24 h y de 7 días y solo cambia lo vencido por fecha. «avisar» no usa la clave: sigue purgando, decidiendo y
 * encolando. Sin puertos: reloj, X y modelo son de mentira.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { DepsCiclos } from "@/agente/ciclos";
import { correrAgente } from "@/agente/arrancar";
import { ErrorAvisosSinLlave } from "@/agente/aviso-destino/abrir";
import { emitirCodigos, evaluarIntentos } from "@/agente/aviso-destino/codigos";
import { despedidasDe } from "@/agente/aviso-destino/despedidas";
import { destinosDe } from "@/agente/aviso-destino/destinos";
import { relojReal, type Reloj } from "@/agente/reloj";
import { crearVigilanteDeClave } from "@/agente/vigilante-de-clave";
import { abrirCifradorDePermiso } from "@/conexion-x/cifrar-permiso";
import { clientesActivos, comprobacionesDeClave, purgarAvisos } from "@/db/con-cliente";
import type { Proveedor } from "@/ia/contrato";
import { crearRegistro } from "@/registro/log";
import { Secreto } from "@/x/secreto";
import { AGUA } from "../unit/ahora/apoyo";
import { dependencias } from "../unit/x/apoyo/x-simulado";
import { AHORA, dejarListo, hace, sembrarMencion } from "./apoyo/ahora";
import { cargarPersona, cargarTemas, LLAVERO, sembrarAutorizacion, sembrarLlave } from "./apoyo/agente";
import { sembrarAnalisis, sembrarPublicacion } from "./apoyo/analisis";
import {
  avisosPorVencer, avisoViejoEnCola, colaPorPurgar, conexionAMediasVencida, ejecutarSinDisparadores, INTENTO_VENCIDO,
  INTENTO_VIVO, PICO_RECIENTE, sembrarComprobacion,
} from "./apoyo/clave";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, sembrarConexion } from "./apoyo/conexion-x";
import { comoAgente, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { exigirCiParaEncenderElAgente } from "./apoyo/solo-en-ci";

exigirCiParaEncenderElAgente();

const [A, B] = CLIENTES;
/** El de «avisar»: sin llave ni conexión, para no estorbar a lo que se mira de A y B. */
const C = "00000000-0000-4000-8000-000000000503";
const HORA = 3_600_000;
const HUELLA_VENCIDA = "aa".repeat(32);
const HUELLA_VIGENTE = "bb".repeat(32);
const EQUIVOCADA = randomBytes(32);
const LLAVERO_EQUIVOCADO = { activa: "v1", claves: new Map([["v1", EQUIVOCADA]]) };
const ENTORNO = {
  VIGIA_CLAVE_MAESTRA_ACTIVA: "v1",
  VIGIA_CLAVE_MAESTRA_V1: EQUIVOCADA.toString("base64"),
  VIGIA_IA_URL: "http://localhost:11435",
  VIGIA_CICLO_X_DIA: "1",
  VIGIA_X_ID_CLIENTE: "app-inventada",
  VIGIA_X_SECRETO_CLIENTE: "secreto-inventado",
};

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 8);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

/** Dos clientes con sus llaves buenas, la comprobación buena y algo en cada ciclo. Devuelve la mención vencida. */
async function sembrar(): Promise<string> {
  await sembrarConexion(arranque);
  await arranque.$executeRawUnsafe(
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'persona@ejemplo.example')`,
  );
  await arranque.$executeRawUnsafe(
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${A.id}', '${USUARIO}', 'ejecutivo')`,
  );
  const sobreA = await sembrarLlave(arranque, A.id);
  const sobreB = await sembrarLlave(arranque, B.id);
  await arranque.$executeRawUnsafe(`INSERT INTO cliente (id, nombre) VALUES ('${C}', 'Cliente Ficticio 3')`);
  await sembrarComprobacion(arranque, LLAVERO);
  await cargarPersona(A.id, sobreA, { alias: ["Evaristo Monteluna"], cuentas: [] });
  await cargarTemas(arranque, A.id, ["el puente"]);
  await sembrarAutorizacion(arranque, A.id, sobreA, {
    acceso: "acceso-inventado", renovacion: "renovacion-inventada", venceEn: new Date(Date.now() + HORA),
  });
  const id = randomUUID();
  const cifrador = abrirCifradorDePermiso({ clienteId: B.id, version: 1, sobre: sobreB, llavero: LLAVERO });
  const tokens = { acceso: new Secreto("acceso-inventado"), renovacion: new Secreto("renovacion-inventada") };
  await ejecutarSinDisparadores(arranque, [
    `INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden, estado, permiso_sobre, llave_version,
       permisos, acceso_vence_en, acceso_emitido_en, motivo, retiro_pedido_en)
     VALUES ('${id}', '${B.id}', '${B.usuarios[0]}', now(), 1, 'por_retirar',
       '${JSON.stringify(cifrador.cifrarPermiso(id, tokens))}'::jsonb, 1,
       ARRAY['tweet.read','users.read','offline.access'], now() + interval '30 days', now(), 'pedido', now())`,
    ...conexionAMediasVencida(B),
    ...avisosPorVencer(A),
    ...colaPorPurgar(C),
  ]);
  const lejos = new Date(Date.now() + 29 * 24 * HORA).toISOString();
  // Una huella vencida y otra que no, y un total de otro día que nadie debe tocar.
  await arranque.$executeRawUnsafe(`INSERT INTO publicacion_huella (cliente_id, huella, motivo, vence_en) VALUES
    ('${A.id}', decode('${HUELLA_VENCIDA}', 'hex'), 'leida', '2020-01-04T10:30:00Z'),
    ('${A.id}', decode('${HUELLA_VIGENTE}', 'hex'), 'leida', '${lejos}')`);
  await arranque.$executeRawUnsafe(
    `INSERT INTO analisis_total_dia (cliente_id, dia, estado, postura, tema, gravedad, cantidad)
     VALUES ('${A.id}', '2019-12-31', 'clasificada', 'en_contra', 'el puente', 'media', 3)`,
  );
  const viva = await sembrarPublicacion(arranque, A.id, {
    xId: "9001", creadaEn: new Date(Date.now() - HORA).toISOString(), leidaEn: new Date().toISOString(), venceEn: lejos,
  });
  await sembrarAnalisis(arranque, A.id, {
    publicacion_id: viva, creada_en: new Date(Date.now() - HORA).toISOString(), leida_en: new Date().toISOString(),
    vence_en: lejos,
  });
  return sembrarPublicacion(arranque, A.id, {
    xId: "9002", creadaEn: "2020-01-01T10:20:00Z", leidaEn: "2020-01-01T10:30:00Z", venceEn: "2020-01-04T10:30:00Z",
  });
}

type Huella = Record<string, string[]>;

async function huella(): Promise<Huella> {
  const tablas = await arranque.$queryRawUnsafe<Array<{ tabla: string }>>(
    `SELECT c.relname::text AS tabla FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> '_prisma_migrations' ORDER BY 1`,
  );
  const filas = await Promise.all(tablas.map(async ({ tabla }) => {
    const f = await arranque.$queryRawUnsafe<Array<{ fila: string }>>(
      `SELECT to_jsonb(t)::text AS fila FROM ${tabla} t ORDER BY 1`,
    );
    return [tabla, f.map((x) => x.fila)] as const;
  }));
  return Object.fromEntries(filas);
}

async function hasta(cumplido: () => boolean | Promise<boolean>): Promise<void> {
  const limite = Date.now() + 20_000;
  while (!(await cumplido())) {
    if (Date.now() > limite) throw new Error("no se cumplió en 20 s");
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** El agente entero con la clave equivocada. X y el modelo anotan lo que se les pida, que no debe ser nada. */
function arrancarAgente({ ahora, clientes, entorno = ENTORNO }: {
  ahora: () => Date;
  clientes: DepsCiclos["clientes"];
  entorno?: Record<string, string>;
}) {
  const reloj: Reloj = {
    ahora, esperar: (ms, senal) => relojReal.esperar(ms >= 10_000 ? ms / 10 : ms / 100, senal),
  };
  const aX: string[] = [];
  const fetch = (async (url: Parameters<typeof globalThis.fetch>[0]) => {
    aX.push(String(url));
    throw new Error("aquí no se llama a X");
  }) as typeof globalThis.fetch;
  const alModelo: string[] = [];
  const proveedor: Proveedor = {
    nombre: "falso", modelo: "modelo-inventado", costoMaximo: () => 0,
    pedir: async ({ dato }) => {
      alModelo.push(dato);
      throw new Error("aquí no se llama al modelo");
    },
  };
  const lineas: Array<Record<string, unknown>> = [];
  const proceso = new EventEmitter();
  const fin = correrAgente({
    proceso,
    entorno,
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    reloj,
    x: dependencias(fetch, { ahora }).d,
    proveedorDe: () => proveedor,
    clientes,
    enCliente: (cliente) => comoAgente(agente, cliente),
    comprobaciones: () => comprobacionesDeClave(agente),
    purgarAvisos: () => purgarAvisos(agente),
  });
  const apagar = async () => {
    proceso.emit("SIGTERM");
    await fin;
    // Falla sin tumbar nada: si no se mira, no se nota.
    expect(lineas.filter((l) => l.msg === "falló la purga de avisos")).toEqual([]);
  };
  return { lineas, aX, alModelo, apagar };
}

const cuantos = async (sql: string): Promise<number> => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(sql);
  return fila!.n;
};

test("no se cierra, envía, gasta ni borra nada que no haya vencido, y queda el aviso", async () => {
  const vencida = await sembrar();
  const antes = await huella();

  let adelanto = 0;
  const { lineas, aX, alModelo, apagar } = arrancarAgente({
    ahora: () => new Date(Date.now() + adelanto),
    clientes: () => clientesActivos(agente),
  });
  /** Las líneas de C no cuentan: lo que se espera es de A y B. */
  const dichas = (trozo: string) => lineas.filter((l) => l.cliente !== C && String(l.msg).includes(trozo)).length;
  /**
   * Cada ciclo ha dado al menos `n` vueltas que se notan: leer y conexiones, dos clientes; clasificar, uno. «avisar»
   * no dice nada cuando no abre ni cierra un pico: se nota en que purga un aviso viejo puesto para cada espera.
   */
  const vueltas = async (n: number) => {
    await arranque.$executeRawUnsafe(avisoViejoEnCola(C));
    await hasta(async () =>
      dichas("estado de la clave maestra") >= n && dichas("falló la lectura") >= 2 * n &&
      dichas("falló un cliente al clasificar") >= n && dichas("falta la clave maestra") >= 2 * n &&
      (await cuantos(`SELECT count(*)::int AS n FROM aviso_cola
        WHERE cliente_id = '${C}' AND en < now() - interval '30 days'`)) === 0,
    );
  };
  await vueltas(1);
  adelanto += 25 * HORA;
  await vueltas(2);
  adelanto += 8 * 24 * HORA;
  await vueltas(3);
  await apagar();

  const vigilante = crearVigilanteDeClave({
    llavero: LLAVERO_EQUIVOCADO, leer: () => comprobacionesDeClave(agente), reloj: relojReal,
    registro: crearRegistro({ nivel: "info", escribir: () => {} }),
  });
  await vigilante.mirar();
  const llavero = vigilante.llavero();
  const enA = comoAgente(agente, A.id);
  await expect(emitirCodigos({
    clienteId: A.id, llavero, llaveDeNumero: randomBytes(32), db: agente, registrar: () => {},
  })).resolves.toEqual([]);
  await expect(enA((tx) => destinosDe(tx, A.id, llavero, { entorno: {} }))).rejects.toBeInstanceOf(ErrorAvisosSinLlave);
  // No lanza: se llevaría las marcas con la transacción. No entrega nada y marca lo que habría entregado.
  await expect(enA((tx) => despedidasDe(tx, A.id, llavero, { registrar: () => {} }))).resolves
    .toEqual({ despedidas: [], sinLlave: true });
  await enA(evaluarIntentos);

  const despues = await huella();
  expect(aX).toEqual([]);
  expect(alModelo).toEqual([]);
  expect(lineas.find((l) => l.msg === "estado de la clave maestra")).toMatchObject({
    nivel: "error", comprobadas: [], sinComprobar: [{ version: "v1", motivo: "no_abre" }],
  });
  const filasDe = (h: Huella, tabla: string) => h[tabla]!.map((f) => JSON.parse(f) as Record<string, unknown>);

  // Vencido que SÍ cambia: la publicación (su huella y su análisis, que pasa a los totales), una solicitud de aviso,
  // su intento de código, una despedida y, de «avisar», los avisos de la cola y el pico cerrado de más de 30 días.
  const cambiaPorFecha = [
    "publicacion", "publicacion_huella", "analisis_total_dia", "aviso_solicitud", "aviso_intento", "aviso_despedida",
    "aviso_cola", "aviso_pico",
  ];
  const sinEllas = (h: Huella) => Object.fromEntries(Object.entries(h).filter(([t]) => !cambiaPorFecha.includes(t)));
  expect(sinEllas(despues)).toEqual(sinEllas(antes));
  expect(despues.publicacion).toEqual(antes.publicacion!.filter((f) => !f.includes(vencida)));
  expect(antes.publicacion_huella).toHaveLength(2);
  expect(despues.publicacion_huella).toEqual(antes.publicacion_huella!.filter((f) => f.includes(HUELLA_VIGENTE)));
  expect(antes.analisis_total_dia).toHaveLength(1);
  expect(despues.analisis_total_dia).toHaveLength(2);
  expect(despues.analisis_total_dia).toEqual(expect.arrayContaining(antes.analisis_total_dia!));
  expect(despues.aviso_solicitud).toHaveLength(antes.aviso_solicitud!.length - 1);
  expect(despues.aviso_despedida).toHaveLength(antes.aviso_despedida!.length - 1);
  expect(antes.aviso_solicitud).toEqual(expect.arrayContaining(despues.aviso_solicitud!));
  // De la despedida que queda solo cambia la marca de «no abrió».
  const sinMarca = (h: Huella) => filasDe(h, "aviso_despedida").map(({ no_abre_en: _, ...resto }) => resto);
  expect(sinMarca(antes)).toEqual(expect.arrayContaining(sinMarca(despues)));
  expect(filasDe(despues, "aviso_despedida")).toEqual([expect.objectContaining({ no_abre_en: expect.any(String) })]);
  // El intento vivo se queda, y evaluar lo marca revisado: su solicitud sigue pedida y no gasta nada.
  const vivo = filasDe(antes, "aviso_intento").find((i) => i.id === INTENTO_VIVO);
  expect(filasDe(antes, "aviso_intento").map((i) => i.id).sort()).toEqual([INTENTO_VENCIDO, INTENTO_VIVO]);
  expect(vivo).toMatchObject({ evaluado_en: null });
  expect(filasDe(despues, "aviso_intento")).toEqual([{ ...vivo, evaluado_en: expect.any(String) }]);

  // De la cola de «avisar» solo quedan el pico reciente y su aviso.
  expect(antes.aviso_cola).toHaveLength(3);
  expect(antes.aviso_pico).toHaveLength(2);
  expect(despues.aviso_pico).toEqual(antes.aviso_pico!.filter((f) => f.includes(PICO_RECIENTE)));
  expect(despues.aviso_cola).toEqual(antes.aviso_cola!.filter((f) => f.includes(PICO_RECIENTE)));

  // Vencido que NO cambia: lo limpia la ronda de conexiones, que sin clave comprobada no toca nada.
  expect(filasDe(antes, "x_intento")).toHaveLength(1);
  expect(despues.x_intento).toEqual(antes.x_intento);
  expect(filasDe(antes, "x_autorizacion").map((f) => f.estado)).toContain("canjeando");
  expect(despues.x_autorizacion).toEqual(antes.x_autorizacion);
}, 90_000);

test("con la clave equivocada, una alerta abre su pico y encola su aviso", async () => {
  await vaciarBase(arranque);
  await arranque.$executeRawUnsafe(`INSERT INTO cliente (id, nombre) VALUES ('${C}', 'Cliente Ficticio 3')`);
  await arranque.$executeRawUnsafe(`INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'persona@ejemplo.example')`);
  await arranque.$executeRawUnsafe(
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${C}', '${USUARIO}', 'ejecutivo')`,
  );
  await sembrarLlave(arranque, C);
  await sembrarComprobacion(arranque, LLAVERO);
  await dejarListo(arranque, C);
  for (const autor of ["1", "2"]) {
    await sembrarMencion(arranque, C, {
      en: hace(5), autor, estado: "clasificada", enContra: true, tema: AGUA, alta: false,
    });
  }

  // La hora de las siembras de «Ahora»: nada de esto vence.
  const { lineas, aX, alModelo, apagar } = arrancarAgente({
    ahora: () => AHORA, clientes: async () => [C], entorno: { ...ENTORNO, VIGIA_ALERTA_AUTORES: "2" },
  });
  await hasta(() => lineas.some((l) => l.msg === "aviso anotado"));
  await apagar();

  expect(lineas.find((l) => l.msg === "aviso anotado")).toMatchObject({ cliente: C, resultado: "abierto" });
  expect(await cuantos(`SELECT count(*)::int AS n FROM aviso_cola c JOIN aviso_pico p ON p.id = c.pico_id
    WHERE c.cliente_id = '${C}' AND c.tipo = 'alerta' AND p.cerrado_en IS NULL`)).toBe(1);
  expect(lineas.find((l) => l.msg === "estado de la clave maestra")).toMatchObject({
    comprobadas: [], sinComprobar: [{ version: "v1", motivo: "no_abre" }],
  });
  expect([aX, alModelo]).toEqual([[], []]);
}, 60_000);
