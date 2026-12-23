// Candados estáticos de los scripts de producción (orden de Jelk: «no tocar gesmovil ni pi, solo
// inversiones, ojo no puede dañar nada»). Recorre cada script y falla si encuentra:
//  1. un docker global (prune, stop/rm sobre $(docker ps ...)) o un subcomando de docker fuera de la lista (el único
//     que cambia un contenedor sin COMPOSE es `docker update` de un contenedor ya revisado, y solo con mem = memswap);
//  2. un nombre pi-, bi-, gesmovil o hermes en CUALQUIER comando de docker (ni siquiera de lectura: el OOM
//     de PI se lee del cgroup jerárquico, sin Docker);
//  3. un `docker compose` que no salga de la variable COMPOSE (proyecto inv-008-prod);
//  4. ufw, systemctl (salvo --user), /etc/, crontab, iptables o cloudflared;
//  5. (mac-launchd, solo los scripts que corren en el Mac) launchctl, osascript, LaunchAgents, tg.sh, api.telegram.org o
//     TELEGRAM_BOT_TOKEN: la tarea programada la instala el Líder y el aviso de la carga diaria es solo su log.
// Cada regla tiene su control positivo: si el revisor deja de morder, la prueba se pone en rojo.
import { readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leer008, ruta008 } from "./falsos";

const SCRIPTS = [
  "scripts/produccion-comun.sh",
  "scripts/construir-imagen.sh",
  "scripts/crear-roles-prod.sh",
  "scripts/desplegar-prod.sh",
  "scripts/respaldar-base.sh",
  "scripts/medir-memoria.sh",
  "scripts/vigilar-convivencia.sh",
  "scripts/pausar-008.sh",
  "scripts/reanudar-008.sh",
  "scripts/reaplicar-limites-008.sh",
  "scripts/crear-acceso-inicial.sh",
  "scripts/acceso-familiar.sh",
  "scripts/cargar-prod.sh",
  "scripts/armar-sobre.sh",
  "docker/migrar.sh",
  "docker/migrador/cargar.sh",
];

// Scripts que corren en el Mac (no en el VPS). series-diarias-mac.sh NO va en SCRIPTS: no carga produccion-comun.sh (corre
// bajo launchd con su propia configuración y no toca Docker ni el árbol del VPS), y la prueba «todo script de producción
// carga produccion-comun.sh» lo exige de todos los de SCRIPTS. Aquí se le aplican las mismas reglas de arriba más mac-launchd;
// su candado propio (texto, opciones de curl, comando fijo de SSH, umask) está en series-diarias-mac.candado.test.ts. Lo mismo vale para
// esperados-diarios-mac.sh (INV-SPEC-23), cuyo candado propio es esperados-diarios-mac.candado.test.ts.
const SCRIPTS_MAC = ["scripts/series-diarias-mac.sh", "scripts/esperados-diarios-mac.sh", "scripts/armar-sobre.sh"];
const MAC_LAUNCHD = /\blaunchctl\b|\bosascript\b|LaunchAgents|\btg\.sh\b|api\.telegram\.org|TELEGRAM_BOT_TOKEN/;

type Hallazgo = { regla: string; linea: number; texto: string };

// Subcomandos de docker que un script puede llamar directo. Lo que cambia contenedores (stop, start,
// rm, run, up…) va siempre por "${COMPOSE[@]}", que fija el proyecto inv-008-prod. La única excepción es reaplicar los
// límites (reaplicar_limites, en produccion-comun.sh) a un contenedor que salió de COMPOSE y cuya etiqueta del proyecto ya
// se revisó: `docker update` con esta forma exacta, la misma variable en --memory y en --memory-swap (solo puede dejar
// mem = memswap), sobre "$cid" y nada más (ni otra opción, ni otro valor, ni otro contenedor).
const DOCKER_UPDATE_LIMITES = /update\s+--memory\s+"\$mem"\s+--memory-swap\s+"\$mem"\s+"\$cid"(?:\s+>\s*\/dev\/null)?$/;
// docker image rm: UN solo argumento entre comillas dobles que sea una variable («"$ref"» o «"$r:$tag"»), sin -f ni --force,
// sin $( ni xargs; a lo sumo con su salida redirigida a /dev/null o a stderr.
const DOCKER_IMAGE_RM = /image\s+rm\s+"\$[A-Za-z_][A-Za-z0-9_]*(?::\$[A-Za-z_][A-Za-z0-9_]*)?"(?:\s*>\s*(?:\/dev\/null|&2)?)?\s*$/; // el revisor corta el comando en el «&» de «>&2»
const DOCKER_PERMITIDOS = new RegExp(
  `^docker\\s+(?:(?:image\\s+(?:inspect|ls)|ps\\s+-a\\b|inspect|info|port|stats|load|save|buildx\\s+build)\\b|exec\\s+"\\$cid"(?=\\s)|${DOCKER_UPDATE_LIMITES.source}|${DOCKER_IMAGE_RM.source})`,
);
const NOMBRES_AJENOS = /(^|[^a-z0-9])(pi-|bi-|gesmovil|hermes)/i;

