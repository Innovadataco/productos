// scripts/esperados-diarios-mac.sh (en el Mac, lo corre launchd): el puente diario de `recalcular-esperados` (INV-SPEC-23, D-043). Llama por SSH
// a cargar-prod.sh recalcular-esperados: primero en SECO y, solo si el seco es limpio y trae cambios, APLICA y VERIFICA con otro seco.
// Todo con el falso de ssh de ./falsos-series-mac/ (nunca toca la red ni el VPS) y datos inventados. Corre con /bin/bash (3.2 en el Mac).
// El script de esperados COPIA de series-diarias-mac.sh la rotación del log, el candado de carpeta, la expansión de ~/, los permisos de la configuración y de
// las carpetas, y las comprobaciones de rutas: series-diarias-mac.test.ts prueba SU copia, no esta. Por eso la cobertura de esa copia vive AQUÍ (sección final:
// «la copia del código de series»), junto a la ejecución remota, el modo que viaja solo en el sobre, la validación estricta de la salida remota y que el log
// nunca copie nada remoto. El candado de texto (mutantes), la instalación y los contratos están en los otros archivos esperados-diarios-*.
import { spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { carpetaTemporal, clonGitLimpio, crearFalsos, entorno, git, ruta008, type Entorno, type Llamada } from "./falsos";

// La primera ejecución de cada falso en un clon recién sacado pasa por la revisión de macOS: segundos con el Mac cargado.
vi.setConfig({ testTimeout: 60_000 });

const SCRIPT = ruta008("scripts/esperados-diarios-mac.sh");
const FALSOS_SERIES = ruta008("tests/unit/produccion/falsos-series-mac");
const CORREO = "dueno@ejemplo.ficticio.invalid";
const DESTINO = "vps-ficticio";
const RAIZ = "/srv/ficticio";
const REMOTO = `${RAIZ}/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh recalcular-esperados`;
const BLOQUE = 4096;
const OPCIONES_SSH = [
  "ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=4",
  "-o", "ForwardAgent=no", "-o", "ClearAllForwardings=yes", "-o", "StrictHostKeyChecking=yes",
  // F5b (revisión de seguridad B1): la identidad no depende de ~/.ssh/config, del agente ni de un multiplexado previo. Van al final, en este orden.
  "-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none", "-o", "ControlPath=none",
];

// ---------------------------------------------------------------- la salida remota (formato real de src/esperados/huella.ts y argumentos.ts)

type Cifras = { nuevos: number; versiones: number; anulados: number; sinCambios: number; provisionales: number; revisar: number; codigo?: string };
const CON_CAMBIOS: Cifras = { nuevos: 2, versiones: 5, anulados: 0, sinCambios: 40, provisionales: 3, revisar: 0 }; // 7 cambios
const SIN_CAMBIOS: Cifras = { ...CON_CAMBIOS, nuevos: 0, versiones: 0, sinCambios: 47, provisionales: 0 };
const cambios = (c: Cifras) => c.nuevos + c.versiones + c.anulados;
const huella = (c: Cifras, origen = "cli") =>
  `[esperados] origen=${origen} nuevos=${c.nuevos} versiones=${c.versiones} anulados=${c.anulados} sin_cambios=${c.sinCambios} provisionales=${c.provisionales} revisar=${c.revisar} codigo=${c.codigo ?? "OK"}`;
const ensayo = (n: number) => `Ensayo: no se escribió nada. Con --aplicar se escribirían ${n} versiones de esperados.`;
const salidaSeco = (c: Cifras) => `${huella(c)}\n${ensayo(cambios(c))}`;
const salidaAplicar = (c: Cifras, escritas = cambios(c)) => `${huella(c)}\nEscritas ${escritas} versiones de esperados.`;
/** Las salidas de stdout de las llamadas 1, 2, 3 del falso ssh (una parte `undefined` = esa llamada no se configura). */
const salidas = (...partes: Array<string | undefined>): Record<string, string> =>
  Object.fromEntries(partes.flatMap((t, i) => (t === undefined ? [] : [[`FALSO_SSH_OUT_${i + 1}`, t] as const])));
const FLUJO_OK = salidas(salidaSeco(CON_CAMBIOS), salidaAplicar(CON_CAMBIOS), salidaSeco(SIN_CAMBIOS));
const SOLO_SECO_LIMPIO = salidas(salidaSeco(SIN_CAMBIOS));

const SIGNIFICADO: Record<string, string> = {
  "1": "el CLI falló o cargar-prod se negó: candado, pausa o PI desplegando",
  "2": "uso o sobre ilegible",
  "3": "error no previsto",
  "64": "inv-cargar se negó",
  "124": "tope de tiempo del servidor", // el `timeout` del command= de la llave venció (revisión de código B1)
  "126": "comando no encontrado o no ejecutable en el destino",
  "127": "comando no encontrado o no ejecutable en el destino",
  "137": "tope de tiempo del servidor", // el `timeout -k` mandó KILL
  "255": "ssh no pudo conectar o la conexión se cortó",
};

// ---------------------------------------------------------------- preparación y apoyo (la plantilla de series-diarias-mac.test.ts)

type Prueba = ReturnType<typeof preparar>;

function preparar(opciones: { conf?: string; modoConf?: number; env?: Record<string, string> } = {}) {
  const base = carpetaTemporal("esperados-mac");
  chmodSync(base, 0o700); // la carpeta que contiene la configuración: del usuario y sin escritura para grupo ni otros
  const falsos = crearFalsos(base);
  const clon = path.join(base, "clon");
  const scripts = path.join(clon, "008-2026-INVERSIONES", "scripts");
  mkdirSync(scripts, { recursive: true });
  for (const nombre of ["armar-sobre.sh", "produccion-comun.sh"]) {
    copyFileSync(ruta008(`scripts/${nombre}`), path.join(scripts, nombre));
    chmodSync(path.join(scripts, nombre), 0o755);
  }
  clonGitLimpio(clon);
  const [home, sobres, tmp] = ["home", "sobres", "tmp"].map((n) => {
    mkdirSync(path.join(base, n), { recursive: true });
    return path.join(base, n);
  }) as [string, string, string];
  const estado = path.join(base, "estado");
  const log = path.join(base, "logs", "esperados.log");
  const rutaConf = path.join(base, "esperados-diarios.conf");
  writeFileSync(
    rutaConf,
    opciones.conf ??
      [
        "# configuración ficticia de la prueba",
        `INV_SSH_DESTINO=${DESTINO}`,
        `INV_RAIZ_VPS=${RAIZ}`,
        `INV_CLON_MAC=${clon}`,
        "INV_VPS_SUDO=no",
        `INV_ESPERADOS_EMAIL=${CORREO}`,
        `INV_ESPERADOS_ESTADO_DIR=${estado}`,
        `INV_ESPERADOS_LOG=${log}`,
        "",
      ].join("\n"),
  );
  chmodSync(rutaConf, opciones.modoConf ?? 0o600);
  const env = entorno(falsos, {
    PATH: `${process.env.INV_PRUEBA_PATH_EXTRA ? `${process.env.INV_PRUEBA_PATH_EXTRA}:` : ""}${falsos.bin}:${FALSOS_SERIES}:${process.env.PATH ?? ""}`, // INV_PRUEBA_PATH_EXTRA: p. ej. falsos-gnu/ (un `stat` solo-GNU)
    HOME: home,
    TMPDIR: tmp,
    TZ: "UTC", // el script fija la hora de Colombia por su cuenta
    FALSO_SERIES_DIR: sobres,
    INV_ESPERADOS_CONF: rutaConf,
    ...opciones.env,
  });
  return { base, falsos, clon, home, sobres, tmp, estado, log, rutaConf, env };
}

type Resultado = { status: number | null; stdout: string; stderr: string };

function lanzar(env: Entorno, args: string[] = []) {
  const hijo = spawn("/bin/bash", [SCRIPT, ...args], { env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  const fin = new Promise<Resultado>((ok, fallo) => {
    const reloj = setTimeout(() => hijo.kill("SIGKILL"), 50_000);
    hijo.stdout.on("data", (c: Buffer) => (stdout += c));
    hijo.stderr.on("data", (c: Buffer) => (stderr += c));
    hijo.on("error", (e) => {
      clearTimeout(reloj);
      fallo(e);
    });
    hijo.on("close", (status) => {
      clearTimeout(reloj);
      ok({ status, stdout, stderr });
    });
  });
  return { hijo, fin };
}
const correr = (env: Entorno, args: string[] = []) => lanzar(env, args).fin;

const llamadas = (p: Prueba): Llamada[] => p.falsos.llamadas();
const ssh = (p: Prueba) => llamadas(p).filter((l) => l[0] === "ssh");
const ningunaLlamada = (p: Prueba) => expect(llamadas(p)).toEqual([]);
const sobre = (p: Prueba, n: number) => readFileSync(path.join(p.sobres, `ssh-${n}.stdin`));
/** Las líneas de la cabecera del sobre (hasta la primera vacía). */
const cabecera = (p: Prueba, n: number) => {
  const lineas = sobre(p, n).subarray(0, BLOQUE).toString("utf8").split("\n");
  return lineas.slice(0, lineas.indexOf(""));
};
const textoLog = (p: Prueba) => (existsSync(p.log) ? readFileSync(p.log, "utf8") : "");
function estado(p: Prueba): Record<string, string> {
  const ruta = path.join(p.estado, "estado");
  if (!existsSync(ruta)) return {};
  return Object.fromEntries(
    readFileSync(ruta, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
}
/** Reescribe la configuración de la prueba. */
const editarConf = (p: Prueba, f: (texto: string) => string) => writeFileSync(p.rutaConf, f(readFileSync(p.rutaConf, "utf8")));
const agregarConf = (p: Prueba, ...lineas: string[]) => editarConf(p, (t) => `${t}${lineas.join("\n")}\n`);
/** Un ejecutable propio de la prueba que va PRIMERO en el PATH: `contenido` es el cuerpo bash. */
function conEjecutablePrimero(p: Prueba, nombre: string, contenido: string): Entorno {
  const dir = path.join(p.base, "primero");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, nombre), `#!/bin/bash\n${contenido}\n`);
  chmodSync(path.join(dir, nombre), 0o755);
  return { ...p.env, PATH: `${dir}:${p.env.PATH ?? ""}` };
}
/** Con el log escrito, el script no imprime nada ni por stdout ni por stderr. */
const silencio = (r: Resultado) => {
  expect(r.stdout).toBe("");
  expect(r.stderr).toBe("");
};
/** Corre y exige el código de salida (el mensaje de un fallo trae el log, para diagnosticar). */
async function correrYExigir(p: Prueba, status: number, args: string[] = [], env: Entorno = p.env): Promise<Resultado> {
  const r = await correr(env, args);
  expect(r.status, r.stderr + textoLog(p)).toBe(status);
  return r;
}

// ---------------------------------------------------------------- el flujo: seco → aplicar → verificar

describe("esperados-diarios-mac.sh · seco limpio con cambios: seco, aplicar y verificar", () => {
  it("hace TRES llamadas con la cadena remota exacta, aplica solo tras el seco y sale 0", async () => {
    const p = preparar({ env: FLUJO_OK });
    const r = await correrYExigir(p, 0);
    silencio(r);
    expect(ssh(p)).toHaveLength(3);
    expect(llamadas(p)).toHaveLength(3); // ninguna otra herramienta (curl, npx, node)
    for (const l of ssh(p)) expect(l.slice(-3)).toEqual(["--", DESTINO, REMOTO]);
  });

  it("el modo viaja SOLO en el sobre: seco y verificación con --email, el aplicar además con --aplicar; ningún argumento de ssh lo lleva", async () => {
    const p = preparar({ env: FLUJO_OK });
    await correrYExigir(p, 0);
    expect(cabecera(p, 1)).toEqual(["--email", CORREO]);
    expect(cabecera(p, 3)).toEqual(["--email", CORREO]);
    const aplicar = cabecera(p, 2);
    expect(aplicar).toHaveLength(3);
    expect(aplicar).toContain("--aplicar");
    expect(aplicar[aplicar.indexOf("--email") + 1]).toBe(CORREO);
    for (const n of [1, 2, 3]) expect(sobre(p, n).length, `sobre ${n}`).toBe(BLOQUE); // solo cabecera: sin archivo, sin --bytes ni --sha256
    for (const arg of ssh(p).flat()) expect(arg).not.toMatch(/--aplicar|--email|ejemplo\.ficticio/);
  });

  it("registra el seco, lo aplicado y `idempotente: sin_cambios=N`; estado APLICADO; log 600, estado 600 y carpeta 700; sin candado ni temporal", async () => {
    const p = preparar({ env: FLUJO_OK });
    const r = await correrYExigir(p, 0);
    silencio(r);
    const log = textoLog(p);
    const head = git(p.clon, ["rev-parse", "--short", "HEAD"]);
    expect(log.split("\n")[0]).toMatch(new RegExp(`INFO inicio: solo_seco=0 clon=${head}$`));
    expect(log).toContain("INFO seco: nuevos=2 versiones=5 anulados=0 sin_cambios=40 provisionales=3 revisar=0");
    expect(log).toContain("INFO aplicado: escritas=7");
    expect(log).toContain("INFO idempotente: sin_cambios=47");
    expect(log).toContain("INFO fin: todo bien");
    for (const l of log.split("\n").filter(Boolean)) expect(l).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d-0500 (INFO|AVISO|FALLO) \S/);
    const e = estado(p);
    expect(e.ultimo_resultado).toBe("APLICADO");
    expect(e.ultima_corrida).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d-0500$/);
    expect(statSync(p.estado).mode & 0o777).toBe(0o700);
    expect(statSync(path.join(p.estado, "estado")).mode & 0o777).toBe(0o600);
    expect(statSync(p.log).mode & 0o777).toBe(0o600);
    expect(existsSync(path.join(p.estado, "corrida.candado.d"))).toBe(false);
    expect(readdirSync(p.tmp)).toEqual([]);
  });

  it("el seco que cae justo en cada tope sigue siendo limpio y aplica", async () => {
    const enTopes: Cifras = { nuevos: 3, versiones: 20, anulados: 0, sinCambios: 1, provisionales: 20, revisar: 0 };
    const p = preparar({ env: salidas(salidaSeco(enTopes), salidaAplicar(enTopes), salidaSeco(SIN_CAMBIOS)) });
    await correrYExigir(p, 0);
    expect(ssh(p)).toHaveLength(3);
  });

  it("con INV_VPS_SUDO=si las tres llamadas llevan `sudo -n ` delante; sin él, ninguna", async () => {
    const con = preparar({ env: FLUJO_OK });
    editarConf(con, (t) => t.replace("INV_VPS_SUDO=no", "INV_VPS_SUDO=si"));
    await correrYExigir(con, 0);
    for (const l of ssh(con)) expect(l.slice(-3)).toEqual(["--", DESTINO, `sudo -n ${REMOTO}`]);
    const sin = preparar({ env: FLUJO_OK });
    await correrYExigir(sin, 0);
    for (const l of ssh(sin)) expect(l.at(-1)).not.toMatch(/sudo/);
  });

  it("las opciones de conexión de ssh son exactamente las fijadas (las de series más IdentitiesOnly, IdentityAgent y ControlPath), en las tres llamadas, y «--» va antes del destino", async () => {
    const p = preparar({ env: FLUJO_OK });
    await correrYExigir(p, 0);
    expect(ssh(p)).toHaveLength(3);
    for (const l of ssh(p)) expect(l.slice(0, -3)).toEqual(OPCIONES_SSH);
  });
});

describe("esperados-diarios-mac.sh · seco limpio sin cambios", () => {
  it("UNA sola llamada, sale 0, «sin cambios: no se aplica» y estado SIN_CAMBIOS", async () => {
    const p = preparar({ env: SOLO_SECO_LIMPIO });
    const r = await correrYExigir(p, 0);
    silencio(r);
    expect(ssh(p)).toHaveLength(1);
    expect(textoLog(p)).toContain("INFO sin cambios: no se aplica");
    expect(textoLog(p)).not.toMatch(/idempotente|aplicado:/);
    expect(estado(p).ultimo_resultado).toBe("SIN_CAMBIOS");
    expect(cabecera(p, 1)).toEqual(["--email", CORREO]);
  });
});

// ---------------------------------------------------------------- el seco que no es limpio: no se aplica

describe("esperados-diarios-mac.sh · seco que trae algo fuera de lo esperado: no aplica, avisa la causa y sale 3", () => {
  const casos: Array<{ nombre: string; cifras: Cifras; aviso: RegExp }> = [
    { nombre: "nuevos sobre el tope (4 > 3)", cifras: { ...CON_CAMBIOS, nuevos: 4, versiones: 0, provisionales: 0 }, aviso: /AVISO seco no limpio: nuevos=4 supera el tope 3: no se aplica/ },
    { nombre: "versiones sobre el tope (21 > 20)", cifras: { ...CON_CAMBIOS, nuevos: 0, versiones: 21, provisionales: 0 }, aviso: /AVISO seco no limpio: versiones=21 supera el tope 20: no se aplica/ },
    { nombre: "provisionales sobre el tope (21 > 20)", cifras: { ...CON_CAMBIOS, nuevos: 3, versiones: 19, provisionales: 21 }, aviso: /AVISO seco no limpio: provisionales=21 supera el tope 20: no se aplica/ },
    { nombre: "anulados > 0", cifras: { ...CON_CAMBIOS, anulados: 1 }, aviso: /AVISO seco no limpio: anulados=1 \(se esperan 0\): no se aplica/ },
    { nombre: "revisar > 0", cifras: { ...CON_CAMBIOS, revisar: 1 }, aviso: /AVISO seco no limpio: revisar=1 \(se esperan 0\): no se aplica/ },
    { nombre: "provisionales > nuevos + versiones", cifras: { ...CON_CAMBIOS, nuevos: 1, versiones: 1, provisionales: 9 }, aviso: /AVISO seco no limpio: provisionales=9 supera nuevos\+versiones=2: no se aplica/ },
    { nombre: "anulados > 0 sin otros cambios (aun cuando el resto sea limpio)", cifras: { ...SIN_CAMBIOS, anulados: 2 }, aviso: /AVISO seco no limpio: anulados=2 \(se esperan 0\): no se aplica/ },
  ];
  it.each(casos)("$nombre", async ({ cifras, aviso }) => {
    const p = preparar({ env: salidas(salidaSeco(cifras), salidaAplicar(cifras), salidaSeco(SIN_CAMBIOS)) });
    const r = await correrYExigir(p, 3);
    silencio(r);
    expect(ssh(p)).toHaveLength(1);
    for (const l of ssh(p)) expect(l.join(" ")).not.toContain("--aplicar");
    expect(sobre(p, 1).subarray(0, BLOQUE).toString()).not.toContain("--aplicar");
    expect(textoLog(p)).toMatch(aviso);
    expect(textoLog(p)).toContain("fin con novedades");
    expect(estado(p).ultimo_resultado).toBe("NO_APLICADO");
  });
});

// ---------------------------------------------------------------- los topes de la configuración

describe("esperados-diarios-mac.sh · topes de la configuración", () => {
  it.each([
    { clave: "INV_ESPERADOS_TOPE_NUEVOS", valor: "1", causa: /nuevos=2 supera el tope 1/ }, // el seco trae 2 nuevos
    { clave: "INV_ESPERADOS_TOPE_VERSIONES", valor: "4", causa: /versiones=5 supera el tope 4/ }, // trae 5 versiones
    { clave: "INV_ESPERADOS_TOPE_PROVISIONALES", valor: "2", causa: /provisionales=3 supera el tope 2/ }, // trae 3 provisionales
  ])("un tope bajado ($clave=$valor) vuelve no limpio el mismo seco: no aplica y sale 3", async ({ clave, valor, causa }) => {
    const p = preparar({ env: FLUJO_OK });
    agregarConf(p, `${clave}=${valor}`);
    await correrYExigir(p, 3);
    expect(ssh(p)).toHaveLength(1);
    expect(textoLog(p)).toMatch(causa);
  });

  it.each(["0", "200"])("el tope en el límite del rango (%s) se acepta", async (valor) => {
    const p = preparar({ env: SOLO_SECO_LIMPIO });
    agregarConf(p, `INV_ESPERADOS_TOPE_NUEVOS=${valor}`, `INV_ESPERADOS_TOPE_VERSIONES=${valor}`, `INV_ESPERADOS_TOPE_PROVISIONALES=${valor}`);
    await correrYExigir(p, 0);
    expect(ssh(p)).toHaveLength(1);
  });

  it.each([
    { nombre: "201 (sobre el rango)", lineas: ["INV_ESPERADOS_TOPE_NUEVOS=201"] },
    { nombre: "negativo", lineas: ["INV_ESPERADOS_TOPE_VERSIONES=-1"] },
    { nombre: "no entero (1.5)", lineas: ["INV_ESPERADOS_TOPE_PROVISIONALES=1.5"] },
    { nombre: "con letras", lineas: ["INV_ESPERADOS_TOPE_NUEVOS=abc"] },
    { nombre: "repetido", lineas: ["INV_ESPERADOS_TOPE_NUEVOS=3", "INV_ESPERADOS_TOPE_NUEVOS=3"] },
  ])("un tope fuera de rango, no entero o repetido ($nombre) sale 2 sin ssh", async ({ lineas }) => {
    const p = preparar({ env: FLUJO_OK });
    agregarConf(p, ...lineas);
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/tope|INV_ESPERADOS_TOPE/);
    ningunaLlamada(p);
  });
});

