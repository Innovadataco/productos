/**
 * El acceso de punta a punta: el enlace que imprime `cuenta:acceso`, las funciones de `src/acceso` que llaman las rutas,
 * el autenticador de prueba y la base real con sus roles. Aquí se comprueba que las dos mitades se entienden; cada una
 * tiene sus pruebas aparte. Datos inventados.
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { RUTA_PRIMERA_VEZ } from "@/acceso/contrato";
import { empezarEntrada, terminarEntrada } from "@/acceso/entrada";
import { empezarRegistro, mirarEnlace, terminarRegistro } from "@/acceso/registro";
import { clientesDeSesion, elegirClienteDeSesion, estadoDeSesion, salir, tokenDeSesion } from "@/acceso/sesion";
import { crearAcceso } from "@/comandos/cuenta/acceso";
import { conSesion } from "@/db/con-sesion";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { crearCredencial, respuestaDeEntrada, respuestaDeRegistro, type Credencial } from "../apoyo/autenticador";
import { cabeceraDe, capturarRegistro, contextoDe, ORIGEN, ponerEntorno, post, RP_ID } from "../apoyo/recorrido-de-acceso";
import { fotoDelAcceso, OTRO_RP_ID, sembrarEnlace, sembrarLlave } from "./apoyo/acceso";
import { conectar, urlDe } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { altaDeLlaves, clientesVistos } from "./apoyo/permisos";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const OTRO_CLIENTE = uuidDe("d");
const USUARIO = uuidDe("f");
const ADMIN = uuidDe("8");
const CORREO = "uno@ejemplo.example";
const OPERADOR = "admin@ejemplo.example";

let arranque: PrismaClient;
let migrador: PrismaClient;
let lineas: string[];

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
});

beforeEach(async () => {
  ponerEntorno();
  vi.stubEnv("DATABASE_URL", urlDe("APP"));
  lineas = capturarRegistro();
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio A'), ('${OTRO_CLIENTE}', 'Cliente Ficticio B')`,
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', '${CORREO}'), ('${ADMIN}', '${OPERADOR}')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${USUARIO}', 'ejecutivo')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
    altaDeLlaves(CLIENTE, OTRO_CLIENTE),
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador].map((db) => db?.$disconnect()));
});

/** El código del enlace que imprime el comando de verdad. */
async function enlaceDelComando(correo = CORREO): Promise<string> {
  const escrito: string[] = [];
  await crearAcceso(
    { correo, operador: OPERADOR },
    { env: process.env, transaccion: (fn) => migrador.$transaction(fn), escribir: (t) => escrito.push(t) },
  );
  const [direccion] = escrito.join("").split("\n");
  expect(direccion!.startsWith(`${ORIGEN}${RUTA_PRIMERA_VEZ}#`)).toBe(true);
  return direccion!.split("#")[1]!;
}

const identificadorDe = (r: Awaited<ReturnType<typeof empezarRegistro>>): Buffer => {
  if (r.codigo !== 200 || r.cuerpo.estado !== "listo") throw new Error("no hubo opciones");
  return Buffer.from(r.cuerpo.opciones.user.id, "base64url");
};

type Equipo = { credencial: Credencial; identificador: Buffer };

/** `previas` son las cookies que el navegador ya traía. */
const junto = (reto: string, previas: string | null): string => (previas ? `${reto}; ${previas}` : reto);

async function registrar(codigo: string, equipo: Credencial = crearCredencial(), previas: string | null = null) {
  const inicio = await empezarRegistro(post({ codigo }));
  const respuesta = respuestaDeRegistro(equipo, contextoDe(inicio));
  const fin = await terminarRegistro(post({ respuesta, equipo: "celular" }, junto(cabeceraDe(inicio), previas)));
  return { fin, equipo: { credencial: equipo, identificador: identificadorDe(inicio) } satisfies Equipo };
}

async function entrar({ credencial, identificador }: Equipo, contador?: number, previas: string | null = null) {
  const inicio = await empezarEntrada(post({}));
  const respuesta = respuestaDeEntrada(credencial, { ...contextoDe(inicio), identificador }, contador === undefined ? {} : { contador });
  const pedido = post({ respuesta }, junto(cabeceraDe(inicio), previas));
  return { pedido, fin: await terminarEntrada(pedido) };
}

const ESTADO = (estado: string) => ({ codigo: 200, cuerpo: { estado } });

