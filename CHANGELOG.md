# Changelog

All notable changes to Atoll are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Atoll follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2027-01-01

The first public release: a private finance dashboard for Monzo accounts that runs in your own Cloudflare account.

### Added

- **Overview:** balances, pots, savings goals, this month's spending, payments due in the next 30 days, and things worth a look, such as a payment taken twice or a changed price.
- **Month:** what happened in any month, compared with what is usual for you.
- **Trends:** any period, compared with an earlier one, with fixed and flexible costs and estimates of the months ahead.
- **Merchants:** where the money went, how often, and on which days of the week.
- **Recurring:** subscriptions and bills found automatically, on a timeline or in a calendar, with what started, stopped or changed price.
- **Transactions:** a list you can search, filter and sort.
- **SQL:** run your own queries in the browser, with filters for values that change, such as a period or category. Saved queries are on every device.
- **Budgets:** monthly or yearly, for one category, several, or everything except some. You can choose which accounts count, and carry over what is not spent.
- **Monthly plan:** sets savings aside first and shows what is left to spend.
- **Emergency savings:** the number of months your pots would cover.
- **Widgets and pages:** move, resize and hide the widgets on the Overview, make widgets and pages of your own, and arrange the menu in groups. You can preview a widget before you add it.
- **SQL widgets:** turn up to four queries into figures, a chart, a list or a table. A widget can have filters and switch between views, and a page can show the filters its widgets share at the top.
- **Widgets from a prompt:** copy a prompt into any AI assistant and paste its answer back to make a widget. Atoll checks the answer and shows a preview first. The prompt includes the names of your categories, but no transactions, amounts or accounts.
- **Appearance:** six looks, each in light and dark and with colours you can change.
- **App:** install the dashboard on a computer, phone or tablet.
- **Setup:** an installer in the browser, or Terraform, either of which can use your own domain. A guide then helps you connect Monzo.
- **Live updates:** new transactions as they happen. The installer sets this up, and with Terraform it is optional.
- **New versions:** Settings shows when there is one. Nothing updates by itself.
- **Sharing:** let other people open the same dashboard. Everyone signs in through Cloudflare Access.
- **AI assistants:** can connect over MCP, if you turn this on. They start as read only. If you let them edit, they can change budgets and some other settings, and add widgets to your pages. They can never move money. Whatever an assistant reads is sent to the company that runs it.
- **Widget schema:** the landing site publishes a JSON schema for widgets, for editors and other tools.
- **Demo:** the dashboard with made-up data, including a page of custom widgets, without a Monzo or Cloudflare account.

[unreleased]: ../../compare/v0.1.0...HEAD
[0.1.0]: ../../releases/tag/v0.1.0
