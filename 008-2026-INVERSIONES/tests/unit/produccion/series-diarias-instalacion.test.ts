// La instalación de la carga diaria de las series (D-040) en el Mac: el plist de ejemplo, la configuración de ejemplo y la
// guía del Líder (quien instala; nadie la ejecuta desde el desarrollo). Aquí no se instala ni se carga nada: se revisa el
// TEXTO de los tres archivos, se valida el plist con `plutil -lint` (se salta limpiamente si no hay plutil, p. ej. en el CI
// Linux) y se corre el script real en `--sin-cargar` con los dobles de ./falsos-series-mac/ y la configuración de ejemplo
// con sus marcadores sustituidos. Repo PÚBLICO: los tres archivos solo llevan marcadores (__CLON_MAC__, __HOME__,
// __DESTINO_SSH__, __RAIZ_DEL_VPS__); los valores reales viven en el ESTADO privado de la gestión.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { carpetaTemporal, clonGitLimpio, crearFalsos, entorno, leer008, ruta008 } from "./falsos";

vi.setConfig({ testTimeout: 60_000 });

const PLIST = "docs/despliegue/launchd/com.idc.inv008.series-oficiales.plist.example";
const CONF = "docs/despliegue/series-diarias.conf.example";
const GUIA = "docs/despliegue/launchd/instalar-series-diarias.md";
const SCRIPT = "scripts/series-diarias-mac.sh";
const FALSOS_SERIES = ruta008("tests/unit/produccion/falsos-series-mac");
const PATH_DEL_PLIST = "/opt/homebrew/opt/node@22/bin:/usr/bin:/bin";
const CLAVES_PERMITIDAS_DEL_PLIST = new Set([
  "Label",
  "ProgramArguments",
  "StartCalendarInterval",
  "Hour",
  "Minute",
  "EnvironmentVariables",
  "PATH",
  "INV_SERIES_CONF",
  "WorkingDirectory",
  "StandardOutPath",
  "StandardErrorPath",
  "Umask",
]);
// INV-SPEC-24: la llave de las series va en root, SIN sudo, con `timeout` dentro del `command=` (cierra el bloqueo de los candados con la llave robada). `<N>` es un MARCADOR:
// lo fija el Líder midiendo y la cifra no va al repo. Constantes propias de esta prueba (no se importa nada de la prueba de esperados).
const COMANDO_SERIES = "/usr/bin/timeout -k 30 <N> <raíz-del-vps>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh importar-series";
const LINEA_SERIES = `restrict,command="${COMANDO_SERIES}" <clave pública dedicada>`;
const SECRETOS = /\btoken\b|\bpassw|\bsecret|credential|api[_-]?key|BEGIN [A-Z ]*PRIVATE|ssh-(rsa|ed25519)|\bghp_|DATABASE_URL|INV_[A-Z_]*(KEY|CLAVE|SECRET)/i;
const hayPlutil = spawnSync("plutil", ["-help"], { encoding: "utf8" }).error === undefined;

/** Las claves de la lista blanca del script: lo que `asignar_clave` acepta (se lee del script, no se copia a mano). */
function clavesDelScript(): string[] {
  const texto = leer008(SCRIPT);
  const inicio = texto.indexOf("asignar_clave() {");
  expect(inicio, "no se encontró asignar_clave en el script").toBeGreaterThan(-1);
  const cuerpo = texto.slice(inicio, texto.indexOf("\n}\n", inicio));
  return [...cuerpo.matchAll(/^\s+(INV_[A-Z_]+)\) CFG_[A-Z]+="\$2" ;;$/gm)].map((m) => m[1] as string);
}

/** Las claves asignadas en el ejemplo (líneas que no son comentario). */
function clavesDelEjemplo(texto: string): string[] {
  return texto
    .split("\n")
    .filter((l) => !l.trim().startsWith("#"))
    .flatMap((l) => (/^(INV_[A-Z_]+)=/.exec(l) ? [(/^(INV_[A-Z_]+)=/.exec(l) as RegExpExecArray)[1] as string] : []));
}

const sustituir = (texto: string, valores: Record<string, string>): string =>
  Object.entries(valores).reduce((t, [marcador, valor]) => t.split(marcador).join(valor), texto);

