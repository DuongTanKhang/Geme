import { readFileSync, writeFileSync } from "node:fs";
const root = new URL("../", import.meta.url);
const source = readFileSync(new URL("outputs/geme-api/src/collections/collection-contract.ts", root), "utf8").replace(/\r\n/g,"\n");
for (const path of ["outputs/geme-admin/app/collection-contract.ts", "outputs/geme/app/lib/collection-contract.ts"]) {
  const file = new URL(path, root);
  if (process.argv.includes("--check")) {
    if (readFileSync(file,"utf8").replace(/\r\n/g,"\n") !== source) throw new Error("Collection contract differs: " + path);
  } else writeFileSync(file, source);
}
