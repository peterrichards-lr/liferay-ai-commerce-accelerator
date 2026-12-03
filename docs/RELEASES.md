# Releases

AICA's releases are published on
[GitHub Releases](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/releases).
There is no separate changelog: what changed between two releases is the
commit history between their tags, which GitHub shows as a comparison, such
as
[v3.3.60...v3.3.61](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/compare/v3.3.60...v3.3.61).

## What a release contains

| Asset                                         | What it is                                                                                                                                    |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `liferay-ai-commerce-accelerator.ldmp`        | The LDM package `ldm quickstart aica` installs: client extensions, shared OSGi modules and the site initializer. No database, and no licence. |
| `liferay-ai-commerce-accelerator.ldmp.sha256` | The package's SHA-256 checksum, as a bare hash.                                                                                               |

To check a downloaded package against its checksum:

```bash
echo "$(cat liferay-ai-commerce-accelerator.ldmp.sha256)  liferay-ai-commerce-accelerator.ldmp" \
  | shasum -a 256 -c
```

## DXP versions

Each package boots the DXP version it was built and tested on. A release that
moves to a new DXP line also moves the shared OSGi modules, because modules
built for one line do not resolve on another.

| Releases           | Liferay DXP   | Shared OSGi modules |
| ------------------ | ------------- | ------------------- |
| v3.3.61            | 2026.Q4.0     | v3.7.0              |
| v3.3.55 to v3.3.60 | 2026.Q3.0     | v3.5.4              |
| v3.3.41 to v3.3.53 | 2026.Q1.7 LTS | —                   |

On a DXP older than 2026.Q4.0, restart Liferay once after the first boot; see
the note under step 3 of the [Quick Start](./QUICKSTART.md).

## How a release is made

A release starts when a version tag (`v*`) is pushed. Two workflows follow:

1. **LDM Package Release** builds AICA, boots it on an LDM stack, empties the
   stack's data, and packages it. Before publishing it runs
   `scripts/verify-ldm-package.cjs` on the package, which refuses one that
   carries a database, build credentials, the build machine's settings, or a
   client-extension list that disagrees with its contents. It then attaches
   the package and checksum to the release.
2. **Quickstart Check** runs `ldm quickstart aica` against the published
   package, as a new user would, and checks that the demo comes up. It runs
   after publication, so it reports a broken release rather than preventing
   one.

Once the release is published, LDM Package Release also starts the
[end-to-end suite](./TESTING.md#end-to-end-in-github-actions) on the tag,
on the nightly's node and without live AI. Like the Quickstart Check, it
reports on a release rather than gating it. It is started by a dispatch
because the release is created with the workflow's own token, and GitHub
starts no workflow from that token's events; a trigger on publication last
fired for v3.3.45.

The verification script also runs on any package on disk, so a release can be
checked without publishing one:

```bash
node scripts/verify-ldm-package.cjs liferay-ai-commerce-accelerator.ldmp
```

[Packaging (.ldmp)](./QUICKSTART.md#packaging-ldmp) explains each step of the
packaging and why it is there.

## Pre-releases

The **Pre-Release** workflow is started by hand with a tag such as
`v1.0.0-beta.1`. It builds the client extensions and attaches their `.zip`
files to a release marked as a pre-release. It produces no `.ldmp`, so
`ldm quickstart aica` does not use it.

<!-- markdownlint-disable MD036 MD049 -->

---

_Last Reviewed: 2026-12-03_
