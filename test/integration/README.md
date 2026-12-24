# Board integration tests

Run `PASEO_BIN="$(command -v paseo)" npm run test:integration` with the Paseo CLI installed. The tests use temporary daemon homes and a test provider. They cover lane changes, archive scope, subagents and workspace recovery. The unit suite runs separately with `npm test`.
