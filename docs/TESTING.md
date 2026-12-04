# Testing

AICA is tested in layers. The unit tests and linters need nothing but the
repository. The end-to-end suite needs a running Liferay, which it builds for
itself with LDM. This page says what each layer covers, how to run it, and
where it runs in CI.

The toolchain the commands below assume is on
[Prerequisites](./PREREQUISITES.md#to-build-and-run-from-source).

## Unit tests

```bash
yarn test
```

This runs every workspace's Vitest suite: the microservice, the frontend and
the other client extensions. It then runs the Python tests for the scripts in
`scripts/`. To run one workspace, run `yarn test` inside its directory.

Unit tests never call an AI provider or a Liferay. They cover the generators,
routes, workflow and configuration code against stubs.

## Linters

```bash
yarn lint
yarn prettier --check .
```

`yarn lint` runs ESLint in every workspace and then the repository's own
checks:

| Check           | What it refuses                                                       |
| --------------- | --------------------------------------------------------------------- |
| `lint:md`       | Markdown style violations (markdownlint).                             |
| `lint:docs`     | Broken links between documents.                                       |
| `lint:cx`       | Invalid `client-extension.yaml` files.                                |
| `lint:json`     | Duplicate keys in JSON files, which a parser would silently collapse. |
| `lint:lockfile` | A `yarn.lock` that no longer describes the `package.json` files.      |

A commit runs Prettier and ESLint on the staged files through Husky.

## Pull request checks

Every pull request runs **CI/build-and-test**, which must pass to merge. It
runs the checks above, a shell lint, a scan for leaked secrets, a dependency
audit, the Gradle build and `yarn test`. A pull request that changes only
documentation skips the build and reports **CI/suite-skipped** instead.

A pull request that touches the documentation also builds this site with
`mkdocs build --strict` and checks every changed page's review date. Run the
same locally with:

```bash
pip install -r docs/requirements.txt
mkdocs build --strict
python3 scripts/check_docs_review.py
```

## End-to-end suite

The end-to-end suite deploys AICA into a real Liferay and drives it through
the browser and the CLI with Playwright. `scripts/run-e2e-ldm.sh` builds the
stack with LDM, deploys the client extensions, runs the suite and tears the
stack down:

```bash
LIFERAY_API_USERNAME=test@liferay.com LIFERAY_API_PASSWORD=test \
  bash scripts/run-e2e-ldm.sh -v -k
```

| Flag                | Effect                                                        |
| ------------------- | ------------------------------------------------------------- |
| `-v`, `--verbose`   | Print each step.                                              |
| `-k`, `--keep`      | Keep the stack afterwards, for inspecting a failure.          |
| `-i`, `--init-only` | Build the stack and stop before the tests.                    |
| `-p <name>`         | Reuse an existing LDM project instead of creating `aica-e2e`. |
| `--node <target>`   | Run the stack on a remote LDM node rather than this machine.  |
| `--no-ssl`          | Serve the stack over HTTP.                                    |

The stack boots the DXP version in `liferay.workspace.product`, so the suite
always tests the line AICA pins. It needs your own DXP activation key: set
`LIFERAY_LICENSE_FILE` to the key file's path, or `LIFERAY_LICENSE` to its
contents. Without one, Liferay answers every request with its activation page
and the suite fails. See
[E2E & orchestration](./deep-dives/e2e-and-orchestration.md) for how the
orchestrator works.

The specs are in `playwright/tests/e2e/`:

| Spec                     | Covers                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `auth.setup.js`          | Signs in once and saves the session for the rest.                                                       |
| `dashboard.spec.js`      | Generation and deletion from the screens, in demo and live mode, and resuming a session after a reload. |
| `import.spec.js`         | Dataset and configuration import and export, read back from Liferay.                                    |
| `cli.spec.js`            | The `aica` CLI: connect, generate, export, delete, import and `config`.                                 |
| `teardown-locks.spec.js` | Deletion of a catalogue whose base price list Liferay locks.                                            |

### AI providers in the suite

By default the suite spends nothing. Generation runs use `--demo`, and the
dataset tests import a pre-generated file.

Tests that need a real provider are skipped unless `OPENAI_API_KEY` or
`GEMINI_API_KEY` is set. With a key, they generate a live catalogue, which
**costs money** and takes several minutes. Setting `GEMINI_API_KEY=mock-sandbox`
instead gives deterministic mock data with no calls.

## End-to-end in GitHub Actions

The **E2E Verification** workflow runs the same suite. It runs every night
when `master` has changed since its last successful run, after each release
(see [Releases](./RELEASES.md)), and by hand:

```bash
gh workflow run e2e-verification.yml --ref master \
  -f node_target=nightly -f ai_provider=openai
```

| Input         | Values                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| `node_target` | `local` runs the stack on the GitHub runner. `nightly`, or a node's name, runs it on a remote LDM node. |
| `ai_provider` | `none` (the default) spends nothing. `openai` or `gemini` runs the live tests and costs money.          |

The workflow uses the LDM version in the repository variable `LDM_VERSION`.

### On pull requests

A pull request to `master` that touches a path where a defect can only show up
in a deployed stack also runs the suite, through **E2E on Pull Request**. That
covers the orchestrator, the specs, the client-extension manifests and
`LCP.json` files, the microservice's `Dockerfile`, bootstrap and LXC
resolution, the SDK pin in either `package.json`, `gradle.properties`,
`build.gradle`, and the two workflows. The full list, and why each path is on
it, is in `.github/workflows/e2e-pull-request.yml`.

These runs are always local: the stack runs on the GitHub runner, in three
shards, and never on a remote node. No live AI provider is used. The run is
not a required check, and a newer push cancels the older run. Pull requests
from forks and from Dependabot skip it, because they get no secrets and the
portal cannot be activated without the licence.

## After a release

The **Quickstart Check** workflow runs after each release is packaged. It runs
`ldm quickstart aica` against the published package on Linux and checks that
Liferay and the microservice answer over HTTPS and that the site initializer
has run. It runs after publication, so it reports a broken release rather than
preventing one. See [Releases](./RELEASES.md).

<!-- markdownlint-disable MD036 MD049 -->

---

_Last Reviewed: 2026-12-04_
