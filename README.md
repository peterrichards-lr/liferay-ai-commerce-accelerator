# Liferay AI Commerce Accelerator

Empowering Liferay Commerce with high-integrity, AI-orchestrated data.

[![CI](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/actions/workflows/ci.yml/badge.svg)](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

The **Liferay AI Commerce Accelerator (AICA)** is a production-ready suite of client extensions designed to rapidly generate and deploy sophisticated commerce data into Liferay DXP using generative AI. It eliminates the manual effort of populating catalogs, accounts, and orders, allowing teams to focus on building and testing features.

> [!NOTE]
> ℹ️ **Community project** — not an official Liferay product and not covered by Liferay Support. [About this project](https://peterrichards-lr.github.io/liferay-ai-commerce-accelerator/about/)

AICA generates data **for** Liferay Commerce; it is not a commerce platform in its own right. If the platform itself is new to you, start with the [Liferay Commerce documentation](https://learn.liferay.com/w/dxp/commerce).

📖 Full documentation: <https://peterrichards-lr.github.io/liferay-ai-commerce-accelerator/>

---

For all installation instructions, including the **Sales Engineering Demo (LDM)** and manual developer setup, please read our **[Quick Start Guide](./docs/QUICKSTART.md)**.

---

## 📚 Documentation

**[Browse the documentation index →](./docs/index.md)**

The index routes by what you are trying to do and lists every document by
subject. The most common destinations:

- **[Quick Start Guide](./docs/QUICKSTART.md)**: Full instructions for manual installation, running the microservices, and automated testing.
- **[Prerequisites](./docs/PREREQUISITES.md)** and **[Configuration](./docs/CONFIGURATION.md)**: What to install first, and every setting by purpose.
- **[CLI Reference](./docs/CLI.md)**: The `aica` command-line client.
- **[Local Execution Guide](./docs/LOCAL_EXECUTION.md)**: Running AICA against an existing DXP environment, without LDM.
- **[Architectural Overview](./docs/ARCHITECTURE.md)**: The stateful workflow engine and system map, with [deep dives](./docs/deep-dives/README.md) per subsystem.
- **[Features & Capabilities](./docs/FEATURES.md)**: Details on AI generation, real-time monitoring, and visual assets.
- **[Liferay MCP Server](./docs/MCP.md)**: Connecting the accelerator's Model Context Protocol (MCP) server to AI agents.
- **[Prompt Templates](./docs/PROMPT_TEMPLATES.md)**: The template syntax available to whoever writes a prompt - variables, conditionals, loops and filters.
- **[Automation Playbook](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/blob/master/docs/PLAYBOOK.md)**: The rules, workflows, and issue templates driving the AI-assisted development of this repository.

_(Note: the `conductor/` and `.agents/` folders hold internal tracking state and
agent context for maintainers and AI agents. You do not need to read them)._

---

## 💻 Command-line client (`aica`)

AICA has a zero-dependency command-line client, **`aica`**, for scripting catalogue seeding, teardown and dataset migration from your own scripts or CI pipelines:

```bash
# Seed a demo catalog of 10 Products, 10 Accounts, and 50 Orders, at no AI cost
node scripts/aica-cli.cjs generate --demo --products 10 --accounts 10 --orders 50
```

Every command, how it finds its settings and how it authenticates is in the **[CLI reference](./docs/CLI.md)**.

---

## 🖼️ User Interface & Visual Experience

AICA features a beautifully designed, modern, and data-dense user interface inside Liferay DXP. Below are visual previews of the client extension views:

### 1. AI Data Generator (Populating the Catalog)

_Seed comprehensive commerce catalogs, pricing structures, and media assets in under 2 minutes._
![AI Data Generator](./docs/images/data-generator.png)

### 2. Live Monitoring & Session Administration Dashboard

_Monitor active generation steps in real-time via WebSockets with detailed progress gauges, stats hydration, and logs analysis._
![Monitoring Dashboard](./docs/images/dashboard-admin.png)

### 3. Client Extension System Configuration

_Configure AI provider keys, API endpoints, and DXP connectivity parameters dynamically directly in Liferay's Control Panel._
![System Configuration](./docs/images/configuration-panel.png)

---

## ✨ Core Pillars

- **Intelligent Orchestration**: A stateful microservice manages complex entity dependencies, ensuring 100% data integrity even across server restarts.
- **Zero-Cost Mock AI Sandbox**: Develop E2E workflows at exactly $0.00 cost by using `GEMINI_API_KEY="mock-sandbox"`.
- **Pre-flight Token Safety Guardrail**: Integrates a local, zero-dependency token count estimator that blocks oversized requests (>15,000 tokens) from draining your billing quotas.
- **Provider Agnostic**: Switch between OpenAI, Google Gemini, and Anthropic Claude with zero code changes. Claude generates data only — it cannot produce images, so configure a dedicated media provider (OpenAI DALL-E or NanoBanana) when images are required.

---

## About this project

Liferay AI Commerce Accelerator is a community project maintained by Peter
Richards. It is not an official Liferay product and is not covered by Liferay
Support. This documentation is written with the help of AI coding agents, with
the maintainer accountable for what ships; each page of the documentation shows
when it was last updated and when it was last reviewed. Found something wrong
or out of date?
[Open an issue](https://github.com/peterrichards-lr/liferay-ai-commerce-accelerator/issues/new/choose).

Full detail, including what enforces each of those statements, is on
[About these docs](./docs/about.md).

<!-- markdownlint-disable MD049 -->

---

_Last Updated: 2026-12-01_ | _Last Reviewed: 2026-12-01_
