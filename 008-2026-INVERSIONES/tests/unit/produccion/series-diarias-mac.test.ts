// scripts/series-diarias-mac.sh (en el Mac, lo corre launchd): carga cada día TPM e IBR_3M_EA de BanRep y comprueba el IPC
// del DANE. Todo con dobles (./falsos-series-mac/: curl, ssh, npx y node que nunca tocan la red, el VPS ni un exportador
// real) y datos inventados. Corre con /bin/bash, que en el Mac es bash 3.2. Candado estático: series-diarias-mac.candado.test.ts.
import { spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { carpetaTemporal, clonGitLimpio, crearFalsos, entorno, git, ruta008, type Entorno, type Llamada } from "./falsos";

// La primera ejecución de cada falso en un clon recién sacado pasa por la revisión de macOS: segundos con el Mac cargado.
vi.setConfig({ testTimeout: 60_000 });

const SCRIPT = ruta008("scripts/series-diarias-mac.sh");
const FALSOS_SERIES = ruta008("tests/unit/produccion/falsos-series-mac");
const REMOTO = "/srv/ficticio/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh importar-series";
const CSV_TPM = "serie,fecha,valor\nTPM,2026-12-01,9.8765432\n";
const CSV_IBR = "serie,fecha,valor\nIBR_3M_EA,2026-12-01,8.7654321\n";
const CSV_IPC = "serie,fecha,valor\nIPC_INDICE,2026-11-01,7.6543219\n";
const VALORES = ["9.8765432", "8.7654321", "7.6543219"];
const BLOQUE = 4096;

type Prueba = ReturnType<typeof preparar>;

function preparar(opciones: { conf?: string; modoConf?: number; env?: Record<string, string> } = {}) {
  const base = carpetaTemporal("series-mac");
  chmodSync(base, 0o700); // la carpeta que contiene la configuración: del usuario y sin escritura para grupo ni otros
  const falsos = crearFalsos(base);
  const clon = path.join(base, "clon");
  const scripts = path.join(clon, "008-2026-INVERSIONES", "scripts");
  mkdirSync(scripts, { recursive: true });
  // El clon dedicado del Mac: aquí lleva los scripts REALES que usa la carga (el sobre y sus funciones comunes).
  for (const nombre of ["armar-sobre.sh", "produccion-comun.sh"]) {
    copyFileSync(ruta008(`scripts/${nombre}`), path.join(scripts, nombre));
    chmodSync(path.join(scripts, nombre), 0o755);
  }
  clonGitLimpio(clon); // el script exige un clon limpio (git status --porcelain vacío)
  const [home, sobres, tmp] = ["home", "sobres", "tmp"].map((n) => {
    mkdirSync(path.join(base, n), { recursive: true });
    return path.join(base, n);
  }) as [string, string, string];
  const estado = path.join(base, "estado");
  const log = path.join(base, "logs", "series.log");
  const rutaConf = path.join(base, "series-diarias.conf");
  const conf =
    opciones.conf ??
    [
      "# configuración ficticia de la prueba",
      "INV_SSH_DESTINO=vps-ficticio",
      "INV_RAIZ_VPS=/srv/ficticio",
      `INV_CLON_MAC=${clon}`,
      "INV_VPS_SUDO=no",
      `INV_SERIES_ESTADO_DIR=${estado}`,
      `INV_SERIES_LOG=${log}`,
      "",
    ].join("\n");
  writeFileSync(rutaConf, conf);
  chmodSync(rutaConf, opciones.modoConf ?? 0o600);
  const cuerpo = path.join(base, "anex.xlsx");
  writeFileSync(cuerpo, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(200, "x")]));
  const env = entorno(falsos, {
    PATH: `${falsos.bin}:${FALSOS_SERIES}:${process.env.PATH ?? ""}`,
    HOME: home,
    TMPDIR: tmp,
    TZ: "UTC", // el script fija la hora de Colombia por su cuenta
    FALSO_SERIES_DIR: sobres,
    INV_SERIES_CONF: rutaConf,
    INV_HOY: "2026-12-21",
    FALSO_CURL_RC: "22", // por omisión el anexo del IPC aún no está publicado (404)
    FALSO_CURL_HTTP: "404",
    FALSO_CURL_BODY: cuerpo,
    FALSO_NPX_CSV_TPM: CSV_TPM,
    FALSO_NPX_CSV_IBR_3M_EA: CSV_IBR,
    FALSO_NPX_CSV_IPC: CSV_IPC,
    ...opciones.env,
  });
  return { base, falsos, clon, home, sobres, tmp, estado, log, rutaConf, cuerpo, env };
}