// ---------------------------------------------------------------- el seco falla

describe("esperados-diarios-mac.sh · el seco falla en ssh o en el remoto: no aplica, sale 3", () => {
  it.each(["255", "1", "2", "64", "124", "126", "127", "137", "3"])("ssh/remoto sale %s: una llamada, sin aplicar, el log dice su significado y el estado queda en FALLO", async (rc) => {
    // El stdout es el de un seco limpio con cambios: el código de salida manda, aunque la salida «parezca» buena.
    const p = preparar({ env: { ...FLUJO_OK, FALSO_SSH_RC_1: rc } });
    const r = await correrYExigir(p, 3);
    silencio(r);
    expect(ssh(p)).toHaveLength(1);
    expect(textoLog(p)).toContain(`FALLO seco: ssh/cargar-prod rc=${rc}: ${SIGNIFICADO[rc]}`);
    expect(estado(p).ultimo_resultado).toBe("FALLO");
  });

  it.each(["124", "137"])(
    "ssh/remoto sale %s (el timeout del servidor venció o mandó KILL): el log dice «tope de tiempo del servidor», no «error no previsto»; sale 3, FALLO y no copia nada remoto",
    async (rc) => {
      const p = preparar({ env: { ...FLUJO_OK, FALSO_SSH_RC_1: rc, FALSO_SSH_ERR_1: "CANARIO-STDERR-REMOTO timeout" } });
      const r = await correrYExigir(p, 3);
      silencio(r);
      expect(ssh(p)).toHaveLength(1);
      const log = textoLog(p);
      expect(log).toContain(`FALLO seco: ssh/cargar-prod rc=${rc}: tope de tiempo del servidor`);
      expect(log).not.toContain("error no previsto");
      expect(log).not.toContain("CANARIO");
      expect(estado(p).ultimo_resultado).toBe("FALLO");
    },
  );

  it("127 no se rotula como «se negó»", async () => {
    const p = preparar({ env: { ...FLUJO_OK, FALSO_SSH_RC_1: "127" } });
    await correrYExigir(p, 3);
    expect(textoLog(p).split("\n").filter((l) => /rc=127/.test(l)).join("")).not.toMatch(/se negó/);
  });
});

