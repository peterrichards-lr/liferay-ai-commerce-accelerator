# Quick Start & Installation Guide

This guide covers the deployment, configuration, and execution of the **Liferay AI Commerce Accelerator (AICA)**.

---

## 🎭 The Sales Engineering Demo

AICA is designed specifically as a Sales Engineering (SE) demonstration tool. To support diverse demonstration requirements, it is built to be turnkey and highly portable.

If you are an SE looking to run the AICA demo immediately without compiling code, the **Liferay Docker Manager (LDM)** remote import pipeline is the fastest route.

### 1. Install LDM

If you do not have LDM installed, install the standalone binary:

```bash
# macOS (Apple Silicon)
sudo curl -L https://github.com/peterrichards-lr/liferay-docker-manager/releases/latest/download/ldm-macos-arm64 -o /usr/local/bin/ldm && sudo chmod +x /usr/local/bin/ldm
```

_(For Windows, Linux, or Intel Macs, refer to the [Official LDM Repository](https://github.com/peterrichards-lr/liferay-docker-manager))._

If LDM is already installed, run `ldm upgrade` first. Quickstart needs LDM
v2.26.15 or later on a machine that has never run a shared search container:
v2.26.11 to v2.26.14 stop with `'liferay-search-global' container does not exist`
([LDM-#2434](https://github.com/peterrichards-lr/liferay-docker-manager/issues/2434),
[LDM-#2471](https://github.com/peterrichards-lr/liferay-docker-manager/issues/2471)).

> **What has actually been exercised.** AICA's automated verification runs on
> Linux (`ubuntu-latest`), and the release package is built there. Interactive
> verification is done on macOS (Apple Silicon). **No part of this path has been
> exercised on Windows or on an Intel Mac**. After every release, CI runs
> `ldm quickstart aica` against the published package on Linux and checks what a
> user would notice first: Liferay and the microservice answer over HTTPS, the
> DXP domain is the project's own host, and the site initializer has run
> (`quickstart-check.yml`). It runs after publication, so it reports a broken
> release rather than preventing one. The rest of our suite exercises
> `ldm import` and `ldm run` against a checked-out tree, which is a different
> entry point from the one above.
>
> On Windows, LDM's own verification covers importing a local package and
> deploying OSGi modules, but not `ldm quickstart`, client extensions that
> Liferay has to register, fragment overrides or a custom host name. Before
> each release we check that every file name in the package is one Windows can
> create. One limit is yours to respect: **run `ldm quickstart aica` from a
> short directory, such as `C:\demos`**. Windows refuses paths longer than 260
> characters unless long paths are enabled, the package's deepest file sits
> about 190 characters below the directory you start in, and LDM skips a file
> it cannot write without reporting it.
>
> Nothing here is known to be broken. If you are on Windows or an Intel Mac you
> are the first to walk it, so please
> [open an issue](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/issues)
> with what you hit rather than assuming it is your setup. See
> [#1292](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/issues/1292).

### 2. Provide your own DXP licence

AICA runs on Liferay DXP, which needs an activation key. **The release package
does not include one and never will**: a licence is yours to provide, and is not
something we can distribute in a `.ldmp`. Without one, Liferay boots to its
activation page instead of the demo.

Put your activation key (the `.xml` file) in LDM's shared common directory
**before** you run quickstart. LDM copies every `*.xml` there into the project's
`deploy/` folder on each run:

```bash
mkdir -p ~/.ldm/common
cp /path/to/activation-key.xml ~/.ldm/common/
```

To keep it somewhere else, point `LDM_COMMON_DIR` at that directory instead.
`ldm system doctor` reports which licence LDM found.

Our CI does the same with its own key when it checks a release; it never goes
into the package.

### 3. Import & Launch AICA

Run the following command to automatically download the latest release package and launch the DXP container stack:

```bash
ldm quickstart aica
```

LDM will boot the database, Liferay, and the Microservice. Once booted, the Site Initializer automatically builds your demo storefront.

> [!NOTE]
> **Before DXP 2026.Q4.0 (U155), restart Liferay once after the first boot.**
> On those versions Liferay registers AICA's OAuth application before the AICA
> Configuration object exists, and does not grant the object's scope
> afterwards. Until it is restarted, AICA cannot read its configuration, and
> the microservice logs `Liferay refused the AICA configuration read (403)`.
>
> ```bash
> docker restart liferay-ai-commerce-accelerator
> ```
>
> AICA recovers within about a minute of Liferay coming back, and the restart
> is needed once, not on every start. From 2026.Q4.0 Liferay grants the scope
> by itself once the object is created
> ([LPD-116037](https://liferay.atlassian.net/browse/LPD-116037), fixed by
> LPD-111409), so no restart is needed
> ([#1387](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/issues/1387)).
>
> The release package boots **2026.Q4.0** from v3.3.61, so `ldm quickstart aica`
> needs no restart. The restart applies to an earlier package, or to AICA
> deployed on an older DXP.

The release package ships the client extensions, OSGi modules, and site initializer — **not** a database dump. AICA installs against vanilla DXP and every component creates what it needs on setup, so the package stays around 4.5 MB rather than 1 GB and never carries stale pre-seeded data. Populate the catalog yourself once the stack is up, which takes about two minutes:

```bash
aica generate --demo --products 10 --accounts 10 --orders 50
```

`aica` is the command-line client in a clone of this repository; the
[CLI reference](./CLI.md) shows how to run it. Or use the **AI Data Generator** screen in Liferay, described in [Features & Capabilities](./FEATURES.md).

### 4. Give Docker enough memory

A database-free package means the first boot _creates_ the environment rather than restoring one: schema creation, client-extension deployment, the whole site initializer run and indexing, concurrently and at peak. LDM sizes the Liferay heap from the memory Docker reports — `-Xms2048m -Xmx3072m` with a 512 MB metaspace at or below 8 GB, half the reported memory above it — so a smaller allocation does not buy a proportionally smaller stack.

On a Docker allocation of 8 GB, that first boot has been seen killed by the kernel out-of-memory reaper, which surfaces only as `Timed out waiting for Liferay to become healthy` ([#563](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/issues/563)). Allocate 12 GB or more where the machine allows it. Where it does not, cap the heap rather than the container: `jvm_heap_max` in `~/.ldmrc` applies to every project, and `ldm run --jvm-args` applies to one.

---

## 🛠️ Developer Setup (Manual Build)

If you are contributing to AICA or want to run it from source, follow these steps.

### Prerequisites

- **Node.js**: v22+ (LTS recommended)
- **Liferay DXP/Portal**: 7.4+
- **Yarn**: 1.22+
- **Liferay Blade CLI**

**Required Feature Flag:**
To support automated scaffolding of site pages and template linking, you must enable **LPD-35443 (Page Management API)** in Liferay.
_(Note: If using LDM, this is handled automatically)._

### 1. Workspace Setup

Run from the root directory to install all dependencies:

```bash
npm install
```

### 2. Full Deployment to Liferay

To perform a full, clean deployment of all client extensions (including the `ai-commerce-accelerator-batch` extension required for data definitions):

```bash
blade gw clean deploy
```

### 3. Subsystem Development

For active development, you can run the microservice and frontend independently.

**🚀 Microservice:**

```bash
cd client-extensions/ai-commerce-accelerator-microservice
npm start
```

_The service will start on `http://localhost:3001`._

**🖥️ Frontend:**

```bash
cd client-extensions/ai-commerce-accelerator-frontend
npm run dev
```

_The UI will be available at `http://localhost:5173`._

---

## 🧪 Testing & Verification

### Automated LDM E2E Verification (Recommended)

To verify the entire stack (Microservice, Frontend, and Liferay Integration) in a clean environment, use the provided orchestrator:

```bash
LIFERAY_API_PASSWORD=test LIFERAY_API_USERNAME=test@liferay.com bash scripts/run-e2e-ldm.sh -v -k
```

### Unit Tests & Quality Gates

You can run tests for all components from the root:

```bash
npm test
```

The project implements an enforced testing strategy. The `deploy` task is dependent on `testAllCX`, meaning **client extensions will only be deployed if all tests pass**. We target a minimum of **45% statement coverage** across the SDK and microservice codebases (`vitest.config.mjs`).

---

## Packaging (.ldmp)

To package the AICA suite into a single `.ldmp` bundle for distribution, use LDM's own packaging command directly (the standalone `scripts/package-ldmp.sh` wrapper was removed — see `.github/workflows/package-ldmp.yml` for the CI invocation):

```bash
# Stop the stack, then empty Liferay's data and state volumes
ldm stop -p aica-e2e -y
docker run --rm -v aica-e2e-data:/v alpine sh -c 'rm -rf /v/..?* /v/.[!.]* /v/* 2>/dev/null; true'
docker run --rm -v aica-e2e-state:/v alpine sh -c 'rm -rf /v/..?* /v/.[!.]* /v/* 2>/dev/null; true'
rm -rf aica-e2e/data aica-e2e/osgi/state

# Snapshot, then package that snapshot
ldm snapshot -p aica-e2e -y
ldm package aica-e2e --use-latest --repo <your-github-repository> -y
```

This outputs a `.ldmp` bundle and a SHA-256 checksum file, around 4.5 MB. See `.github/workflows/package-ldmp.yml` for the exact release invocation.

Several things about this sequence are not obvious, and each cost a failed release to learn:

- **The database is excluded by stopping the stack, not by a flag.** LDM decides whether to bundle a dump purely by probing whether the database container is running. `ldm snapshot --files-only` is accepted by the CLI but read by no code path, so it has no effect.
- **Emptying the volumes matters as much as stopping.** Snapshotting dehydrates the `data` and `state` Docker volumes back onto the host and archives them, which keeps the bundle near 1 GB even with no database. Empty them through a throwaway mount rather than `docker volume rm`, which refuses while a stopped container still references them.
- **`--host-name` and `--ssl` on `ldm package` do nothing.** `cmd_package` takes no such parameters. The published values come from the snapshot's `meta`, which the release workflow rewrites directly. Left alone, the package inherits whatever the build environment used.
- **The workflow strips pinned client-extension routes.** The snapshot captures the Liferay service's environment into `custom_env`, which _is_ propagated to consumers on import — including `LIFERAY_ROUTES_CLIENT_EXTENSION_..._MICROSERVICE` pointing at the build environment's own container hostname, which resolves nowhere else. Dropping it lets Liferay auto-register the route for the consumer's project when the client extension is deployed, which is the same reason `serviceAddress` is never hand-edited in `client-extension.yaml`.
- **The workflow strips the build environment's search topology.** The harness boots with `--sidecar`, so LDM writes `...ElasticsearchConfiguration.operationMode=EMBEDDED` into `files/portal-ext.properties` and captures the matching `LIFERAY_ELASTICSEARCH_*` variables into `custom_env`. Both reach the consumer: the properties file is restored as layer 2 of LDM's properties cascade, where `module.framework.properties.*` outranks the OSGi config LDM writes for shared search, and `custom_env` is appended to the Liferay service _after_ LDM's own search settings, so a repeated key is the one Docker Compose resolves to. A consumer whose project resolved to shared search would therefore start a second Elasticsearch inside the Liferay container — `-Xms1g -Xmx2g -XX:+AlwaysPreTouch` by default on `2026.q1.7-lts`, on top of the heap LDM sized for the whole machine. `scripts/sanitize-ldm-package.cjs` removes both, and verification fails the release if either comes back.
- **The workflow keeps the build's own files out of the package.** `ldm import .` copies this repository's `scripts/` into the project, and Liferay runs every script in `/mnt/liferay/scripts` at boot, so a consumer's Liferay would run our tooling. `routes/default/` holds what the build's Liferay wrote: OAuth client credentials that are dead on any other install, and a DXP tree naming the build's host. The workflow empties both directories before snapshotting, keeping the directories themselves, and verification fails the release if anything comes back. It also strips any `LIFERAY_JDBC_PERIOD_*` key from `custom_env`, because with one present LDM writes no `jdbc.*` properties, and the packaged `jdbc.default.url`, which names the build's database container, would survive.
- **The workflow also declares `client_extensions` itself.** LDM derives `includes_client_extensions` from `cx/`, `deploy/` and the build directory, but `client_extensions` from the build directory alone — so a package can truthfully say it includes extensions and then list none. The workflow reads the list out of `files.tar.gz` and writes it, and verification fails the release if the declared list and the shipped archives disagree.

Verification is a script rather than a workflow step, so none of the above has to be taken on trust:

```bash
node scripts/verify-ldm-package.cjs liferay-ai-commerce-accelerator.ldmp
```

It makes every check listed above against any `.ldmp` on disk — an already published one included — printing what it found and exiting non-zero with the list of things it refuses. The release workflow calls the same script, so a release can be reproduced locally without pushing a tag. It compares the packaged OSGi bundles against `bundles/osgi/modules` and complains if that directory is absent; pass `--staged-dir <dir>` to point it elsewhere.

To capture a specific local state including your PostgreSQL data — useful for handing an environment to a colleague — package while the stack is running and skip the volume cleanup. That is deliberately not what ships in releases.

---

## ♻️ Resetting a Local Bundle

The Liferay Workspace plugin has no bundle reset task — `clean` removes only the build directory, and the `clean*` family it adds leaves `bundles/` untouched. Two tasks fill that gap:

```bash
# Light: database, OSGi state and Tomcat work. Deployed artifacts and logs are kept.
./gradlew resetBundleState

# Full: the above, plus client extensions, OSGi modules, pending deployments and logs.
./gradlew resetBundleFull
```

`resetBundleFull` **preserves the activation key** (`osgi/modules/*.xml`); removing it would mean re-licensing the bundle.

Logs are cleared only by the full reset. A light reset is often run to reproduce a problem, and the logs are the record of what was just seen.

Both refuse to run while anything is listening on port 8080, because deleting `bundles/data` under a live Tomcat corrupts the database rather than resetting it. Stop Liferay first.

After a full reset, redeploy with `blade gw deploy`.

---

## ⚠️ Known Issues & Troubleshooting

### Node.js Versioning Constraint

**Liferay's internal build process enforces Node.js 22.22.2** (pinned via `nodeVersion` in `build.gradle`). Attempts to override this with newer Node.js versions via Gradle properties conflict with Liferay's build requirements. The microservice itself, running in Docker, is immune to this and uses whatever modern Node.js version its own Dockerfile specifies.

### 401 Unauthorized Loop (Account Lockout)

Liferay DXP locks out user accounts after **5 failed login attempts**. During automated E2E testing, early connection attempts before authentication modules are fully active can lock out the admin user.
_Fix_: The E2E Test Orchestrator auto-recovers. To fix manually, run this SQL query on your database:

```sql
UPDATE user_ SET lockout = false, lockoutDate = null, failedLoginAttempts = 0 WHERE emailaddress = 'test@liferay.com';
```

### Harmless `OptimisticLockException` Logs

During initial boot, you may see `OptimisticLockException` for `UserImpl`. This is caused by parallel connections competing to increment the `failedLoginAttempts` counter. **This exception is entirely harmless and expected.**

<!-- markdownlint-disable MD036 MD049 -->

---

_Last Reviewed: 2026-12-04_