describe("el plist de ejemplo de la tarea diaria del Mac", () => {
  const texto = leer008(PLIST);

  it("trae la etiqueta com.idc.inv008.series-oficiales y corre /bin/bash con el script del clon", () => {
    expect(texto).toMatch(/<key>Label<\/key>\s*<string>com\.idc\.inv008\.series-oficiales<\/string>/);
    expect(texto).toMatch(
      /<key>ProgramArguments<\/key>\s*<array>\s*<string>\/bin\/bash<\/string>\s*<string>__CLON_MAC__\/008-2026-INVERSIONES\/scripts\/series-diarias-mac\.sh<\/string>\s*<\/array>/,
    );
    expect(texto).toMatch(/<key>WorkingDirectory<\/key>\s*<string>__CLON_MAC__<\/string>/);
  });

  it("corre una vez por día a las 10:30 (hora local del Mac, que es la de Colombia): un solo StartCalendarInterval, sin Weekday ni Day", () => {
    expect(texto).toMatch(/<key>StartCalendarInterval<\/key>\s*<dict>\s*<key>Hour<\/key>\s*<integer>10<\/integer>\s*<key>Minute<\/key>\s*<integer>30<\/integer>\s*<\/dict>/);
    expect(texto.match(/<key>StartCalendarInterval<\/key>/g)).toHaveLength(1);
    expect(texto).not.toMatch(/<key>(Weekday|Day|Month)<\/key>/);
  });

  it("no corre al cargarse ni se reinicia sola: sin RunAtLoad, sin KeepAlive, sin StartInterval ni ThrottleInterval", () => {
    expect(texto).not.toMatch(/RunAtLoad|KeepAlive|StartInterval|ThrottleInterval|WatchPaths|QueueDirectories/);
  });

  it("el entorno es SOLO el PATH de node 22 (exacto) y la ruta de la configuración", () => {
    const entornoPlist = /<key>EnvironmentVariables<\/key>\s*<dict>([\s\S]*?)<\/dict>/.exec(texto);
    expect(entornoPlist, "falta EnvironmentVariables").not.toBeNull();
    const dentro = (entornoPlist as RegExpExecArray)[1] as string;
    expect([...dentro.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1])).toEqual(["PATH", "INV_SERIES_CONF"]);
    expect(dentro).toMatch(new RegExp(`<key>PATH</key>\\s*<string>${PATH_DEL_PLIST}</string>`));
    expect(dentro).toMatch(/<key>INV_SERIES_CONF<\/key>\s*<string>__HOME__\/\.config\/inv-008\/series-diarias\.conf<\/string>/);
  });

  it("B-6: Umask 63 (0o077 en decimal): los logs que crea launchd (.out.log y .err.log) quedan 600, no 644", () => {
    expect(texto).toMatch(/<key>Umask<\/key>\s*<integer>63<\/integer>/);
    expect(texto.match(/<key>Umask<\/key>/g)).toHaveLength(1);
  });

  it("B-6: el PATH no trae /usr/sbin ni /sbin (no hacen falta) ni ninguna carpeta fuera de node 22, /usr/bin y /bin", () => {
    const path_ = /<key>PATH<\/key>\s*<string>([^<]*)<\/string>/.exec(texto);
    expect(path_).not.toBeNull();
    expect((path_ as RegExpExecArray)[1]).toBe("/opt/homebrew/opt/node@22/bin:/usr/bin:/bin");
    expect(texto).not.toMatch(/\/usr\/sbin|:\/sbin/);
  });

  it("el log de launchd va bajo ~/Library/Logs/inv-008/ (salida y error)", () => {
    expect(texto).toMatch(/<key>StandardOutPath<\/key>\s*<string>__HOME__\/Library\/Logs\/inv-008\/[A-Za-z0-9._-]+<\/string>/);
    expect(texto).toMatch(/<key>StandardErrorPath<\/key>\s*<string>__HOME__\/Library\/Logs\/inv-008\/[A-Za-z0-9._-]+<\/string>/);
  });

  it("solo usa las claves previstas y no trae ningún secreto, ruta privada, host ni usuario", () => {
    const claves = [...texto.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1] as string);
    expect(claves.filter((c) => !CLAVES_PERMITIDAS_DEL_PLIST.has(c))).toEqual([]);
    expect(texto).not.toMatch(SECRETOS);
    expect(texto).not.toMatch(/\/Users\/|\/root\b|\b\d{1,3}(\.\d{1,3}){3}\b|[A-Za-z0-9._-]+@[A-Za-z]/);
  });

  it("los comentarios XML no contienen «--» (sería XML inválido)", () => {
    for (const c of texto.matchAll(/<!--([\s\S]*?)-->/g)) expect((c[1] as string).includes("--"), c[1]).toBe(false);
  });

  it.skipIf(!hayPlutil)("con los marcadores sustituidos pasa `plutil -lint` y sale lo esperado al convertirlo a JSON", () => {
    const dir = carpetaTemporal("plist");
    const ruta = path.join(dir, "com.idc.inv008.series-oficiales.plist");
    writeFileSync(ruta, sustituir(texto, { __CLON_MAC__: path.join(dir, "clon"), __HOME__: path.join(dir, "home") }));
    const lint = spawnSync("plutil", ["-lint", ruta], { encoding: "utf8" });
    expect(lint.status, lint.stdout + lint.stderr).toBe(0);
    const json = spawnSync("plutil", ["-convert", "json", "-o", "-", ruta], { encoding: "utf8" });
    expect(json.status, json.stderr).toBe(0);
    const p = JSON.parse(json.stdout) as Record<string, unknown>;
    expect(p.Label).toBe("com.idc.inv008.series-oficiales");
    expect(p.StartCalendarInterval).toEqual({ Hour: 10, Minute: 30 });
    expect(p.RunAtLoad).toBeUndefined();
    expect(p.KeepAlive).toBeUndefined();
    expect(p.Umask).toBe(63);
    expect(Object.keys(p.EnvironmentVariables as object).sort()).toEqual(["INV_SERIES_CONF", "PATH"]);
    expect((p.EnvironmentVariables as Record<string, string>).PATH).toBe(PATH_DEL_PLIST);
    expect(p.ProgramArguments).toEqual(["/bin/bash", path.join(dir, "clon", "008-2026-INVERSIONES", "scripts", "series-diarias-mac.sh")]);
    expect(p.WorkingDirectory).toBe(path.join(dir, "clon"));
  });

  it("control negativo: un plist con RunAtLoad o con un PATH distinto no pasaría las comprobaciones de texto", () => {
    const conRunAtLoad = texto.replace("<key>Label</key>", "<key>RunAtLoad</key><true/><key>Label</key>");
    expect(conRunAtLoad).toMatch(/RunAtLoad/);
    expect(texto.replace(PATH_DEL_PLIST, `${PATH_DEL_PLIST}:/usr/local/bin`)).not.toContain(`<string>${PATH_DEL_PLIST}</string>`);
    expect("<key>password</key>").toMatch(SECRETOS);
    expect("<key>API_KEY</key>").toMatch(SECRETOS);
  });
});