// ---------------------------------------------------------------- la salida inesperada: se rechaza y no se vuelca

describe("esperados-diarios-mac.sh · salida inesperada del seco: no aplica, no la copia al log, sale 3", () => {
  const BUENA = huella(CON_CAMBIOS);
  const FIN = ensayo(7);
  const casos: Array<{ nombre: string; stdout: string; prohibido?: string }> = [
    { nombre: "una línea de más", stdout: `${BUENA}\n${FIN}\nCANARIO-LINEA-EXTRA`, prohibido: "CANARIO" },
    { nombre: "una línea de menos", stdout: BUENA },
    { nombre: "stdout vacío", stdout: "" },
    { nombre: "solo la línea 2", stdout: FIN },
    { nombre: "las líneas al revés", stdout: `${FIN}\n${BUENA}` },
    { nombre: "una línea vacía en medio", stdout: `${BUENA}\n\n${FIN}` },
    { nombre: "codigo distinto de OK con rc 0", stdout: `${huella({ ...CON_CAMBIOS, codigo: "BASE_OCUPADA" })}\n${FIN}` },
    { nombre: "origen distinto de cli", stdout: `${huella(CON_CAMBIOS, "decreto")}\n${FIN}` },
    { nombre: "origen diario", stdout: `${huella(CON_CAMBIOS, "diario")}\n${FIN}` },
    { nombre: "un conteo de 7 dígitos", stdout: `${BUENA.replace("nuevos=2", "nuevos=1234567")}\n${ensayo(1234572)}` },
    { nombre: "un conteo con letras", stdout: `${BUENA.replace("nuevos=2", "nuevos=2a")}\n${FIN}` },
    { nombre: "un conteo vacío", stdout: `${BUENA.replace("nuevos=2", "nuevos=")}\n${FIN}` },
    { nombre: "un campo de más en la huella", stdout: `${BUENA} extra=1\n${FIN}` },
    { nombre: "un campo menos en la huella", stdout: `${BUENA.replace(" revisar=0", "")}\n${FIN}` },
    { nombre: "el N de «Ensayo» no cuadra con los conteos", stdout: `${BUENA}\n${ensayo(8)}` },
    { nombre: "la línea 2 es la de aplicar (Escritas)", stdout: `${BUENA}\nEscritas 7 versiones de esperados.` },
    { nombre: "un retorno de carro (\\r) al final de la huella", stdout: `${BUENA}\r\n${FIN}` },
    { nombre: "un retorno de carro (\\r) al final de la línea 2", stdout: `${BUENA}\n${FIN}\r` },
    { nombre: "dos huellas", stdout: `${BUENA}\n${BUENA}`, prohibido: "esperados] origen=cli nuevos=2 versiones=5 anulados=0 sin_cambios=40 provisionales=3 revisar=0 codigo=OK\n" },
    { nombre: "canario en un conteo (nuevos=1;x)", stdout: `${BUENA.replace("nuevos=2", "nuevos=1;x")}\n${ensayo(6)}`, prohibido: "1;x" },
    { nombre: "canario con sustitución de comando", stdout: `${BUENA.replace("nuevos=2", "nuevos=$(id)")}\n${ensayo(5)}`, prohibido: "$(id)" },
    { nombre: "espacios al inicio", stdout: ` ${BUENA}\n${FIN}` },
    { nombre: "espacios al final", stdout: `${BUENA} \n${FIN}` },
  ];
  it.each(casos)("$nombre", async ({ stdout, prohibido }) => {
    const p = preparar({ env: { ...salidas(stdout, salidaAplicar(CON_CAMBIOS), salidaSeco(SIN_CAMBIOS)) } });
    const r = await correrYExigir(p, 3);
    silencio(r);
    expect(ssh(p)).toHaveLength(1); // sin aplicar
    const log = textoLog(p);
    expect(log).toContain("FALLO seco: salida inesperada");
    expect(log).not.toContain("\r");
    if (prohibido !== undefined) expect(log).not.toContain(prohibido);
    for (const trozo of ["nuevos=1234567", "BASE_OCUPADA", "origen=decreto", "origen=diario", "extra=1", "[esperados]"]) expect(log, trozo).not.toContain(trozo);
    expect(estado(p).ultimo_resultado).toBe("FALLO");
  });
});

// ---------------------------------------------------------------- el aplicar

