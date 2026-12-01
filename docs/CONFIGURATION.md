# Configuration

AICA reads its settings from two places: the **microservice's environment**,
and the **AICA configuration in Liferay**, which you edit in the configuration
screens. This page says what belongs where and lists the environment
variables by purpose.

The authoritative list of variables, with the reasoning behind each, is
[`.env.example`](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/blob/master/.env.example)
in the repository root. Copy it to `.env` to start.

## What goes where

| Setting                                                     | Where it lives                              | Edited with                                  |
| ----------------------------------------------------------- | ------------------------------------------- | -------------------------------------------- |
| AI provider, model, prompts, chunk sizes, request timeouts  | The AICA configuration object in Liferay    | The AI Configuration screen in Liferay       |
| Media archive retention                                     | The same object, with environment fallbacks | The Media Archive screen, or the environment |
| Liferay connection, credentials, API keys, admin allowlists | The microservice's environment              | `.env`, or the deployment's environment      |
| The `aica` CLI's target and credentials                     | The environment of the shell running it     | `.env`, or the shell                         |

A few settings exist in both: the media archive settings, and the
configuration source described below. For those, a value set in the
configuration screens wins, then the environment, then the built-in default. A
deployment can therefore set a default in the environment that an operator
overrides per instance.

## How the microservice reads its environment

