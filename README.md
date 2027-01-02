# Atoll

### [atoll.aymanizz.com](https://atoll.aymanizz.com)

**[Try the demo](https://demo.atoll.aymanizz.com)** · **[Install Atoll](https://atoll.aymanizz.com/install)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp">
  <img src="docs/images/hero-light.webp" width="1280" alt="Atoll with made-up data: the Overview page on a computer, showing balances, savings goals and things worth a look, with the Month page on a phone in front of it, showing spending by category.">
</picture>

A private personal finance dashboard for [Monzo](https://monzo.com/) accounts that runs in your own Cloudflare account. It shows where this month stands, what happened in any month, how periods compare, estimates of the months ahead, recurring payments, a searchable list of transactions and a page for SQL queries. You can rearrange the Overview, and add widgets and pages of your own.

You can share it with people you choose, such as a partner. The data stays between Monzo, your Cloudflare account and your browser, unless you choose to [connect an AI assistant](#ai-assistants). Atoll is unofficial. It is not affiliated with, endorsed by or supported by Monzo or Cloudflare.

This project was made with the help of AI tools and may contain mistakes.

[How it works](docs/how-it-works.md) explains where the data goes and how each figure is calculated.

## Try it

[The demo](https://demo.atoll.aymanizz.com) is the same dashboard with made-up transactions. It needs no account.

To run it on your computer instead, install Node.js 24 and [pnpm](https://pnpm.io/installation), then:

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

Open [the local dashboard](http://127.0.0.1:8787/). It needs no accounts or credentials.

## What you need

- A Monzo account in the UK.
- A free [Cloudflare account](https://dash.cloudflare.com/sign-up).
- Cloudflare Zero Trust on its Free plan, which handles sign-in. Cloudflare [asks for payment details](https://developers.cloudflare.com/cloudflare-one/setup/) when you set it up, even for the Free plan, and says you will not be charged.
- A computer, and your phone with the Monzo app.

There are two ways to set it up. The **installer** suits most people, and needs nothing on your computer. **Terraform** suits people who want their setup written down as code, or who want to use their own domain.

## Use the installer

Open [the installer](https://atoll.aymanizz.com/install).

1. Press **Continue to Cloudflare**, sign in and approve access. You can make a free Cloudflare account there.
2. Enter your email address and press **Install**. Use the address you sign in to Cloudflare with. The installer adds the dashboard, its storage and its private sign-in to your account. This takes a minute or two, or up to ten in a new account or on your own domain. **Name, address and sign-in options** has the [choices below](#installer-options).
3. Choose the Free plan for Zero Trust. The installer shows you where.
4. Add anyone else who should see the dashboard, or skip this.
5. Open your dashboard, save its address and sign in. Then [connect Monzo](#connect-monzo).

The installer can use your Cloudflare account only until you finish, or for 15 minutes at most. It never has access to Monzo. Run it again to update the dashboard, change who can open it or how they sign in, let AI assistants connect, or install another.

### Installer options

- **Name:** what the dashboard is called in Cloudflare. You can install several in one account, each with its own name, address, data, sign-in and Monzo connection. The installer lists them when you run it again.
- **Your own address:** an address such as `money.example.com`, on a domain that is active in the same Cloudflare account. Nothing else may use it. Cloudflare adds the DNS record and certificate, and the address appears in public certificate logs. Without one, the dashboard gets a free `workers.dev` address. The installer cannot change the address later.
- **Ways to sign in:** one or more of these. You can change them later.
  - **A code sent by email** works for everyone.
  - **A passkey** is set up on the sign-in page the first time. If other people can open the dashboard, keep codes on as well, because they need one to set up their passkey.
  - **Cloudflare account** works only for members of your Cloudflare account.
  - Any other login method that your Zero Trust team already has.
- **Let AI assistants connect:** off unless you tick it. See [AI assistants](#ai-assistants).

Login methods belong to your whole Zero Trust team, so your other Access applications may offer one that you turn on here. It does not let anyone new into them. Turning a method off affects only this dashboard.

## Connect Monzo

The dashboard guides you through this. In [Monzo Developer Tools](https://developers.monzo.com/) you register a **Confidential** client with the redirect URL the dashboard shows, which is its own address followed by `/api/monzo/callback`. You then enter the client ID and secret, and approve the connection in the Monzo app.

Approve it promptly. Monzo gives access to your full history only for a short time after you approve. You can carry on while it imports. If it runs out of time, the dashboard says so. Press **Reconnect Monzo** there and it carries on from where it stopped.

## Deploy with Terraform

Terraform creates the sign-in rules before anything is published, and Wrangler publishes the Worker. You need Terraform 1.9 or later, Node.js 24 and [pnpm](https://pnpm.io/installation).

### 1. Create an API token

Create a [Cloudflare API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) limited to your account and, if you use one, your domain.

| Scope | Permissions |
| --- | --- |
| Account | Access: Apps and Policies Write, Access: Organizations, Identity Providers, and Groups Read, Workers Scripts Write |
| Zone, for a custom domain | Zone Read, Workers Routes Write |

Set the `CLOUDFLARE_API_TOKEN` environment variable to the token's value.

Set up Zero Trust first if you have not used it, and check that it has a login method your email address can use.

### 2. Create the sign-in rules

```sh
cp infra/cloudflare/terraform.tfvars.example infra/cloudflare/terraform.tfvars
```

Fill in `terraform.tfvars`, then review the plan before applying it.

```sh
terraform -chdir=infra/cloudflare init
terraform -chdir=infra/cloudflare plan -out=apply.tfplan
terraform -chdir=infra/cloudflare apply apply.tfplan
```

If an Access application already covers the hostname, import it instead of creating another. Keep the state file private and backed up. It holds the allowed email address, and Git ignores it.

### 3. Choose where to deploy

```sh
cp deployment.example.json deployment.json
```

Fill in `deployment.json`, which Git also ignores. Use the same hostnames as in `terraform.tfvars`, and delete the sections you do not need. `terraform -chdir=infra/cloudflare output -raw account_id` prints the account ID.

A hostname on your own domain must not already be in use. Wrangler attaches it, and Cloudflare creates its DNS record and certificate. The hostname then appears in public certificate logs.

### 4. Publish the dashboard

For the first deployment, put these in a private JSON file outside the repository, with a string for each value.

| Secret | Value |
| --- | --- |
| `ACCESS_ISSUER` | `terraform -chdir=infra/cloudflare output -raw access_issuer` |
| `ACCESS_AUD` | `terraform -chdir=infra/cloudflare output -raw access_audience` |
| `ACCESS_ALLOWED_EMAIL` | `terraform -chdir=infra/cloudflare output -raw access_allowed_email` |
| `MONZO_TOKEN_KEY` | `openssl rand -base64 32`, run once |
| `MONZO_CLIENT_ID`, `MONZO_CLIENT_SECRET` | Optional. You can enter these in the dashboard instead. Values set here take priority. |

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run deploy --secrets-file /path/to/private/secrets.json
```

Delete the file afterwards. Later deployments keep the secrets, so `pnpm run check` and `pnpm run deploy` are enough. Then [connect Monzo](#connect-monzo).

### 5. Check it

- In a private window, open `/` and `/api/transactions`. Both must ask for sign-in and show no data.
- Sign in, connect Monzo, and compare recent purchases and balances with the Monzo app.

## Settings for the Worker

The installer sets the ones you need. With Terraform, you set them yourself.

| Name | Needed | Purpose |
| --- | --- | --- |
| `ACCESS_ISSUER`, `ACCESS_AUD`, `ACCESS_ALLOWED_EMAIL` | Yes | Your Access team, the application that guards the dashboard, and the owner's email address. The Worker shows only its setup page without them. |
| `MONZO_TOKEN_KEY` | Yes | Encrypts the Monzo connection. If you change it, disconnect Monzo first and connect again afterwards. |
| `MONZO_CLIENT_ID`, `MONZO_CLIENT_SECRET` | No | The Monzo client, if you do not enter it in the dashboard. |
| `UPDATE_URL` | No | The address of the installer, such as `https://atoll.example.com/install`, without a slash at the end. The dashboard looks there for a newer version. |
| `WEBHOOK_KEY` | No | The secret part of the address where Monzo reports changes. Needs `ACCESS_HOSTNAME`. See [Live updates](#live-updates). |
| `ACCESS_MCP_AUD` | No | The application that signs in AI assistants. They have no address without it. See [AI assistants](#ai-assistants). |
| `ACCESS_HOSTNAME` | No | The only hostname the Worker answers on. `pnpm run deploy` sets it from `deployment.json`. Leave it unset otherwise, because an empty value refuses every address. |

## Let someone else in

Everyone you add shares one dashboard and can do everything in it, including connecting and disconnecting Monzo. The person who installed it has to open it once first.

Run the installer again to add or remove people. Without it, change the Access policy for the dashboard.

Cloudflare Access alone decides who gets in. Anyone its policies allow can see everything, so keep them to named email addresses. A policy that allows everyone would show your transactions to anyone who signs in.

The installer points out policies that may let in anyone it does not list. When you remove someone, the installer also signs everyone out. If you change the policy yourself, a session that is already open lasts until it runs out, which is 30 minutes unless you changed it. To end it sooner, revoke the application's existing tokens in Cloudflare.

Versions up to December 2026 also kept their own list in `ACCESS_OTHER_EMAILS`. It no longer does anything, so check your Access policies before you update.

## Live updates

Monzo can tell the dashboard when a transaction is added or changed. The dashboard then reads that one transaction from Monzo again, however old it is. Monzo documents this only for new transactions, and does not report edited notes. Recent ones arrive with the daily sync. For a transaction over 90 days old, open it and press **Update from Monzo**.

Monzo cannot sign in, so one address skips sign-in: `/hook/` followed by a secret key. Monzo does not sign its messages, so the dashboard takes only the transaction's ID from them and never answers with data. Someone who learnt the key could make the dashboard check with Monzo, but could not read or change anything.

The installer sets this up. With Terraform:

1. Make a key with `openssl rand -hex 32`.
2. Set it as `webhook_key` in `terraform.tfvars` and apply. Terraform's state also contains it, so keep that private.
3. Give the Worker the same key as the secret `WEBHOOK_KEY`.

The next sync registers the address with Monzo. To replace the key, change it in both places and press **Refresh**. The dashboard removes the old address from Monzo.

## AI assistants

An AI assistant can answer questions about your money, from the same figures the dashboard shows. It connects over [MCP](https://modelcontextprotocol.io/), at the dashboard's address followed by `/mcp`. Nothing is there until you set it up.

**Whatever an assistant reads is sent to the company that runs it**, under your agreement with that company. Atoll cannot take it back.

### Set it up

**Installer:** tick **Let AI assistants connect** under **Name, address and sign-in options** when you install. For a dashboard you already have, run the installer again, update it if asked, and turn them on under **AI assistants**.

Assistants on your own computer can then connect. One that runs on the web also needs its return address, where it goes after sign-in, entered under **AI assistants**. Its own instructions give it, often as its redirect or callback URL.

**Terraform:**

1. Set `mcp_redirect_uris` in `terraform.tfvars` and apply. It lists the return addresses of assistants on the web, such as `["https://assistant.example.com/callback"]`. Assistants on your own computer can always connect, so `[]` allows only those.
2. Give the Worker the output `mcp_audience` as the secret `ACCESS_MCP_AUD`.

### Connect one

Open the dashboard once first. The address to copy is in **Settings**, under **Advanced**.

- **An assistant that can run commands**, such as a coding agent: copy the prompt from the same place and paste it in. The assistant adds the dashboard and opens the sign-in page.
- **Any other assistant:** add the address as a connector or remote MCP server in its settings. If it asks for OAuth details, leave them empty. If it runs on the web, allow its return address first.

Sign in as the dashboard's owner. Other people you let in cannot connect an assistant.

### Choose what they can do

**AI assistants** in Settings has three levels, and a change applies straight away:

- **Read only**, which it starts on: balances, transactions, budgets, recurring payments, pages, widgets and your choices in Settings.
- **Read and edit:** also budgets, names of your own categories, pay, recurring payments, and payees counted as savings. It can add widgets to your pages and change those you made.
- **Off:** every assistant is refused.

An assistant can never move money, change anything in Monzo, see accounts you have excluded, or change its own level. Anyone who can open the dashboard can change the level.

Names and notes on payments are written by other people, and one could contain instructions meant for an assistant. Atoll tells assistants to treat them as data, but that is not a guarantee. Keep it on **Read only** unless you need more, and have your assistant ask before it changes anything.

### Stop them

- To pause every assistant, choose **Off** in Settings.
- To make them all sign in again, run the installer and press **Sign out every assistant**, or revoke the tokens of the **assistants** application in Cloudflare.
- To remove the address, press **Turn off** in the installer. With Terraform, delete the secret `ACCESS_MCP_AUD`, then remove `mcp_redirect_uris` and apply.

An assistant's sign-in lasts up to 14 days.

## Use your own domain

The domain must be active in the same Cloudflare account.

**Installer:** enter the address under **Name, address and sign-in options** when you install. To move an existing dashboard, install another at the new address, connect Monzo there, then delete the old Worker and its Access applications in Cloudflare. Your settings do not move with it.

**Terraform:** change the hostname in `terraform.tfvars` and `deployment.json`, apply, then deploy. Then add the new `/api/monzo/callback` address to your Monzo client.

## Update a deployment

**Installer:** open **Settings** in the dashboard to see whether there is a newer version. Then run the installer again, approve access and press **Update**. Your data and settings are kept. Nothing updates by itself.

**Terraform:** pull the changes, then run `pnpm install --frozen-lockfile`, `pnpm run check` and `pnpm run deploy`.

If a release goes wrong, [roll back](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/) in the Worker's deployment history. Cloudflare does not allow this past a change to the storage classes.

[How updates are applied](docs/how-it-works.md#how-updates-are-applied) covers each step, what is kept and how to publish an update.

## Deploy the demo, landing site and installer

This is only for people who want to share the project. The demo and landing site are static files, with no access to Monzo or your data.

Add `demo_hostname` and `site_hostname` to `terraform.tfvars` and apply. Add the same hostnames to `deployment.json`, then:

```sh
pnpm run deploy:demo
pnpm run deploy:site
```

Each command builds the files and refuses to deploy unless Access covers the whole hostname and allows only named email addresses. Afterwards it checks that a signed-out visitor is asked to sign in.

To make one public, set `"public": true` in its section of `deployment.json`, which skips those checks, and remove its hostname from `terraform.tfvars`.

The landing site's **Install Atoll** button leads to `/install` on the same address. To put the installer there:

1. In `infra/installer`, create `terraform.tfvars` with your `account_id`, and `redirect_uris` set to `["https://atoll.example.com/install/callback"]` with your own hostname. While the landing site is private, also set `private_site = true`, so that dashboards can still check for updates. Apply it with a token that also has **OAuth Client Write**.
2. Run `node installer/deploy.ts`.

Only members of your own Cloudflare account can approve the installer until you make its registration public, which is permanent. Cloudflare first needs a picture, which you set as `logo_uri` in `terraform.tfvars`, and a DNS record that proves you own the domain. [Its guide](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/#private-and-public-clients) has the steps.

## Costs

**US$0 a month** is expected for one person, apart from a domain if you want one.

| Service | Free allowance |
| --- | --- |
| [Workers](https://developers.cloudflare.com/workers/platform/pricing/) | 100,000 requests a day, with 10 ms of processing for each |
| [Static files](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) for the demo and landing site | Unlimited |
| [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) with SQLite | A daily allowance, included with Workers Free |
| [Zero Trust](https://www.cloudflare.com/plans/zero-trust-services/) | 50 users |

On Workers Free, going over an allowance causes errors rather than a bill. If a very long history needs more processing time than the free plan allows, Workers Paid starts at US$5 a month. Nothing here turns it on.

## Privacy

- Your transactions, balances and settings are stored in a Durable Object in your Cloudflare account. The Monzo connection is encrypted with your own key.
- If you [connect an AI assistant](#ai-assistants), what it reads goes to the company that runs it. This is off until you set it up.
- The people who made Atoll cannot see your data. There are no analytics, and the build never receives transactions.
- Every request, including for scripts and images, needs a valid sign-in that your Cloudflare Access policies allow.
- With `UPDATE_URL` set, your Worker asks that site for its newest version. The request says nothing about you or your data, but Cloudflare adds the domain that your Worker belongs to.
- **Disconnect Monzo** in Settings deletes the imported data and asks Monzo to revoke access.
- Treat your Cloudflare account as part of the lock. Anyone who can change the Worker can reach the data. Use two-factor authentication.

## Development

| Command | Purpose |
| --- | --- |
| `pnpm run dev` | Build and run the local dashboard with made-up data |
| `pnpm run format` | Format the code with [Biome](https://biomejs.dev/) |
| `pnpm run lint` | Check formatting and lint rules |
| `pnpm run typecheck` | Check the TypeScript types |
| `pnpm test` | Run the tests |
| `pnpm run check` | Run every check above, the build and a Worker dry run |
| `pnpm run build:demo`, `pnpm run build:site` | Build the demo and the landing site |
| `terraform -chdir=infra/cloudflare test` | Test the Terraform with a mocked Cloudflare |

After changing React or CSS, run `pnpm run build` in a second terminal and reload the browser.

GitHub Actions runs the checks on pull requests and on pushes to `main`. It never deploys. Keep personal hostnames, email addresses and account IDs in `terraform.tfvars` and `deployment.json`. A test fails if a tracked file names a site that is not on its list.

## Contributing and security

[Contributing](CONTRIBUTING.md) explains how to report a bug or make a change. To report a security problem privately, follow the [security policy](SECURITY.md).

## Licence

Copyright © 2026 Ayman Izzeldin

Atoll is free software under the [GNU Affero General Public License v3.0](LICENSE). You can use, change and share it. If you share a changed version, or let other people use one over the internet, offer them its source code under the same licence.
