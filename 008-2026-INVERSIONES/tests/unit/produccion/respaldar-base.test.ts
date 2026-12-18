// respaldar-base.sh (en el host): le pide un respaldo ya al contenedor inv-008-respaldo (exec --ahora) y
// verifica en la carpeta de respaldos de la configuración (inv-008.conf) que el archivo exista, sea de age y
// cuadre con su sha256.
// El cifrado y la retención los prueba respaldo-contenedor.test.ts.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { carpetaTemporal, confFicticia, correr, crearFalsos, entorno, envProduccionFicticio, ruta008 } from "./falsos";

vi.setConfig({ testTimeout: 60_000 });

const SCRIPT = ruta008("scripts/respaldar-base.sh");

function preparar(extra: Record<string, string> = {}) {
  const base = carpetaTemporal("respaldo-host");
  envProduccionFicticio(base);
  const respaldos = path.join(base, "respaldos");
  mkdirSync(respaldos, { recursive: true });
  const falsos = crearFalsos(base);
  const env = entorno(falsos, { INV_PROYECTO: "inv-008-prueba", INV_BASE: base, FALSO_RESPALDOS_DIR: respaldos, ...extra });
  return { base, respaldos, falsos, env };
}

describe("respaldar-base.sh", () => {
  it("pide el respaldo al contenedor y devuelve la ruta en el host, ya verificada", async () => {
    const { respaldos, falsos, env } = preparar();
    const r = await correr(SCRIPT, ["--motivo", "pre-migracion"], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe(path.join(respaldos, "inv-008-20261121-023000-pre-migracion.dump.age"));
    const exec = falsos.llamadas().find((l) => l[0] === "docker" && l.includes("exec"))!;
    expect(exec).toEqual(expect.arrayContaining(["exec", "-T", "inv-008-respaldo", "/usr/local/bin/inv-respaldo", "--ahora", "--motivo", "pre-migracion"]));
    expect(exec.slice(1, 4)).toEqual(["compose", "-p", "inv-008-prueba"]);
  });

  for (const [nombre, extra] of [
    ["el contenedor falla", { FALSO_RESPALDO_RC: "1" }],
    ["el archivo no es de age", { FALSO_RESPALDO_CORRUPTO: "1" }],
    ["el sha256 no cuadra", { FALSO_RESPALDO_SHA_MALO: "1" }],
  ] as const) {
    it(`falla si ${nombre}`, async () => {
      const { env } = preparar(extra);
      expect((await correr(SCRIPT, [], env)).status).not.toBe(0);
    });
  }

  it("rechaza un motivo con caracteres raros sin llamar a Docker", async () => {
    const { falsos, env } = preparar();
    expect((await correr(SCRIPT, ["--motivo", "../../etc"], env)).status).not.toBe(0);
    expect(falsos.llamadas().filter((l) => l[0] === "docker")).toEqual([]);
  });

  it("verifica en la carpeta que dice la configuración, no en una fija", async () => {
    const base = carpetaTemporal("respaldo-host-conf");
    envProduccionFicticio(base, {}, { sinConf: true });
    const otra = path.join(base, "otra", "carpeta");
    confFicticia(base, otra);
    const falsos = crearFalsos(base);
    const env = entorno(falsos, { INV_PROYECTO: "inv-008-prueba", INV_BASE: base, FALSO_RESPALDOS_DIR: otra });
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe(path.join(otra, "inv-008-20261121-023000.dump.age"));
  });

  it("sin la configuración no verifica nada ni llama a Docker", async () => {
    const base = carpetaTemporal("respaldo-host-sin-conf");
    envProduccionFicticio(base, {}, { sinConf: true });
    const falsos = crearFalsos(base);
    // FALSO_RESPALDOS_DIR siempre definido: si el docker falso llegara a correr, escribe en un temporal.
    const env = entorno(falsos, { INV_PROYECTO: "inv-008-prueba", INV_BASE: base, FALSO_RESPALDOS_DIR: carpetaTemporal("sin-conf-falso") });
    const r = await correr(SCRIPT, [], env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/inv-008\.conf/);
    expect(falsos.llamadas().filter((l) => l[0] === "docker")).toEqual([]);
  });

  it("candado de rutas: si respaldos es un enlace que sale de la raíz, no sigue", async () => {
    const base = carpetaTemporal("respaldo-host-enlace");
    envProduccionFicticio(base, {}, { sinConf: true });
    writeFileSync(path.join(base, "inv-008.conf"), `INV_RESPALDOS_DIR=${base}/respaldos\n`);
    const afuera = carpetaTemporal("afuera");
    symlinkSync(afuera, path.join(base, "respaldos"));
    const falsos = crearFalsos(base);
    const env = entorno(falsos, { INV_PROYECTO: "inv-008-prueba", INV_BASE: base, FALSO_RESPALDOS_DIR: afuera });
    expect((await correr(SCRIPT, [], env)).status).not.toBe(0);
  });

  // A-5 · la retención del respaldo: lo que el contenedor borra se avisa ANTES de validar, aunque después falle.
  describe("retención del contenedor: avisa lo que borró", () => {
    const X = "inv-008-20261101-020000.dump.age";
    const Y = "inv-008-20261102-020000-pre-migracion.dump.age";
    const RUTA_NUEVA = "inv-008-20261121-023000.dump.age";
    /** La línea que escribe `registrar` de respaldo.sh (con su fecha y su prefijo) y sus textos de retención. */
    const registro = (texto: string) => `2026-12-17 23:30 COT [respaldo] ${texto}\n`;
    const borrado = (nombre: string) => registro(`retención: borrado ${nombre}`);
    /** La línea del resumen (la que escribe respaldar-base.sh; no las que reemite tal cual del contenedor). */
    const resumen = (stderr: string) => stderr.split("\n").filter((l) => /\[respaldar-base\] .*retención del respaldo:/.test(l));
    const conPar = (respaldos: string, nombre: string) => {
      writeFileSync(path.join(respaldos, nombre), "age-encryption.org/v1\nviejo");
      writeFileSync(path.join(respaldos, `${nombre}.sha256`), `${"0".repeat(64)}  ${nombre}\n`);
    };

    // T-A5-1
    it("resume lo que borró («borró 2: X, Y») y el stdout queda igual: solo la ruta nueva", async () => {
      const { respaldos, env } = preparar({ FALSO_RESPALDO_STDERR: borrado(X) + borrado(Y) });
      const r = await correr(SCRIPT, [], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toBe(`${path.join(respaldos, RUTA_NUEVA)}\n`);
      expect(resumen(r.stderr)).toEqual([`[respaldar-base] retención del respaldo: borró 2: ${X}, ${Y}`]);
    });

    it("sin borrados dice «no borró ningún respaldo»; las demás líneas del contenedor se reemiten tal cual", async () => {
      const aviso = registro("retención: no se borra inv-008-20261101-020000.dump.age: su .sha256 falta o no cuadra (revisarlo a mano)");
      const { env } = preparar({ FALSO_RESPALDO_STDERR: aviso });
      const r = await correr(SCRIPT, [], env);
      expect(r.status, r.stderr).toBe(0);
      expect(resumen(r.stderr)).toEqual(["[respaldar-base] retención del respaldo: no borró ningún respaldo"]);
      expect(r.stderr).toContain(aviso.trim());
    });

    // T-A5-2 (el principal): hoy el host valida primero y muere sin decir qué borró la retención.
    it("si el sha256 no cuadra, igual avisa lo que ya borró y sale con error (primero se avisa, después se valida)", async () => {
      const { env } = preparar({ FALSO_RESPALDO_STDERR: borrado(X), FALSO_RESPALDO_SHA_MALO: "1" });
      const r = await correr(SCRIPT, [], env);
      expect(r.status).not.toBe(0);
      expect(r.stdout).toBe("");
      const lineas = r.stderr.split("\n");
      const iResumen = lineas.findIndex((l) => l.includes(`retención del respaldo: borró 1: ${X}`));
      const iError = lineas.findIndex((l) => l.includes("no cuadra"));
      expect(iResumen, r.stderr).toBeGreaterThan(-1);
      expect(iError, r.stderr).toBeGreaterThan(iResumen);
    });

    it("también avisa lo que borró si después falla porque el archivo no es de age", async () => {
      const { env } = preparar({ FALSO_RESPALDO_STDERR: borrado(X), FALSO_RESPALDO_CORRUPTO: "1" });
      const r = await correr(SCRIPT, [], env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain(`retención del respaldo: borró 1: ${X}`);
      expect(r.stderr).toContain("no es un archivo de age");
    });

    // T-A5-3
    it("si el contenedor sale con error DESPUÉS de borrar, igual avisa lo que borró", async () => {
      const { env } = preparar({ FALSO_RESPALDO_STDERR: borrado(X), FALSO_RESPALDO_RC_TRAS: "1" });
      const r = await correr(SCRIPT, [], env);
      expect(r.status).not.toBe(0);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain(`retención del respaldo: borró 1: ${X}`);
      expect(r.stderr).toContain("el contenedor de respaldo falló");
    });

    // T-A5-4: respaldo.sh borra el .age y después el .sha256; si falla el segundo dice «no se pudo borrar X o su .sha256».
    it("concilia «no se pudo borrar X o su .sha256»: si el .age ya no está, cuenta «borró X; quedó su .sha256 suelto»", async () => {
      const { respaldos, env } = preparar({ FALSO_RESPALDO_STDERR: registro(`retención: no se pudo borrar ${X} o su .sha256`), FALSO_RESPALDO_BORRAR: X });
      conPar(respaldos, X);
      const r = await correr(SCRIPT, [], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).toContain(`borró ${X}; quedó su .sha256 suelto`);
      expect(resumen(r.stderr).join("\n")).toContain(`borró 1: ${X}`);
    });

    it("si el .age sigue en la carpeta (el par quedó entero), «no se pudo borrar» NO cuenta como borrado", async () => {
      const { respaldos, env } = preparar({ FALSO_RESPALDO_STDERR: registro(`retención: no se pudo borrar ${X} o su .sha256`) });
      conPar(respaldos, X);
      const r = await correr(SCRIPT, [], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).not.toContain("quedó su .sha256 suelto");
      expect(resumen(r.stderr)).toEqual(["[respaldar-base] retención del respaldo: no borró ningún respaldo"]);
    });

    // T-A5-5: el contenedor es de fiar a medias: nada que no tenga la forma de un respaldo entra al resumen.
    it("una línea con un nombre fuera de forma (../, 64 hex, otra terminación, motivo largo) no entra al resumen", async () => {
      const falsos = [
        "../../etc/passwd",
        `inv-008-${"a".repeat(64)}.dump.age`,
        `${X}.sha256`,
        `${X} y otra cosa`,
        `inv-008-20261101-020000-${"m".repeat(33)}.dump.age`,
        "inv-008-20261101-020000-MAYUS.dump.age",
        `../${X}`,
        `${X}\u001b[31m`,
      ];
      const { env } = preparar({ FALSO_RESPALDO_STDERR: falsos.map(borrado).join("") + borrado(Y) });
      const r = await correr(SCRIPT, [], env);
      expect(r.status, r.stderr).toBe(0);
      expect(resumen(r.stderr)).toEqual([`[respaldar-base] retención del respaldo: borró 1: ${Y}`]);
    });

    it("un nombre repetido cuenta una sola vez", async () => {
      const { env } = preparar({ FALSO_RESPALDO_STDERR: borrado(X) + borrado(X) });
      const r = await correr(SCRIPT, [], env);
      expect(resumen(r.stderr)).toEqual([`[respaldar-base] retención del respaldo: borró 1: ${X}`]);
    });

    it("la ruta sale de la ÚLTIMA línea con forma de ruta, aunque antes haya otra con esa forma", async () => {
      const { respaldos, env } = preparar({ FALSO_RESPALDO_STDERR: "/respaldos/inv-008-19990101-000000.dump.age\n" + borrado(X) });
      const r = await correr(SCRIPT, [], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toBe(`${path.join(respaldos, RUTA_NUEVA)}\n`);
    });

    // La trampa: si el pedido se corta no se sabe qué alcanzó a borrar la retención. Se corta el grupo entero de
    // procesos, como una desconexión de ssh o Ctrl-C (bash difiere la trampa hasta que termine el hijo en primer plano).
    // Cada señal de la trampa (INT, TERM, HUP) tiene su caso: si se quita una de `trap pedido_cortado INT TERM HUP`,
    // falla la suya.
    const AVISO_CORTE = "retención del respaldo: no se sabe qué borró (el pedido se cortó)";

    // Lanza el script en su propio grupo (detached) y junta su salida; el cierre y el matado final son del que llama.
    function lanzar(env: Record<string, string | undefined>) {
      const hijo = spawn("bash", [SCRIPT], { env: env as NodeJS.ProcessEnv, detached: true });
      const salida = { stdout: "", stderr: "" };
      hijo.stdout.on("data", (c: Buffer) => (salida.stdout += c));
      hijo.stderr.on("data", (c: Buffer) => (salida.stderr += c));
      const cierre = new Promise<number | null>((ok) => hijo.on("close", (status) => ok(status)));
      const matarGrupo = () => {
        try {
          process.kill(-hijo.pid!, "SIGKILL");
        } catch {
          // ya terminó
        }
      };
      return { hijo, salida, cierre, matarGrupo };
    }

    // Espera (con tope) a que exista el archivo; devuelve si apareció.
    async function esperarArchivo(archivo: string, topeMs = 30_000) {
      for (let t = 0; t < topeMs && !existsSync(archivo); t += 100) await new Promise((ok) => setTimeout(ok, 100));
      return existsSync(archivo);
    }

    for (const senal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      it(`si el pedido se corta (${senal} al grupo), dice que no sabe qué borró y dónde revisar`, async () => {
        const marca = path.join(carpetaTemporal("respaldo-marca"), "esperando");
        const { respaldos, env } = preparar({ FALSO_RESPALDO_ESPERA: marca });
        const { hijo, salida, cierre, matarGrupo } = lanzar(env);
        try {
          expect(await esperarArchivo(marca), "el docker falso nunca llegó a esperar").toBe(true);
          process.kill(-hijo.pid!, senal);
          const status = await cierre;
          expect(status).not.toBe(0);
          expect(salida.stdout).toBe("");
          expect(salida.stderr).toContain(AVISO_CORTE);
          expect(salida.stderr).toContain(`revise ${respaldos}`);
        } finally {
          matarGrupo();
        }
      });
    }

    // La señal llega SOLO al script (no al grupo): el docker falso sigue vivo, y bash difiere la trampa hasta que el hijo
    // en primer plano termine. Mientras tanto no hay aviso; al terminar el hijo sale el aviso y el código no es 0.
    it("una señal solo al pid del script difiere la trampa hasta que el hijo termina", async () => {
      const carpeta = carpetaTemporal("respaldo-marca-pid");
      const marca = path.join(carpeta, "esperando");
      const fin = path.join(carpeta, "fin");
      const { respaldos, env } = preparar({ FALSO_RESPALDO_ESPERA_FIN: fin, FALSO_RESPALDO_ESPERA: marca });
      const { hijo, salida, cierre, matarGrupo } = lanzar(env);
      let cerrado = false;
      void cierre.then(() => (cerrado = true));
      try {
        expect(await esperarArchivo(marca), "el docker falso nunca llegó a esperar").toBe(true);
        process.kill(hijo.pid!, "SIGTERM");
        // Con el hijo vivo, la trampa no corre: se le da un rato (con tope fijo, solo para probar la ausencia) y el
        // script sigue vivo y sin aviso.
        await new Promise((ok) => setTimeout(ok, 1500));
        expect(cerrado, "el script terminó con el hijo todavía vivo").toBe(false);
        expect(salida.stderr).not.toContain(AVISO_CORTE);
        writeFileSync(fin, "");
        const status = await cierre;
        expect(status).not.toBe(0);
        expect(salida.stdout).toBe("");
        expect(salida.stderr).toContain(AVISO_CORTE);
        expect(salida.stderr).toContain(`revise ${respaldos}`);
      } finally {
        matarGrupo();
      }
    });
  });
});

// L-3 (security-reviewer, PR #1147): la espera del docker falso (FALSO_RESPALDO_ESPERA_FIN) no puede ser eterna: si el
// runner muere antes de que el `finally` mate el grupo, el falso quedaría vivo para siempre. Tiene un tope de
// iteraciones de 1 s (FALSO_RESPALDO_ESPERA_TOPE, 120 por omisión) y, agotado, termina solo.
describe("docker falso · la espera con marca de fin tiene tope", () => {
  const FALSO_DOCKER = ruta008("tests/unit/produccion/falsos/docker");

  it("sin la marca «fin», el falso termina por sí solo al agotar el tope (con tope pequeño)", () => {
    const { base, falsos } = preparar();
    const marca = path.join(base, "esperando");
    const env = entorno(falsos, { FALSO_RESPALDO_ESPERA: marca, FALSO_RESPALDO_ESPERA_FIN: path.join(base, "fin-que-nunca-llega"), FALSO_RESPALDO_ESPERA_TOPE: "2" });
    const r = spawnSync("bash", [FALSO_DOCKER, "compose", "-p", "inv-008-prueba", "exec", "-T", "inv-008-respaldo", "/usr/local/bin/inv-respaldo", "--ahora"], {
      env: env as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 15_000,
    });
    expect(r.error, "el falso no terminó solo: se agotó la espera de la prueba").toBeUndefined();
    expect(r.signal).toBeNull();
    expect(existsSync(marca)).toBe(true);
    expect(r.status).toBe(0);
  });

  it("con la marca «fin» ya creada, termina de inmediato con 0 (el tope no cambia el caso normal)", () => {
    const { base, falsos } = preparar();
    const fin = path.join(base, "fin");
    writeFileSync(fin, "");
    const env = entorno(falsos, { FALSO_RESPALDO_ESPERA: path.join(base, "esperando"), FALSO_RESPALDO_ESPERA_FIN: fin });
    const r = spawnSync("bash", [FALSO_DOCKER, "compose", "-p", "inv-008-prueba", "exec", "-T", "inv-008-respaldo", "/usr/local/bin/inv-respaldo", "--ahora"], {
      env: env as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 15_000,
    });
    expect(r.status).toBe(0);
  });

  it("el tope por omisión es de 120 iteraciones", () => {
    expect(readFileSync(FALSO_DOCKER, "utf8")).toContain("FALSO_RESPALDO_ESPERA_TOPE:-120");
  });
});