/** Corre el script con /bin/bash (3.2 en el Mac), sin bloquear el hilo de la prueba. */
function correr(env: Entorno, args: string[] = []): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((ok, fallo) => {
    const hijo = spawn("/bin/bash", [SCRIPT, ...args], { env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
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
}

const llamadas = (p: Prueba): Llamada[] => p.falsos.llamadas();
const ssh = (p: Prueba) => llamadas(p).filter((l) => l[0] === "ssh");
const curl = (p: Prueba) => llamadas(p).filter((l) => l[0] === "curl");
const banrep = (p: Prueba, serie?: string) =>
  llamadas(p).filter((l) => l[0] === "npx" && l.some((a) => a.endsWith("exportar-banrep.ts")) && (serie === undefined || l[l.indexOf("--serie") + 1] === serie));
const ipc = (p: Prueba) => llamadas(p).filter((l) => l[0] === "npx" && l.some((a) => a.endsWith("exportar-ipc.ts")));
const sobre = (p: Prueba, n: number) => readFileSync(path.join(p.sobres, `ssh-${n}.stdin`));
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
/** El CSV que viajó en el sobre: lo que sigue al bloque de cabecera. */
const csvDelSobre = (p: Prueba, n: number) => sobre(p, n).subarray(BLOQUE).toString("utf8");
const ningunaLlamada = (p: Prueba) => expect(llamadas(p)).toEqual([]);
/** Un ejecutable propio de la prueba (en una carpeta aparte) que va PRIMERO en el PATH: `contenido` es el cuerpo bash. */
function conEjecutablePrimero(p: Prueba, nombre: string, contenido: string): Entorno {
  const dir = path.join(p.base, "primero");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, nombre), `#!/bin/bash\n${contenido}\n`);
  chmodSync(path.join(dir, nombre), 0o755);
  return { ...p.env, PATH: `${dir}:${p.env.PATH ?? ""}` };
}

describe("series-diarias-mac.sh · todo bien", () => {
  it("TPM e IBR_3M_EA se exportan, viajan en un sobre por la vía B (importar-series) una vez por serie y la corrida sale 0", async () => {
    const p = preparar();
    const r = await correr(p.env);
    expect(r.status, r.stderr + textoLog(p)).toBe(0);
    // Exportadores: de a uno, desde el clon dedicado, sin red propia (npx --no-install) y con --desde = hoy − 35 días.
    expect(banrep(p, "TPM")).toHaveLength(1);
    expect(banrep(p, "IBR_3M_EA")).toHaveLength(1);
    expect(banrep(p, "TPM")[0]).toEqual(["npx", "--no-install", "tsx", "scripts/exportar-banrep.ts", "--serie", "TPM", "--desde", "2026-11-16"]);
    expect(banrep(p, "IBR_3M_EA")[0]).toEqual(["npx", "--no-install", "tsx", "scripts/exportar-banrep.ts", "--serie", "IBR_3M_EA", "--desde", "2026-11-16"]);
    const cwds = llamadas(p).filter((l) => l[0] === "npx-cwd");
    expect(cwds.length).toBeGreaterThan(0);
    for (const c of cwds) expect(c[1]).toBe(path.join(p.clon, "008-2026-INVERSIONES"));
    // SSH: una llamada por serie, con el comando fijo importar-series.
    const llamadasSsh = ssh(p);
    expect(llamadasSsh).toHaveLength(2);
    for (const l of llamadasSsh) {
      expect(l.slice(0, 5)).toEqual(["ssh", "-o", "BatchMode=yes", "-o", expect.stringMatching(/^ConnectTimeout=\d+$/)]);
      // Opciones exactas (B-1): sin agente, sin reenvíos, huella del servidor exigida, y «--» antes del destino.
      expect(l.slice(0, -3)).toEqual([
        "ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=4",
        "-o", "ForwardAgent=no", "-o", "ClearAllForwardings=yes", "-o", "StrictHostKeyChecking=yes",
      ]);
      expect(l.slice(-3)).toEqual(["--", "vps-ficticio", REMOTO]);
    }
    // Los sobres: cabecera de 4096 bytes con --bytes y --sha256, y después el CSV de cada serie, tal cual.
    expect(csvDelSobre(p, 1)).toBe(CSV_TPM);
    expect(csvDelSobre(p, 2)).toBe(CSV_IBR);
    for (const n of [1, 2]) {
      const cabecera = sobre(p, n).subarray(0, BLOQUE).toString("utf8");
      expect(cabecera).toMatch(/^--bytes\n\d+\n--sha256\n[0-9a-f]{64}\n\n/);
    }
  });

  it("anota el estado: ultima_corrida (hora de Colombia) y <serie>_ultimo_ok; carpeta 700, archivos 600", async () => {
    const p = preparar();
    expect((await correr(p.env)).status).toBe(0);
    const e = estado(p);
    expect(e.tpm_ultimo_ok).toBe("2026-12-21");
    expect(e.ibr_3m_ea_ultimo_ok).toBe("2026-12-21");
    expect(e.ultima_corrida).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d-0500$/);
    expect(e.ipc_ultimo_mes_cargado).toBeUndefined();
    expect(statSync(p.estado).mode & 0o777).toBe(0o700);
    expect(statSync(path.join(p.estado, "estado")).mode & 0o777).toBe(0o600);
    expect(statSync(p.log).mode & 0o777).toBe(0o600);
  });

  it("al terminar no quedan el candado ni el temporal", async () => {
    const p = preparar();
    expect((await correr(p.env)).status).toBe(0);
    expect(existsSync(path.join(p.estado, "corrida.candado.d"))).toBe(false);
    expect(readdirSync(p.tmp)).toEqual([]);
  });

  it("con INV_VPS_SUDO=si el comando remoto lleva sudo -n delante; sin él, no", async () => {
    const con = preparar();
    writeFileSync(con.rutaConf, readFileSync(con.rutaConf, "utf8").replace("INV_VPS_SUDO=no", "INV_VPS_SUDO=si"));
    expect((await correr(con.env)).status).toBe(0);
    for (const l of ssh(con)) expect(l.slice(-3)).toEqual(["--", "vps-ficticio", `sudo -n ${REMOTO}`]);
    const sin = preparar();
    expect((await correr(sin.env)).status).toBe(0);
    for (const l of ssh(sin)) expect(l.at(-1)).not.toMatch(/sudo/);
  });

  it("--desde = hoy − 35 días, también al cruzar mes, año y un 29 de febrero", async () => {
    for (const [hoy, desde] of [
      ["2026-03-10", "2026-02-03"],
      ["2026-01-20", "2025-12-16"],
      ["2024-03-05", "2024-01-30"],
      ["2026-12-21", "2026-11-16"],
    ] as const) {
      const p = preparar({ env: { INV_HOY: hoy } });
      expect((await correr(p.env)).status).toBe(0);
      expect(banrep(p, "TPM")[0]!.at(-1), hoy).toBe(desde);
    }
  });

  it("una fecha de prueba mal escrita (INV_HOY) sale 2 sin pedir nada", async () => {
    const p = preparar({ env: { INV_HOY: "ayer" } });
    expect((await correr(p.env)).status).toBe(2);
    ningunaLlamada(p);
  });

  it("repetir el mismo día vuelve a mandar lo mismo (la vigencia igual no escribe, lo resuelve la carga) y no cambia el estado", async () => {
    const p = preparar();
    expect((await correr(p.env)).status).toBe(0);
    const antes = estado(p);
    expect((await correr(p.env)).status).toBe(0);
    expect(estado(p).tpm_ultimo_ok).toBe(antes.tpm_ultimo_ok);
    expect(csvDelSobre(p, 3)).toBe(CSV_TPM);
  });
});

