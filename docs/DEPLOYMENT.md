# Deployment

AICA is a set of client extensions, three shared OSGi modules and a Node.js
microservice. Where each piece runs depends on where your Liferay is. This
page covers the four arrangements AICA supports and what is particular to
each.

| Your Liferay                    | Use                                                                 |
| ------------------------------- | ------------------------------------------------------------------- |
| None yet; you want the demo     | [The release package](#the-release-package), through LDM            |
| A bundle or container you run   | [Your own Liferay](#your-own-liferay), from source                  |
| Liferay Cloud (PaaS)            | [Liferay Cloud](#liferay-cloud)                                     |
| Liferay Experience Cloud (SaaS) | [A local microservice](#liferay-experience-cloud-saas) targeting it |

Whichever you choose, the shared OSGi modules must be built for the DXP line
Liferay runs. AICA pins **DXP 2026.Q4.0** and shared modules **v3.7.0**, which
also run on later 2026.Q4 patches; see
[Shared OSGi modules](./LOCAL_EXECUTION.md#shared-osgi-modules) for why
another quarter will not do.

## The release package

Each [release](./RELEASES.md) publishes `liferay-ai-commerce-accelerator.ldmp`,
an LDM package holding the client extensions, the shared OSGi modules and the
site initializer. It holds no database: every component creates what it needs
on first boot, which keeps the package around 4.5 MB.

```bash
ldm quickstart aica
```

The [Quick Start](./QUICKSTART.md) walks through it, including the licence you
must supply. The package boots the DXP version it was built and tested on, not
the latest one.

To build a package yourself, see [Packaging (.ldmp)](./QUICKSTART.md#packaging-ldmp).

## Your own Liferay

From a clone of this repository, with the [prerequisites](./PREREQUISITES.md)
installed:

```bash
yarn install
./gradlew deploy
```

`deploy` builds every client extension and copies it to
`bundles/osgi/client-extensions/`. It also downloads the pinned shared OSGi
modules into `bundles/osgi/modules/`, and refuses to when the bundle installed
under `bundles/` runs another quarter, or an earlier patch than the pin. To deploy to a Liferay elsewhere,
copy those files to the same directories under that Liferay's home.

The microservice runs outside Liferay. Start it through Gradle, so it
discovers the OAuth credentials Liferay wrote for it:

```bash
./gradlew :client-extensions:ai-commerce-accelerator-microservice:packageRunStart
```

[Local execution](./LOCAL_EXECUTION.md) is the full runbook, including the
feature flag Liferay needs and how to configure `.env`.

## Liferay Cloud

On Liferay Cloud the client extensions deploy as they do for any project.
The microservice's `LCP.json` declares it as a service on port 3001 with a
health check at `/api/v1/health`. What is specific to AICA is the shared OSGi
modules.

They are not built into your project. `lcp-scripts/deploy.sh` downloads them
from their GitHub release when Liferay boots. To use it, copy it into your
Liferay Cloud workspace as `liferay/configs/<environment>/scripts/deploy.sh`.
Liferay's image runs it on every start, and its log lines appear in
`lcp log -s liferay` prefixed `[deploy.sh]`.

At boot it:

1. reads the DXP line the image runs from `portal-impl.jar`;
2. fetches the release's `modules.json` manifest;
3. downloads each module, checks it was built for the pinned line, and
   verifies its SHA-256 checksum. The image may run the pinned line or a later
   patch of the same quarter, such as 2026.Q4.1 for a 2026.Q4.0 pin;
4. moves the modules into `/opt/liferay/deploy`.

Any failure skips the affected modules and lets the boot continue, with an
`ERROR` or `WARNING` in the log. A module that would not resolve is never
staged, because a module that fails to resolve shows up only as its endpoint
returning 404.

### Moving to another DXP line

`deploy.sh` pins the modules with `RELEASE` and `EXPECTED_DXP_LINE`. When the
environment moves to a new DXP line:

1. **Move the Liferay image first.** `deploy.sh` compares the image's line
   with `EXPECTED_DXP_LINE`. On another quarter, or an earlier patch, it
   stages nothing and logs which lines it found. A later patch of the same
   quarter needs no change to `deploy.sh`.
2. Then take the `deploy.sh` from the AICA release that matches the new line,
   or set `RELEASE` and `EXPECTED_DXP_LINE` to a shared-modules release built
   for it.

### Staying on 2026.Q3

AICA itself targets 2026.Q4.0, but a team running these modules on Liferay
Cloud reports that Q4 is not yet stable there, and is staying on 2026.Q3.9.
That is a report from the field; AICA has not tested Q4 on Liferay Cloud
either way.

To stay on Q3, keep the current `deploy.sh` and pin the last shared-modules
release built for it:

```bash
RELEASE=v3.5.4
EXPECTED_DXP_LINE=dxp-2026.q3.0
```

It accepts any later 2026.Q3 patch, and logs, for example,
`Portal runs 2026.Q3.9, a later patch of dxp-2026.q3.0`.

## Liferay Experience Cloud (SaaS)

A SaaS instance cannot run AICA's microservice, so the microservice runs on
your machine and writes to the instance over its APIs. The
[SaaS targeting guide](./SaaS_TARGETING_GUIDE.md) covers the OAuth
application, the tunnel the instance needs to reach back, and the settings.

If AICA's own configuration lives on a different instance from the one it
writes to, set `AICA_CONFIG_SOURCE_URL` and its credentials; see
[Configuration](./CONFIGURATION.md#liferay-connection).

## Checking a deployment

```bash
node scripts/aica-cli.cjs connect
```

A successful handshake means the microservice is up and can authenticate to
Liferay. For the shared modules, an unauthenticated request should be refused
rather than missing:

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<your-liferay>/o/commerce-site-type/status
```

`403` means the module is running; `404` means it did not resolve, and the
boot log says why.

<!-- markdownlint-disable MD036 MD049 -->

---

_Last Reviewed: 2026-12-04_