describe("la configuración de ejemplo (series-diarias.conf.example)", () => {
  const texto = leer008(CONF);

  it("control: la lista blanca se extrae del script (seis claves)", () => {
    expect(clavesDelScript().sort()).toEqual(["INV_CLON_MAC", "INV_RAIZ_VPS", "INV_SERIES_ESTADO_DIR", "INV_SERIES_LOG", "INV_SSH_DESTINO", "INV_VPS_SUDO"]);
  });

  it("sus claves son EXACTAMENTE las de la lista blanca del script, cada una una sola vez", () => {
    expect(clavesDelEjemplo(texto).sort()).toEqual(clavesDelScript().sort());
  });

  it("dice que va fuera del repo con modo 600 y cuáles claves son obligatorias (INV_VPS_SUDO no)", () => {
    expect(texto).toMatch(/modo 600/);
    expect(texto).toMatch(/fuera del repo/i);
    expect(texto).toMatch(/obligatori/i);
    expect(texto).toMatch(/INV_VPS_SUDO[^\n]*(si|no)/);
  });

  // INV-SPEC-24 F3: la clave del destino de ssh es la DEDICADA de «Antes de instalar» (no la de la prueba de restauración) y INV_VPS_SUDO se aclara: con la llave de root va `no`.
  /** El bloque de comentarios (líneas `#` seguidas) que está justo encima de la asignación de `clave`. */
  const comentarioDe = (t: string, clave: string): string => {
    const lineas = t.split("\n");
    const i = lineas.findIndex((l) => l.startsWith(`${clave}=`));
    expect(i, `no se encontró ${clave}= en la plantilla`).toBeGreaterThan(-1);
    const bloque: string[] = [];
    for (let k = i - 1; k >= 0 && lineas[k]!.startsWith("#"); k--) bloque.unshift(lineas[k]!);
    return bloque.join("\n");
  };
  const violaDestino = (bloque: string): string[] => {
    const f: string[] = [];
    if (/la misma/i.test(bloque)) f.push("dice «la misma» (que la prueba de restauración)");
    if (!/dedicada/i.test(bloque)) f.push("no dice «dedicada»");
    if (!/Antes de instalar/.test(bloque)) f.push("no remite a «Antes de instalar»");
    if (!/\bNO\b[^\n]*prueba de restauración/.test(bloque)) f.push("no dice que NO es la de la prueba de restauración");
    return f;
  };
  const violaSudo = (bloque: string): string[] => {
    const f: string[] = [];
    if (!/con la llave de root va `no`/.test(bloque)) f.push("no dice que con la llave de root va `no`");
    if (!/`si`[^\n]*no tiene efecto[^\n]*command=/.test(bloque)) f.push("no dice que `si` no tiene efecto con command= forzado");
    return f;
  };
  const DESTINO_VIEJO = "# OBLIGATORIA · destino de ssh con clave sin passphrase (la misma que usa la prueba de restauración).";
  const DESTINO_NUEVO = "# OBLIGATORIA · destino de ssh con la clave DEDICADA de «Antes de instalar» (la de instalar-series-diarias.md), NO la de la prueba de restauración.";
  const SUDO_VIEJO = "# OPCIONAL · si | no (por omisión no): si | no antepone «sudo -n» al comando remoto.";
  const SUDO_NUEVO = "# OPCIONAL · si | no (por omisión no): con la llave de root va `no`; `si` antepone `sudo -n` y no tiene efecto con command= forzado.";

  it("INV_SSH_DESTINO: el comentario dice que es la clave DEDICADA de «Antes de instalar» y que NO es la de la prueba de restauración (nunca «la misma»)", () => {
    expect(violaDestino(comentarioDe(texto, "INV_SSH_DESTINO"))).toEqual([]);
  });

  it("INV_VPS_SUDO: el comentario dice que con la llave de root va `no` y que `si` no tiene efecto con command= forzado", () => {
    expect(violaSudo(comentarioDe(texto, "INV_VPS_SUDO"))).toEqual([]);
  });

  it("control negativo de los comentarios de la plantilla: el texto viejo falla, el corregido en memoria pasa; con el comentario real cambiado por el viejo también falla", () => {
    expect(violaDestino(DESTINO_VIEJO).length).toBeGreaterThanOrEqual(3);
    expect(violaDestino(DESTINO_NUEVO)).toEqual([]);
    expect(violaSudo(SUDO_VIEJO).length).toBe(2);
    expect(violaSudo(SUDO_NUEVO)).toEqual([]);
    // sobre el texto real: se pone el comentario viejo en lugar del real y la regla lo rechaza
    const conViejoDestino = texto.replace(comentarioDe(texto, "INV_SSH_DESTINO"), DESTINO_VIEJO);
    const conViejoSudo = texto.replace(comentarioDe(texto, "INV_VPS_SUDO"), SUDO_VIEJO);
    expect(violaDestino(comentarioDe(conViejoDestino, "INV_SSH_DESTINO")).length).toBeGreaterThan(0);
    expect(violaSudo(comentarioDe(conViejoSudo, "INV_VPS_SUDO")).length).toBeGreaterThan(0);
  });

  it("solo trae marcadores: ningún valor real, host, ruta del VPS ni secreto", () => {
    const asignaciones = texto.split("\n").filter((l) => /^INV_[A-Z_]+=/.test(l));
    const marcadores = ["__DESTINO_SSH__", "/__RAIZ_DEL_VPS__", "__CLON_MAC__", "__HOME__"];
    for (const a of asignaciones) {
      const valor = a.slice(a.indexOf("=") + 1);
      if (valor === "no" || valor === "si") continue;
      expect(marcadores.some((m) => valor.includes(m)), a).toBe(true);
    }
    expect(texto).not.toMatch(SECRETOS);
    expect(texto).not.toMatch(/\/Users\/|\/root\b|\b\d{1,3}(\.\d{1,3}){3}\b/);
  });

  it("con los marcadores sustituidos pasa la validación del propio script (`--sin-cargar`, con dobles): sale 0 y no abre ssh", async () => {
    const base = carpetaTemporal("series-conf");
    const falsos = crearFalsos(base);
    const clon = path.join(base, "clon");
    const scripts = path.join(clon, "008-2026-INVERSIONES", "scripts");
    mkdirSync(scripts, { recursive: true });
    for (const nombre of ["armar-sobre.sh", "produccion-comun.sh"]) {
      copyFileSync(ruta008(`scripts/${nombre}`), path.join(scripts, nombre));
      chmodSync(path.join(scripts, nombre), 0o755);
    }
    clonGitLimpio(clon); // el script exige un clon limpio
    chmodSync(base, 0o700); // la carpeta de la configuración: sin escritura para grupo ni otros
    const [home, tmp, sobres] = ["home", "tmp", "sobres"].map((n) => {
      mkdirSync(path.join(base, n), { recursive: true });
      return path.join(base, n);
    }) as [string, string, string];
    const rutaConf = path.join(base, "series-diarias.conf");
    writeFileSync(rutaConf, sustituir(texto, { "/__RAIZ_DEL_VPS__": "/srv/ficticio", __DESTINO_SSH__: "vps-ficticio", __CLON_MAC__: clon, __HOME__: home }));
    chmodSync(rutaConf, 0o600);
    const cuerpo = path.join(base, "anex.xlsx");
    writeFileSync(cuerpo, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100, "x")]));
    const env = entorno(falsos, {
      PATH: `${falsos.bin}:${FALSOS_SERIES}:${process.env.PATH ?? ""}`,
      HOME: home,
      TMPDIR: tmp,
      FALSO_SERIES_DIR: sobres,
      INV_SERIES_CONF: rutaConf,
      INV_HOY: "2026-12-21",
      FALSO_CURL_RC: "22",
      FALSO_CURL_HTTP: "404",
      FALSO_CURL_BODY: cuerpo,
    });
    const r = await new Promise<{ status: number | null; stdout: string; stderr: string }>((ok, fallo) => {
      const hijo = spawn("/bin/bash", [ruta008(SCRIPT), "--sin-cargar"], { env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      hijo.stdout.on("data", (c: Buffer) => (stdout += c));
      hijo.stderr.on("data", (c: Buffer) => (stderr += c));
      hijo.on("error", fallo);
      hijo.on("close", (status) => ok({ status, stdout, stderr }));
    });
    expect(r.status, r.stderr).toBe(0);
    expect(falsos.llamadas().filter((l) => l[0] === "ssh")).toEqual([]);
    const log = readFileSync(path.join(home, "Library", "Logs", "inv-008", "series-diarias.log"), "utf8");
    expect(log).toContain("fin: todo bien");
    expect(log.split("\n")[0]).toMatch(/inicio: hoy=2026-12-21 sin_cargar=1 clon=[0-9a-f]{7,}/);
  });
});