describe("de la primera vez a trabajar", () => {
  test("enlace, registro, cliente, datos, salir y volver a entrar", async () => {
    const codigo = await enlaceDelComando();
    await expect(mirarEnlace(post({ codigo }))).resolves.toMatchObject(ESTADO("sirve"));
    const { fin, equipo } = await registrar(codigo);
    expect(fin).toMatchObject(ESTADO("registrado"));

    // Lo que hace el 3b: con un solo cliente, lo elige.
    const cookies = cabeceraDe(fin);
    await expect(estadoDeSesion(cookies)).resolves.toMatchObject({ estado: "abierta", clienteId: null });
    const lista = await clientesDeSesion(cookies);
    expect(lista.cuerpo).toEqual({ estado: "clientes", clientes: [{ id: CLIENTE, nombre: "Cliente Ficticio A" }] });
    const elegido = await elegirClienteDeSesion(post({}, cookies), CLIENTE);
    expect(elegido).toMatchObject(ESTADO("elegido"));
    const nuevas = cabeceraDe(elegido);
    await expect(estadoDeSesion(cookies)).resolves.toEqual({ estado: "ninguna" });
    await expect(estadoDeSesion(nuevas)).resolves.toMatchObject({ estado: "abierta", clienteId: CLIENTE });
    const visto = await conSesion(tokenDeSesion(nuevas)!, async (tx, contexto) => ({
      contexto,
      clientes: await clientesVistos(tx),
    }));
    expect(visto).toEqual({ contexto: { usuarioId: USUARIO, clienteId: CLIENTE }, clientes: [CLIENTE] });

    await expect(salir(post({}, nuevas))).resolves.toMatchObject(ESTADO("fuera"));
    await expect(estadoDeSesion(nuevas)).resolves.toEqual({ estado: "ninguna" });

    const { fin: otraVez } = await entrar(equipo);
    expect(otraVez).toMatchObject(ESTADO("entro"));
    await expect(estadoDeSesion(cabeceraDe(otraVez))).resolves.toMatchObject({ estado: "abierta", clienteId: null });
  });

  test("un segundo equipo del mismo usuario conserva el identificador y excluye el primero", async () => {
    const { equipo } = await registrar(await enlaceDelComando());
    const inicio = await empezarRegistro(post({ codigo: await enlaceDelComando() }));
    expect(identificadorDe(inicio)).toEqual(equipo.identificador);
    expect(inicio.cuerpo).toMatchObject({ opciones: { excludeCredentials: [{ id: equipo.credencial.id.toString("base64url") }] } });
  });

  test("el código, los tokens y las llaves no salen en ningún registro", async () => {
    const codigo = await enlaceDelComando();
    const { fin, equipo } = await registrar(codigo);
    await entrar(equipo);
    await entrar({ ...equipo, identificador: randomBytes(32) });
    expect(lineas.length).toBeGreaterThan(0);
    const todo = lineas.join("");
    for (const secreto of [codigo, huellaDeToken(codigo)!.toString("hex"), tokenDeSesion(cabeceraDe(fin))!, equipo.credencial.id.toString("base64url")]) {
      expect(todo).not.toContain(secreto);
    }
  });
});