describe("esperados-diarios-mac.sh · el aplicar", () => {
  it("falla (rc 1 con codigo=CONFLICTO_CONCURRENTE por stderr): sale 3, el log trae el código y NO hay verificación", async () => {
    const p = preparar({
      env: {
        ...salidas(salidaSeco(CON_CAMBIOS), "", salidaSeco(SIN_CAMBIOS)),
        FALSO_SSH_RC_2: "1",
        FALSO_SSH_ERR_2: `${huella({ ...CON_CAMBIOS, nuevos: 0, versiones: 0, sinCambios: 0, provisionales: 0, codigo: "CONFLICTO_CONCURRENTE" })}\nNo se pudo confirmar si se escribió algo: revíselo antes de repetir.`,
      },
    });
    const r = await correrYExigir(p, 3);
    silencio(r);
    expect(ssh(p)).toHaveLength(2);
    const log = textoLog(p);
    expect(log).toMatch(/FALLO aplicar: ssh\/cargar-prod rc=1: [^\n]* codigo=CONFLICTO_CONCURRENTE$/m);
    expect(log).not.toContain("No se pudo confirmar");
    expect(log).not.toContain("[esperados]");
    expect(estado(p).ultimo_resultado).toBe("FALLO");
  });

  it.each(["255", "64", "124", "127", "137"])("ssh/remoto sale %s al aplicar: sale 3, sin verificación, con su significado", async (rc) => {
    const p = preparar({ env: { ...FLUJO_OK, FALSO_SSH_RC_2: rc } });
    await correrYExigir(p, 3);
    expect(ssh(p)).toHaveLength(2);
    expect(textoLog(p)).toContain(`FALLO aplicar: ssh/cargar-prod rc=${rc}: ${SIGNIFICADO[rc]}`);
  });

  const distinto: Array<{ nombre: string; aplicar: string; causa: RegExp }> = [
    { nombre: "escribe más nuevos de los que vio el seco", aplicar: salidaAplicar({ ...CON_CAMBIOS, nuevos: 3 }, 8), causa: /FALLO aplicar: lo escrito no coincide con lo que vio el seco/ },
    { nombre: "escribe menos versiones que el seco", aplicar: salidaAplicar({ ...CON_CAMBIOS, versiones: 4 }, 6), causa: /FALLO aplicar: lo escrito no coincide con lo que vio el seco/ },
    { nombre: "escribe anulados que el seco no vio", aplicar: salidaAplicar({ ...CON_CAMBIOS, anulados: 1 }, 8), causa: /FALLO aplicar: lo escrito no coincide con lo que vio el seco/ },
    { nombre: "dice Escritas con un N distinto del que vio el seco", aplicar: salidaAplicar(CON_CAMBIOS, 9), causa: /FALLO aplicar: lo escrito no coincide con lo que vio el seco/ },
    { nombre: "dice Escritas 0", aplicar: salidaAplicar(CON_CAMBIOS, 0), causa: /FALLO aplicar: lo escrito no coincide con lo que vio el seco/ },
    { nombre: "se pasa de los topes (nuevos=4 > 3)", aplicar: salidaAplicar({ ...CON_CAMBIOS, nuevos: 4, versiones: 3 }, 7), causa: /FALLO aplicar: lo escrito no coincide con lo que vio el seco/ },
    { nombre: "responde otro ensayo en vez de Escritas", aplicar: salidaSeco(CON_CAMBIOS), causa: /FALLO aplicar: salida inesperada/ },
    { nombre: "stdout vacío", aplicar: "", causa: /FALLO aplicar: salida inesperada/ },
    { nombre: "una línea de más", aplicar: `${salidaAplicar(CON_CAMBIOS)}\nCANARIO-EXTRA`, causa: /FALLO aplicar: salida inesperada/ },
    { nombre: "codigo distinto de OK con rc 0", aplicar: salidaAplicar({ ...CON_CAMBIOS, codigo: "ERROR_INTERNO" }), causa: /FALLO aplicar: salida inesperada/ },
  ];
  it.each(distinto)("$nombre: sale 3, sin verificación y sin volcar la salida al log", async ({ aplicar, causa }) => {
    const p = preparar({ env: salidas(salidaSeco(CON_CAMBIOS), aplicar, salidaSeco(SIN_CAMBIOS)) });
    const r = await correrYExigir(p, 3);
    silencio(r);
    expect(ssh(p)).toHaveLength(2);
    expect(textoLog(p)).toMatch(causa);
    expect(textoLog(p)).not.toMatch(/CANARIO|\[esperados\]|Escritas/);
    expect(textoLog(p)).not.toContain("INFO idempotente");
    expect(estado(p).ultimo_resultado).toBe("FALLO");
  });
});

// ---------------------------------------------------------------- la verificación

describe("esperados-diarios-mac.sh · la verificación (el tercer seco) debe ser idempotente", () => {
  it.each([
    { nombre: "nuevos=1", verif: salidaSeco({ ...SIN_CAMBIOS, nuevos: 1, sinCambios: 46 }), causa: /FALLO verificación: no es idempotente \(nuevos=1 versiones=0 anulados=0\)/ },
    { nombre: "versiones=1", verif: salidaSeco({ ...SIN_CAMBIOS, versiones: 1, sinCambios: 46 }), causa: /FALLO verificación: no es idempotente \(nuevos=0 versiones=1 anulados=0\)/ },
    { nombre: "anulados=1", verif: salidaSeco({ ...SIN_CAMBIOS, anulados: 1, sinCambios: 46 }), causa: /FALLO verificación: no es idempotente \(nuevos=0 versiones=0 anulados=1\)/ },
    { nombre: "repite los mismos cambios del seco", verif: salidaSeco(CON_CAMBIOS), causa: /FALLO verificación: no es idempotente/ },
    { nombre: "salida inesperada (stdout vacío)", verif: "", causa: /FALLO verificación: salida inesperada/ },
    { nombre: "codigo distinto de OK", verif: salidaSeco({ ...SIN_CAMBIOS, codigo: "BASE_OCUPADA" }), causa: /FALLO verificación: salida inesperada/ },
  ])("$nombre: sale 3 y no se registra `idempotente`", async ({ verif, causa }) => {
    const p = preparar({ env: salidas(salidaSeco(CON_CAMBIOS), salidaAplicar(CON_CAMBIOS), verif) });
    const r = await correrYExigir(p, 3);
    silencio(r);
    expect(ssh(p)).toHaveLength(3);
    const log = textoLog(p);
    expect(log).toMatch(causa);
    expect(log).not.toContain("INFO idempotente");
    expect(log).toContain("INFO aplicado: escritas=7"); // lo aplicado queda dicho aunque la verificación falle
    expect(estado(p).ultimo_resultado).toBe("FALLO");
  });

  it("ssh 255 en la verificación: sale 3 con su significado", async () => {
    const p = preparar({ env: { ...FLUJO_OK, FALSO_SSH_RC_3: "255" } });
    await correrYExigir(p, 3);
    expect(ssh(p)).toHaveLength(3);
    expect(textoLog(p)).toContain(`FALLO verificación: ssh/cargar-prod rc=255: ${SIGNIFICADO["255"]}`);
  });
});

// ---------------------------------------------------------------- argumentos

describe("esperados-diarios-mac.sh · argumentos", () => {
  it("--solo-seco con cambios: UNA llamada, nunca aplica, sale 0 y el estado queda NO_APLICADO", async () => {
    const p = preparar({ env: FLUJO_OK });
    const r = await correrYExigir(p, 0, ["--solo-seco"]);
    silencio(r);
    expect(ssh(p)).toHaveLength(1);
    expect(sobre(p, 1).toString()).not.toContain("--aplicar");
    expect(textoLog(p)).toContain("INFO solo-seco: no se aplica");
    expect(textoLog(p)).toMatch(/inicio: solo_seco=1 /);
    expect(estado(p).ultimo_resultado).toBe("NO_APLICADO");
  });

  it("--solo-seco sin cambios: sale 0 con «sin cambios: no se aplica» y SIN_CAMBIOS; con un seco no limpio sale 3", async () => {
    const sin = preparar({ env: SOLO_SECO_LIMPIO });
    await correrYExigir(sin, 0, ["--solo-seco"]);
    expect(ssh(sin)).toHaveLength(1);
    expect(textoLog(sin)).toContain("INFO sin cambios: no se aplica");
    expect(estado(sin).ultimo_resultado).toBe("SIN_CAMBIOS");
    const sucio = preparar({ env: salidas(salidaSeco({ ...CON_CAMBIOS, revisar: 1 })) });
    await correrYExigir(sucio, 3, ["--solo-seco"]);
    expect(ssh(sucio)).toHaveLength(1);
  });

  it.each([
    { args: ["--aplicar"] },
    { args: ["--"] },
    { args: ["x"] },
    { args: [""] },
    { args: ["--solo-seco", "--solo-seco"] },
    { args: ["--solo-seco", "x"] },
    { args: ["--email", CORREO] },
    { args: ["--solo-seco=1"] },
  ])("los argumentos $args salen 2 sin tocar la red", async ({ args }) => {
    const p = preparar({ env: FLUJO_OK });
    const r = await correr(p.env, args);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/uso/i);
    ningunaLlamada(p);
  });
});

// ---------------------------------------------------------------- configuración y clon (sale 2 sin red)

