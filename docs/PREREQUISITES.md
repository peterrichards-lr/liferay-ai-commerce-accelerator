# Prerequisites

What you need before installing AICA, by how you intend to run it. Most people
want the first section: the demo runs from a release package and needs no
build tools.

## To run the demo

This is the [Quick Start](./QUICKSTART.md) path: `ldm quickstart aica` downloads
the release package and boots it.

| You need                         | Why, and what to check                                                                                                                                                                                                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Docker**                       | LDM runs every service in containers. Give Docker **12 GB** of memory where the machine allows it: the first boot builds the whole environment at once, and on 8 GB it has been killed for running out of memory. See [Give Docker enough memory](./QUICKSTART.md#4-give-docker-enough-memory). |
| **Liferay Docker Manager (LDM)** | **v2.26.15 or later.** v2.26.11 to v2.26.14 stop with `'liferay-search-global' container does not exist` on a machine that has never run a shared search container. Run `ldm upgrade` if LDM is already installed.                                                                              |
| **A Liferay DXP activation key** | Yours to provide. The release package does not include one and never will. Put the `.xml` file in `~/.ldm/common/` before you run quickstart. See [Provide your own DXP licence](./QUICKSTART.md#2-provide-your-own-dxp-licence).                                                               |
| **An AI provider key**           | Optional. `aica generate --demo` generates mock data at no cost and needs none. For real AI generation, see [AI providers](#ai-providers) below.                                                                                                                                                |

The release package boots **Liferay DXP 2026.Q4.0**. Nothing else needs
installing on the host: Liferay, the database, search and the microservice all
run in containers.

### Platforms

AICA's automated checks run on Linux, and interactive verification is done on
macOS on Apple Silicon. **Windows and Intel Macs have not been exercised.**
Nothing is known to be broken there, but if you hit a problem please
[open an issue](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/issues)
rather than assuming it is your setup.

## To build and run from source

For contributing, or for running AICA against a Liferay you already have (see
[Local execution](./LOCAL_EXECUTION.md)).

| You need        | Version             | Notes                                                                                                                                                                                                   |
| --------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Node.js**     | **22.22.2**         | Pinned in `.nvmrc`, and in `build.gradle` as the version Liferay's build uses. With nvm: `nvm use`.                                                                                                     |
| **Yarn**        | 1.22 (Classic)      | The workspace is a Yarn 1 workspace with a `yarn.lock`. Install with `yarn install`, not `npm install`.                                                                                                 |
| **Java**        | JDK **21**          | What CI builds with. The Gradle wrapper (`./gradlew`) is in the repository, so Gradle needs no separate install.                                                                                        |
| **Liferay DXP** | **2026.Q4.0**       | `liferay.workspace.product` in `gradle.properties`. The shared OSGi modules are built for this line and do not resolve on another; see [Shared OSGi modules](./LOCAL_EXECUTION.md#shared-osgi-modules). |
| **Python 3**    | any current release | `yarn test` runs the scripts' unit tests with it. Building these docs also needs it.                                                                                                                    |
| **Blade CLI**   | optional            | `blade gw <task>` and `./gradlew <task>` are interchangeable here.                                                                                                                                      |
| **LDM**         | v2.26.15 or later   | Only for the LDM-based end-to-end suite and for packaging. See [Testing](./TESTING.md).                                                                                                                 |

### Liferay settings

A Liferay you bring yourself needs the **Page Management API** feature flag,
which AICA uses to scaffold the demo pages and bind their templates. LDM sets
it for you; elsewhere, add it to `portal-ext.properties`:

```properties
feature.flag.LPD-35443=true
```

On a DXP older than **2026.Q4.0**, restart Liferay once after AICA's first
deployment. Until then Liferay has not granted AICA's application access to
its configuration object, and the microservice logs
`Liferay refused the AICA configuration read (403)`. From Q4.0 no restart is
needed. See the note in [Import & launch AICA](./QUICKSTART.md#3-import-launch-aica).

## AI providers

AICA generates data with **OpenAI**, **Google Gemini** or **Anthropic Claude**,
and images with OpenAI or Nano Banana (a Google endpoint that uses the Gemini
key). You need a key only for the provider you select.

| Provider         | Key variable        | Data | Images |
| ---------------- | ------------------- | ---- | ------ |
| OpenAI           | `OPENAI_API_KEY`    | yes  | yes    |
| Google Gemini    | `GEMINI_API_KEY`    | yes  | yes    |
| Anthropic Claude | `ANTHROPIC_API_KEY` | yes  | no     |

Claude cannot produce images. If you generate data with Claude and want
images, configure a separate media provider. Setting `GEMINI_API_KEY` to
`mock-sandbox` generates deterministic mock data with no API calls. Where each key goes is on
[Configuration](./CONFIGURATION.md#ai-providers).

<!-- markdownlint-disable MD036 MD049 -->

---

_Last Reviewed: 2026-12-01_