describe("la guía de instalación (instalar-series-diarias.md)", () => {
  const texto = leer008(GUIA);

  it("dice que la instala el Líder y que nadie la ejecuta desde el desarrollo", () => {
    expect(texto).toMatch(/Líder de Fábrica/);
    expect(texto).toMatch(/nadie la ejecuta desde el desarrollo/i);
  });

  it("el clon dedicado va fijo en un sha verde de main, con `npm ci`, y dice qué comprobar", () => {
    expect(texto).toMatch(/clon dedicado/);
    expect(texto).toMatch(/sha verde de `main`/);
    expect(texto).toContain("npm ci");
    expect(texto).toMatch(/git -C "\$CLON" checkout --detach <sha verde de main>/);
    expect(texto).toMatch(/node --version[^\n]*v22|v22[^\n]*node --version/);
  });

  it("M-1: «Antes de instalar (condiciones)»: D-040 lo hacen cumplir el script y los textos, NO el servidor; clave SSH dedicada con la línea EXACTA restrict,command con `timeout` en authorized_keys de root, sin sudo; no lo hace este PR", () => {
    const i = texto.indexOf("## Antes de instalar (condiciones)");
    expect(i, "falta la sección «Antes de instalar (condiciones)»").toBeGreaterThan(-1);
    const sig = texto.indexOf("\n## ", i + 5);
    const seccion = texto.slice(i, sig === -1 ? undefined : sig);
    expect(seccion).toMatch(/D-040[^\n]*solo `importar-series`[^\n]*(script|texto)/);
    expect(seccion).toMatch(/no el servidor/);
    expect(seccion).toMatch(/clave SSH dedicada/);
    expect(seccion).toContain("authorized_keys");
    // la línea exacta, completa y sola en su renglón (no una línea que la contenga entre otras cosas)
    expect(seccion.split("\n").map((l) => l.trim())).toContain(LINEA_SERIES);
    expect(seccion).toContain(LINEA_SERIES);
    // la llave va en root y SIN sudo: ni variante con `sudo -n`, ni sudoers, ni NOPASSWD; INV_VPS_SUDO=no
    expect(seccion).not.toMatch(/sudoers|NOPASSWD|sudo -n/);
    expect(seccion).toMatch(/INV_VPS_SUDO=no/);
    expect(seccion).toMatch(/authorized_keys[^\n]*\broot\b|\broot\b[^\n]*authorized_keys/);
    expect(seccion).toMatch(/clave de la prueba de restauración[^\n]*sin restricción/);
    expect(seccion).toMatch(/otros comandos de la vía B/);
    expect(seccion).toMatch(/NO la hace este PR/);
    // La sección va ANTES de la instalación (antes del clon, sección 1).
    expect(i).toBeLessThan(texto.indexOf("## 1. Clon dedicado"));
  });

  it("SPEC-24 · la línea de authorized_keys lleva `timeout` con `<N>` como MARCADOR (sin cifra), sin sudo y sin from=; en ninguna parte de la guía hay una línea command= de otra forma", () => {
    expect(texto).not.toMatch(/timeout -k 30 \d+/);
    expect(texto).not.toMatch(/restrict,[^\n]*from=|command=[^\n]*from=|from="/);
    expect(texto).not.toMatch(/command="[^"]*sudo/);
    const comandos = [...texto.matchAll(/command="([^"]*)"/g)].map((m) => m[1]!).filter((c) => c.includes("cargar-prod.sh"));
    expect(comandos.length).toBeGreaterThanOrEqual(1);
    for (const c of comandos) expect(c).toBe(COMANDO_SERIES);
    // control negativo: con una cifra en lugar de `<N>` la regla de «sin cifra» se dispara
    expect(LINEA_SERIES.replace("<N>", "600")).toMatch(/timeout -k 30 \d+/);
    expect(LINEA_SERIES).not.toMatch(/timeout -k 30 \d+/);
  });

  it("SPEC-24 · remisión: la sección enlaza `instalar-esperados-diarios.md` y trae las tres ideas cortas (signos <> al reemplazar; `-k 30` solo respalda a bash y la trampa de TERM cierra el contenedor; árbol y archivos de root); NO copia los párrafos largos", () => {
    const i = texto.indexOf("## Antes de instalar (condiciones)");
    expect(i).toBeGreaterThan(-1);
    const sig = texto.indexOf("\n## ", i + 5);
    const seccion = texto.slice(i, sig === -1 ? undefined : sig);
    expect(seccion).toContain("instalar-esperados-diarios.md");
    expect(seccion).toMatch(/reemplace[^\n]*<N>[^\n]*<raíz-del-vps>[^\n]*(con los signos|incluidos los signos)[^\n]*`?<>`?[^\n]*antes de pegar la línea/i);
    expect(seccion).toMatch(/-k 30`?[^\n]*(solo|únicamente) respalda[^\n]*bash/i);
    expect(seccion).toMatch(/lo que cierra el contenedor es la trampa de TERM/);
    expect(seccion).toMatch(/árbol[^\n]*\broot\b/i);
    expect(seccion).toMatch(/archivos de `?008-2026-INVERSIONES`?[^\n]*\broot\b/);
    // los párrafos largos viven en la guía de esperados: aquí no se copian
    expect(texto).not.toMatch(/namei -l|find <raíz-del-vps>|trap 'terminar TERM'/);
  });

  // F7 (decisión del Líder, 22-12): la guía NO exige ni nombra `PermitRootLogin`: la restricción va POR LLAVE (`restrict,command=`). Se vigila el CUERPO; las líneas de pie `> v…` son historial.
  const sinPie = (t: string): string =>
    t
      .split("\n")
      .filter((l) => !l.startsWith("> v"))
      .join("\n");
  const PROHIBIDO_DE_SSHD = /PermitRootLogin|forced-commands-only|prohibit-password|Prefiera/;
  const violaSshd = (t: string): string[] => sinPie(t).split("\n").filter((l) => PROHIBIDO_DE_SSHD.test(l));

  it("SPEC-24 · F7: el cuerpo de la guía no menciona `PermitRootLogin`, `forced-commands-only`, `prohibit-password` ni «Prefiera»", () => {
    expect(violaSshd(texto), "líneas de la guía que tocan PermitRootLogin").toEqual([]);
  });

  it("SPEC-24 · F7 · control negativo y mutante: un cuerpo que lo trae falla la regla; uno sin ello, o con ello solo en un pie `> v…`, pasa", () => {
    expect(violaSshd("# Guía\nEn sshd, `PermitRootLogin` va en `forced-commands-only`.\n")).toHaveLength(1);
    expect(violaSshd("# Guía\nPrefiera `forced-commands-only`.\n")).toHaveLength(1);
    expect(violaSshd("# Guía\nSe acepta `prohibit-password`.\n")).toHaveLength(1);
    expect(violaSshd("# Guía\nLa restricción va por llave: `restrict,command=`.\n")).toEqual([]);
    expect(violaSshd("# Guía\ncuerpo\n---\n> v1.2 · `forced-commands-only` ya no se pide\n")).toEqual([]);
    const enCuerpo = texto.replace("## 1. Clon dedicado", "- En sshd, PermitRootLogin va en forced-commands-only.\n\n## 1. Clon dedicado");
    expect(enCuerpo).not.toBe(texto);
    expect(violaSshd(enCuerpo).length).toBeGreaterThan(0);
  });

  /** El punto 5 de «Antes de instalar» («En el Mac»): su línea y las que cuelgan de ella (sangradas o en blanco). */
  const punto5 = (t: string): string => {
    const lineas = t.split("\n");
    const i = lineas.findIndex((l) => l.startsWith("5. **En el Mac.**"));
    expect(i, "falta el punto «5. **En el Mac.**»").toBeGreaterThan(-1);
    const bloque = [lineas[i]!];
    for (let k = i + 1; k < lineas.length && (lineas[k] === "" || lineas[k]!.startsWith(" ")); k++) bloque.push(lineas[k]!);
    return bloque.join("\n");
  };
  const violaPunto5 = (p: string): string[] => (/\bUser root\b/.test(p) ? [] : ["el alias no dice `User root` (el destino de ssh es root)"]);

  it("SPEC-24 · punto 5 («En el Mac»): el destino de ssh es root, con un alias de `~/.ssh/config` que lleva `User root`", () => {
    expect(violaPunto5(punto5(texto))).toEqual([]);
    expect(punto5(texto)).toMatch(/IdentitiesOnly yes/);
  });

  it("SPEC-24 · control negativo del punto 5: sin `User root` falla; con él pasa; el texto real sin él falla", () => {
    const p = punto5(texto);
    expect(violaPunto5("5. **En el Mac.** El destino de `ssh` puede ser un alias que fije esa clave dedicada (`IdentityFile`, `IdentitiesOnly yes`).")).toHaveLength(1);
    expect(violaPunto5("5. **En el Mac.** El destino de `ssh` es root: alias con `User root` e `IdentitiesOnly yes`.")).toEqual([]);
    expect(violaPunto5(p.split("User root").join("User otro"))).toHaveLength(1);
  });

  it("M-2: `npm ci --ignore-scripts` en el clon (no está probado que no haga falta un postinstall; `npx --no-install tsx --version` y la prueba en seco lo confirman); el clon limpio y en un sha verde", () => {
    expect(texto).toContain("npm ci --ignore-scripts");
    expect(texto).not.toMatch(/npm ci(?! --ignore-scripts)/);
    expect(texto).toMatch(/[Nn]o está probado que el proyecto no necesite un postinstall/);
    expect(texto).toContain("npx --no-install tsx --version");
    expect(texto).toMatch(/clon[^\n]*(limpio)[^\n]*sha verde de `main`|sha verde de `main`[^\n]*limpio/);
    expect(texto).toMatch(/exige[^\n]*clon[^\n]*limpio|clon[^\n]*limpio[^\n]*exige|git status --porcelain/);
  });

  it("B-2: mkdir -p y luego chmod 700 de ~/.config/inv-008, la carpeta de estado y ~/Library/Logs/inv-008", () => {
    expect(texto).toMatch(/mkdir -p[^\n]*\.config\/inv-008/);
    expect(texto).toMatch(/chmod 700[^\n]*\.config\/inv-008/);
    expect(texto).toMatch(/chmod 700[^\n]*Library\/Logs\/inv-008/);
    expect(texto).toMatch(/chmod 700[^\n]*(\.local\/state\/inv-008-series|INV_SERIES_ESTADO_DIR)/);
    expect(texto).toMatch(/escribible por grupo u otros/);
  });

  it("B-4: un ssh colgado bloquea las corridas siguientes (launchd no lanza otra instancia del mismo label) y solo avisa el vigía a los 7 días; cómo detectarlo", () => {
    expect(texto).toMatch(/ssh[^\n]*colgado/);
    expect(texto).toMatch(/launchd no lanza otra instancia/);
    expect(texto).toMatch(/vigía[^\n]*7 días/);
    expect(texto).toMatch(/launchctl print[^\n]*(state|last exit code|pid)/);
  });

  it("B-9: BanRep se consulta todos los días aunque la serie esté al día, sin enfriamiento tras un 403 o 429 (decisión declarada)", () => {
    expect(texto).toMatch(/BanRep se consulta todos los días/);
    expect(texto).toMatch(/sin enfriamiento/);
    expect(texto).toMatch(/403[^\n]*429/);
  });

  it("con BanRep atrasado más del umbral el exportador sale 3 y no se carga: FALLO en el log", () => {
    expect(texto).toMatch(/atrasad[ao][^\n]*umbral[^\n]*(sale 3|salida 3|rc=3)/);
    expect(texto).toMatch(/no se carga[^\n]*FALLO|FALLO[^\n]*no se carga/);
  });

  it("IPC: un 404 es informativo siempre; si persiste pasado el día 20 del mes, revisar el nombre del anexo (la escalada es decisión del Líder)", () => {
    expect(texto).toMatch(/404[^\n]*informativ/);
    expect(texto).toMatch(/día 20/);
    expect(texto).toMatch(/nombre del anexo/);
    expect(texto).toMatch(/decisión de escalada[^\n]*Líder|escalada[^\n]*decisión del Líder/);
  });

  it("M-3: el log solo trae el código y los conteos de la salida remota (no la copia)", () => {
    expect(texto).toMatch(/salida (remota|del servidor)[^\n]*(código|rc)[^\n]*(conteo|número de líneas)/);
    expect(texto).not.toMatch(/El log nunca imprime valores de las series: solo series, conteos, códigos de salida y fechas\./);
  });

  it("rc=3 de la carga es «terminó con avisos: revisar si entró todo»: no se anota la serie y se reintenta mañana", () => {
    expect(texto).toMatch(/revisar si entró todo/);
    expect(texto).toMatch(/no se anota/);
    expect(texto).not.toMatch(/los datos entraron/);
  });

  it("el PATH de la prueba en seco es el del plist (sin /usr/sbin ni /sbin)", () => {
    expect(texto).toContain("export PATH=/opt/homebrew/opt/node@22/bin:/usr/bin:/bin\n");
    expect(texto).not.toMatch(/\/usr\/sbin|:\/sbin/);
  });

  it("las mayúsculas tras punto: ninguna oración de la guía empieza en minúscula tras un punto final (salvo abreviaturas y código)", () => {
    const sinCodigo = texto.replace(/```[\s\S]*?```/g, "").replace(/`[^`]*`/g, "X");
    expect(sinCodigo.match(/[a-záéíóú)]\. [a-záéíóú]/g)?.filter((m) => !/p\. ej|etc\. /.test(m)) ?? []).toEqual([]);
  });

  it("la configuración se crea desde el ejemplo con modo 600 y los marcadores se llenan con los valores del ESTADO privado", () => {
    expect(texto).toContain("docs/despliegue/series-diarias.conf.example");
    expect(texto).toMatch(/chmod 600/);
    expect(texto).toMatch(/ESTADO privado/);
    expect(texto).toContain("<destino-ssh>");
    expect(texto).toContain("<raíz-del-vps>");
  });

  it("la prueba en seco es `series-diarias-mac.sh --sin-cargar` y dice qué debe verse", () => {
    expect(texto).toMatch(/series-diarias-mac\.sh --sin-cargar/);
    expect(texto).toContain("fin: todo bien");
    expect(texto).toMatch(/salida 0/);
  });

  it("el plist se genera con `sed` en ~/Library/LaunchAgents y se valida con `plutil -lint`", () => {
    expect(texto).toMatch(/\bsed\b[^\n]*__CLON_MAC__/);
    expect(texto).toMatch(/\bsed\b[^\n]*__HOME__|__HOME__[^\n]*\bsed\b|-e 's\|__HOME__\|/);
    expect(texto).toContain("Library/LaunchAgents/com.idc.inv008.series-oficiales.plist");
    expect(texto).toContain("plutil -lint");
    expect(texto).toMatch(/mkdir -p[^\n]*Library\/Logs\/inv-008/);
  });

  it("se instala con `launchctl bootstrap gui/$(id -u)`, se dispara una vez con `launchctl kickstart` y se desinstala con `launchctl bootout`", () => {
    expect(texto).toMatch(/launchctl bootstrap gui\/\$\(id -u\) \S*com\.idc\.inv008\.series-oficiales\.plist/);
    expect(texto).toMatch(/launchctl kickstart[^\n]*gui\/\$\(id -u\)\/com\.idc\.inv008\.series-oficiales/);
    expect(texto).toMatch(/launchctl bootout gui\/\$\(id -u\)[^\n]*com\.idc\.inv008\.series-oficiales/);
  });

  it("dice dónde mirar el log (el del script y los de launchd) y cómo actualizar el clon a otro sha", () => {
    expect(texto).toMatch(/Library\/Logs\/inv-008\/series-diarias\.log/);
    expect(texto).toMatch(/series-oficiales\.(out|err)\.log/);
    expect(texto).toMatch(/Actualizar el clon/);
    expect(texto).toMatch(/otro sha/);
  });

  it("trae la tabla de salidas 0 / 3 / 2 / 75 del script", () => {
    for (const rc of ["0", "3", "2", "75"]) expect(texto, `salida ${rc}`).toMatch(new RegExp(`^\\| ${rc} \\|`, "m"));
  });

  it("advierte: BanRep caído (BANREP_TIPO), el filtro de Cerebro (009), la clave SSH sin passphrase y la decisión D-040", () => {
    expect(texto).toContain("BANREP_TIPO");
    expect(texto).toMatch(/no insiste/);
    expect(texto).toMatch(/009/);
    expect(texto).toContain("008|inv|inversion");
    expect(texto).toMatch(/no se toca/);
    expect(texto).toMatch(/sin passphrase/);
    expect(texto).toMatch(/sin agente/);
    expect(texto).toMatch(/prueba de restauración/);
    expect(texto).not.toMatch(/es \*\*la que ya usa la prueba de restauración\*\*/);
    expect(texto).toContain("D-040");
    expect(texto).toMatch(/solo `importar-series`/);
  });

  it("repo público: sin usuarios, hosts, IPs ni rutas absolutas del Mac o del VPS, y sin la palabra «Funcionalidades:»", () => {
    expect(texto).not.toMatch(/\/Users\/|\/root\b|\/srv\/|\b\d{1,3}(\.\d{1,3}){3}\b/);
    expect(texto).not.toContain("Funcionalidades:");
    expect(leer008(PLIST)).not.toContain("Funcionalidades:");
    expect(leer008(CONF)).not.toContain("Funcionalidades:");
  });
});

describe("launchctl solo existe en la guía: nunca en un script", () => {
  const scripts = readdirSync(ruta008("scripts"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(sh|ts|mjs)$/.test(e.name))
    .map((e) => path.join(e.parentPath, e.name));

  it("revisa los scripts (si la lista quedara vacía, el candado no serviría)", () => {
    expect(scripts.length).toBeGreaterThan(20);
    expect(scripts.map((s) => path.basename(s))).toContain("series-diarias-mac.sh");
  });

  it("ningún archivo de scripts/ menciona `launchctl bootstrap|kickstart|bootout|load|unload`", () => {
    const culpables = scripts.filter((s) => /launchctl\s+(bootstrap|kickstart|bootout|load|unload|enable|submit)/.test(readFileSync(s, "utf8")));
    expect(culpables.map((s) => path.relative(ruta008("scripts"), s))).toEqual([]);
  });

  it("control positivo: la guía sí los trae", () => {
    expect(/launchctl\s+(bootstrap|kickstart|bootout)/.test(leer008(GUIA))).toBe(true);
  });
});