describe("esperados-diarios-mac.sh · configuración (sale 2 sin tocar la red)", () => {
  it("el archivo no existe", async () => {
    const p = preparar({ env: FLUJO_OK });
    const r = await correr({ ...p.env, INV_ESPERADOS_CONF: path.join(p.base, "no-existe.conf") });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/configuración/);
    ningunaLlamada(p);
  });

  it("modo 644 (más abierto que 600)", async () => {
    const p = preparar({ env: FLUJO_OK, modoConf: 0o644 });
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/permisos/);
    ningunaLlamada(p);
  });

  it.each([
    { nombre: "una clave de series (INV_SERIES_LOG)", linea: "INV_SERIES_LOG=/tmp/x.log" },
    { nombre: "una clave desconocida", linea: "INV_OTRA=algo" },
    { nombre: "una clave repetida", linea: "INV_SSH_DESTINO=otro-ficticio" },
    { nombre: "un valor con caracteres no permitidos", linea: "INV_VPS_SUDO=si;id" },
  ])("$nombre", async ({ linea }) => {
    const p = preparar({ env: FLUJO_OK });
    agregarConf(p, linea);
    expect((await correr(p.env)).status).toBe(2);
    ningunaLlamada(p);
  });

  it.each([
    { nombre: "empieza por guion (-x@y.z)", correo: "-x@y.z" },
    { nombre: "con espacio", correo: "a b@y.z" },
    { nombre: "con dos @", correo: "a@b@y.z" },
    { nombre: "sin @", correo: "dueno.ejemplo.ficticio.invalid" },
    { nombre: "vacío", correo: "" },
  ])("email inválido: $nombre", async ({ correo }) => {
    const p = preparar({ env: FLUJO_OK });
    editarConf(p, (t) => t.replace(`INV_ESPERADOS_EMAIL=${CORREO}`, `INV_ESPERADOS_EMAIL=${correo}`));
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("INV_ESPERADOS_EMAIL");
    expect(r.stderr).not.toContain(correo || "\u0000"); // no repite el valor
    ningunaLlamada(p);
  });

  it("falta el email: sale 2", async () => {
    const p = preparar({ env: FLUJO_OK });
    editarConf(p, (t) => t.replace(`INV_ESPERADOS_EMAIL=${CORREO}\n`, ""));
    expect((await correr(p.env)).status).toBe(2);
    ningunaLlamada(p);
  });

  it("el clon dedicado sucio (archivo sin seguimiento) sale 2 con el motivo, sin red", async () => {
    const p = preparar({ env: FLUJO_OK });
    writeFileSync(path.join(p.clon, "basura.txt"), "x\n");
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/clon[^\n]*limpio/);
    ningunaLlamada(p);
  });
});

// ---------------------------------------------------------------- candado

describe("esperados-diarios-mac.sh · una corrida a la vez", () => {
  it("otra corrida viva (candado reciente con pid vivo): sale 75 sin ssh y sin tocar el candado", async () => {
    const p = preparar({ env: FLUJO_OK });
    const candado = path.join(p.estado, "corrida.candado.d");
    mkdirSync(candado, { recursive: true, mode: 0o700 });
    chmodSync(p.estado, 0o700);
    writeFileSync(path.join(candado, "pid"), `${process.pid}\n`);
    const t = new Date(Date.now() - 3600_000);
    utimesSync(candado, t, t);
    expect((await correr(p.env)).status).toBe(75);
    ningunaLlamada(p);
    expect(readFileSync(path.join(candado, "pid"), "utf8").trim()).toBe(String(process.pid));
  });
});

// ---------------------------------------------------------------- no escribe fuera de lo suyo

describe("esperados-diarios-mac.sh · no escribe fuera de su carpeta de estado, su log, su candado y su temporal", () => {
  const arbol = (dir: string) => readdirSync(dir, { recursive: true }).map(String).sort();
  const PERMITIDOS = [/^estado$/, /^estado\/estado$/, /^logs$/, /^logs\/esperados\.log$/, /^sobres\/ssh-\d+\.stdin$/];

  it.each([
    { nombre: "corrida buena", env: FLUJO_OK, status: 0 },
    { nombre: "seco que falla (ssh 255)", env: { ...FLUJO_OK, FALSO_SSH_RC_1: "255" }, status: 3 },
    { nombre: "aplicar que falla", env: { ...FLUJO_OK, FALSO_SSH_RC_2: "1" }, status: 3 },
    { nombre: "salida inesperada", env: salidas("basura"), status: 3 },
  ])("$nombre: solo aparecen el estado y el log; HOME, el clon y el temporal quedan como estaban", async ({ env, status }) => {
    const p = preparar({ env });
    const antes = arbol(p.base);
    const clonAntes = arbol(p.clon);
    await correrYExigir(p, status);
    const nuevos = arbol(p.base).filter((n) => !antes.includes(n));
    expect(nuevos.filter((n) => !PERMITIDOS.some((re) => re.test(n)))).toEqual([]);
    expect(arbol(p.clon)).toEqual(clonAntes);
    expect(readdirSync(p.home)).toEqual([]);
    expect(readdirSync(p.tmp)).toEqual([]); // el temporal de la cabecera se borra también tras un fallo
    expect(readdirSync(p.estado)).toEqual(["estado"]); // sin candado ni restos
    expect(readdirSync(path.dirname(p.log))).toEqual(["esperados.log"]);
  });
});

// ---------------------------------------------------------------- fugas: el log solo lleva conteos validados

describe("esperados-diarios-mac.sh · el log nunca copia lo remoto, el correo, el destino ni la raíz", () => {
  const SECRETOS = ["CANARIO", CORREO, "ejemplo.ficticio", DESTINO, RAIZ, "/srv/", "--email", "--aplicar", ".ssh", "esperados-diarios.conf", "id_ed25519", "authorized"];
  const hostil = `CANARIO-STDERR ${CORREO} ${DESTINO} ${RAIZ}/repo /Users/x/.ssh/id_ed25519 authorized_keys`;
  const sinFugas = (p: Prueba, r: Resultado) => {
    silencio(r);
    const log = textoLog(p);
    expect(log.length).toBeGreaterThan(0);
    for (const s of SECRETOS) expect(log, s).not.toContain(s);
  };

  it.each([
    { nombre: "corrida buena", env: FLUJO_OK, status: 0 },
    { nombre: "sin cambios", env: SOLO_SECO_LIMPIO, status: 0 },
    { nombre: "seco con rc 255 y stderr hostil", env: { ...FLUJO_OK, FALSO_SSH_RC_1: "255", FALSO_SSH_ERR_1: hostil, FALSO_SSH_OUT_1: `CANARIO-STDOUT ${CORREO}` }, status: 3 },
    { nombre: "seco con rc 1, stderr hostil y un código", env: { ...FLUJO_OK, FALSO_SSH_RC_1: "1", FALSO_SSH_ERR_1: `${hostil}\n${huella({ ...SIN_CAMBIOS, codigo: "BASE_OCUPADA" })}` }, status: 3 },
    { nombre: "stdout inesperado con el correo y la raíz", env: salidas(`${huella(CON_CAMBIOS)}\n${ensayo(7)}\nCANARIO-STDOUT ${CORREO} ${RAIZ}`), status: 3 },
    { nombre: "aplicar que falla con stderr hostil", env: { ...FLUJO_OK, FALSO_SSH_RC_2: "1", FALSO_SSH_ERR_2: hostil, FALSO_SSH_OUT_2: "CANARIO-STDOUT" }, status: 3 },
    { nombre: "verificación con stdout hostil", env: salidas(salidaSeco(CON_CAMBIOS), salidaAplicar(CON_CAMBIOS), `CANARIO-STDOUT ${CORREO}`), status: 3 },
  ])("$nombre", async ({ env, status }) => {
    const p = preparar({ env });
    const r = await correrYExigir(p, status);
    sinFugas(p, r);
  });

  it("de lo que cuenta el remoto por stderr solo pasa `codigo=[A-Z][A-Z0-9_]{0,40}`", async () => {
    const p = preparar({ env: { ...FLUJO_OK, FALSO_SSH_RC_1: "1", FALSO_SSH_ERR_1: `${hostil}\n${huella({ ...SIN_CAMBIOS, codigo: "BASE_OCUPADA" })}\nNo se pudo confirmar si se escribió algo` } });
    await correrYExigir(p, 3);
    const log = textoLog(p);
    expect(log).toMatch(/FALLO seco: ssh\/cargar-prod rc=1: [^\n]* codigo=BASE_OCUPADA$/m);
    expect(log).not.toMatch(/\[esperados\]|No se pudo confirmar|origen=/);
    // Un código mal formado (minúsculas, demasiado largo) no se copia.
    const largo = `X${"A".repeat(60)}`;
    const q = preparar({ env: { ...FLUJO_OK, FALSO_SSH_RC_1: "1", FALSO_SSH_ERR_1: `codigo=minuscula codigo=${largo}` } });
    await correrYExigir(q, 3);
    expect(textoLog(q)).not.toContain("minuscula");
    expect(textoLog(q)).not.toContain(largo);
    expect(textoLog(q)).not.toMatch(/codigo=/);
  });
});

// ================================================================ F5b · revisión de seguridad y de código (INV-SPEC-23)
// A) endurecimientos que el script todavía no tiene (rojos hasta el verde) y B) la copia del código de series, que series-diarias-mac.test.ts no ejerce.

const MIB = 1024 * 1024;
const dirCandado = (p: Prueba) => path.join(p.estado, "corrida.candado.d");
/** Un candado de otra corrida: con su pid (o sin él) y con la antigüedad dada. */
function ponerCandado(p: Prueba, pid: string | null, antiguedadHoras = 0) {
  mkdirSync(dirCandado(p), { recursive: true, mode: 0o700 });
  chmodSync(p.estado, 0o700);
  if (pid !== null) writeFileSync(path.join(dirCandado(p), "pid"), `${pid}\n`);
  const t = new Date(Date.now() - antiguedadHoras * 3600_000);
  utimesSync(dirCandado(p), t, t);
}
const pidMuerto = async () => {
  const hijo = spawn("true"); // por el PATH: en macOS y en Linux no está en la misma carpeta
  await new Promise((ok) => hijo.on("close", ok));
  return String(hijo.pid);
};
/** Pone (o reemplaza) una clave de la configuración. */
const ponerClave = (p: Prueba, clave: string, valor: string) =>
  editarConf(p, (t) => `${t.split("\n").filter((l) => !l.startsWith(`${clave}=`)).join("\n")}\n${clave}=${valor}\n`);