describe("el enlace", () => {
  test("mirar y empezar varias veces no escriben nada, y después registra", async () => {
    const codigo = await enlaceDelComando();
    const antes = await fotoDelAcceso(arranque);
    for (let vez = 0; vez < 3; vez += 1) {
      await mirarEnlace(post({ codigo }));
      await empezarRegistro(post({ codigo }));
    }
    expect(await fotoDelAcceso(arranque)).toBe(antes);
    expect((await registrar(codigo)).fin).toMatchObject(ESTADO("registrado"));
  });

  test("400 y 403 no lo gastan: el mismo enlace registra después", async () => {
    const codigo = await enlaceDelComando();
    const antes = await fotoDelAcceso(arranque);
    const inicio = await empezarRegistro(post({ codigo }));
    const credencial = crearCredencial();
    const cuerpo = { respuesta: respuestaDeRegistro(credencial, contextoDe(inicio)), equipo: "celular" };
    const cookies = cabeceraDe(inicio);
    await expect(terminarRegistro(post(undefined, cookies))).resolves.toMatchObject({ codigo: 400 });
    await expect(terminarRegistro(post(cuerpo, cookies, "https://otra.example"))).resolves.toMatchObject({ codigo: 403 });
    expect(await fotoDelAcceso(arranque)).toBe(antes);
    await expect(terminarRegistro(post(cuerpo, cookies))).resolves.toMatchObject(ESTADO("registrado"));
  });

  test("con el cupo lleno, 429 sin gastarlo; y registra después", async () => {
    const codigo = await enlaceDelComando();
    // La fila del usuario tomada: ocho registros quedan esperando y el noveno no tiene lugar.
    const antes = await fotoDelAcceso(arranque);
    const inicio = await empezarRegistro(post({ codigo }));
    const cuerpo = { respuesta: respuestaDeRegistro(crearCredencial(), contextoDe(inicio)), equipo: "celular" };
    const otros = await arranque.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("LOCK TABLE enlace_acceso IN ACCESS EXCLUSIVE MODE");
      const esperando = Array.from({ length: 8 }, () => mirarEnlace(post({ codigo: nuevoToken() })));
      await expect(terminarRegistro(post(cuerpo, cabeceraDe(inicio)))).resolves.toMatchObject({ codigo: 429 });
      return { esperando };
    });
    const retenidas = await Promise.all(otros.esperando);
    for (const retenida of retenidas) expect(retenida).toMatchObject(ESTADO("no_sirve"));
    expect(await fotoDelAcceso(arranque)).toBe(antes);
    await expect(terminarRegistro(post(cuerpo, cabeceraDe(inicio)))).resolves.toMatchObject(ESTADO("registrado"));
  });

  test("vencido, usado, reemplazado o inventado: la misma respuesta en mirar y en empezar", async () => {
    const usado = await enlaceDelComando();
    await registrar(usado);
    const reemplazado = await enlaceDelComando();
    const vivo = await enlaceDelComando();
    const vencido = nuevoToken();
    await sembrarEnlace(migrador, { usuario: ADMIN, huella: huellaDeToken(vencido)!, creadoHace: 31 });
    await expect(mirarEnlace(post({ codigo: vivo }))).resolves.toMatchObject(ESTADO("sirve"));
    for (const codigo of [usado, reemplazado, vencido, nuevoToken()]) {
      const igual = { codigo: 200, cuerpo: { estado: "no_sirve" }, cookies: [] };
      await expect(mirarEnlace(post({ codigo }))).resolves.toEqual(igual);
      await expect(empezarRegistro(post({ codigo }))).resolves.toEqual(igual);
    }
  });

  test("dos registros a la vez con el mismo enlace: uno entra y queda una llave", async () => {
    const codigo = await enlaceDelComando();
    const preparar = async () => {
      const inicio = await empezarRegistro(post({ codigo }));
      const respuesta = respuestaDeRegistro(crearCredencial(), contextoDe(inicio));
      return post({ respuesta, equipo: "celular" }, cabeceraDe(inicio));
    };
    const pedidos = [await preparar(), await preparar()];
    const fines = await Promise.all(pedidos.map((pedido) => terminarRegistro(pedido)));
    expect(fines.map((fin) => (fin.cuerpo as { estado: string }).estado).sort()).toEqual(["no_sirve", "registrado"]);
    await expect(arranque.$queryRaw`SELECT count(*)::int AS n FROM llave_acceso`).resolves.toEqual([{ n: 1 }]);
  });

  test("si la respuesta del registro se pierde, el enlace ya no sirve y la llave entra", async () => {
    const codigo = await enlaceDelComando();
    const inicio = await empezarRegistro(post({ codigo }));
    const credencial = crearCredencial();
    const respuesta = respuestaDeRegistro(credencial, contextoDe(inicio));
    const pedido = post({ respuesta, equipo: "celular" }, cabeceraDe(inicio));
    // La base confirmó y al navegador no le llegó nada: solo le queda la llave en el equipo, y repite.
    await expect(terminarRegistro(pedido)).resolves.toMatchObject(ESTADO("registrado"));
    await expect(empezarRegistro(post({ codigo }))).resolves.toMatchObject(ESTADO("no_sirve"));
    await expect(terminarRegistro(pedido)).resolves.toMatchObject(ESTADO("no_sirve"));
    expect((await entrar({ credencial, identificador: identificadorDe(inicio) })).fin).toMatchObject(ESTADO("entro"));
  });
});

