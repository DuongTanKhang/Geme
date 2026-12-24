// Compile test-only TSX with the calling application's own TypeScript and React.
const { createRequire } = require("node:module");
const path = require("node:path");
const localRequire = createRequire(path.join(process.cwd(), "package.json"));
const ts = localRequire("typescript");
require.extensions[".tsx"] = (module, filename) => {
  const source = require("node:fs").readFileSync(filename, "utf8");
  const result = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  module._compile(result.outputText, filename);
};