/**
 * Lanza el script con un ssh propio que avisa «arrancó» y se queda esperando un archivo «señal enviada» (tope de 10 s): la prueba manda la señal EN PLENA LLAMADA
 * y solo después crea ese archivo. Bash atiende la señal cuando el ssh termina, así que no hay un margen fijo que dependa de la velocidad de la máquina.
 */
async function senalarEnPlenaLlamada(p: Prueba, senal: NodeJS.Signals): Promise<Resultado> {
  const marca = path.join(p.base, "ssh-iniciado");
  const enviada = path.join(p.base, "senal-enviada");
  const espera = `i=0\nwhile [ ! -e "${enviada}" ] && [ "$i" -lt 100 ]; do /bin/sleep 0.1; i=$((i + 1)); done`;
  const { hijo, fin } = lanzar(conEjecutablePrimero(p, "ssh", `cat >/dev/null\n: >"${marca}"\n${espera}`));
  for (let i = 0; i < 400 && !existsSync(marca); i++) await new Promise((ok) => setTimeout(ok, 50));
  expect(existsSync(marca), "ssh falso no arrancó").toBe(true);
  expect(readdirSync(p.tmp).length, "debe haber un temporal mientras ssh corre").toBeGreaterThan(0);
  expect(existsSync(dirCandado(p)), "debe haber un candado mientras ssh corre").toBe(true);
  hijo.kill(senal);
  writeFileSync(enviada, "");
  return fin;
}

describe("esperados-diarios-mac.sh · ssh no depende de ~/.ssh/config, del agente ni de un multiplexado previo (seguridad B1)", () => {
  it("las tres llamadas llevan `-o IdentitiesOnly=yes`, `-o IdentityAgent=none` y `-o ControlPath=none`", async () => {
    const p = preparar({ env: FLUJO_OK });
    await correrYExigir(p, 0);
    expect(ssh(p)).toHaveLength(3);
    for (const l of ssh(p)) {
      for (const opcion of ["IdentitiesOnly=yes", "IdentityAgent=none", "ControlPath=none"]) {
        const i = l.indexOf(opcion);
        expect(i, `${opcion} falta en: ${l.join(" ")}`).toBeGreaterThan(0);
        expect(l[i - 1]).toBe("-o");
      }
    }
  });
});

describe("esperados-diarios-mac.sh · el sobre (con el correo) no se queda en el temporal después de cada llamada a ssh (seguridad B3)", () => {
  // Un `date` propio, primero en el PATH, deja constancia de qué hay en el temporal cada vez que el script escribe una línea de log;
  // `n` = cuántas llamadas a ssh ya se hicieron. Así se mira justo después de cada llamada, sin depender de que el script termine bien.
  async function conListado(env: Record<string, string>, status: number) {
    const p = preparar({ env });
    const marca = path.join(p.base, "listados");
    const entornoConDate = conEjecutablePrimero(
      p,
      "date",
      [
        `n=$(ls "${p.sobres}"/ssh-*.stdin 2>/dev/null | wc -l | tr -d ' ')`,
        `l=$(for d in "${p.tmp}"/esperados-diarios.*; do [ -d "$d" ] && ls -A "$d" | tr '\\n' ' '; done; true)`,
        `printf '%s|%s\\n' "$n" "$l" >>"${marca}"`,
        'PATH="${PATH#*:}" exec date "$@"',
      ].join("\n"),
    );
    const r = await correr(entornoConDate);
    expect(r.status, r.stderr + textoLog(p)).toBe(status);
    const listados = readFileSync(marca, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => ({ n: Number(l.split("|")[0]), archivos: (l.split("|")[1] ?? "").split(" ").filter(Boolean) }));
    return { p, listados };
  }

  it("corrida buena: tras la llamada 1, la 2 y la 3 el temporal ya no trae `sobre` (pero sí sigue vivo: trae la salida de ssh)", async () => {
    const { listados } = await conListado(FLUJO_OK, 0);
    for (const n of [1, 2, 3]) {
      const despues = listados.filter((x) => x.n === n);
      expect(despues.length, `ninguna línea de log tras la llamada ${n}`).toBeGreaterThan(0);
      for (const x of despues) {
        expect(x.archivos, `tras la llamada ${n}`).toContain("ssh.out");
        expect(x.archivos, `tras la llamada ${n} sigue el sobre con el correo`).not.toContain("sobre");
      }
    }
  });

  it("ssh que falla (255) en el seco: el sobre tampoco queda", async () => {
    const { listados } = await conListado({ ...FLUJO_OK, FALSO_SSH_RC_1: "255" }, 3);
    const despues = listados.filter((x) => x.n === 1);
    expect(despues.length).toBeGreaterThan(0);
    for (const x of despues) {
      expect(x.archivos).toContain("ssh.out");
      expect(x.archivos).not.toContain("sobre");
    }
  });
});

describe("esperados-diarios-mac.sh · el candado viejo que se devuelve no se mete dentro de otro candado (seguridad B2)", () => {
  it("si al devolver el candado «viejo» ya existe otro candado de otra corrida, no se mueve nada DENTRO de él: queda solo su pid", async () => {
    const p = preparar({ env: FLUJO_OK });
    ponerCandado(p, String(process.pid), 0);
    // Un `stat` propio: el candado se ve de 7 horas la primera vez (se toma por viejo) y, ya movido, parece reciente con pid vivo (no era viejo: hay
    // que devolverlo); justo en ese momento otra corrida crea SU candado. Así se reproduce la carrera de las tres corridas. Neutral entre macOS (BSD)
    // y Linux (GNU): intercepta las dos formas de pedir la fecha y delega lo demás al siguiente `stat` del PATH.
    const env = conEjecutablePrimero(
      p,
      "stat",
      [
        'for ultimo; do :; done',
        '# la fecha se pide con la forma BSD (`-f %m`) o con la GNU (`-c %Y`): se interceptan las dos, como en las pruebas de series',
        'if { [ "$1" = "-f" ] && [ "$2" = "%m" ]; } || { [ "$1" = "-c" ] && [ "$2" = "%Y" ]; }; then',
        '  case "$ultimo" in',
        '    */corrida.candado.d) echo $(( $(/bin/date +%s) - 25200 )); exit 0 ;;',
        '    */candado-viejo.*)',
        '      otro="${ultimo%/candado-viejo.*}/corrida.candado.d"',
        '      mkdir "$otro" && printf \'424242\\n\' >"$otro/pid"',
        '      /bin/date +%s; exit 0 ;;',
        '  esac',
        'fi',
        'PATH="${PATH#*:}" exec stat "$@"', // lo demás sigue con el siguiente `stat` del PATH: en Linux el GNU; con INV_PRUEBA_PATH_EXTRA, el shim solo-GNU
      ].join("\n"),
    );
    const r = await correr(env);
    expect(r.status, r.stderr + textoLog(p)).toBe(75);
    ningunaLlamada(p);
    expect(readdirSync(dirCandado(p)).sort(), "algo se movió dentro del candado de la otra corrida").toEqual(["pid"]);
    expect(readFileSync(path.join(dirCandado(p), "pid"), "utf8").trim()).toBe("424242");
  });
});

describe("esperados-diarios-mac.sh · los mensajes de uso son coherentes y sin emojis (código B4, seguridad B5)", () => {
  const EMOJI = /\p{Extended_Pictographic}/u;
  it.each([{ args: ["x"] }, { args: ["--aplicar"] }, { args: ["--solo-seco", "--solo-seco"] }])("el uso con los argumentos $args no imprime ningún emoji", async ({ args }) => {
    const p = preparar({ env: FLUJO_OK });
    const r = await correr(p.env, args);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/uso/i);
    expect(r.stderr).not.toMatch(EMOJI);
    expect(r.stdout).toBe("");
  });

  it("un error de configuración tampoco lleva emoji, ni en la salida de error ni en la línea FALLO del log", async () => {
    const p = preparar({ env: FLUJO_OK });
    agregarConf(p, "INV_OTRA=algo");
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    expect(r.stderr).not.toMatch(EMOJI);
    expect(textoLog(p)).not.toMatch(EMOJI);
  });

  it.each([0o770, 0o775, 0o757, 0o777].map((m) => ({ modo: m, nombre: m.toString(8) })))("la carpeta de la configuración con modo $nombre (escribible por grupo u otros) se rechaza diciendo «sin escritura de grupo ni otros», no «debe ser 700»", async ({ modo }) => {
    const p = preparar({ env: FLUJO_OK });
    chmodSync(p.base, modo);
    try {
      const r = await correr(p.env);
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/carpeta de la configuración/);
      expect(r.stderr).toMatch(/sin escritura de grupo ni otros/);
      expect(r.stderr).not.toMatch(/debe ser 700/);
      ningunaLlamada(p);
    } finally {
      chmodSync(p.base, 0o700);
    }
  });
});