describe("series-diarias-mac.sh · BanRep falla: se registra y no se evade nada", () => {
  it("TPM sale 1 (BANREP_TIPO): no se carga TPM, IBR sí, la corrida sale 3 y el log trae el código y la URL pública", async () => {
    const p = preparar({
      env: { FALSO_NPX_RC_TPM: "1", FALSO_NPX_ERR_TPM: "❌ BANREP_TIPO · Sitio en Mantenimiento · https://suameca.banrep.gov.co/ejemplo" },
    });
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(3);
    expect(ssh(p)).toHaveLength(1);
    expect(csvDelSobre(p, 1)).toBe(CSV_IBR);
    const log = textoLog(p);
    expect(log).toMatch(/FALLO[^\n]*TPM[^\n]*rc=1/);
    expect(log).toContain("BANREP_TIPO");
    expect(log).toContain("https://suameca.banrep.gov.co/ejemplo");
    const e = estado(p);
    expect(e.tpm_ultimo_ok).toBeUndefined();
    expect(e.ibr_3m_ea_ultimo_ok).toBe("2026-12-21");
    expect(e.ultima_corrida).toBeDefined();
  });

  it("sin reintentos: un solo pedido por serie, ninguna llamada a BanRep fuera del exportador, ni cookies ni agente de usuario", async () => {
    const p = preparar({ env: { FALSO_NPX_RC_TPM: "1", FALSO_NPX_RC_IBR_3M_EA: "1" } });
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(3);
    expect(banrep(p, "TPM")).toHaveLength(1);
    expect(banrep(p, "IBR_3M_EA")).toHaveLength(1);
    expect(ssh(p)).toHaveLength(0);
    // El único curl es el del anexo del DANE (404 por omisión); nada contra BanRep.
    expect(curl(p)).toHaveLength(1);
    expect(curl(p)[0]!.at(-1)).toMatch(/^https:\/\/www\.dane\.gov\.co\//);
    for (const l of llamadas(p)) expect(l.join(" ")).not.toMatch(/cookie|user-agent|--retry|--archivo[^\n]*banrep/i);
    expect(banrep(p).every((l) => !l.includes("--archivo"))).toBe(true);
  });

  for (const rc of ["1", "2", "3"]) {
    it(`el exportador sale ${rc}: no se arma sobre ni se manda nada de esa serie, aunque haya dejado un CSV parcial`, async () => {
      const p = preparar({ env: { FALSO_NPX_RC_TPM: rc, FALSO_NPX_CSV_TPM: "serie,fecha,valor\nTPM,2026-12-01,5.5555555\n" } });
      const r = await correr(p.env);
      expect(r.status, r.stderr).toBe(3);
      expect(ssh(p)).toHaveLength(1);
      expect(csvDelSobre(p, 1)).toBe(CSV_IBR);
      expect(textoLog(p)).toMatch(new RegExp(`FALLO[^\\n]*TPM[^\\n]*rc=${rc}`));
      expect(estado(p).tpm_ultimo_ok).toBeUndefined();
    });
  }

  it("el exportador sale 0 pero sin una sola línea: no se carga (CSV vacío) y se registra", async () => {
    const p = preparar({ env: { FALSO_NPX_CSV_IBR_3M_EA: "" } });
    const r = await correr(p.env);
    expect(r.status).toBe(3);
    expect(ssh(p)).toHaveLength(1);
    expect(textoLog(p)).toMatch(/FALLO[^\n]*IBR_3M_EA[^\n]*vac/);
  });

  it("si fallan las dos series de BanRep, la corrida termina (3) y el IPC se atiende igual", async () => {
    const p = preparar({ env: { FALSO_NPX_RC_TPM: "1", FALSO_NPX_RC_IBR_3M_EA: "1", FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(3);
    expect(ipc(p)).toHaveLength(1);
    expect(ssh(p)).toHaveLength(1);
    expect(estado(p).ipc_ultimo_mes_cargado).toBe("2026-11");
  });
});

describe("series-diarias-mac.sh · IPC del DANE", () => {
  it("404 = aún no publicado: línea informativa, sin alerta, sin fallo, sin SSH de IPC y salida 0", async () => {
    const p = preparar();
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(0);
    expect(ipc(p)).toHaveLength(0);
    expect(ssh(p)).toHaveLength(2);
    const log = textoLog(p);
    expect(log).toMatch(/INFO[^\n]*IPC[^\n]*no publicado[^\n]*2026-11/);
    expect(log).not.toMatch(/FALLO|AVISO/);
    expect(estado(p).ipc_ultimo_mes_cargado).toBeUndefined();
  });

  it("404: el log NO se llena con lo que curl cuenta por stderr (solo la línea informativa «aún no publicado»)", async () => {
    const p = preparar();
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toBe("");
    const log = textoLog(p);
    expect(log).not.toMatch(/curl: \(\d+\)|returned error/);
    expect(log.split("\n").filter((l) => /IPC/.test(l))).toHaveLength(1);
    expect(log).toMatch(/INFO[^\n]*IPC[^\n]*no publicado/);
  });

  it("publicado: baja el anexo con la forma exacta de curl (https fijo, sin -L, topes), valida, exporta y manda el CSV; anota el mes", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    const r = await correr(p.env);
    expect(r.status, r.stderr + textoLog(p)).toBe(0);
    expect(curl(p)).toHaveLength(1);
    const c = curl(p)[0]!;
    expect(c).toEqual([
      "curl", "-q", "--proto", "=https", "--max-redirs", "0", "--connect-timeout", "15", "--max-time", "60", "--max-filesize", "5242880", "-fsS",
      "-o", expect.stringMatching(/\/anex\.xlsx$/), "-w", "%{http_code}",
      "https://www.dane.gov.co/files/operaciones/IPC/nov2026/anex-IPC-Indices-nov2026.xlsx",
    ]);
    expect(c[1]).toBe("-q"); // B-5: -q PRIMERO, para que no lea ~/.curlrc
    expect(c).not.toContain("-L");
    expect(c.join(" ")).not.toMatch(/--location|--insecure|-k\b|--cookie|--user-agent|--retry/);
    expect(ipc(p)).toHaveLength(1);
    expect(ipc(p)[0]!.slice(0, 5)).toEqual(["npx", "--no-install", "tsx", "scripts/exportar-ipc.ts", "--archivo"]);
    expect(ipc(p)[0]![5]).toBe(c[c.indexOf("-o") + 1]);
    expect(ssh(p)).toHaveLength(3);
    expect(csvDelSobre(p, 3)).toBe(CSV_IPC);
    expect(ssh(p)[2]!.at(-1)).toBe(REMOTO);
    expect(estado(p).ipc_ultimo_mes_cargado).toBe("2026-11");
  });

  it("segundo día del mismo mes: no vuelve a pedir el anexo ni a exportar el IPC", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    expect((await correr(p.env)).status).toBe(0);
    expect(curl(p)).toHaveLength(1);
    const r = await correr({ ...p.env, INV_HOY: "2026-12-22" });
    expect(r.status, r.stderr).toBe(0);
    expect(curl(p)).toHaveLength(1);
    expect(ipc(p)).toHaveLength(1);
    expect(textoLog(p)).toMatch(/INFO[^\n]*IPC[^\n]*al día[^\n]*2026-11/);
  });

  it("un mes ya cargado más viejo que el que toca sí vuelve a pedirlo; uno igual o posterior no", async () => {
    const viejo = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    mkdirSync(viejo.estado, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(viejo.estado, "estado"), "ipc_ultimo_mes_cargado=2026-10\n", { mode: 0o600 });
    expect((await correr(viejo.env)).status).toBe(0);
    expect(curl(viejo)).toHaveLength(1);
    expect(estado(viejo).ipc_ultimo_mes_cargado).toBe("2026-11");
    for (const mes of ["2026-11", "2026-12"]) {
      const al_dia = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
      mkdirSync(al_dia.estado, { recursive: true, mode: 0o700 });
      writeFileSync(path.join(al_dia.estado, "estado"), `ipc_ultimo_mes_cargado=${mes}\n`, { mode: 0o600 });
      expect((await correr(al_dia.env)).status).toBe(0);
      expect(curl(al_dia), mes).toHaveLength(0);
    }
  });

  it("el estado de una serie y el del IPC se conservan entre corridas (se reescribe sin perder claves)", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    expect((await correr(p.env)).status).toBe(0);
    const e = estado(p);
    expect(Object.keys(e).sort()).toEqual(["ibr_3m_ea_ultimo_ok", "ipc_ultimo_mes_cargado", "tpm_ultimo_ok", "ultima_corrida"]);
  });

  for (const [hoy, url] of [
    ["2026-03-10", "feb2026/anex-IPC-Indices-feb2026.xlsx"],
    ["2026-05-03", "abr2026/anex-IPC-Indices-abr2026.xlsx"],
    ["2026-09-12", "ago2026/anex-IPC-Indices-ago2026.xlsx"],
    ["2026-10-02", "sep2026/anex-IPC-Indices-sep2026.xlsx"],
    ["2027-01-05", "dic2026/anex-IPC-Indices-dic2026.xlsx"],
  ] as const) {
    it(`en ${hoy} pide el anexo ${url.split("/")[0]} (mes anterior, tabla fija de tres letras)`, async () => {
      const p = preparar({ env: { INV_HOY: hoy } });
      expect((await correr(p.env)).status).toBe(0);
      expect(curl(p)[0]!.at(-1)).toBe(`https://www.dane.gov.co/files/operaciones/IPC/${url}`);
    });
  }

  it("firma que no es zip: no se exporta ni se carga, es un fallo de IPC (3) y se registra", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    writeFileSync(p.cuerpo, "<html>esto no es un xlsx</html>");
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(3);
    expect(ipc(p)).toHaveLength(0);
    expect(ssh(p)).toHaveLength(2);
    expect(textoLog(p)).toMatch(/FALLO[^\n]*IPC[^\n]*zip/);
    expect(estado(p).ipc_ultimo_mes_cargado).toBeUndefined();
  });

  it("anexo de más de 5 MiB (aunque traiga la firma zip): no se exporta ni se carga", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    writeFileSync(p.cuerpo, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(5 * 1024 * 1024 - 3, "x")])); // 5 MiB + 1
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(3);
    expect(ipc(p)).toHaveLength(0);
    expect(textoLog(p)).toMatch(/FALLO[^\n]*IPC[^\n]*(tamaño|grande)/);
  });

  it("anexo de exactamente 5 MiB con firma zip: pasa", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    writeFileSync(p.cuerpo, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(5 * 1024 * 1024 - 4, "x")]));
    expect((await correr(p.env)).status).toBe(0);
    expect(ipc(p)).toHaveLength(1);
  });

  for (const [rc, http] of [
    ["22", "500"],
    ["22", "403"],
    ["63", "200"],
    ["28", "000"],
    ["6", "000"],
    ["0", "301"],
  ] as const) {
    it(`curl rc=${rc} http=${http}: fallo de IPC registrado (3), sin exportar ni cargar, y las series de BanRep siguen`, async () => {
      const p = preparar({ env: { FALSO_CURL_RC: rc, FALSO_CURL_HTTP: http } });
      const r = await correr(p.env);
      expect(r.status, r.stderr).toBe(3);
      expect(ipc(p)).toHaveLength(0);
      expect(ssh(p)).toHaveLength(2);
      expect(curl(p)).toHaveLength(1); // sin reintento
      expect(textoLog(p)).toMatch(new RegExp(`FALLO[^\\n]*IPC[^\\n]*rc=${rc}[^\\n]*http=${http}`));
    });
  }

  it("el exportador del IPC sale distinto de 0: no se carga y no se anota el mes", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200", FALSO_NPX_RC_IPC: "1" } });
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(3);
    expect(ssh(p)).toHaveLength(2);
    expect(estado(p).ipc_ultimo_mes_cargado).toBeUndefined();
    expect(textoLog(p)).toMatch(/FALLO[^\n]*IPC[^\n]*rc=1/);
  });

  it("la carga del IPC sale 3 (con avisos): NO se anota el mes y al día siguiente se vuelve a pedir el anexo", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200", FALSO_SSH_RC_3: "3" } });
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(3);
    expect(estado(p).ipc_ultimo_mes_cargado).toBeUndefined();
    expect(textoLog(p)).toMatch(/AVISO[^\n]*IPC[^\n]*avisos[^\n]*rc=3[^\n]*revisar si entró todo/);
    expect(curl(p)).toHaveLength(1);
    const manana = await correr({ ...p.env, INV_HOY: "2026-12-22" });
    expect(manana.status, manana.stderr).toBe(0); // FALSO_SSH_RC_3 era solo de la tercera llamada de ssh: las de mañana salen 0
    expect(curl(p)).toHaveLength(2);
    expect(ipc(p)).toHaveLength(2);
    expect(estado(p).ipc_ultimo_mes_cargado).toBe("2026-11");
  });

  it("si la carga del IPC por SSH falla, no se anota el mes (mañana se reintenta)", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200", FALSO_SSH_RC_3: "1" } });
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(3);
    expect(estado(p).ipc_ultimo_mes_cargado).toBeUndefined();
  });
});