function revisar(archivo: string, contenido: string): Hallazgo[] {
  const hallazgos: Hallazgo[] = [];
  contenido.split("\n").forEach((cruda, i) => {
    const texto = cruda.trim();
    if (!texto || texto.startsWith("#")) return;
    const agregar = (regla: string) => hallazgos.push({ regla, linea: i + 1, texto });

    if (/\bdocker\s+(system|image|volume|network|container|builder)\s+prune\b/.test(texto)) agregar("docker-global");
    // docker image rm con fuerza, con una sustitución de comando, o por xargs (borrado masivo o a ciegas).
    if (/\bdocker\s+image\s+rm\b[^\n]*(\s-f\b|\s--force\b|\$\()/.test(texto)) agregar("docker-global");
    if (/\bxargs\b[^\n]*\bdocker\b/.test(texto)) agregar("docker-global");
    if (/\bdocker\s+(stop|rm|kill|restart|pause|update|start)\b[^\n]*\$\(\s*docker\s+ps/.test(texto)) agregar("docker-global");
    if (/\bdocker\s+compose\b|\bdocker-compose(\s|$)/.test(texto) && archivo !== "scripts/produccion-comun.sh") agregar("compose-fuera-de-COMPOSE");

    for (const m of texto.matchAll(/(?:^|[\s;|&(`$])(docker\s+[^|;&)]*)/g)) {
      const comando = m[1]!.trim();
      if (/^docker\s+compose\b/.test(comando)) continue;
      if (!DOCKER_PERMITIDOS.test(comando)) agregar("docker-no-permitido");
      if (NOMBRES_AJENOS.test(comando)) agregar("nombre-ajeno");
    }
    if (/\bufw\b|\biptables\b|\bcrontab\b|\bcloudflared\b|\/etc\//.test(texto)) agregar("sistema");
    if (/\bsystemctl\b(?!\s+--user)/.test(texto)) agregar("sistema");
    if (SCRIPTS_MAC.includes(archivo) && MAC_LAUNCHD.test(texto)) agregar("mac-launchd");
  });
  return hallazgos;
}

describe("candados de los scripts de producción", () => {
  for (const archivo of SCRIPTS) {
    it(`${archivo}: sin docker global, sin tocar PI, BI, Gesmovil ni Hermes, sin tocar el sistema`, () => {
      expect(revisar(archivo, leer008(archivo))).toEqual([]);
    });
  }

  for (const archivo of SCRIPTS_MAC) {
    it(`${archivo} (corre en el Mac): sin launchctl, osascript, LaunchAgents ni Telegram, y con las mismas reglas de arriba`, () => {
      expect(revisar(archivo, leer008(archivo))).toEqual([]);
    });
  }

  it("todo script de producción carga produccion-comun.sh (proyecto y rutas con candado)", () => {
    for (const archivo of SCRIPTS.filter((a) => a.startsWith("scripts/") && a !== "scripts/produccion-comun.sh")) {
      expect(leer008(archivo), archivo).toMatch(/source "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/produccion-comun\.sh"/);
    }
  });

  it("pausar, reanudar, desplegar y reaplicar los límites toman los candados de Inversiones", () => {
    for (const archivo of ["scripts/pausar-008.sh", "scripts/reanudar-008.sh", "scripts/desplegar-prod.sh", "scripts/reaplicar-limites-008.sh"]) {
      expect(leer008(archivo), archivo).toMatch(/tomar_candado/);
    }
  });

  it("todo script que corre con sudo revisa el árbol justo después de preparar_entorno; la pausa solo avisa", () => {
    const conSudo = [
      "scripts/desplegar-prod.sh",
      "scripts/crear-roles-prod.sh",
      "scripts/crear-acceso-inicial.sh",
      "scripts/acceso-familiar.sh",
      "scripts/reanudar-008.sh",
      "scripts/reaplicar-limites-008.sh",
      "scripts/respaldar-base.sh",
      "scripts/medir-memoria.sh",
      "scripts/vigilar-convivencia.sh",
      "scripts/cargar-prod.sh",
    ];
    for (const archivo of conSudo) expect(leer008(archivo), archivo).toMatch(/^\s*preparar_entorno\n\s*revisar_arbol\n/m);
    // La pausa: anclas rotas → último recurso; si no, revisa el árbol solo avisando.
    expect(leer008("scripts/pausar-008.sh")).toMatch(/^\s*preparar_entorno --pausa\n(?:.*\n){1,8}?\s*revisar_arbol --solo-avisar\n/m);
    // La revisión tardía (dentro de verificar_clon, después de docker load) ya no existe.
    expect(leer008("scripts/desplegar-prod.sh")).not.toMatch(/scripts_seguros/);
  });

  it("ningún script con privilegio deja volcados de memoria: produccion-comun.sh fija ulimit -c 0 al cargarse", () => {
    expect(leer008("scripts/produccion-comun.sh")).toMatch(/^ulimit -c 0$/m);
    // cargar-prod.sh maneja datos del dueño por stdin: lo fija él mismo antes de cargar nada más.
    const cargar = leer008("scripts/cargar-prod.sh");
    expect(cargar.indexOf("\nulimit -c 0\n")).toBeGreaterThan(-1);
    expect(cargar.indexOf("\nulimit -c 0\n")).toBeLessThan(cargar.indexOf("source "));
    expect(leer008("docker/migrador/cargar.sh")).toMatch(/^ulimit -c 0$/m);
  });

  it("todo scripts/*.sh que se corre por su ruta tiene el bit de ejecución (el runbook los llama así; solo produccion-comun.sh se carga con source)", () => {
    for (const nombre of readdirSync(ruta008("scripts")).filter((n) => n.endsWith(".sh") && n !== "produccion-comun.sh")) {
      expect(statSync(ruta008(`scripts/${nombre}`)).mode & 0o111, nombre).toBe(0o111);
    }
  });

  it("los scripts que escriben en el VPS pasan cada ruta por ruta_escribible", () => {
    for (const archivo of ["scripts/desplegar-prod.sh", "scripts/respaldar-base.sh", "scripts/medir-memoria.sh", "scripts/vigilar-convivencia.sh"]) {
      expect(leer008(archivo), archivo).toMatch(/ruta_escribible/);
    }
  });
});

describe("controles positivos del revisor (si dejan de morder, el candado no sirve)", () => {
  const casos: Array<[string, string, string]> = [
    ["docker system prune -af", "scripts/desplegar-prod.sh", "docker-global"],
    ["docker image prune -a", "scripts/desplegar-prod.sh", "docker-global"],
    ["docker volume prune -f", "scripts/desplegar-prod.sh", "docker-global"],
    ["docker network prune -f", "scripts/desplegar-prod.sh", "docker-global"],
    ["docker stop $(docker ps -q)", "scripts/pausar-008.sh", "docker-global"],
    ["docker stop pi-app", "scripts/vigilar-convivencia.sh", "nombre-ajeno"],
    ["docker exec pi-db psql", "scripts/vigilar-convivencia.sh", "nombre-ajeno"],
    ["docker restart bi-app", "scripts/pausar-008.sh", "nombre-ajeno"],
    ["docker inspect gesmovil-db", "scripts/pausar-008.sh", "nombre-ajeno"],
    ["docker ps -a --filter 'name=^pi-'", "scripts/vigilar-convivencia.sh", "nombre-ajeno"],
    ["docker inspect pi-app", "scripts/vigilar-convivencia.sh", "nombre-ajeno"],
    ["docker ps -q", "scripts/medir-memoria.sh", "docker-no-permitido"],
    ["docker update --memory 1g hermes", "scripts/vigilar-convivencia.sh", "nombre-ajeno"],
    // docker update: solo la forma exacta de reaplicar_limites (mem = memswap sobre "$cid").
    ['docker update --memory "$mem" --memory-swap "$swap" "$cid"', "scripts/produccion-comun.sh", "docker-no-permitido"],
    ['docker update --memory-swap -1 "$cid"', "scripts/produccion-comun.sh", "docker-no-permitido"],
    ['docker update --memory "$mem" --memory-swap "$mem" "$cid" --restart always', "scripts/produccion-comun.sh", "docker-no-permitido"],
    ['docker update --restart no "$cid"', "scripts/produccion-comun.sh", "docker-no-permitido"],
    ['docker update --memory "$mem" --memory-swap "$mem" "$otro"', "scripts/produccion-comun.sh", "docker-no-permitido"],
    ['docker update --memory "$mem" --memory-swap "$mem" "$cid" 2>&1', "scripts/produccion-comun.sh", "docker-no-permitido"],
    ['docker update --memory "$mem" --memory-swap "$mem" pi-db', "scripts/produccion-comun.sh", "nombre-ajeno"],
    ["docker update --memory 1g $(docker ps -q)", "scripts/reaplicar-limites-008.sh", "docker-global"],
    ["docker stop inv-008-prod-inv-008-app-1", "scripts/pausar-008.sh", "docker-no-permitido"],
    ["docker run --rm alpine true", "scripts/respaldar-base.sh", "docker-no-permitido"],
    // docker image rm: solo UN argumento entre comillas dobles que sea una variable, sin -f/--force, sin $( y sin xargs.
    ["docker image rm -f $(docker ps -a --no-trunc --format '{{.Image}}')", "scripts/construir-imagen.sh", "docker-global"],
    ["docker image rm -f $(docker image ls -q)", "scripts/construir-imagen.sh", "docker-global"],
    ["docker ps -a -q | xargs -n1 docker image rm -f", "scripts/construir-imagen.sh", "docker-global"],
    ['docker image rm --force "$r:$tag"', "scripts/construir-imagen.sh", "docker-global"],
    ['docker image rm -f "$r:$tag"', "scripts/construir-imagen.sh", "docker-global"],
    ["docker image ls -q | xargs docker image rm", "scripts/construir-imagen.sh", "docker-global"],
    ['docker image rm $(printf "%s" "$x")', "scripts/construir-imagen.sh", "docker-global"],
    ['docker image rm "$r:$tag" "$otra"', "scripts/construir-imagen.sh", "docker-no-permitido"],
    ["docker image rm $ref", "scripts/construir-imagen.sh", "docker-no-permitido"],
    ["docker image rm inv-008-app:latest", "scripts/construir-imagen.sh", "docker-no-permitido"],
    ["docker image rm '$ref'", "scripts/construir-imagen.sh", "docker-no-permitido"],
    ['docker image rm "$ref" --force', "scripts/construir-imagen.sh", "docker-no-permitido"],
    ['docker image rm "$(docker image ls -q)"', "scripts/construir-imagen.sh", "docker-global"],
    ["docker compose -p otro stop", "scripts/pausar-008.sh", "compose-fuera-de-COMPOSE"],
    ["sudo ufw allow 5008", "scripts/desplegar-prod.sh", "sistema"],
    ["systemctl restart servicio-del-tunel", "scripts/desplegar-prod.sh", "sistema"],
    ["cp x /etc/tunel/config.yml", "scripts/desplegar-prod.sh", "sistema"],
    ["cloudflared tunnel run", "scripts/cargar-prod.sh", "sistema"],
    ["crontab -l", "scripts/respaldar-base.sh", "sistema"],
  ];
  for (const [linea, archivo, regla] of casos) {
    it(`detecta «${linea}» (${regla})`, () => {
      expect(revisar(archivo, linea).map((h) => h.regla)).toContain(regla);
    });
  }

  // mac-launchd: solo los scripts del Mac, y solo en líneas de código.
  const macLaunchd: Array<[string, string]> = [
    ["launchctl kickstart -k gui/501/com.ejemplo.series", "scripts/series-diarias-mac.sh"],
    ["launchctl bootstrap gui/501 x.plist", "scripts/armar-sobre.sh"],
    ["osascript -e 'display notification \"x\"'", "scripts/series-diarias-mac.sh"],
    ['cp x.plist "$HOME/Library/LaunchAgents/"', "scripts/series-diarias-mac.sh"],
    ['"$HOME/bin/tg.sh" "aviso"', "scripts/series-diarias-mac.sh"],
    ['curl -fsS "https://api.telegram.org/botX/sendMessage"', "scripts/series-diarias-mac.sh"],
    ['echo "$TELEGRAM_BOT_TOKEN"', "scripts/armar-sobre.sh"],
  ];
  for (const [linea, archivo] of macLaunchd) {
    it(`detecta «${linea}» en ${archivo} (mac-launchd)`, () => {
      expect(revisar(archivo, linea).map((h) => h.regla)).toContain("mac-launchd");
    });
  }

  it("mac-launchd: pasa en un comentario, y no se aplica a los scripts del VPS (que ya tienen sus reglas)", () => {
    expect(revisar("scripts/series-diarias-mac.sh", "# no usa launchctl ni osascript ni tg.sh")).toEqual([]);
    expect(revisar("scripts/series-diarias-mac.sh", 'ssh -o BatchMode=yes destino "$remoto" <"$sobre"')).toEqual([]);
    expect(revisar("scripts/desplegar-prod.sh", "launchctl list").map((h) => h.regla)).not.toContain("mac-launchd");
  });

  it("deja pasar lo permitido: COMPOSE, stats de los ids del proyecto, systemctl --user y comentarios", () => {
    expect(revisar("scripts/medir-memoria.sh", 'docker stats --no-stream $ids')).toEqual([]);
    expect(revisar("scripts/pausar-008.sh", '"${COMPOSE[@]}" stop')).toEqual([]);
    expect(revisar("scripts/pausar-008.sh", "systemctl --user list-timers")).toEqual([]);
    expect(revisar("scripts/desplegar-prod.sh", "# docker system prune está prohibido")).toEqual([]);
  });

  it("deja pasar el docker image rm acotado: un solo argumento entre comillas dobles que es una variable", () => {
    expect(revisar("scripts/construir-imagen.sh", 'if docker image rm "$r:$tag" >&2; then')).toEqual([]);
    expect(revisar("scripts/desplegar-prod.sh", 'docker image rm "$ref" >/dev/null || informar "⚠️  no se pudo borrar $ref (se sigue)"')).toEqual([]);
    expect(revisar("scripts/construir-imagen.sh", 'docker image rm "$ref"')).toEqual([]);
    // La forma de purgar_imagenes (A-5b): captura el stderr sin $( dentro del comando ni -f.
    expect(revisar("scripts/desplegar-prod.sh", 'if err="$( { docker image rm "$ref" >/dev/null; } 2>&1 )"; then')).toEqual([]);
    expect(revisar("scripts/desplegar-prod.sh", 'if err="$( { docker image rm -f "$ref" >/dev/null; } 2>&1 )"; then').map((h) => h.regla)).toContain("docker-global");
  });

  it("docker info (solo lectura, para el data-root) pasa; docker info con nombres ajenos no", () => {
    expect(revisar("scripts/construir-imagen.sh", "raiz=\"$(docker info --format '{{.DockerRootDir}}' 2>/dev/null)\" || raiz=\"\"")).toEqual([]);
    expect(revisar("scripts/construir-imagen.sh", "docker info pi-app").map((h) => h.regla)).toContain("nombre-ajeno");
  });

  it("deja pasar el docker update de reaplicar_limites, con su forma exacta (mem = memswap sobre el contenedor revisado)", () => {
    expect(revisar("scripts/produccion-comun.sh", 'docker update --memory "$mem" --memory-swap "$mem" "$cid" >/dev/null ||')).toEqual([]);
    expect(revisar("scripts/produccion-comun.sh", 'docker update --memory "$mem" --memory-swap "$mem" "$cid"')).toEqual([]);
  });

  it("el docker update de los límites solo vive en reaplicar_limites (produccion-comun.sh), una sola vez", () => {
    for (const archivo of SCRIPTS) {
      const veces = leer008(archivo).split("\n").filter((l) => !l.trim().startsWith("#") && /(?:^|[\s;|&(`$])docker\s+update\b/.test(l)).length;
      expect(veces, archivo).toBe(archivo === "scripts/produccion-comun.sh" ? 1 : 0);
    }
  });

  it("construir-imagen.sh fija umask 022 antes de crear la carpeta temporal y de extraer con git archive (el shell del Mac puede tener umask 077)", () => {
    const lineas = leer008("scripts/construir-imagen.sh")
      .split("\n")
      .map((texto, i) => ({ texto, i }))
      .filter(({ texto }) => !texto.trim().startsWith("#"));
    const primera = (re: RegExp) => lineas.find(({ texto }) => re.test(texto))?.i ?? -1;
    const umask = primera(/^\s*umask 022\s*$/);
    expect(umask).toBeGreaterThan(-1);
    expect(umask).toBeLessThan(primera(/\bmktemp\b/));
    expect(umask).toBeLessThan(primera(/\bgit\b.*\barchive\b/));
  });
});