describe("esperados-diarios-mac.sh · la copia del código de series: rotación del log", () => {
  it("un log de más de 1 MiB pasa a .1 (se reemplaza el .1 anterior) y el nuevo empieza chico", async () => {
    const p = preparar({ env: FLUJO_OK });
    mkdirSync(path.dirname(p.log), { recursive: true });
    writeFileSync(p.log, "viejo\n".repeat(200_000)); // 1,2 MB
    writeFileSync(`${p.log}.1`, "mas viejo\n");
    const tamano = statSync(p.log).size;
    expect(tamano).toBeGreaterThan(MIB);
    await correrYExigir(p, 0);
    expect(statSync(`${p.log}.1`).size).toBe(tamano);
    expect(readFileSync(`${p.log}.1`, "utf8")).not.toContain("mas viejo");
    expect(statSync(p.log).size).toBeLessThan(10_000);
    expect(textoLog(p)).toContain("INFO inicio:");
    expect(existsSync(`${p.log}.2`)).toBe(false);
    expect(statSync(p.log).mode & 0o777).toBe(0o600);
  });

  it("el borde: exactamente 1 MiB rota; unos miles de bytes menos, no", async () => {
    const justo = preparar({ env: FLUJO_OK });
    mkdirSync(path.dirname(justo.log), { recursive: true });
    writeFileSync(justo.log, "a".repeat(MIB));
    await correrYExigir(justo, 0);
    expect(existsSync(`${justo.log}.1`)).toBe(true);
    const menos = preparar({ env: FLUJO_OK });
    mkdirSync(path.dirname(menos.log), { recursive: true });
    writeFileSync(menos.log, "a".repeat(MIB - 5000)); // el script escribe unas pocas líneas: no debe cruzar el borde por su cuenta
    await correrYExigir(menos, 0);
    expect(existsSync(`${menos.log}.1`)).toBe(false);
  });

  it("bajo 1 MiB no se rota: el log sigue creciendo", async () => {
    const p = preparar({ env: FLUJO_OK });
    mkdirSync(path.dirname(p.log), { recursive: true });
    writeFileSync(p.log, "anterior\n");
    await correrYExigir(p, 0);
    expect(existsSync(`${p.log}.1`)).toBe(false);
    expect(textoLog(p).startsWith("anterior\n")).toBe(true);
  });
});

describe("esperados-diarios-mac.sh · la copia del código de series: el candado de una corrida a la vez", () => {
  it("candado de un pid muerto: se toma, la corrida sigue, queda dicho y no queda ningún candado-viejo.* ni otro resto", async () => {
    const p = preparar({ env: FLUJO_OK });
    ponerCandado(p, await pidMuerto());
    await correrYExigir(p, 0);
    expect(ssh(p)).toHaveLength(3);
    expect(textoLog(p)).toMatch(/INFO candado viejo/);
    expect(readdirSync(p.estado).sort()).toEqual(["estado"]);
  });

  it("candado de más de 6 horas, aunque su pid siga vivo: se toma", async () => {
    const p = preparar({ env: FLUJO_OK });
    ponerCandado(p, String(process.pid), 7);
    await correrYExigir(p, 0);
    expect(ssh(p)).toHaveLength(3);
    expect(existsSync(dirCandado(p))).toBe(false);
  });

  it("candado sin pid y de más de 6 horas: se toma", async () => {
    const p = preparar({ env: FLUJO_OK });
    ponerCandado(p, null, 7);
    await correrYExigir(p, 0);
  });

  it("candado de 5 horas con pid vivo: todavía vale (75); sin pid y reciente (puede estar naciendo): se respeta (75)", async () => {
    const vivo = preparar({ env: FLUJO_OK });
    ponerCandado(vivo, String(process.pid), 5);
    await correrYExigir(vivo, 75);
    ningunaLlamada(vivo);
    const sinPid = preparar({ env: FLUJO_OK });
    ponerCandado(sinPid, null);
    await correrYExigir(sinPid, 75);
    ningunaLlamada(sinPid);
  });

  it("candado viejo cuya fecha no se puede leer (stat falla): cuenta como NO viejo, sale 75 sin error de aritmética y sin tocarlo", async () => {
    const p = preparar({ env: FLUJO_OK });
    ponerCandado(p, await pidMuerto(), 7);
    const env = conEjecutablePrimero(p, "stat", 'for a in "$@"; do case "$a" in *corrida.candado.d) exit 1 ;; esac; done\nPATH="${PATH#*:}" exec stat "$@"');
    const r = await correr(env);
    expect(r.status, r.stderr).toBe(75);
    expect(r.stderr).not.toMatch(/syntax|aritm|operand/i);
    ningunaLlamada(p);
    expect(existsSync(dirCandado(p))).toBe(true);
  });

  it("un candado que es un enlace simbólico a una carpeta con un pid muerto: se reemplaza el enlace, NO se sigue (la carpeta de destino queda intacta)", async () => {
    const p = preparar({ env: FLUJO_OK });
    const destino = path.join(p.base, "otra-carpeta");
    mkdirSync(destino, { mode: 0o700 });
    writeFileSync(path.join(destino, "pid"), `${await pidMuerto()}\n`);
    mkdirSync(p.estado, { recursive: true, mode: 0o700 });
    symlinkSync(destino, dirCandado(p));
    await correrYExigir(p, 0);
    expect(existsSync(path.join(destino, "pid")), "el script borró lo que había detrás del enlace").toBe(true);
    expect(existsSync(dirCandado(p))).toBe(false);
  });

  it("un candado que es un enlace a una carpeta con un pid VIVO y reciente: 75, sin tocar nada", async () => {
    const p = preparar({ env: FLUJO_OK });
    const destino = path.join(p.base, "otra-carpeta");
    mkdirSync(destino, { mode: 0o700 });
    writeFileSync(path.join(destino, "pid"), `${process.pid}\n`);
    mkdirSync(p.estado, { recursive: true, mode: 0o700 });
    symlinkSync(destino, dirCandado(p));
    await correrYExigir(p, 75);
    ningunaLlamada(p);
    expect(readFileSync(path.join(destino, "pid"), "utf8").trim()).toBe(String(process.pid));
  });

  it("al salir solo se borra el candado propio: si otra corrida lo tomó (otro pid), queda donde está", async () => {
    const p = preparar({ env: FLUJO_OK });
    const env = conEjecutablePrimero(p, "ssh", `printf '%s\\n' 424242 >"${dirCandado(p)}/pid"\nexec "${FALSOS_SERIES}/ssh" "$@"`);
    expect((await correr(env)).status).toBe(0);
    expect(existsSync(dirCandado(p))).toBe(true);
    expect(readFileSync(path.join(dirCandado(p), "pid"), "utf8").trim()).toBe("424242");
  });
});

describe("esperados-diarios-mac.sh · la copia del código de series: permisos de la configuración, de su carpeta y de la carpeta de estado", () => {
  it("una configuración que es un enlace simbólico se rechaza (2, sin red) diciendo que es un enlace", async () => {
    const p = preparar({ env: FLUJO_OK });
    const enlace = path.join(p.base, "enlace.conf");
    symlinkSync(p.rutaConf, enlace);
    const r = await correr({ ...p.env, INV_ESPERADOS_CONF: enlace });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/enlace/);
    ningunaLlamada(p);
  });

  it.each([0o770, 0o775, 0o757, 0o707, 0o777, 0o720, 0o702].map((m) => ({ modo: m, nombre: m.toString(8) })))("la carpeta de la configuración con modo $nombre (escribible por grupo u otros) sale 2 sin red", async ({ modo }) => {
    const p = preparar({ env: FLUJO_OK });
    chmodSync(p.base, modo);
    try {
      expect((await correr(p.env)).status).toBe(2);
      ningunaLlamada(p);
    } finally {
      chmodSync(p.base, 0o700);
    }
  });

  it.each([0o700, 0o750, 0o755].map((m) => ({ modo: m, nombre: m.toString(8) })))("la carpeta de la configuración con modo $nombre (sin escritura para grupo ni otros) sirve", async ({ modo }) => {
    const p = preparar({ env: FLUJO_OK });
    chmodSync(p.base, modo);
    try {
      const r = await correr(p.env);
      expect(r.status, r.stderr + textoLog(p)).toBe(0);
    } finally {
      chmodSync(p.base, 0o700);
    }
  });

  it("modo 400 (más cerrado que 600) sirve", async () => {
    const p = preparar({ env: FLUJO_OK, modoConf: 0o400 });
    await correrYExigir(p, 0);
  });

  it.each([0o755, 0o750, 0o770, 0o777].map((m) => ({ modo: m, nombre: m.toString(8) })))("una carpeta de estado que YA existe con modo $nombre se rechaza (2, sin red) y no se le cambian los permisos", async ({ modo }) => {
    const p = preparar({ env: FLUJO_OK });
    mkdirSync(p.estado, { recursive: true });
    chmodSync(p.estado, modo);
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/carpeta de estado/);
    ningunaLlamada(p);
    expect(statSync(p.estado).mode & 0o777).toBe(modo);
  });

  it("una carpeta de estado que ya existe con modo 700 sirve", async () => {
    const p = preparar({ env: FLUJO_OK });
    mkdirSync(p.estado, { recursive: true });
    chmodSync(p.estado, 0o700);
    await correrYExigir(p, 0);
  });
});