describe("series-diarias-mac.sh · SSH", () => {
  it("la primera carga falla (1): se registra con el código y las demás series siguen", async () => {
    const p = preparar({ env: { FALSO_SSH_RC_1: "1" } });
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(3);
    expect(ssh(p)).toHaveLength(2);
    expect(textoLog(p)).toMatch(/FALLO[^\n]*TPM[^\n]*ssh[^\n]*rc=1/);
    expect(estado(p).tpm_ultimo_ok).toBeUndefined();
    expect(estado(p).ibr_3m_ea_ultimo_ok).toBe("2026-12-21");
  });

  for (const rc of ["255", "64", "2", "1", "126", "127"]) {
    it(`ssh/cargar-prod sale ${rc}: fallo registrado con su código, sin reintento, y no se anota la serie`, async () => {
      const p = preparar({ env: { FALSO_SSH_RC: rc } });
      const r = await correr(p.env);
      expect(r.status, r.stderr).toBe(3);
      expect(ssh(p)).toHaveLength(2); // una vez por serie, nada más
      expect(textoLog(p)).toMatch(new RegExp(`FALLO[^\\n]*ssh[^\\n]*rc=${rc}`));
      expect(estado(p).tpm_ultimo_ok).toBeUndefined();
      expect(estado(p).ibr_3m_ea_ultimo_ok).toBeUndefined();
    });
  }

  it("la carga sale 3 (terminó con avisos): NO se anota la serie (se reintenta mañana), se registra el aviso y la corrida sale 3", async () => {
    const p = preparar({ env: { FALSO_SSH_RC_1: "3" } });
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(3);
    const log = textoLog(p);
    expect(log).toMatch(/AVISO[^\n]*TPM[^\n]*avisos[^\n]*rc=3[^\n]*revisar si entró todo/);
    expect(log).not.toMatch(/datos entraron/);
    expect(estado(p).tpm_ultimo_ok).toBeUndefined();
    expect(estado(p).ibr_3m_ea_ultimo_ok).toBe("2026-12-21"); // la otra serie sigue y se anota
    expect(ssh(p)).toHaveLength(2);
    // Mañana TPM vuelve a mandarse (una vigencia igual no escribe) y, si ahora sale 0, se anota.
    const manana = await correr({ ...p.env, INV_HOY: "2026-12-22" });
    expect(manana.status, manana.stderr).toBe(0);
    expect(estado(p).tpm_ultimo_ok).toBe("2026-12-22");
  });

  it("la corrida con solo un aviso (rc=3) sale 3 aunque no haya ningún fallo", async () => {
    const p = preparar({ env: { FALSO_SSH_RC: "3" } });
    expect((await correr(p.env)).status).toBe(3);
    expect(textoLog(p)).not.toMatch(/FALLO/);
    expect(textoLog(p)).toMatch(/fallos=0 avisos=2/);
  });

  for (const [rc, texto] of [
    ["1", "CSV rechazado, o cargar-prod se negó: candado, pausa o PI desplegando"],
    ["126", "comando no encontrado o no ejecutable en el destino"],
    ["127", "comando no encontrado o no ejecutable en el destino"],
    ["255", "ssh no pudo conectar"],
  ] as const) {
    it(`el significado de rc=${rc} en el log: «${texto}»`, async () => {
      const p = preparar({ env: { FALSO_SSH_RC_1: rc } });
      expect((await correr(p.env)).status).toBe(3);
      expect(textoLog(p)).toMatch(new RegExp(`FALLO[^\\n]*TPM[^\\n]*rc=${rc}: [^\\n]*${texto}`));
    });
  }

  it("127 no se rotula como «CSV rechazado»", async () => {
    const p = preparar({ env: { FALSO_SSH_RC_1: "127" } });
    expect((await correr(p.env)).status).toBe(3);
    expect(textoLog(p).split("\n").filter((l) => /rc=127/.test(l)).join("")).not.toMatch(/CSV rechazado/);
  });

  for (const rc of ["0", "1", "3", "255"]) {
    it(`M-3: con ssh rc=${rc} el log NO copia la salida del servidor (nombre de host, ruta): solo el rc, su significado y el NÚMERO de líneas`, async () => {
      const p = preparar({
        env: { FALSO_SSH_RC_1: rc, FALSO_SSH_OUT: "host-ficticio-secreto.ejemplo.invalid\n/srv/ruta-ficticia/secreta/repo", FALSO_SSH_ERR: "sha desplegado 0123abcd" },
      });
      await correr(p.env);
      const log = textoLog(p);
      for (const prohibido of ["host-ficticio-secreto", "ejemplo.invalid", "/srv/ruta-ficticia", "secreta", "sha desplegado", "0123abcd"]) expect(log, prohibido).not.toContain(prohibido);
      // Tres líneas por llamada (dos por stdout y una por stderr): el conteo sí está, para TPM (llamada 1) y para IBR_3M_EA (llamada 2).
      expect(log).toMatch(/TPM[^\n]*salida remota[^\n]*3 líneas/);
      expect(log).toMatch(/IBR_3M_EA[^\n]*salida remota[^\n]*3 líneas/);
    });
  }

  it("M-3: sin salida del servidor no se registra ninguna línea de «salida remota»", async () => {
    const p = preparar();
    expect((await correr(p.env)).status).toBe(0);
    expect(textoLog(p)).not.toMatch(/salida remota/);
  });

  it("--sin-cargar: hace todo menos el SSH, arma el sobre (en el temporal), no anota series y sale con el mismo criterio", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    const r = await correr(p.env, ["--sin-cargar"]);
    expect(r.status, r.stderr).toBe(0);
    expect(ssh(p)).toHaveLength(0);
    expect(banrep(p)).toHaveLength(2);
    expect(ipc(p)).toHaveLength(1);
    const log = textoLog(p);
    for (const [serie, csv] of [["TPM", CSV_TPM], ["IBR_3M_EA", CSV_IBR], ["IPC", CSV_IPC]] as const) {
      expect(log).toMatch(new RegExp(`${serie}[^\\n]*sobre armado[^\\n]*bytes=${BLOQUE + Buffer.byteLength(csv)}\\b`));
    }
    expect(estado(p).tpm_ultimo_ok).toBeUndefined();
    expect(estado(p).ipc_ultimo_mes_cargado).toBeUndefined();
    expect(estado(p).ultima_corrida).toBeUndefined();
    expect(existsSync(path.join(p.estado, "estado"))).toBe(false); // ni siquiera se crea el archivo de estado
    expect(readdirSync(p.tmp)).toEqual([]);
  });

  it("--sin-cargar con un exportador que falla sale 3, igual que una corrida normal", async () => {
    const p = preparar({ env: { FALSO_NPX_RC_TPM: "1" } });
    expect((await correr(p.env, ["--sin-cargar"])).status).toBe(3);
    expect(ssh(p)).toHaveLength(0);
  });

  it("un argumento desconocido sale 2 sin tocar nada", async () => {
    const p = preparar();
    const r = await correr(p.env, ["--rapido"]);
    expect(r.status).toBe(2);
    ningunaLlamada(p);
  });
});

