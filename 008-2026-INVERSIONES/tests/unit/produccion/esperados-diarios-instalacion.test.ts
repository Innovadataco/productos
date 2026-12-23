// La instalación del puente diario de recalcular-esperados (INV-SPEC-23, D-043) en el Mac: el plist de ejemplo, la configuración de ejemplo y la guía del Líder
// (quien instala; nadie la ejecuta desde el desarrollo). Aquí no se instala ni se carga nada: se revisa el TEXTO de los tres archivos, se valida el plist con
// `plutil -lint` (se salta limpiamente si no hay plutil, p. ej. en el CI Linux) y se corre el script real en `--solo-seco` con los falsos de ssh y la configuración de
// ejemplo con sus marcadores sustituidos. Repo PÚBLICO: los archivos solo llevan marcadores (__CLON_MAC__, __HOME__, __DESTINO_SSH__, /__RAIZ_DEL_VPS__,
// __CORREO_DEL_DUENO__); los valores reales viven en el ESTADO privado de la gestión. Mismo patrón que series-diarias-instalacion.test.ts.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { carpetaTemporal, leer008, ruta008 } from "./falsos";
import { CORREO, DESTINO, RAIZ, SIN_CAMBIOS, correr, preparar, salidaSeco, salidas, ssh, textoLog } from "./esperados-diarios-apoyo";

vi.setConfig({ testTimeout: 60_000 });

const PLIST = "docs/despliegue/launchd/com.idc.inv008.esperados-diarios.plist.example";
const CONF = "docs/despliegue/esperados-diarios.conf.example";
const GUIA = "docs/despliegue/launchd/instalar-esperados-diarios.md";
const SCRIPT = "scripts/esperados-diarios-mac.sh";
const ETIQUETA = "com.idc.inv008.esperados-diarios";
const PATH_DEL_PLIST = "/usr/bin:/bin"; // el script no usa node: solo ssh, git y herramientas del sistema
const CLAVES_PERMITIDAS_DEL_PLIST = new Set(["Label", "ProgramArguments", "StartCalendarInterval", "Hour", "Minute", "EnvironmentVariables", "PATH", "INV_ESPERADOS_CONF", "WorkingDirectory", "StandardOutPath", "StandardErrorPath", "Umask"]);
const SECRETOS = /\btoken\b|\bpassw|\bsecret|credential|api[_-]?key|BEGIN [A-Z ]*PRIVATE|ssh-(rsa|ed25519)|\bghp_|DATABASE_URL|INV_[A-Z_]*(KEY|CLAVE|SECRET)/i;
const hayPlutil = spawnSync("plutil", ["-help"], { encoding: "utf8" }).error === undefined;

// Las líneas literales de la guía (el VERDE las escribe tal cual).
// F5b (orden del Líder, verificado por él en el VPS el 22-12): la llave va en root y SIN sudo; el `timeout` va dentro del `command=` y cierra el bloqueo de los
// candados con la llave robada (seguridad M1). `<N>` es un marcador: el Líder lo fija midiendo (~600 s esperados). Una sola línea; ni variante con sudo ni sudoers.
const RAIZ_MARCADOR = "<raíz-del-vps>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh recalcular-esperados";
const COMANDO_CON_TIMEOUT = `/usr/bin/timeout -k 30 <N> ${RAIZ_MARCADOR}`;
const LINEA_COMMAND = `restrict,command="${COMANDO_CON_TIMEOUT}" <clave pública dedicada a esperados>`;

/** Las claves de la lista blanca del script: lo que `asignar_clave` acepta (se lee del script, no se copia a mano). */
function clavesDelScript(): string[] {
  const texto = leer008(SCRIPT);
  const inicio = texto.indexOf("asignar_clave() {");
  expect(inicio, "no se encontró asignar_clave en el script").toBeGreaterThan(-1);
  const cuerpo = texto.slice(inicio, texto.indexOf("\n}\n", inicio));
  return [...cuerpo.matchAll(/^\s+(INV_[A-Z_]+)\) CFG_[A-Z_]+="\$2" ;;$/gm)].map((m) => m[1] as string);
}

/** Las claves asignadas en el ejemplo (líneas que no son comentario). */
const clavesDelEjemplo = (texto: string): string[] =>
  texto.split("\n").flatMap((l) => (l.trim().startsWith("#") ? [] : [/^(INV_[A-Z_]+)=/.exec(l)?.[1]].filter((x): x is string => x !== undefined)));

const sustituir = (texto: string, valores: Record<string, string>): string => Object.entries(valores).reduce((t, [marcador, valor]) => t.split(marcador).join(valor), texto);