/** La cookie nueva reemplaza a la que traía ese navegador: esa sesión se cierra. Las de otros equipos siguen. */
describe("volver a entrar en un navegador con sesión", () => {
  const abierta = { estado: "abierta" };
  const cerrada = (cookies: string) =>
    vi.waitFor(async () => expect(await estadoDeSesion(cookies)).toEqual({ estado: "ninguna" }));

  test("mismo navegador: la anterior se cierra y la nueva queda", async () => {
    const { fin, equipo } = await registrar(await enlaceDelComando());
    const anterior = cabeceraDe(fin);
    const { fin: otraVez } = await entrar(equipo, undefined, anterior);
    expect(otraVez).toMatchObject(ESTADO("entro"));
    await cerrada(anterior);
    await expect(estadoDeSesion(cabeceraDe(otraVez))).resolves.toMatchObject(abierta);
  });

  test("otro equipo de la misma persona: su sesión sigue", async () => {
    const primero = await registrar(await enlaceDelComando());
    const segundo = await registrar(await enlaceDelComando());
    const { fin } = await entrar(segundo.equipo, undefined, cabeceraDe(segundo.fin));
    expect(fin).toMatchObject(ESTADO("entro"));
    await cerrada(cabeceraDe(segundo.fin));
    await expect(estadoDeSesion(cabeceraDe(primero.fin))).resolves.toMatchObject(abierta);
  });

  test("una entrada que no se hace no cierra nada", async () => {
    const { fin, equipo } = await registrar(await enlaceDelComando());
    const anterior = cabeceraDe(fin);
    const fallida = await entrar({ ...equipo, identificador: randomBytes(32) }, undefined, anterior);
    expect(fallida.fin).toMatchObject(ESTADO("fallo"));
    // Y una que rechaza la base, no la firma: la respuesta repetida, con su reto ya gastado.
    const buena = await entrar(equipo, 0);
    const despues = cabeceraDe(buena.fin);
    const repetida = { ...buena.pedido, cookies: `${buena.pedido.cookies}; ${despues}` };
    await expect(terminarEntrada(repetida)).resolves.toMatchObject(ESTADO("fallo"));
    const sinEnlace = await registrar(await enlaceDelComando());
    await expect(estadoDeSesion(anterior)).resolves.toMatchObject(abierta);
    await expect(estadoDeSesion(cabeceraDe(sinEnlace.fin))).resolves.toMatchObject(abierta);
    await expect(estadoDeSesion(despues)).resolves.toMatchObject(abierta);
  });

  test("si la cookie trae la sesión de otra persona, al registrar también se cierra", async () => {
    const otra = await registrar(await enlaceDelComando(OPERADOR));
    const { fin } = await registrar(await enlaceDelComando(), crearCredencial(), cabeceraDe(otra.fin));
    expect(fin).toMatchObject(ESTADO("registrado"));
    await cerrada(cabeceraDe(otra.fin));
    await expect(estadoDeSesion(cabeceraDe(fin))).resolves.toMatchObject(abierta);
  });
});

describe("lo que no entra, todo con la misma respuesta", () => {
  const FALLO = (r: { codigo: number; cuerpo: unknown }) => expect({ codigo: r.codigo, cuerpo: r.cuerpo }).toEqual(ESTADO("fallo"));

  test("respuesta repetida, contador que no avanza, llave revocada y usuario de baja", async () => {
    const { equipo } = await registrar(await enlaceDelComando());
    // Con contador 0 la regla del contador no interviene: la repetida cae solo por el reto gastado.
    const repetible = await entrar(equipo, 0);
    expect(repetible.fin).toMatchObject(ESTADO("entro"));
    FALLO(await terminarEntrada(repetible.pedido));
    expect((await entrar(equipo, 5)).fin).toMatchObject(ESTADO("entro"));
    FALLO((await entrar(equipo, 5)).fin);
    expect((await entrar(equipo, 6)).fin).toMatchObject(ESTADO("entro"));

    await migrador.$queryRaw`SELECT * FROM public.vs010_llaves_revocar(${USUARIO}::uuid, NULL::uuid, ${ADMIN}::uuid)`;
    FALLO((await entrar(equipo, 7)).fin);
    const { equipo: otro } = await registrar(await enlaceDelComando());
    await migrador.$executeRaw`UPDATE usuario SET estado = 'baja' WHERE id = ${USUARIO}::uuid`;
    FALLO((await entrar(otro)).fin);
  });

  test("una llave registrada para otro dominio, aunque firme para el activo", async () => {
    const credencial = crearCredencial();
    const identificador = randomBytes(32);
    await sembrarLlave(migrador, {
      usuario: USUARIO, credencial: credencial.id, clavePublica: credencial.clavePublica, identificador, rpId: OTRO_RP_ID,
    });
    expect(RP_ID).not.toBe(OTRO_RP_ID);
    FALLO((await entrar({ credencial, identificador })).fin);
  });

  test("lo anónimo no deja filas; lo de una llave conocida se suma en una", async () => {
    const { equipo } = await registrar(await enlaceDelComando());
    for (let vez = 0; vez < 5; vez += 1) await entrar({ credencial: crearCredencial(), identificador: randomBytes(32) });
    await expect(arranque.$queryRaw`SELECT cantidad FROM intento_acceso`).resolves.toEqual([]);
    for (let vez = 0; vez < 3; vez += 1) await entrar({ ...equipo, identificador: randomBytes(32) });
    await expect(arranque.$queryRaw`SELECT operacion, motivo, sum(cantidad)::int AS n FROM intento_acceso GROUP BY 1, 2`).resolves.toEqual([
      { operacion: "entrada", motivo: "identidad_no_coincide", n: 3 },
    ]);
    expect((await entrar(equipo)).fin).toMatchObject(ESTADO("entro"));
  });
});