describe("series-diarias-mac.sh · configuración (sale 2 sin tocar la red)", () => {
  const BUENA = (p: Prueba) => readFileSync(p.rutaConf, "utf8");

  it("el archivo no existe", async () => {
    const p = preparar();
    const r = await correr({ ...p.env, INV_SERIES_CONF: path.join(p.base, "no-existe.conf") });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/configuración/);
    ningunaLlamada(p);
  });

  for (const modo of [0o644, 0o640, 0o660, 0o604, 0o666, 0o755]) {
    it(`permisos ${modo.toString(8)} (más abiertos que 600)`, async () => {
      const p = preparar({ modoConf: modo });
      const r = await correr(p.env);
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/permisos/);
      ningunaLlamada(p);
    });
  }

  it("permisos 400 (más cerrados que 600) sirven", async () => {
    const p = preparar({ modoConf: 0o400 });
    expect((await correr(p.env)).status).toBe(0);
  });

  it("la configuración es un enlace simbólico", async () => {
    const p = preparar();
    const enlace = path.join(p.base, "enlace.conf");
    symlinkSync(p.rutaConf, enlace);
    expect((await correr({ ...p.env, INV_SERIES_CONF: enlace })).status).toBe(2);
    ningunaLlamada(p);
  });

  for (const clave of ["INV_SSH_DESTINO", "INV_RAIZ_VPS", "INV_CLON_MAC", "INV_SERIES_ESTADO_DIR", "INV_SERIES_LOG"]) {
    it(`falta la clave obligatoria ${clave}`, async () => {
      const p = preparar();
      writeFileSync(p.rutaConf, BUENA(p).split("\n").filter((l) => !l.startsWith(`${clave}=`)).join("\n"));
      const r = await correr(p.env);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain(clave);
      ningunaLlamada(p);
    });
  }

  it("una clave obligatoria vacía cuenta como ausente", async () => {
    const p = preparar();
    writeFileSync(p.rutaConf, BUENA(p).replace("INV_SSH_DESTINO=vps-ficticio", "INV_SSH_DESTINO="));
    expect((await correr(p.env)).status).toBe(2);
    ningunaLlamada(p);
  });

  for (const extra of ["INV_OTRA=algo", "PATH=/tmp/falso", "LD_PRELOAD=/x", "inv_ssh_destino=x", "INV_SSH_DESTINO2=x", "esto no es una asignación", "export INV_VPS_SUDO=si"]) {
    it(`una línea fuera de la lista blanca («${extra}») se rechaza`, async () => {
      const p = preparar();
      writeFileSync(p.rutaConf, `${BUENA(p)}${extra}\n`);
      const r = await correr(p.env);
      expect(r.status).toBe(2);
      ningunaLlamada(p);
    });
  }

  for (const valor of ["a;b", "a$(touch x)", "a`id`", 'a"b', "a'b", "a&b", "a|b", "a>b", "a*b", "a\\b", "a\rb", "ñandú"]) {
    it(`un valor con caracteres fuera de [A-Za-z0-9_./@:~ -] («${JSON.stringify(valor)}») se rechaza`, async () => {
      const p = preparar();
      writeFileSync(p.rutaConf, BUENA(p).replace("INV_SSH_DESTINO=vps-ficticio", `INV_SSH_DESTINO=${valor}`));
      expect((await correr(p.env)).status).toBe(2);
      ningunaLlamada(p);
    });
  }

  it("nunca ejecuta la configuración: una sustitución de comando en un valor o una línea suelta no corre", async () => {
    const p = preparar();
    const marca = path.join(p.base, "ejecutado");
    writeFileSync(p.rutaConf, `${BUENA(p)}$(touch ${marca})\nINV_VPS_SUDO=$(touch ${marca})\n`);
    expect((await correr(p.env)).status).toBe(2);
    expect(existsSync(marca)).toBe(false);
  });

  it("claves repetidas se rechazan (no hay «gana la última»)", async () => {
    const p = preparar();
    writeFileSync(p.rutaConf, `${BUENA(p)}INV_SSH_DESTINO=otro-ficticio\n`);
    expect((await correr(p.env)).status).toBe(2);
    ningunaLlamada(p);
  });

  for (const [reemplazo, motivo] of [
    ["INV_VPS_SUDO=quizas", "INV_VPS_SUDO distinto de si/no"],
    ["INV_SSH_DESTINO=-oProxyCommand", "destino que parece una opción de ssh"],
    ["INV_SSH_DESTINO=usuario@-oProxyCommand", "destino cuya parte tras @ parece una opción de ssh"],
    ["INV_SSH_DESTINO=@-oProxyCommand", "destino vacío antes de @ y con opción tras @"],
    ["INV_SSH_DESTINO=a@b@-oX", "destino con dos @ y una opción al final"],
    ["INV_RAIZ_VPS=srv/relativa", "raíz del VPS no absoluta"],
    ["INV_RAIZ_VPS=/srv/../etc", "raíz del VPS con .."],
    ["INV_RAIZ_VPS=/srv/con espacio", "raíz del VPS con espacio (iría mal al shell remoto)"],
    ["INV_CLON_MAC=relativo/clon", "clon no absoluto"],
    ["INV_CLON_MAC=/tmp/../etc", "clon con .."],
  ] as const) {
    it(`${motivo} sale 2`, async () => {
      const p = preparar();
      const clave = reemplazo.split("=")[0]!;
      const sin = BUENA(p).split("\n").filter((l) => !l.startsWith(`${clave}=`)).join("\n");
      writeFileSync(p.rutaConf, `${sin}\n${reemplazo}\n`);
      expect((await correr(p.env)).status).toBe(2);
      ningunaLlamada(p);
    });
  }

  it("el clon dedicado no existe o no trae armar-sobre.sh: sale 2 con el motivo, sin red", async () => {
    const p = preparar();
    writeFileSync(p.rutaConf, BUENA(p).replace(`INV_CLON_MAC=${p.clon}`, `INV_CLON_MAC=${p.base}/no-hay-clon`));
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/clon/);
    ningunaLlamada(p);
  });

  it("un destino usuario@host normal sirve y se pasa tal cual tras «--»", async () => {
    const p = preparar();
    writeFileSync(p.rutaConf, BUENA(p).replace("INV_SSH_DESTINO=vps-ficticio", "INV_SSH_DESTINO=usuario.ficticio@vps-ficticio.ejemplo.invalid"));
    expect((await correr(p.env)).status).toBe(0);
    for (const l of ssh(p)) expect(l.slice(-3, -1)).toEqual(["--", "usuario.ficticio@vps-ficticio.ejemplo.invalid"]);
  });

  // B-2: la carpeta que contiene la configuración. Una carpeta escribible por grupo u otros deja cambiar la conf (renombrarla,
  // reemplazarla) entre la comprobación y la lectura: se rechaza sin tocar la red.
  for (const modo of [0o770, 0o775, 0o757, 0o707, 0o777, 0o720, 0o702]) {
    it(`B-2: la carpeta de la configuración con modo ${modo.toString(8)} (escribible por grupo u otros) sale 2 sin red`, async () => {
      const p = preparar();
      chmodSync(p.base, modo);
      try {
        const r = await correr(p.env);
        expect(r.status).toBe(2);
        expect(r.stderr).toMatch(/carpeta de la configuración/);
        ningunaLlamada(p);
      } finally {
        chmodSync(p.base, 0o700);
      }
    });
  }

  for (const modo of [0o700, 0o750, 0o755]) {
    it(`B-2: la carpeta de la configuración con modo ${modo.toString(8)} (sin escritura para grupo ni otros) sirve`, async () => {
      const p = preparar();
      chmodSync(p.base, modo);
      try {
        const r = await correr(p.env);
        expect(r.status, r.stderr + textoLog(p)).toBe(0);
      } finally {
        chmodSync(p.base, 0o700);
      }
    });
  }

  it("el clon dedicado con un archivo sin seguimiento (sucio): sale 2 con el motivo, sin red", async () => {
    const p = preparar();
    writeFileSync(path.join(p.clon, "basura.txt"), "x\n");
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/clon[^\n]*limpio/);
    ningunaLlamada(p);
  });

  it("el clon dedicado con un archivo versionado modificado (sucio): sale 2 sin red", async () => {
    const p = preparar();
    writeFileSync(path.join(p.clon, "008-2026-INVERSIONES", "scripts", "produccion-comun.sh"), "# cambiado\n");
    expect((await correr(p.env)).status).toBe(2);
    ningunaLlamada(p);
  });

  it("el clon dedicado que no es un repositorio git: sale 2 con el motivo, sin red", async () => {
    const p = preparar();
    rmSync(path.join(p.clon, ".git"), { recursive: true });
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/git/);
    ningunaLlamada(p);
  });

  it("si git falla (falso que sale 1): sale 2 con el motivo, sin red", async () => {
    const p = preparar();
    const r = await correr(conEjecutablePrimero(p, "git", 'echo "git falso: roto" >&2\nexit 1'));
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/git/);
    ningunaLlamada(p);
  });

  it("el clon limpio pasa y el HEAD corto queda en la PRIMERA línea del log", async () => {
    const p = preparar();
    const head = git(p.clon, ["rev-parse", "--short", "HEAD"]);
    expect(head).toMatch(/^[0-9a-f]{7,}$/);
    expect((await correr(p.env)).status).toBe(0);
    const primera = textoLog(p).split("\n")[0] ?? "";
    expect(primera).toMatch(/INFO inicio: hoy=2026-12-21/);
    expect(primera).toContain(`clon=${head}`);
  });

  it("el clon con un archivo ignorado por git (p. ej. node_modules) sigue contando como limpio", async () => {
    const p = preparar();
    writeFileSync(path.join(p.clon, ".gitignore"), "node_modules/\n");
    git(p.clon, ["add", ".gitignore"]);
    git(p.clon, ["commit", "-q", "-m", "ignorar"]);
    mkdirSync(path.join(p.clon, "node_modules"));
    writeFileSync(path.join(p.clon, "node_modules", "x.js"), "//\n");
    expect((await correr(p.env)).status).toBe(0);
  });

  it("~/ al principio de una ruta se expande con HOME", async () => {
    const p = preparar();
    // HOME es la carpeta base de la prueba: el clon queda dentro, y se escribe con ~/ en la configuración.
    const home = p.base;
    const rel = path.relative(home, p.clon);
    writeFileSync(p.rutaConf, BUENA(p).replace(`INV_CLON_MAC=${p.clon}`, `INV_CLON_MAC=~/${rel}`));
    const r = await correr({ ...p.env, HOME: home });
    expect(r.status, r.stderr + textoLog(p)).toBe(0);
    expect(banrep(p, "TPM")).toHaveLength(1);
  });

  it("node que no es v22: sale 2 con el motivo, sin tocar la red", async () => {
    const p = preparar({ env: { FALSO_NODE_VERSION: "v20.18.0" } });
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/node/i);
    expect(llamadas(p).filter((l) => l[0] !== "node")).toEqual([]);
  });
});

