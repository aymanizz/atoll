# Contributing to Atoll

Bug reports, ideas and pull requests are welcome.

Found a security problem? Do not open an issue. Follow the [security policy](SECURITY.md) instead.

## Never share real data

Atoll shows people's bank accounts, so check everything you post.

- Do not include real transactions, balances, payees, account IDs, Monzo client details or tokens in issues, pull requests, tests or screenshots.
- Take screenshots from the demo, which uses made-up data.
- In tests, make up the names, dates and amounts. Do not copy a real payment and change part of it.
- Use `example.com` for hostnames and email addresses. A test fails if a tracked file names a site that is not on its list.

## Report a bug or suggest a change

Open an issue. For a bug, say what you did, what you expected and what happened, with the browser you used and how you installed Atoll: with the installer or with Terraform. If you can repeat it in the demo, say how.

For anything larger than a small fix, open an issue before you start, so that we can agree on the approach first.

## Make a change

You need Node.js 24 and [pnpm](https://pnpm.io/installation). You do not need a Monzo or Cloudflare account.

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

This runs the dashboard with made-up data. [Development](README.md#development) lists the other commands, and [How Atoll works](docs/how-it-works.md) explains where the data goes and how each figure is worked out.

Before you open a pull request:

1. Add or update tests for what you changed.
2. Update the README or `docs/how-it-works.md` if they no longer match.
3. Run `pnpm run format`, then `pnpm run check`.
4. If you changed anything in `infra/cloudflare`, run `terraform fmt -recursive` and `terraform test` there.

Write commit messages and pull request titles as Conventional Commits, such as `feat(budgets): cover several categories` or `fix(sync): retry a failed read`.

Keep each pull request to one change, and say why it is needed. GitHub Actions runs the same checks, and never deploys.

## Things to keep in mind

- **Privacy:** the browser must not contact any site other than the dashboard's own address. Do not add analytics, and do not log anything that could contain account data.
- **Access:** every request needs a verified sign-in, except the address where Monzo reports changes. That address must never answer with data.
- **For everyone:** handle what any Monzo account can have. Do not add rules for particular payees or for your own accounts.
- **Cost:** Atoll should keep working within Cloudflare's free allowances.

## Licence

Atoll is licensed under the [GNU Affero General Public License v3.0](LICENSE). By contributing, you agree that your contribution is licensed under it too.