/** Las reglas del plist; cada mutante debe romper al menos una. */
function revisarPlist(texto: string): string[] {
  const reglas: string[] = [];
  const marcar = (regla: string, falla: boolean) => falla && reglas.push(regla);
  marcar("etiqueta", !new RegExp(`<key>Label</key>\\s*<string>${ETIQUETA.replace(/\./g, "\\.")}</string>`).test(texto));
  marcar(
    "programa",
    !/<key>ProgramArguments<\/key>\s*<array>\s*<string>\/bin\/bash<\/string>\s*<string>__CLON_MAC__\/008-2026-INVERSIONES\/scripts\/esperados-diarios-mac\.sh<\/string>\s*<\/array>/.test(texto),
  );
  marcar("hora-19-45-todos-los-dias", !/<key>StartCalendarInterval<\/key>\s*<dict>\s*<key>Hour<\/key>\s*<integer>19<\/integer>\s*<key>Minute<\/key>\s*<integer>45<\/integer>\s*<\/dict>/.test(texto) || /<key>(Weekday|Day|Month)<\/key>/.test(texto) || texto.match(/<key>StartCalendarInterval<\/key>/g)?.length !== 1);
  marcar("sin-runatload-ni-keepalive", /RunAtLoad|KeepAlive|StartInterval|ThrottleInterval|WatchPaths|QueueDirectories/.test(texto));
  marcar("umask-63", !/<key>Umask<\/key>\s*<integer>63<\/integer>/.test(texto));
  marcar("path", !new RegExp(`<key>PATH</key>\\s*<string>${PATH_DEL_PLIST}</string>`).test(texto));
  const claves = [...texto.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1] as string);
  marcar("claves-fuera-de-la-lista", claves.some((c) => !CLAVES_PERMITIDAS_DEL_PLIST.has(c)));
  return reglas;
}

describe("el plist de ejemplo del puente diario de esperados", () => {
  let texto = "";
  beforeEach(() => {
    texto = leer008(PLIST);
  });

  it("el plist cumple todas las reglas (ninguna violación)", () => {
    expect(revisarPlist(texto)).toEqual([]);
  });

  it("trae la etiqueta com.idc.inv008.esperados-diarios y corre /bin/bash con el script del clon, SIN argumentos (ni --solo-seco)", () => {
    expect(texto).toMatch(/<key>Label<\/key>\s*<string>com\.idc\.inv008\.esperados-diarios<\/string>/);
    expect(texto).toMatch(
      /<key>ProgramArguments<\/key>\s*<array>\s*<string>\/bin\/bash<\/string>\s*<string>__CLON_MAC__\/008-2026-INVERSIONES\/scripts\/esperados-diarios-mac\.sh<\/string>\s*<\/array>/,
    );
    expect(texto).not.toContain("--solo-seco");
    expect(texto).toMatch(/<key>WorkingDirectory<\/key>\s*<string>__CLON_MAC__<\/string>/);
  });

  it("corre TODOS los días a las 19:45 (hora local del Mac = Colombia): un solo StartCalendarInterval, sin Weekday, Day ni Month", () => {
    expect(texto).toMatch(/<key>StartCalendarInterval<\/key>\s*<dict>\s*<key>Hour<\/key>\s*<integer>19<\/integer>\s*<key>Minute<\/key>\s*<integer>45<\/integer>\s*<\/dict>/);
    expect(texto.match(/<key>StartCalendarInterval<\/key>/g)).toHaveLength(1);
    expect(texto).not.toMatch(/<key>(Weekday|Day|Month)<\/key>/);
  });

  it("19:45 queda fuera de la ventana de Líder (lun–vie 17:55–18:45) y después de las series (10:30)", () => {
    const minutos = 19 * 60 + 45;
    expect(minutos).toBeGreaterThan(18 * 60 + 45);
    expect(minutos).toBeGreaterThan(10 * 60 + 30);
  });

  it("no corre al cargarse ni se reinicia sola: sin RunAtLoad, sin KeepAlive, sin StartInterval ni ThrottleInterval", () => {
    expect(texto).not.toMatch(/RunAtLoad|KeepAlive|StartInterval|ThrottleInterval|WatchPaths|QueueDirectories/);
  });

  it("el entorno es SOLO el PATH (/usr/bin:/bin) y la ruta de la configuración de esperados", () => {
    const entornoPlist = /<key>EnvironmentVariables<\/key>\s*<dict>([\s\S]*?)<\/dict>/.exec(texto);
    expect(entornoPlist, "falta EnvironmentVariables").not.toBeNull();
    const dentro = (entornoPlist as RegExpExecArray)[1] as string;
    expect([...dentro.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1])).toEqual(["PATH", "INV_ESPERADOS_CONF"]);
    expect(dentro).toMatch(/<key>PATH<\/key>\s*<string>\/usr\/bin:\/bin<\/string>/);
    expect(dentro).toMatch(/<key>INV_ESPERADOS_CONF<\/key>\s*<string>__HOME__\/\.config\/inv-008\/esperados-diarios\.conf<\/string>/);
    expect(texto).not.toMatch(/INV_SERIES_|\/opt\/homebrew|node@22|\/usr\/sbin|:\/sbin/);
  });

  it("Umask 63 (0o077 en decimal): los logs que crea launchd quedan 600", () => {
    expect(texto).toMatch(/<key>Umask<\/key>\s*<integer>63<\/integer>/);
    expect(texto.match(/<key>Umask<\/key>/g)).toHaveLength(1);
  });

  it("el log de launchd va bajo ~/Library/Logs/inv-008/ (esperados-diarios.out.log y esperados-diarios.err.log)", () => {
    expect(texto).toMatch(/<key>StandardOutPath<\/key>\s*<string>__HOME__\/Library\/Logs\/inv-008\/esperados-diarios\.out\.log<\/string>/);
    expect(texto).toMatch(/<key>StandardErrorPath<\/key>\s*<string>__HOME__\/Library\/Logs\/inv-008\/esperados-diarios\.err\.log<\/string>/);
  });

  it("solo usa las claves previstas y no trae ningún secreto, ruta privada, host, usuario ni correo", () => {
    const claves = [...texto.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1] as string);
    expect(claves.filter((c) => !CLAVES_PERMITIDAS_DEL_PLIST.has(c))).toEqual([]);
    expect(texto).not.toMatch(SECRETOS);
    expect(texto).not.toMatch(/\/Users\/|\/root\b|\b\d{1,3}(\.\d{1,3}){3}\b|[A-Za-z0-9._-]+@[A-Za-z]/);
    expect(texto).not.toContain("Funcionalidades:");
  });

  it("los comentarios XML no contienen «--» (sería XML inválido)", () => {
    for (const c of texto.matchAll(/<!--([\s\S]*?)-->/g)) expect((c[1] as string).includes("--"), c[1]).toBe(false);
  });

  it.skipIf(!hayPlutil)("con los marcadores sustituidos pasa `plutil -lint` y sale lo esperado al convertirlo a JSON", () => {
    const dir = carpetaTemporal("plist-esperados");
    const ruta = path.join(dir, `${ETIQUETA}.plist`);
    writeFileSync(ruta, sustituir(texto, { __CLON_MAC__: path.join(dir, "clon"), __HOME__: path.join(dir, "home") }));
    const lint = spawnSync("plutil", ["-lint", ruta], { encoding: "utf8" });
    expect(lint.status, lint.stdout + lint.stderr).toBe(0);
    const json = spawnSync("plutil", ["-convert", "json", "-o", "-", ruta], { encoding: "utf8" });
    expect(json.status, json.stderr).toBe(0);
    const p = JSON.parse(json.stdout) as Record<string, unknown>;
    expect(p.Label).toBe(ETIQUETA);
    expect(p.StartCalendarInterval).toEqual({ Hour: 19, Minute: 45 });
    expect(p.RunAtLoad).toBeUndefined();
    expect(p.KeepAlive).toBeUndefined();
    expect(p.Umask).toBe(63);
    expect(p.EnvironmentVariables).toEqual({ PATH: PATH_DEL_PLIST, INV_ESPERADOS_CONF: path.join(dir, "home", ".config", "inv-008", "esperados-diarios.conf") });
    expect(p.ProgramArguments).toEqual(["/bin/bash", path.join(dir, "clon", "008-2026-INVERSIONES", "scripts", "esperados-diarios-mac.sh")]);
    expect(p.WorkingDirectory).toBe(path.join(dir, "clon"));
  });

  it("mutantes del plist: la hora 18 y un argumento extra rompen las reglas (el candado muerde)", () => {
    const hora18 = texto.replace("<integer>19</integer>", "<integer>18</integer>");
    expect(hora18).not.toBe(texto);
    expect(revisarPlist(hora18)).toContain("hora-19-45-todos-los-dias");
    const extra = texto.replace("esperados-diarios-mac.sh</string>", "esperados-diarios-mac.sh</string>\n    <string>--solo-seco</string>");
    expect(extra).not.toBe(texto);
    expect(revisarPlist(extra)).toContain("programa");
    expect(revisarPlist(texto.replace("<key>Label</key>", "<key>RunAtLoad</key><true/><key>Label</key>"))).toEqual(expect.arrayContaining(["sin-runatload-ni-keepalive", "claves-fuera-de-la-lista"]));
    expect(revisarPlist(texto.replace("<key>StartCalendarInterval</key>", "<key>StartCalendarInterval</key><dict><key>Weekday</key><integer>1</integer></dict><key>StartCalendarInterval</key>"))).toContain("hora-19-45-todos-los-dias");
    expect(revisarPlist(texto.replace("/usr/bin:/bin", "/usr/local/bin:/usr/bin:/bin"))).toContain("path");
  });
});

