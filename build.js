import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const dist = fileURLToPath(new URL("./dist/", import.meta.url));
mkdirSync(dist, { recursive: true });
cpSync(new URL("./public/", import.meta.url), dist, { recursive: true });
writeFileSync(
  new URL("./dist/config.js", import.meta.url),
  "export const standalonePreview=true;\n",
);
console.log("Частная демонстрационная сборка готова в dist.");