At startup the microservice loads the `.env` file in the **repository root**,
if there is one. A variable already set in its environment wins over the file.
An unset variable is then looked up in the config trees Liferay writes for a
deployed client extension (see [Liferay routes](#liferay-routes) below), and
finally takes its default.

On the LDM stack and on Liferay Cloud there is no `.env`: the environment is
the container's.

The CLI reads `.env` files on its own terms, described on the
[CLI reference](./CLI.md#where-it-reads-its-settings).

## Liferay connection

| Variable                                                 | Purpose                                                                                                                                                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `LIFERAY_API_URL`                                        | The instance the microservice calls, such as `http://localhost:8080`.                                                                                                                                        |
| `LIFERAY_URL`                                            | The same instance as a browser reaches it. Usually identical; they differ when the microservice reaches Liferay through an internal container hostname.                                                      |
| `LIFERAY_OAUTH_CLIENT_ID`, `LIFERAY_OAUTH_CLIENT_SECRET` | The microservice's OAuth2 application (client credentials). Normally discovered from the routes tree instead.                                                                                                |
| `LIFERAY_API_USERNAME`, `LIFERAY_API_PASSWORD`           | Basic authentication, for administrative bootstrap and for deployments without OAuth.                                                                                                                        |
| `LIFERAY_AUTH_METHOD`                                    | Set to `basic` to authenticate with the username and password. **Basic is never inferred**: with no OAuth credentials and no method declared, startup fails with `Liferay authentication is not configured`. |
| `AICA_CONFIG_SOURCE_URL`, `_CLIENT_ID`, `_CLIENT_SECRET` | Where AICA reads its own configuration when that is not the instance it writes to: a local microservice targeting a remote instance. Blank means the same instance.                                          |
| `LIFERAY_REINDEX_BASE_PATH`                              | Where the search-reindex module is served, if not at `/o/search-reindex`.                                                                                                                                    |
| `COM_LIFERAY_LXC_DXP_MAIN_DOMAIN`, `_SERVER_PROTOCOL`    | Liferay's client-extension conventions. LDM sets them; set them yourself only when running against a native bundle.                                                                                          |

## Liferay routes

When Liferay deploys a client extension it writes the extension's
configuration, including its OAuth client id and secret, into a routes
directory. The microservice reads that directory as a config tree, so it needs
no credentials of its own.

Starting the microservice through Gradle sets this up for you:

```bash
./gradlew :client-extensions:ai-commerce-accelerator-microservice:packageRunStart
```

Started any other way, point it at the directories Liferay wrote:

| Variable                          | Value                                                          |
| --------------------------------- | -------------------------------------------------------------- |
| `LIFERAY_ROUTES_CLIENT_EXTENSION` | `<bundle>/routes/default/ai-commerce-accelerator-microservice` |
| `LIFERAY_ROUTES_DXP`              | `<bundle>/routes/default/dxp`                                  |

With no routes tree and no `LIFERAY_OAUTH_CLIENT_ID`, startup fails
authentication unless `LIFERAY_AUTH_METHOD=basic` is set.

## AI providers

| Variable               | Purpose                                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `OPENAI_API_KEY`       | OpenAI, for data and images.                                                                                      |
| `GEMINI_API_KEY`       | Google Gemini, for data and images, and Nano Banana images. `mock-sandbox` generates mock data with no API calls. |
| `ANTHROPIC_API_KEY`    | Anthropic Claude, for data only.                                                                                  |
| `AI_MEDIA_API_KEY`     | Optional: a separate key for images and PDFs, when media comes from another provider or account.                  |
| `AI_API_KEY`           | Optional and best left unset: a generic fallback. A key that plainly belongs to a different provider is refused.  |
| `AICA_MAX_TOKEN_LIMIT` | The pre-flight guardrail, in estimated tokens. Prompts above it are refused before they are sent. Default 15000.  |
| `ALLOW_LARGE_PROMPTS`  | `true` bypasses that guardrail. Default `false`.                                                                  |

Which provider and model a run uses is set in the AI Configuration screen, not
here. There is no environment variable for the model; `aica generate
--ai-model` overrides it for one run.

## Administrator access

`delete`, configuration saves and the MCP server are reserved for
administrators.

| Variable                                           | Purpose                                                                                                                                                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AICA_ADMINS`                                      | Optional allowlist of numeric Liferay **user ids**. Unset, anyone with Liferay's Administrator role is admitted. Set, only these users are. Email addresses never match. |
| `AICA_ADMIN_CLIENTS`                               | Allowlist of OAuth2 **application** client ids (or their external reference codes) admitted without a person, for unattended runs. Unset, no application is admitted.    |
| `AICA_ADMIN_CLIENT_ID`, `AICA_ADMIN_CLIENT_SECRET` | Read by the CLI: the application it signs in as when unattended. Its client id must be in `AICA_ADMIN_CLIENTS`.                                                          |
| `AICA_CLI_CLIENT_ID`                               | Read by the CLI: the application an operator signs in through in a browser.                                                                                              |

Use a dedicated application for `AICA_ADMIN_CLIENTS`, never the microservice's
own credentials: otherwise anything that can read the environment can delete
every commerce object.

## Microservice listener

| Variable      | Purpose                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `PORT`        | The port. Wins over everything else, because it is what Liferay Cloud sets. Default 3001.                 |
| `SERVER_PORT` | The port, when `PORT` is unset.                                                                           |
| `SERVER_HOST` | The bind address. Default `0.0.0.0`, which a container needs. `127.0.0.1` accepts local connections only. |

## Media archive and packages

| Variable                        | Default         | Purpose                                                                                        |
| ------------------------------- | --------------- | ---------------------------------------------------------------------------------------------- |
| `MEDIA_ARCHIVE_PATH`            | `~/.aica/media` | Where generated media is kept, so a run can be exported as a package. Not editable in Liferay. |
| `MEDIA_ARCHIVE_RETAIN`          | `true`          | Whether media staged only to build a package is kept afterwards.                               |
| `MEDIA_ARCHIVE_RETENTION_HOURS` | 72              | How long a run's media is kept.                                                                |
| `MEDIA_ARCHIVE_MAX_SESSIONS`    | 10              | How many runs' media is kept, whatever their age.                                              |
| `IMPORT_MAX_BYTES`              | 268435456       | The largest dataset or package an import accepts (256 MB).                                     |
| `REQUEST_MAX_BYTES`             | 10485760        | The largest request any other route accepts (10 MB).                                           |

The last three media settings are also in the Media Archive screen, which wins
when set there.

## Caches and prompt templates

| Variable                                                        | Default               | Purpose                                                                       |
| --------------------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------- |
| `PROMPTS_DIR`                                                   |                       | Read prompt templates from this directory, overriding the one set in Liferay. |
| `PROMPT_CACHE_DISABLED`                                         | `false`               | `true` while editing templates, so changes apply at once.                     |
| `PROMPT_CACHE_TTL`                                              | 600000                | How long a rendered template is cached, in milliseconds.                      |
| `CONFIG_CACHE_TTL`                                              | 360000                | How long configuration read from Liferay is cached, in milliseconds.          |
| `CACHE_MAX_SIZE`, `CACHE_DEFAULT_TTL`, `CACHE_CLEANUP_INTERVAL` | 10000, 3600000, 60000 | The in-memory cache's size, entry lifetime and sweep interval.                |

How prompt templates are written is on [Prompt templates](./PROMPT_TEMPLATES.md).

<!-- markdownlint-disable MD036 MD049 -->

---

_Last Reviewed: 2026-12-01_