describe("la configuración de ejemplo (esperados-diarios.conf.example)", () => {
  let texto = "";
  beforeEach(() => {
    texto = leer008(CONF);
  });

  it("control: la lista blanca se extrae del script (diez claves)", () => {
    expect(clavesDelScript().sort()).toEqual(
      [
        "INV_CLON_MAC",
        "INV_ESPERADOS_EMAIL",
        "INV_ESPERADOS_ESTADO_DIR",
        "INV_ESPERADOS_LOG",
        "INV_ESPERADOS_TOPE_NUEVOS",
        "INV_ESPERADOS_TOPE_PROVISIONALES",
        "INV_ESPERADOS_TOPE_VERSIONES",
        "INV_RAIZ_VPS",
        "INV_SSH_DESTINO",
        "INV_VPS_SUDO",
      ].sort(),
    );
  });

  it("sus claves son EXACTAMENTE las de la lista blanca del script, cada una una sola vez (y ninguna de series)", () => {
    expect(clavesDelEjemplo(texto).sort()).toEqual(clavesDelScript().sort());
    expect(texto).not.toMatch(/INV_SERIES_/);
  });

  it("dice que va fuera del repo con modo 600, cuáles claves son obligatorias y que los topes son opcionales (3 / 20 / 20, ficticios)", () => {
    expect(texto).toMatch(/modo 600/);
    expect(texto).toMatch(/fuera del repo/i);
    expect(texto).toMatch(/obligatori/i);
    expect(texto).toMatch(/INV_VPS_SUDO[^\n]*(si|no)/);
    expect(texto).toMatch(/INV_ESPERADOS_TOPE_NUEVOS=3$/m);
    expect(texto).toMatch(/INV_ESPERADOS_TOPE_VERSIONES=20$/m);
    expect(texto).toMatch(/INV_ESPERADOS_TOPE_PROVISIONALES=20$/m);
    expect(texto).toMatch(/ficticios/);
    expect(texto).toMatch(/0 a 200/);
  });

  it("el comentario de INV_VPS_SUDO dice que `si` antepone `sudo -n` (no «si | no antepone»)", () => {
    expect(texto).not.toMatch(/si \| no antepone/);
    expect(texto).toMatch(/`si` antepone [«"`]?sudo -n/);
  });

  it("solo trae marcadores: ningún valor real, host, ruta del VPS, correo ni secreto", () => {
    const marcadores = ["__DESTINO_SSH__", "/__RAIZ_DEL_VPS__", "__CLON_MAC__", "__HOME__", "__CORREO_DEL_DUENO__"];
    for (const a of texto.split("\n").filter((l) => /^INV_[A-Z_]+=/.test(l))) {
      const valor = a.slice(a.indexOf("=") + 1);
      if (valor === "no" || valor === "si" || /^\d+$/.test(valor)) continue;
      expect(marcadores.some((m) => valor.includes(m)), a).toBe(true);
    }
    expect(texto).not.toMatch(SECRETOS);
    expect(texto).not.toMatch(/\/Users\/|\/root\b|\/srv\/|\b\d{1,3}(\.\d{1,3}){3}\b|[A-Za-z0-9._-]+@[A-Za-z]/);
    expect(texto).not.toContain("Funcionalidades:");
  });

  it("con los marcadores sustituidos pasa la validación del propio script (`--solo-seco`, con falsos): sale 0, UNA llamada a ssh y el log va a ~/Library/Logs/inv-008", async () => {
    const p = preparar({ env: salidas(salidaSeco(SIN_CAMBIOS)) });
    writeFileSync(
      p.rutaConf,
      sustituir(texto, { "/__RAIZ_DEL_VPS__": RAIZ, __DESTINO_SSH__: DESTINO, __CLON_MAC__: p.clon, __HOME__: p.home, __CORREO_DEL_DUENO__: CORREO }),
    );
    const r = await correr(p.env, ["--solo-seco"]);
    expect(r.status, r.stderr).toBe(0);
    expect(ssh(p)).toHaveLength(1);
    const log = readFileSync(path.join(p.home, "Library", "Logs", "inv-008", "esperados-diarios.log"), "utf8");
    expect(log.split("\n")[0]).toMatch(/inicio: solo_seco=1 clon=[0-9a-f]{7,}/);
    expect(log).toContain("sin cambios: no se aplica");
    expect(textoLog(p)).toBe(""); // el log de la prueba (otra ruta) no se usó: la configuración de ejemplo manda
  });
});

describe("la guía de instalación (instalar-esperados-diarios.md)", () => {
  let texto = "";
  let lineas: string[] = [];
  beforeEach(() => {
    texto = leer008(GUIA);
    lineas = texto.split("\n").map((l) => l.trim());
  });
  const seccion = (titulo: string): string => {
    const i = texto.indexOf(titulo);
    expect(i, `falta la sección «${titulo}»`).toBeGreaterThan(-1);
    const sig = texto.indexOf("\n## ", i + 5);
    return texto.slice(i, sig === -1 ? undefined : sig);
  };

  it("dice que la instala el Líder, que nadie la ejecuta desde el desarrollo, y cita D-043 como segunda excepción junto a D-040", () => {
    expect(texto).toMatch(/Líder de Fábrica/);
    expect(texto).toMatch(/nadie la ejecuta desde el desarrollo/i);
    expect(texto).toContain("D-043");
    expect(texto).toContain("D-040");
    expect(texto).toMatch(/solo `recalcular-esperados`/);
    expect(texto).toMatch(/segunda excepción/);
  });

  it("«Antes de instalar (condiciones)» va ANTES del clon y trae la línea command= EXACTA, con `/usr/bin/timeout -k 30 <N>` dentro y SIN sudo", () => {
    const s = seccion("## Antes de instalar (condiciones)");
    expect(texto.indexOf("## Antes de instalar (condiciones)")).toBeLessThan(texto.indexOf("## 1. Clon dedicado"));
    const dentro = s.split("\n").map((l) => l.trim());
    expect(dentro).toContain(LINEA_COMMAND);
    expect(s).toContain("authorized_keys");
    expect(s).toMatch(/NO la hace este PR/);
    expect(s).toMatch(/clave SSH dedicada/);
  });

  it("la guía no trae la variante con `sudo -n`, ni un bloque de sudoers, ni NOPASSWD; dice en una línea que esta llave NO usa sudo (INV_VPS_SUDO=no)", () => {
    expect(texto).not.toMatch(/sudo -n <raíz|command="[^"]*sudo/);
    expect(texto).not.toMatch(/NOPASSWD|ALL=\(root\)/);
    expect(texto).toMatch(/no se usa `?sudo`? en esta llave/i);
    expect(texto).toMatch(/INV_VPS_SUDO=no/);
  });

  it("ninguna línea command= de la guía es de otra forma: todas son `/usr/bin/timeout -k 30 <N> …cargar-prod.sh recalcular-esperados` (ninguna con sudo, ni con importar-series)", () => {
    const comandos = [...texto.matchAll(/command="([^"]*)"/g)].map((m) => m[1]!).filter((c) => c.includes("cargar-prod.sh"));
    expect(comandos.length).toBeGreaterThanOrEqual(1);
    for (const c of comandos) expect(c).toBe(COMANDO_CON_TIMEOUT);
    expect(texto).not.toMatch(/command="[^"]*importar-series"/);
  });

  it("dice que la llave de las series NO se toca y que esta es una llave NUEVA, dedicada solo a este comando", () => {
    expect(texto).toMatch(/llave de las series[^\n]*NO se toca/);
    expect(texto).toMatch(/llave nueva|clave nueva|nueva clave|nueva llave/i);
    expect(texto).toMatch(/solo para ese comando|solo `recalcular-esperados`/);
  });

  it("el alias de ~/.ssh/config es propio: `Host <alias-esperados>` con `HostName`, `User`, `IdentityFile`, `IdentitiesOnly yes` e `IdentityAgent none`, y dicho como sugerencia no probada aquí", () => {
    expect(lineas).toContain("Host <alias-esperados>");
    expect(lineas).toContain("IdentitiesOnly yes");
    expect(lineas).toContain("IdentityAgent none");
    expect(lineas.some((l) => /^HostName \S/.test(l)), "falta HostName").toBe(true);
    expect(lineas.some((l) => /^User \S/.test(l)), "falta User").toBe(true);
    expect(texto).toMatch(/sugerencia, no probada aquí/);
    expect(texto).toMatch(/IdentityFile/);
    expect(texto).toMatch(/distint[oa] del (alias )?de las series/);
    expect(texto).not.toMatch(/Host <alias-series>/);
  });

  it("NO lleva `from=` (la IP del Mac es dinámica) y lo dice", () => {
    expect(texto).not.toMatch(/restrict,[^\n]*from=|command=[^\n]*from=|from="/);
    expect(texto).toMatch(/NO lleva `from=`/);
    expect(texto).toMatch(/IP[^\n]*dinámica/);
  });

  it("trae la tabla de salidas 0 / 3 / 2 / 75 del script", () => {
    for (const rc of ["0", "3", "2", "75"]) expect(texto, `salida ${rc}`).toMatch(new RegExp(`^\\| ${rc} \\|`, "m"));
  });

  it("explica el flujo: seco primero y solo si es limpio aplica y verifica; --solo-seco nunca aplica; el estado ultimo_resultado", () => {
    expect(texto).toMatch(/seco primero/i);
    expect(texto).toMatch(/seco limpio/);
    expect(texto).toMatch(/verifica/);
    expect(texto).toContain("--solo-seco");
    expect(texto).toContain("ultimo_resultado");
    for (const valor of ["APLICADO", "SIN_CAMBIOS", "NO_APLICADO", "FALLO"]) expect(texto).toContain(valor);
  });

  it("los topes del ejemplo (3 / 20 / 20) son ficticios y los reales los fija el Líder en privado", () => {
    expect(texto).toMatch(/\(3 \/ 20 \/ 20\)[^\n]*ficticios/);
    expect(texto).toMatch(/los reales los fija el Líder en privado/);
  });

  it("dice la hora 19:45 todos los días y por qué: fuera de la ventana de Líder (lun–vie 17:55–18:45) y después de las series (10:30) y de la TRM del día", () => {
    expect(texto).toContain("19:45");
    expect(texto).toMatch(/ventana de Líder/);
    expect(texto).toContain("17:55");
    expect(texto).toContain("18:45");
    expect(texto).toContain("10:30");
    expect(texto).toMatch(/TRM/);
  });

  it("aclara que la tarea no tiene un plazo global (un ssh colgado bloquea las siguientes), como la de series", () => {
    expect(texto).toMatch(/no tiene un plazo global/);
    expect(texto).toMatch(/ssh[^\n]*colgado/);
    expect(texto).toMatch(/launchd no lanza otra instancia/);
    expect(texto).toMatch(/launchctl print[^\n]*(state|last exit code|pid)/);
  });

  it("el plist se genera con `sed`, se valida con `plutil -lint` y se instala con launchctl bootstrap / kickstart / bootout con la etiqueta propia", () => {
    expect(texto).toMatch(/\bsed\b[^\n]*__CLON_MAC__/);
    expect(texto).toMatch(/\bsed\b[^\n]*__HOME__|__HOME__[^\n]*\bsed\b/);
    expect(texto).toContain("Library/LaunchAgents/com.idc.inv008.esperados-diarios.plist");
    expect(texto).toContain("plutil -lint");
    expect(texto).toMatch(/launchctl bootstrap gui\/\$\(id -u\) \S*com\.idc\.inv008\.esperados-diarios\.plist/);
    expect(texto).toMatch(/launchctl kickstart[^\n]*gui\/\$\(id -u\)\/com\.idc\.inv008\.esperados-diarios/);
    expect(texto).toMatch(/launchctl bootout gui\/\$\(id -u\)[^\n]*com\.idc\.inv008\.esperados-diarios/);
    expect(texto).toMatch(/\bkickstart\b[^\n]*REAL|REAL[^\n]*\bkickstart\b/);
  });

  it("la prueba en seco es `esperados-diarios-mac.sh --solo-seco` y dice qué debe verse en el log (inicio, seco, «fin: todo bien», salida 0)", () => {
    expect(texto).toMatch(/esperados-diarios-mac\.sh --solo-seco/);
    expect(texto).toContain("fin: todo bien");
    expect(texto).toMatch(/inicio: solo_seco=1/);
    expect(texto).toMatch(/salida 0/);
    expect(texto).toMatch(/(sin cambios|solo-seco): no se aplica/);
  });

  it("dice dónde mirar el log (el del script y los de launchd) y cómo actualizar el clon a otro sha", () => {
    expect(texto).toMatch(/Library\/Logs\/inv-008\/esperados-diarios\.log/);
    expect(texto).toMatch(/esperados-diarios\.(out|err)\.log/);
    expect(texto).toMatch(/Actualizar el clon/);
    expect(texto).toMatch(/otro sha/);
    expect(texto).toMatch(/el log solo trae conteos/i);
  });

  it("la configuración se crea desde el ejemplo con modo 600, con carpetas 700, y los marcadores se llenan con el ESTADO privado", () => {
    expect(texto).toContain("docs/despliegue/esperados-diarios.conf.example");
    expect(texto).toMatch(/chmod 600/);
    expect(texto).toMatch(/chmod 700[^\n]*\.config\/inv-008/);
    expect(texto).toMatch(/ESTADO privado/);
    expect(texto).toContain("<destino-ssh>");
    expect(texto).toContain("<raíz-del-vps>");
    expect(texto).toContain("__CORREO_DEL_DUENO__");
  });

  it("repo público: sin usuarios, hosts, IPs, rutas absolutas del Mac o del VPS ni correos reales, y sin la palabra «Funcionalidades:»", () => {
    expect(texto).not.toMatch(/\/Users\/|\/root\b|\/srv\/|\b\d{1,3}(\.\d{1,3}){3}\b|[A-Za-z0-9._-]+@[A-Za-z]/);
    expect(texto).not.toContain("Funcionalidades:");
    expect(texto).not.toMatch(/ssh-(rsa|ed25519) [A-Za-z0-9+/]{20,}/);
  });

  // ---- F5b: lo que las revisiones de seguridad y de código pidieron dejar escrito en la guía (solo el texto esencial).
  it("M1 (llave robada que retiene los candados): mitigado en el servidor por el Líder con `timeout` en el command= y ClientAliveInterval 30 / ClientAliveCountMax 4 en sshd; verificado por el Líder en el VPS, 22-12", () => {
    expect(texto).toMatch(/mitigado en el servidor por el Líder/);
    expect(texto).toMatch(/timeout[^\n]*command=|command=[^\n]*timeout/);
    expect(texto).toMatch(/ClientAliveInterval 30/);
    expect(texto).toMatch(/ClientAliveCountMax 4/);
    expect(texto).toMatch(/(verificado por el Líder|lo verificó el Líder) en el VPS, 22-12/i);
    expect(texto).toMatch(/candado queda libre/);
    expect(texto).toMatch(/\bgrupo\b/);
  });

  it("el cliente de docker hereda los descriptores 8 y 9 de los candados (flock): sin el `timeout` el candado puede seguir retenido; verificado por el Líder", () => {
    expect(texto).toMatch(/descriptores 8 y 9/);
    expect(texto).toMatch(/hered/);
    expect(texto).toMatch(/cliente de docker/);
    expect(texto).toMatch(/flock/);
    expect(texto).toMatch(/(verificado por el Líder|lo verificó el Líder)/i);
  });

  it("la trampa de TERM de docker/migrador/cargar.sh es REQUISITO de la mitigación (sin ella el contenedor sobrevive al timeout) y el migrador no tiene `init: true`", () => {
    expect(texto).toContain("docker/migrador/cargar.sh");
    expect(texto).toContain("trap 'terminar TERM' TERM");
    expect(texto).toMatch(/requisito/i);
    expect(texto).toMatch(/sobrevive al `?timeout`?/);
    expect(texto).toMatch(/init: true/);
    expect(texto).toMatch(/docker compose run --rm -T/);
  });

  it("los topes y el «seco primero» son salvaguardas del Mac, NO frontera de seguridad: con la llave robada se puede aplicar directo, con efecto limitado a recalcular lo que ya está en la base", () => {
    expect(texto).toMatch(/no son (una )?frontera de seguridad/i);
    expect(texto).toMatch(/aplicar directo/);
    expect(texto).toMatch(/salvaguardas del Mac/);
  });

  it("antes de instalar: precargar known_hosts (con StrictHostKeyChecking=yes la primera corrida falla) y cómo revocar la llave (quitar su línea de authorized_keys)", () => {
    expect(texto).toMatch(/known_hosts/);
    expect(texto).toMatch(/StrictHostKeyChecking/);
    expect(texto).toMatch(/revoc/i);
    expect(texto).toMatch(/(quitar|quita|borrar|borra)[^\n]*authorized_keys|authorized_keys[^\n]*(quitar|quita|borrar|borra)/i);
  });

  it("la configuración se copia con `cp -n` (no pisa una configuración ya llena si se repite el paso)", () => {
    expect(texto).toMatch(/\bcp -n\b[^\n]*esperados-diarios\.conf/);
    expect(texto).not.toMatch(/^cp "\$CLON[^\n]*esperados-diarios\.conf/m);
  });

  it("la prueba en seco manual no escribe nada y dice con qué autorización la corre quien la corre", () => {
    expect(texto).toMatch(/el seco no escribe nada/i);
    expect(texto).toMatch(/autorización[^\n]*(Jelk|Líder)|(Jelk|Líder)[^\n]*autorización/i);
  });

  it("un Mac dormido corre la tarea «al despertar», a otra hora que las 19:45, y falla cerrado (candado o PI desplegando: sale 3, no aplica)", () => {
    expect(texto).toMatch(/al despertar/);
    expect(texto).toMatch(/fall[ao] cerrad[ao]/);
  });

  // ---- F5c: lo que la revisión del delta F5b pidió dejar escrito (solo texto esencial; el verbo de «verificado» puede ser «verificado por el Líder» o «lo verificó el Líder»).
  it("M2: «Antes de instalar» pide el árbol de root desde `/` hasta `<raíz-del-vps>/repo/008-2026-INVERSIONES/scripts` (sin escritura de grupo ni otros, sin enlaces simbólicos), comprobado con `namei -l` ANTES de poner la llave", () => {
    const s = seccion("## Antes de instalar (condiciones)");
    expect(s).toMatch(/namei -l/);
    expect(s).toMatch(/desde `?\/`?[^\n]*<raíz-del-vps>\/repo\/008-2026-INVERSIONES\/scripts/);
    expect(s).toMatch(/de root/);
    expect(s).toMatch(/sin escritura (de|para) grupo ni otros/);
    expect(s).toMatch(/sin enlaces simbólicos/);
    expect(s).toMatch(/antes de (poner|agregar|añadir) la llave/i);
  });

  it("M2: el usuario de ssh de esta llave es root, y el árbol se comprueba con `namei -l` y con el `find` de los archivos que root ejecuta o lee", () => {
    const s = seccion("## Antes de instalar (condiciones)");
    expect(s).toMatch(/usuario de ssh[^\n]*root|root[^\n]*usuario de ssh/i);
    expect(s).toMatch(/namei -l/);
    expect(s).toMatch(/find <raíz-del-vps>\/repo\/008-2026-INVERSIONES/);
  });

  // F7 (decisión del Líder): la guía NO exige ni recomienda tocar `PermitRootLogin` (`forced-commands-only` bloquearía su acceso de operación como root sin command= y los despliegues):
  // la restricción va POR LLAVE (`restrict,command=` en authorized_keys). Se vigila el CUERPO de la guía; las líneas de pie `> v…` son historial y no cuentan.
  const sinPie = (texto: string): string =>
    texto
      .split("\n")
      .filter((l) => !l.startsWith("> v"))
      .join("\n");
  const PROHIBIDO_DE_SSHD = /PermitRootLogin|forced-commands-only|prohibit-password|Prefiera/;
  const violaSshd = (texto: string): string[] => sinPie(texto).split("\n").filter((l) => PROHIBIDO_DE_SSHD.test(l));

  it("F7: el cuerpo de la guía no menciona `PermitRootLogin`, `forced-commands-only`, `prohibit-password` ni «Prefiera»", () => {
    expect(violaSshd(texto), "líneas de la guía que tocan PermitRootLogin").toEqual([]);
  });

  it("F7 · control negativo: un texto de guía que sí lo trae falla la regla; uno sin ello, o con ello solo en una línea de pie `> v…`, pasa", () => {
    expect(violaSshd("# Guía\nEn sshd, `PermitRootLogin` va en `forced-commands-only`.\n")).toHaveLength(1);
    expect(violaSshd("# Guía\nPrefiera `forced-commands-only`.\n")).toHaveLength(1);
    expect(violaSshd("# Guía\nSe acepta `prohibit-password`.\n")).toHaveLength(1);
    expect(violaSshd("# Guía\nLa restricción va por llave: `restrict,command=`.\n")).toEqual([]);
    expect(violaSshd("# Guía\ncuerpo\n---\n> v1.3 · tras el pase: `forced-commands-only` ya no se pide (PermitRootLogin queda como está)\n")).toEqual([]);
  });

  it("F7 · mutante: agregar al texto real la frase «PermitRootLogin va en forced-commands-only» (en el cuerpo) hace fallar la regla; en el pie no", () => {
    const enCuerpo = texto.replace("## 1. Clon dedicado", "- En sshd, PermitRootLogin va en forced-commands-only.\n\n## 1. Clon dedicado");
    expect(enCuerpo).not.toBe(texto);
    expect(violaSshd(enCuerpo).length).toBeGreaterThan(0);
    expect(violaSshd(`${texto}\n> v9.9 · PermitRootLogin va en forced-commands-only (historial)\n`)).toEqual(violaSshd(texto));
  });

  it("F7: dice en una frase que ClientAlive y el endurecimiento de sshd son de la capa común del Líder y no bloquean esta SPEC", () => {
    const frases = sinPie(texto).split(/(?<=[.!?])\s+/);
    expect(frases.some((f) => /ClientAlive/.test(f) && /capa común/.test(f) && /no bloquean/.test(f)), "ninguna frase junta ClientAlive, «capa común» y «no bloquean»").toBe(true);
  });

  it("B1: avisa que se reemplacen `<N>` y `<raíz-del-vps>`, CON los signos `<>`, antes de pegar la línea (la línea exacta no cambia)", () => {
    expect(texto).toMatch(/reemplace[^\n]*<N>[^\n]*<raíz-del-vps>[^\n]*(con los signos|incluidos los signos)[^\n]*`?<>`?[^\n]*antes de pegar la línea/i);
    expect(lineas).toContain(LINEA_COMMAND);
  });

  it("B2: el `-k 30` solo respalda a bash; lo que cierra el contenedor es la trampa de TERM, y si el contenedor la ignora el candado queda retenido", () => {
    expect(texto).toMatch(/-k 30`?[^\n]*(solo|únicamente) respalda[^\n]*bash/i);
    expect(texto).toMatch(/lo que cierra el contenedor es la trampa de TERM/);
    expect(texto).toMatch(/si el contenedor la ignora[^.]{0,120}candado[^.]{0,80}retenid/i);
  });

  it("B4: dice quién verificó con verbo («Esto lo verificó el Líder en el VPS, 22-12:» o «verificado por el Líder…»), y que queda mitigado en el servidor por el Líder una vez aplicado", () => {
    expect(texto).not.toMatch(/Esto verificado por el Líder/);
    expect(texto).toMatch(/(Esto lo verificó el Líder|verificado por el Líder) en el VPS, 22-12/);
    expect(texto).toMatch(/mitigado en el servidor por el Líder \(timeout en command= y ClientAlive\)/);
    expect(texto).toMatch(/queda mitigado en el servidor por el Líder \(timeout en command= y ClientAlive\) una vez aplicado/);
  });

  it("B4: `<N>` es «con margen sobre lo medido» y la guía NO lleva la cifra «600 s» (esa cifra va al ESTADO privado)", () => {
    expect(texto).toMatch(/N con margen sobre lo medido/);
    expect(texto).not.toMatch(/\b600 ?s\b|600 segundos|unos 600/);
    expect(texto).toMatch(/ESTADO privado/);
  });

  it("B4: ClientAlive cubre la sesión que no envía nada y el timeout cubre el resto; ClientAlive en sshd global afecta a todas las sesiones y es decisión del Líder", () => {
    expect(texto).toMatch(/sesión que no envía nada/);
    expect(texto).toMatch(/timeout[^.]{0,40}cubre el resto|cubre el resto[^.]{0,80}timeout/i);
    expect(texto).toMatch(/afecta a todas las sesiones/);
    expect(texto).toMatch(/decisión del Líder/);
  });

  it("I3: un `timeout` a mitad de `--aplicar` no deja nada a medias: el recálculo es idempotente y el siguiente seco lo corrige", () => {
    expect(texto).toMatch(/a mitad de `?--aplicar`?/);
    expect(texto).toMatch(/idempotente/);
    expect(texto).toMatch(/siguiente seco/);
  });

  it("B5: `cp -n` devuelve 1 cuando salta la copia (inofensivo salvo con `set -e`)", () => {
    expect(texto).toMatch(/cp -n`?[^.]{0,80}devuelve 1/);
    expect(texto).toMatch(/set -e/);
  });

  it("el alias: la línea `User` es `root` (o «el usuario de la llave»), coherente con «las llaves van en root»", () => {
    expect(lineas.some((l) => /^User (root|<el usuario de la llave>|<usuario de la llave>)\s*$/.test(l)), "User debe ser root o el usuario de la llave").toBe(true);
    expect(lineas).not.toContain("User <usuario-destino>");
  });

  it("el residuo: la cabecera y el sobre se borran; si el proceso muere con SIGKILL o por un apagón, el sobre queda en el temporal con modo 700", () => {
    expect(texto).toMatch(/cabecera y (el )?sobre se borran/);
    expect(texto).toMatch(/SIGKILL/);
    expect(texto).toMatch(/apagón/);
    expect(texto).toMatch(/sobre queda en el temporal con modo 700/);
  });

  it("la tabla de salidas menciona las de señales: 143 (TERM) y 130 (INT y HUP)", () => {
    expect(texto).toMatch(/\b143\b/);
    expect(texto).toMatch(/\b130\b/);
    expect(texto).toMatch(/^\| 143 \|/m);
    expect(texto).toMatch(/^\| 130 \|/m);
  });

  it("las mayúsculas tras punto: ninguna oración empieza en minúscula tras un punto final (salvo abreviaturas y código)", () => {
    const sinCodigo = texto.replace(/```[\s\S]*?```/g, "").replace(/`[^`]*`/g, "X");
    expect(sinCodigo.match(/[a-záéíóú)]\. [a-záéíóú]/g)?.filter((m) => !/p\. ej|etc\. /.test(m)) ?? []).toEqual([]);
  });
});

describe("launchctl solo existe en la guía: nunca en el script de esperados", () => {
  it("el script no menciona `launchctl` (en la guía sí)", () => {
    expect(/launchctl\s+(bootstrap|kickstart|bootout|load|unload|enable|submit)/.test(readFileSync(ruta008(SCRIPT), "utf8"))).toBe(false);
    expect(/launchctl\s+(bootstrap|kickstart|bootout)/.test(leer008(GUIA))).toBe(true);
  });
});
