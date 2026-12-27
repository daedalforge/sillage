import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const bump = process.argv[2];
if (bump !== "minor" && bump !== "patch") {
  console.error("Usage : node scripts/bump-version.mjs <minor|patch>");
  process.exit(1);
}

const root = process.cwd();
const read = (path) => readFileSync(resolve(root, path), "utf8");
const write = (path, content) => writeFileSync(resolve(root, path), content);
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function replaceOnce(content, pattern, replacement, file) {
  const updated = content.replace(pattern, replacement);
  if (updated === content) {
    throw new Error(`Version introuvable dans ${file}.`);
  }
  return updated;
}

const packageJson = JSON.parse(read("package.json"));
const current = packageJson.version;
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(current ?? "");
if (!match) {
  throw new Error(`Version invalide dans package.json : ${current}`);
}
const major = Number(match[1]);
const minor = Number(match[2]);
const patch = Number(match[3]);
const next = bump === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;

packageJson.version = next;
write("package.json", `${JSON.stringify(packageJson, null, 2)}\n`);

const lockPath = "package-lock.json";
let lockText = read(lockPath);
lockText = replaceOnce(
  lockText,
  new RegExp(`(^\\{\\n  "name": "sillage",\\n  "version": )"${escapeRegExp(current)}"`, "m"),
  `$1"${next}"`,
  lockPath
);
lockText = replaceOnce(
  lockText,
  new RegExp(
    `("": \\{\\n      "name": "sillage",\\n      "version": )"${escapeRegExp(current)}"`,
    "m"
  ),
  `$1"${next}"`,
  lockPath
);
JSON.parse(lockText);
write(lockPath, lockText);

const tauriPath = "src-tauri/tauri.conf.json";
const tauriConfig = JSON.parse(read(tauriPath));
if (tauriConfig.version !== current) {
  throw new Error(`Version incohérente dans ${tauriPath}.`);
}
tauriConfig.version = next;
write(tauriPath, `${JSON.stringify(tauriConfig, null, 2)}\n`);

const cargoTomlPath = "src-tauri/Cargo.toml";
write(
  cargoTomlPath,
  replaceOnce(
    read(cargoTomlPath),
    new RegExp(`(\\[package\\]\\nname = "sillage"\\nversion = )"${escapeRegExp(current)}"`),
    `$1"${next}"`,
    cargoTomlPath
  )
);

const cargoLockPath = "src-tauri/Cargo.lock";
write(
  cargoLockPath,
  replaceOnce(
    read(cargoLockPath),
    new RegExp(`(\\[\\[package\\]\\]\\nname = "sillage"\\nversion = )"${escapeRegExp(current)}"`),
    `$1"${next}"`,
    cargoLockPath
  )
);

const projetPath = "PROJET.md";
write(
  projetPath,
  replaceOnce(
    read(projetPath),
    new RegExp(`v${escapeRegExp(current)}`, "g"),
    `v${next}`,
    projetPath
  )
);

console.log(next);
