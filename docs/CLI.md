# CLI reference

`aica` is AICA's command-line client. It drives the microservice the same way
the AI Data Generator screen does, so a run can be scripted: seed a catalogue,
export it, import it somewhere else, and tear it down. It has no dependencies
beyond Node.js.

`aica --help` prints the same commands and every `generate` flag. Its list of
`generate` flags is built from the table the argument parser reads, so a flag
it does not list does not exist.

## Running it

The CLI is `scripts/aica-cli.cjs` in a clone of this repository. Run it with
Node.js:

```bash
node scripts/aica-cli.cjs connect
```

The examples below write `aica` for short. To type that, alias it:

```bash
alias aica="node $PWD/scripts/aica-cli.cjs"
```

The CLI talks to the **microservice**, not to Liferay. The microservice does
the work and the CLI follows its progress, so a running microservice is the
one hard requirement. It defaults to `http://localhost:3001`, which is where
both the LDM stack and a locally started microservice listen.

## Where it reads its settings

At startup the CLI reads a `.env` file, taking the first it finds in:

1. the working directory;
2. its parent;
3. the repository root (the directory above `scripts/`);
4. the directory above that.

The last two are anchored to the script, so the repository's own `.env` is
found wherever you run `aica` from. A value already in the environment always
wins: the file only fills variables that are unset.

Set `AICA_IGNORE_DOTENV=1` in the environment to skip the file entirely. Use it
for a scripted run that must fail rather than quietly inherit a developer's
target. Setting it inside `.env` has no effect, because the check happens
before the file is read.

The variables the CLI itself reads:

| Variable                                                   | Used for                                                                                                                    |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `AICA_MICROSERVICE_URL`                                    | The microservice to drive. Defaults to `http://localhost:3001`.                                                             |
| `LIFERAY_PORTAL_URL`, `LIFERAY_URL` or `LIFERAY_API_URL`   | The Liferay the run acts on, first one set wins. **Required**: with none set, the CLI refuses rather than guess a host.     |
| `LIFERAY_API_CLIENT_ID`, `LIFERAY_API_CLIENT_SECRET`       | Optional OAuth2 credentials passed to the microservice for its calls to Liferay.                                            |
| `AICA_CHANNEL_ID`, `AICA_SITE_GROUP_ID`, `AICA_CATALOG_ID` | Defaults for `--channel-id`, `--site-group-id` and `--catalog-id`. The `LIFERAY_` spellings are accepted too.               |
| `AICA_ADMIN_TOKEN`                                         | An administrator's Liferay bearer token, for the [gated commands](#administrator-commands).                                 |
| `AICA_ADMIN_CLIENT_ID`, `AICA_ADMIN_CLIENT_SECRET`         | An automation application's credentials, exchanged for a token when nobody is present to sign in.                           |
| `AICA_CLI_CLIENT_ID`                                       | The application an operator signs in through from a browser, when neither of the above is set and the CLI is on a terminal. |

The full list of variables, including the microservice's own, is on
[Configuration](./CONFIGURATION.md).

## Commands

### `connect`

```bash
aica connect
```

Asks the microservice to reach Liferay with the configured credentials and
reports the outcome. Run it first: it is the cheapest way to find out that the
microservice is down, the URL is wrong or the credentials are refused.

### `generate`

```bash
aica generate --demo --products 10 --accounts 10 --orders 50
```

Starts a generation run and follows it to the end, printing progress and the
session id. Without `--demo` it calls the configured AI provider, which costs
money; with it, it generates mock data at no cost.

The most used flags:

| Flag                                                | Default                 | What it sets                                                                                                                                         |
| --------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--demo` / `--no-demo`                              | off                     | Mock data instead of the AI provider.                                                                                                                |
| `--products N`                                      | 2                       | Products to generate.                                                                                                                                |
| `--accounts N`                                      | 2                       | Accounts to generate.                                                                                                                                |
| `--orders N`                                        | 5                       | Orders to generate.                                                                                                                                  |
| `--account-type person\|business`                   | business                | Account type. A channel with no commerce site type set behaves as B2C and refuses business accounts; pass `person` for it.                           |
| `--images none\|default\|picsum\|ai`                | `default`               | Where product images come from.                                                                                                                      |
| `--pdfs none\|default\|ai`                          | `default`               | Where product attachments come from.                                                                                                                 |
| `--channel-id`, `--site-group-id`, `--catalog-id`   |                         | Where the data goes. Any left out are read from the instance: with one channel, or no terminal, the first is taken; otherwise you are asked to pick. |
| `--locale-code`, `--language-id`, `--currency-code` | `en-US`, `en_US`, `USD` | Locale and currency of generated content.                                                                                                            |
| `--ai-model <value>`                                |                         | Overrides the model set in the AI Configuration panel for this run.                                                                                  |
| `--brand-name`, `--categories`, `--seed-pack`       |                         | What the catalogue is about.                                                                                                                         |

There are around fifty flags in all, covering pricing, inventory, warehouses,
promotions, media sizes, translations and batching. `aica --help` lists every
one with its default. A boolean flag takes `--no-` to turn it off, as in
`--no-tier-pricing`.

A few settings are deliberately not flags: the Liferay URL, credentials and
authentication method come from the environment, as above.

### `delete`

```bash
aica delete --all
aica delete --selected --channel-id 12345
```

Removes generated commerce data. `--all` removes it across the instance;
`--selected` removes it from one channel, site and catalogue. This is an
[administrator command](#administrator-commands).

### `export`

```bash
aica export AICA-SESSION-12345 ./my-dataset.json
aica export AICA-SESSION-12345 --bundle ./my-catalogue.aicap
```

Writes a finished run to disk. Without `--bundle` it writes the dataset alone
as JSON. With `--bundle` (or `--with-media`) it writes a package, `.aicap`,
that carries the run's images and attachments too.

`export --bundle` reads the media the microservice already holds on disk. It
calls no Liferay and needs no credentials, so it is the cheap route.

### `extract`

```bash
aica extract AICA-SESSION-12345 ./from-uat.aicap
aica extract --instance ./from-uat.aicap
```

Builds a package from a **live instance** instead, one request per attachment.
Use it when the microservice never held the media, for example after its
media retention has expired. Given a session id it reads that run; with
`--instance` it reads the whole catalogue.

Extracting a session fills in its media archive, so a later `export --bundle`
of it is cheap. Both commands print what the package contains. `extract` exits
non-zero when products are missing a field the schema requires.

### `import`

```bash
aica import ./my-catalogue.aicap
aica import --resume AICA-SESSION-12345
```

Recreates a dataset (`.json`) or package (`.aicap`) on the configured
instance. `--resume` picks a failed import up at the step it stopped on,
skipping the steps that completed.

### `config`

```bash
aica config get
aica config set ./my-config.json
aica config set --key productCount --value 15
```

`config get` prints the active configuration as JSON. `config set` replaces it
from a file, or changes one key. `config set` is an
[administrator command](#administrator-commands);
`resources/sample-config-import.json` is a file it accepts.

### `reindex`

```bash
aica reindex
aica reindex com.liferay.commerce.product.model.CPDefinition
```

Asks Liferay to rebuild a search index, or all of them with no class name. It
goes through the microservice, and falls back to triggering the reindex in the
local Liferay container when the microservice cannot be reached. `--api`
forbids the fallback; `--docker` goes straight to it.

## Administrator commands

`delete` and `config set` act on routes reserved for administrators. The
`LIFERAY_API_*` credentials do not qualify: they authenticate the microservice
to Liferay, not you to the microservice. The CLI takes a credential from the
first of these that is set:

1. **`--token <token>` or `AICA_ADMIN_TOKEN`**: an administrator's Liferay
   bearer token, used as given.
2. **`AICA_ADMIN_CLIENT_ID` and `AICA_ADMIN_CLIENT_SECRET`**: an automation
   application's credentials, exchanged for a token. Use these for unattended
   runs. The application must also be named in `AICA_ADMIN_CLIENTS` on the
   microservice; the credentials alone grant nothing.
3. **`AICA_CLI_CLIENT_ID`**, on a terminal only: the CLI opens your browser,
   you sign in to Liferay as yourself, and it receives the token on a loopback
   address. No secret is involved and the token is never written to disk.

With none of them, the command stops before sending anything and says which to
set. The account behind the token needs Liferay's Administrator role, or to be
named in `AICA_ADMINS` on the microservice.

The same sources are used for **every** command when `AICA_MICROSERVICE_URL`
points at another machine: a microservice that is not local admits only a
caller with a Liferay token.

## Other options

| Option                             | Effect                                                                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `-y`, `--yes`, `--non-interactive` | Never prompt. Where a choice is needed, such as the channel, take the first. Also the behaviour when there is no terminal. |
| `--token <token>`                  | The administrator token for a gated command, ahead of `AICA_ADMIN_TOKEN`.                                                  |

<!-- markdownlint-disable MD036 MD049 -->

---

_Last Reviewed: 2026-12-01_
