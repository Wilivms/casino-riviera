import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rootNodeFromAnchor, type AnchorIdl } from "@codama/nodes-from-anchor";
import { renderVisitor } from "@codama/renderers-js";
import { createFromRoot } from "codama";

const root = resolve(import.meta.dirname, "../../..");
const idl = JSON.parse(readFileSync(resolve(root, "target/idl/riviera.json"), "utf8")) as AnchorIdl;
const codama = createFromRoot(rootNodeFromAnchor(idl));
await codama.accept(
  renderVisitor(resolve(import.meta.dirname, ".."), {
    generatedFolder: "src/generated",
    syncPackageJson: false,
    importExtension: "js",
    formatCode: false,
    deleteFolderBeforeRendering: true,
  }),
);
console.log("generated riviera client");
