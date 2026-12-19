import { transformSync } from "esbuild";

export default {
  process(sourceText, sourcePath) {
    const { code, map } = transformSync(sourceText, {
      loader: sourcePath.endsWith(".tsx") ? "tsx" : "ts",
      format: "esm",
      target: "es2022",
      sourcemap: "inline",
      sourcefile: sourcePath,
    });
    return { code, map };
  },
};
