// The box's bundles: each entry and everything it imports, the
// workspace's packages and node_modules alike, as one ES module file that
// runs on Node 22 alone, so the box holds no repo and no node_modules.
//
// Run from a package, by its `bundle` script, with entry and output in pairs:
//   node ../../deploy/bundle.mjs src/main.ts dist/server.mjs [<entry> <out> …]
// It empties the package's `dist/` first.
import { rmSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const pairs = process.argv.slice(2);
if (pairs.length === 0 || pairs.length % 2 !== 0) {
  console.error("usage: bundle.mjs <entry> <outfile> [<entry> <outfile> …]");
  process.exit(1);
}

rmSync("dist", { recursive: true, force: true });

for (let i = 0; i < pairs.length; i += 2) {
  const [entry, outfile] = [pairs[i], pairs[i + 1]];
  const result = await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    // `pg` asks for its native binding only when told to; it is never installed.
    external: ["pg-native"],
    // Some dependencies are CommonJS and `require` Node's built-ins; an ES
    // module has no `require` of its own, so the bundle is given one.
    banner: {
      js: "import { createRequire as __piggyCreateRequire } from 'node:module'; const require = __piggyCreateRequire(import.meta.url);",
    },
    // zod says it has no side effects, and esbuild then drops the call that
    // sets up a module a dynamic `import()` made lazy (the recordings): the
    // bundle reads every module as written instead.
    ignoreAnnotations: true,
    legalComments: "none",
    metafile: true,
    logLevel: "warning",
  });
  const bytes = Object.values(result.metafile.outputs).reduce((sum, out) => sum + out.bytes, 0);
  console.log(`${path.relative(process.cwd(), outfile)} · ${(bytes / 1024).toFixed(0)} KB`);
}