describe("series-diarias-mac.sh · candado de una corrida a la vez", () => {
  const dirCandado = (p: Prueba) => path.join(p.estado, "corrida.candado.d");
  function ponerCandado(p: Prueba, pid: string | null, antiguedadHoras = 0) {
    mkdirSync(dirCandado(p), { recursive: true, mode: 0o700 });
    chmodSync(p.estado, 0o700);
    if (pid !== null) writeFileSync(path.join(dirCandado(p), "pid"), `${pid}\n`);
    const t = new Date(Date.now() - antiguedadHoras * 3600_000);
    utimesSync(dirCandado(p), t, t);
  }
  const pidMuerto = async () => {
    const hijo = spawn("/usr/bin/true");
    await new Promise((ok) => hijo.on("close", ok));
    return String(hijo.pid);
  };

  it("otra corrida viva (pid vivo, reciente): sale 75 sin hacer nada y sin tocar el candado", async () => {
    const p = preparar();
    ponerCandado(p, String(process.pid));
    const r = await correr(p.env);
    expect(r.status).toBe(75);
    ningunaLlamada(p);
    expect(readFileSync(path.join(dirCandado(p), "pid"), "utf8").trim()).toBe(String(process.pid));
  });

  it("candado sin pid legible y reciente: se respeta (puede estar naciendo) → 75", async () => {
    const p = preparar();
    ponerCandado(p, null);
    expect((await correr(p.env)).status).toBe(75);
    ningunaLlamada(p);
  });

  it("candado de un pid muerto: se toma y la corrida sigue; al salir lo libera", async () => {
    const p = preparar();
    ponerCandado(p, await pidMuerto());
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(0);
    expect(ssh(p)).toHaveLength(2);
    expect(existsSync(dirCandado(p))).toBe(false);
    expect(textoLog(p)).toMatch(/candado[^\n]*(viejo|muerto)/i);
  });

  it("candado de más de 6 horas, aunque el pid siga vivo: se toma", async () => {
    const p = preparar();
    ponerCandado(p, String(process.pid), 7);
    const r = await correr(p.env);
    expect(r.status, r.stderr).toBe(0);
    expect(ssh(p)).toHaveLength(2);
    expect(existsSync(dirCandado(p))).toBe(false);
  });

  it("candado sin pid y de más de 6 horas: se toma", async () => {
    const p = preparar();
    ponerCandado(p, null, 7);
    expect((await correr(p.env)).status).toBe(0);
  });

  it("candado de 5 horas con pid vivo: todavía vale (75)", async () => {
    const p = preparar();
    ponerCandado(p, String(process.pid), 5);
    expect((await correr(p.env)).status).toBe(75);
  });

  it("el temporal y el candado se liberan también cuando una serie falla", async () => {
    const p = preparar({ env: { FALSO_NPX_RC_TPM: "1", FALSO_SSH_RC: "1" } });
    expect((await correr(p.env)).status).toBe(3);
    expect(existsSync(dirCandado(p))).toBe(false);
    expect(readdirSync(p.tmp)).toEqual([]);
  });

  it("§3: tomar un candado viejo es atómico: no queda ningún candado-viejo.* ni otro resto en la carpeta de estado", async () => {
    const p = preparar();
    ponerCandado(p, await pidMuerto());
    expect((await correr(p.env)).status).toBe(0);
    expect(readdirSync(p.estado).sort()).toEqual(["estado"]);
  });

  it("§3: candado viejo con un stat que falla (mtime ilegible): cuenta como NO viejo → 75, sin error de aritmética ni tocar el candado", async () => {
    const p = preparar();
    ponerCandado(p, await pidMuerto(), 7); // por edad y por pid sería viejo; sin poder leer su fecha se respeta
    const r = await correr(
      conEjecutablePrimero(
        p,
        "stat",
        'for a in "$@"; do case "$a" in *corrida.candado.d) exit 1 ;; esac; done\nexec /usr/bin/stat "$@"',
      ),
    );
    expect(r.status, r.stderr).toBe(75);
    expect(r.stderr).not.toMatch(/syntax|aritm|operand/i);
    ningunaLlamada(p);
    expect(existsSync(dirCandado(p))).toBe(true);
  });

  it("§3: al salir solo se borra el candado propio: si otra corrida lo tomó (otro pid), queda donde está", async () => {
    const p = preparar();
    // El npx de esta prueba cambia el pid del candado (como si otra corrida lo hubiera tomado por antigüedad) y sigue con el falso.
    const env = conEjecutablePrimero(
      p,
      "npx",
      `printf '%s\\n' 424242 >"${dirCandado(p)}/pid"\nexec "${FALSOS_SERIES}/npx" "$@"`,
    );
    expect((await correr(env)).status).toBe(0);
    expect(existsSync(dirCandado(p))).toBe(true);
    expect(readFileSync(path.join(dirCandado(p), "pid"), "utf8").trim()).toBe("424242");
  });

  it("§3: al salir sí borra el candado cuando el pid escrito es el propio (control)", async () => {
    const p = preparar();
    expect((await correr(p.env)).status).toBe(0);
    expect(existsSync(dirCandado(p))).toBe(false);
  });

  it("la carpeta de estado abierta a otros (más de 700) se rechaza: el script no cambia permisos de carpetas ajenas", async () => {
    const p = preparar();
    mkdirSync(p.estado, { recursive: true });
    chmodSync(p.estado, 0o755);
    const r = await correr(p.env);
    expect(r.status).toBe(2);
    ningunaLlamada(p);
    expect(statSync(p.estado).mode & 0o777).toBe(0o755);
  });
});

