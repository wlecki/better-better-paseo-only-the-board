# Reviewing Better Paseo updates

Last reviewed upstream commit is [fbf7c68](https://github.com/RoundRedDot/better-paseo/commit/fbf7c68e3c4674f3e4847b6f407f776bfa3c3216).

Fetch the latest changes from [RoundRedDot/better-paseo](https://github.com/RoundRedDot/better-paseo). Add it as the `upstream` remote once per checkout.

```sh
git fetch upstream main
git log --reverse --oneline fbf7c68..upstream/main
git diff --stat fbf7c68..upstream/main
```

Check the full list. Changes to turn timing, host settings or the build can affect cards even when no board file changed. Take fixes that improve the board. For mixed commits, port just the board changes with their tests. Record the last commit you reviewed here, including when you skip a release.

Run `npm ci --ignore-scripts`, `npm run typecheck`, `npm test`, `npm run check:hermes` and `npm run build:client`. Check the [integration tests](../test/integration/README.md) for changes to data or actions.

## Performance checks

Keep the plain sidebar shortcut free of task subscriptions. Check that opting into counts or the overview still works. Verify that opening a card loads its details and opens the right agent in Paseo.

The listing compares the minified main bundle on Git installs against 1,416,667 bytes at fbf7c68. The separate board bundle was 1,074,600 bytes. Measure both before the install wrapper and compression.

```sh
node --input-type=module -e 'import { buildClient } from "./scripts/build-client.mjs"; const { main, chunk } = await buildClient(); console.log({ main: Buffer.byteLength(main), board: Buffer.byteLength(chunk) })'
```

Paseo loads a directory checkout in one bundle. Use a Git install to measure reconnects and time the first board open separately.
