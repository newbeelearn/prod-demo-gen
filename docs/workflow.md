# Workflow

1. Create the demo skeleton:
   `node bin/pdg.js new my-demo --url http://localhost:3000/`
2. Record your steps with `npx playwright codegen http://localhost:3000/` and paste the statements into `demos/my-demo/my-demo.spec.ts` between the `demo.scene(...)` marker lines (see `docs/writing-demos.md`).
3. Check that the test still passes as a normal test:
   `npx playwright test demos/my-demo/my-demo.spec.ts`
4. Run the whole pipeline (needs the Kokoro server, see `docs/kokoro-setup.md`; add `--mock` to try without it):
   `node bin/pdg.js run my-demo`
   The final video is `.build/my-demo/demo.mp4`. Add `--draft` for a quick low-resolution preview.
5. Review: `node bin/pdg.js preview my-demo` and open `.build/my-demo/preview.html` in a browser; read the lint output (`node bin/pdg.js lint my-demo`).
6. Change narration text and run again: only the affected stages run. The run report shows what ran and why.

When something changes that the pipeline cannot see:
- The application under test changed: `node bin/pdg.js run my-demo --from record` (re-records and re-renders).
- Force a stage range: `--from collect --to synthesize`, or `--force`.

Settings: `pdg.config.json` (all demos) and `demos/my-demo/demo.config.json` (this demo only; objects are merged, arrays and values are replaced). Both files point to `pdg.config.schema.json`, so editors such as VS Code complete and check the settings. The log of every run is `.build/my-demo/pipeline.log`.
