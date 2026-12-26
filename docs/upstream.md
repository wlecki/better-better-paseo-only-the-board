# Reviewing Better Paseo updates

Reviewed through [0d638459](https://github.com/RoundRedDot/better-paseo/commit/0d638459d997c78cf0ad2430bd7ef902165f1e53).

On 2026-12-26 we reviewed [nine commits](https://github.com/RoundRedDot/better-paseo/compare/fbf7c68...0d638459). We took [the phone button outline fix](https://github.com/RoundRedDot/better-paseo/commit/71ec7d30989fe0370de0de9522e15857c73a69cf) and its tests. We skipped changes to embedded conversations, chat history, Markdown, favicons and upstream release docs.

Fetch the latest changes from [RoundRedDot/better-paseo](https://github.com/RoundRedDot/better-paseo). Add it as the `upstream` remote once per checkout.

```sh
git fetch upstream main
git log --reverse --oneline 0d638459..upstream/main
git diff --stat 0d638459..upstream/main
```

Check the full list. Changes to turn timing, host settings or the build can affect cards even when no board file changed. Take fixes that improve the board. For mixed commits, port just the board changes with their tests. Record the last commit you reviewed here, including when you skip a release.

Run `npm ci --ignore-scripts`, `npm run typecheck`, `npm test`, `npm run check:hermes` and `npm run build:client`. Check the [integration tests](../test/integration/README.md) for changes to data or actions.

## Performance checks

Check that Overview loads by default on supported devices and that a saved Classic choice survives a restart. Classic with hidden counts should leave no sidebar task subscriptions. Verify that opening a card loads its details and opens the right agent in Paseo.

The listing compares the minified main bundle on Git installs against 1,416,667 bytes at fbf7c68. The separate board bundle was 1,074,600 bytes. Measure both before the install wrapper and compression.

```sh
node --input-type=module -e 'import { buildClient } from "./scripts/build-client.mjs"; const { main, chunk } = await buildClient(); console.log({ main: Buffer.byteLength(main), board: Buffer.byteLength(chunk) })'
```

Paseo loads a directory checkout in one bundle. Use a Git install to measure reconnects and time the first board open separately.