describe("series-diarias-mac.sh · el log", () => {
  it("una línea por evento, con hora de Colombia (-0500, aunque TZ sea UTC) y nivel", async () => {
    const p = preparar();
    expect((await correr(p.env)).status).toBe(0);
    const lineas = textoLog(p).split("\n").filter(Boolean);
    expect(lineas.length).toBeGreaterThan(3);
    for (const l of lineas) expect(l).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d-0500 (INFO|AVISO|FALLO) \S/);
  });

  it("nunca imprime valores de series (ni en el log, ni en la salida): solo series, conteos, códigos y fechas", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    const r = await correr(p.env);
    expect(r.status).toBe(0);
    const todo = textoLog(p) + r.stdout + r.stderr + readFileSync(path.join(p.estado, "estado"), "utf8");
    for (const v of VALORES) expect(todo).not.toContain(v);
    expect(todo).toMatch(/TPM/);
  });

  it("de lo que el exportador cuenta por stderr solo pasa texto imprimible, acotado en líneas y en largo", async () => {
    const largo = "x".repeat(2000);
    const err = `${largo}\n\u0007campana\u001b[31mrojo\n${Array.from({ length: 40 }, (_, i) => `linea ${i}`).join("\n")}`;
    const p = preparar({ env: { FALSO_NPX_RC_TPM: "1", FALSO_NPX_ERR_TPM: err } });
    expect((await correr(p.env)).status).toBe(3);
    const log = textoLog(p);
    expect(log).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f]/);
    expect(log).toContain("campana");
    expect(log).toContain("xxxx");
    for (const l of log.split("\n")) expect(l.length).toBeLessThan(500);
    expect(log.split("\n").filter((l) => /\| linea \d+/.test(l)).length).toBe(18); // 20 líneas de stderr: la larga, la de control y 18 más
    expect(log).not.toContain("linea 18");
  });

  it("§7: la última línea de lo que cuenta un exportador, aunque no termine en salto de línea, también queda en el log", async () => {
    const p = preparar({ env: { FALSO_NPX_RC_TPM: "1", FALSO_NPX_ERR_TPM: "❌ BANREP_TIPO · primera línea\nsegunda y última sin salto" } });
    expect((await correr(p.env)).status).toBe(3);
    const log = textoLog(p);
    expect(log).toContain("primera línea");
    expect(log).toContain("segunda y última sin salto");
  });

  it("una sola línea sin salto de línea (lo que cuenta ssh o un exportador) tampoco se pierde", async () => {
    const p = preparar({ env: { FALSO_NPX_RC_IBR_3M_EA: "1", FALSO_NPX_ERR_IBR_3M_EA: "solo esta línea" } });
    expect((await correr(p.env)).status).toBe(3);
    expect(textoLog(p)).toMatch(/IBR_3M_EA \| solo esta línea/);
  });

  it("rotación a 1 MiB: el log lleno pasa a .1 (se reemplaza el .1 anterior) y el nuevo empieza chico", async () => {
    const p = preparar();
    mkdirSync(path.dirname(p.log), { recursive: true });
    writeFileSync(p.log, `${"viejo\n".repeat(200_000)}`); // 1.2 MB
    writeFileSync(`${p.log}.1`, "mas viejo\n");
    const tamano = statSync(p.log).size;
    expect(tamano).toBeGreaterThan(1024 * 1024);
    expect((await correr(p.env)).status).toBe(0);
    expect(statSync(`${p.log}.1`).size).toBe(tamano);
    expect(readFileSync(`${p.log}.1`, "utf8")).not.toContain("mas viejo");
    expect(statSync(p.log).size).toBeLessThan(10_000);
    expect(textoLog(p)).toMatch(/TPM/);
    expect(existsSync(`${p.log}.2`)).toBe(false);
  });

  it("bajo 1 MiB no se rota: el log sigue creciendo", async () => {
    const p = preparar();
    mkdirSync(path.dirname(p.log), { recursive: true });
    writeFileSync(p.log, "anterior\n");
    expect((await correr(p.env)).status).toBe(0);
    expect(existsSync(`${p.log}.1`)).toBe(false);
    expect(textoLog(p).startsWith("anterior\n")).toBe(true);
  });
});

describe("series-diarias-mac.sh · no escribe fuera de lo suyo", () => {
  it("solo toca el estado, el log y su temporal: HOME, el clon y el resto quedan como estaban", async () => {
    const p = preparar({ env: { FALSO_CURL_RC: "0", FALSO_CURL_HTTP: "200" } });
    const clonAntes = readdirSync(p.clon, { recursive: true }).map(String).sort();
    expect((await correr(p.env)).status).toBe(0);
    expect(readdirSync(p.home)).toEqual([]);
    expect(readdirSync(p.tmp)).toEqual([]);
    expect(readdirSync(p.clon, { recursive: true }).map(String).sort()).toEqual(clonAntes);
    const permitidos = new Set(["bin", "registro.txt", "sobres", "clon", "home", "tmp", "estado", "logs", "series-diarias.conf", "anex.xlsx"]);
    expect(readdirSync(p.base).filter((n) => !permitidos.has(n))).toEqual([]);
    expect(readdirSync(p.estado).sort()).toEqual(["estado"]);
    expect(readdirSync(path.dirname(p.log))).toEqual(["series.log"]);
  });
});