describe("esperados-diarios-mac.sh · la copia del código de series: rutas con ~/ y rutas sospechosas", () => {
  it("`~/` al principio del clon, del estado y del log se expande con HOME", async () => {
    const p = preparar({ env: FLUJO_OK });
    const rel = path.relative(p.base, p.clon);
    ponerClave(p, "INV_CLON_MAC", `~/${rel}`);
    ponerClave(p, "INV_ESPERADOS_ESTADO_DIR", "~/estado-en-home");
    ponerClave(p, "INV_ESPERADOS_LOG", "~/logs-en-home/esperados.log");
    const r = await correr({ ...p.env, HOME: p.base });
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(path.join(p.base, "estado-en-home", "estado"))).toBe(true);
    expect(readFileSync(path.join(p.base, "logs-en-home", "esperados.log"), "utf8")).toContain("INFO fin: todo bien");
  });

  it("con `~/` en la configuración pero sin HOME: sale 2 sin red", async () => {
    const p = preparar({ env: FLUJO_OK });
    ponerClave(p, "INV_ESPERADOS_LOG", "~/logs-en-home/esperados.log");
    const r = await correr({ ...p.env, HOME: "" });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/HOME/);
    ningunaLlamada(p);
  });

  it.each([
    { clave: "INV_CLON_MAC", valor: "/tmp/../etc" },
    { clave: "INV_CLON_MAC", valor: "/tmp//x" },
    { clave: "INV_CLON_MAC", valor: "/tmp/./x" },
    { clave: "INV_CLON_MAC", valor: "relativo/clon" },
    { clave: "INV_ESPERADOS_ESTADO_DIR", valor: "/tmp/../etc/estado" },
    { clave: "INV_ESPERADOS_ESTADO_DIR", valor: "estado/relativo" },
    { clave: "INV_ESPERADOS_LOG", valor: "/tmp/../etc/esperados.log" },
    { clave: "INV_ESPERADOS_LOG", valor: "log-relativo.log" },
    { clave: "INV_ESPERADOS_LOG", valor: "~/../fuera/esperados.log" },
  ])("$clave=$valor (ruta con .., // o relativa) sale 2 sin tocar la red", async ({ clave, valor }) => {
    const p = preparar({ env: FLUJO_OK });
    ponerClave(p, clave, valor);
    const r = await correr({ ...p.env, HOME: p.base });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(clave);
    ningunaLlamada(p);
  });
});

describe("esperados-diarios-mac.sh · valores hostiles en la configuración: salen 2 sin tocar la red", () => {
  it.each([
    { clave: "INV_SSH_DESTINO", valor: "-oProxyCommand=x" },
    { clave: "INV_SSH_DESTINO", valor: "-oProxyCommand" },
    { clave: "INV_SSH_DESTINO", valor: "usuario@-oProxyCommand" },
    { clave: "INV_SSH_DESTINO", valor: "@-oProxyCommand" },
    { clave: "INV_SSH_DESTINO", valor: "a@b@-oX" },
    { clave: "INV_SSH_DESTINO", valor: "a b" },
    { clave: "INV_SSH_DESTINO", valor: "u@h;id" },
    { clave: "INV_RAIZ_VPS", valor: "/srv/../etc" },
    { clave: "INV_RAIZ_VPS", valor: "/srv/a b" },
    { clave: "INV_RAIZ_VPS", valor: "/srv/$(id)" },
    { clave: "INV_RAIZ_VPS", valor: "/srv/`id`" },
    { clave: "INV_RAIZ_VPS", valor: "/srv/a;id" },
    { clave: "INV_RAIZ_VPS", valor: "srv/relativa" },
    { clave: "INV_RAIZ_VPS", valor: "/srv//x" },
    { clave: "INV_RAIZ_VPS", valor: "/srv/./x" },
    { clave: "INV_RAIZ_VPS", valor: "/" },
    { clave: "INV_CLON_MAC", valor: "/tmp/$(id)" },
    { clave: "INV_CLON_MAC", valor: "clon relativo" },
  ])("$clave=$valor", async ({ clave, valor }) => {
    const p = preparar({ env: FLUJO_OK });
    ponerClave(p, clave, valor);
    const r = await correr(p.env);
    expect(r.status, r.stderr + textoLog(p)).toBe(2);
    expect(r.stderr).toContain(clave);
    ningunaLlamada(p);
  });

  it.each([{ valor: "SI" }, { valor: "Si" }, { valor: "1" }, { valor: "true" }, { valor: "quizas" }, { valor: " " }, { valor: "si no" }])("INV_VPS_SUDO=«$valor» (distinto de si o no)", async ({ valor }) => {
    const p = preparar({ env: FLUJO_OK });
    ponerClave(p, "INV_VPS_SUDO", valor);
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toContain("INV_VPS_SUDO");
    ningunaLlamada(p);
  });

  it("un destino usuario@host normal sirve y se pasa tal cual tras «--»", async () => {
    const p = preparar({ env: FLUJO_OK });
    ponerClave(p, "INV_SSH_DESTINO", "usuario.ficticio@vps-ficticio.ejemplo.invalid");
    await correrYExigir(p, 0);
    for (const l of ssh(p)) expect(l.slice(-3, -1)).toEqual(["--", "usuario.ficticio@vps-ficticio.ejemplo.invalid"]);
  });
});

describe("esperados-diarios-mac.sh · los conteos con ceros a la izquierda se leen en decimal (10#), no en octal", () => {
  const seco = (nuevos: string, versiones: string, n: number) =>
    `[esperados] origen=cli nuevos=${nuevos} versiones=${versiones} anulados=0 sin_cambios=0040 provisionales=007 revisar=00 codigo=OK\nEnsayo: no se escribió nada. Con --aplicar se escribirían ${n} versiones de esperados.`;

  it("nuevos=08 versiones=000009: no revienta (en octal serían inválidos), se cuentan 8 y 9 y se registran en decimal", async () => {
    const aplicado: Cifras = { nuevos: 8, versiones: 9, anulados: 0, sinCambios: 40, provisionales: 7, revisar: 0 };
    const p = preparar({ env: salidas(seco("08", "000009", 17), salidaAplicar(aplicado), salidaSeco(SIN_CAMBIOS)) });
    ponerClave(p, "INV_ESPERADOS_TOPE_NUEVOS", "10");
    await correrYExigir(p, 0);
    expect(ssh(p)).toHaveLength(3);
    const log = textoLog(p);
    expect(log).toContain("INFO seco: nuevos=8 versiones=9 anulados=0 sin_cambios=40 provisionales=7 revisar=0");
    expect(log).toContain("INFO aplicado: escritas=17");
  });

  it("un tope escrito con cero a la izquierda también es decimal: TOPE_NUEVOS=010 deja pasar 9 nuevos (en octal serían 8)", async () => {
    const nueve: Cifras = { nuevos: 9, versiones: 0, anulados: 0, sinCambios: 1, provisionales: 0, revisar: 0 };
    const p = preparar({ env: salidas(salidaSeco(nueve), salidaAplicar(nueve), salidaSeco(SIN_CAMBIOS)) });
    ponerClave(p, "INV_ESPERADOS_TOPE_NUEVOS", "010");
    await correrYExigir(p, 0);
    expect(ssh(p)).toHaveLength(3);
  });

  it("TOPE_NUEVOS=08 es un 8 válido (no un error de octal): 9 nuevos lo superan y no se aplica", async () => {
    const nueve: Cifras = { nuevos: 9, versiones: 0, anulados: 0, sinCambios: 1, provisionales: 0, revisar: 0 };
    const p = preparar({ env: salidas(salidaSeco(nueve)) });
    ponerClave(p, "INV_ESPERADOS_TOPE_NUEVOS", "08");
    await correrYExigir(p, 3);
    expect(ssh(p)).toHaveLength(1);
    expect(textoLog(p)).toContain("nuevos=9 supera el tope 8");
  });
});

describe("esperados-diarios-mac.sh · la salida remota larga no se acepta ni llega al log (tope de 4096 bytes)", () => {
  const valido = salidaSeco(CON_CAMBIOS);
  it.each([
    { nombre: "las dos líneas válidas y luego 5000 bytes de relleno", salida: `${valido}\n${"x".repeat(5000)}` },
    { nombre: "las dos líneas válidas y una cola que empieza pasados los 4096 bytes", salida: `${valido}\n${"\n".repeat(4200)}CANARIO-COLA` },
    { nombre: "una sola línea de 5000 bytes", salida: "a".repeat(5000) },
    { nombre: "primera línea válida y la segunda de 5000 bytes", salida: `${huella(CON_CAMBIOS)}\n${"E".repeat(5000)}` },
  ])("$nombre: salida inesperada, sin aplicar, sin copiar nada al log, sale 3", async ({ salida }) => {
    const p = preparar({ env: salidas(salida) });
    const r = await correrYExigir(p, 3);
    silencio(r);
    expect(ssh(p)).toHaveLength(1);
    const log = textoLog(p);
    expect(log).toContain("FALLO seco: salida inesperada");
    expect(log).not.toMatch(/xxxx|aaaa|EEEE|CANARIO/);
    expect(log.length).toBeLessThan(2000);
  });
});

describe("esperados-diarios-mac.sh · señales: INT y HUP (como TERM) borran el temporal y el candado", () => {
  // Con INT y HUP el script sale 130 (hoy), con TERM 143. La señal llega con el ssh falso en marcha; bash la atiende cuando ese ssh termina (cuando la prueba lo suelta).
  it.each([
    { senal: "SIGINT" as const, salida: 130 },
    { senal: "SIGHUP" as const, salida: 130 },
    { senal: "SIGTERM" as const, salida: 143 },
  ])("$senal en plena llamada a ssh: sale $salida, sin temporal ni candado", async ({ senal, salida }) => {
    const p = preparar({ env: FLUJO_OK });
    const r = await senalarEnPlenaLlamada(p, senal);
    expect(r.status).toBe(salida);
    expect(readdirSync(p.tmp)).toEqual([]);
    expect(existsSync(dirCandado(p))).toBe(false);
  });
});
