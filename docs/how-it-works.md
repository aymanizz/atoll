# How Atoll works

This describes where the data goes and how each figure is worked out.

## How data reaches the dashboard

Cloudflare Access handles sign-in. Before serving HTML, static assets or the transaction API, the Worker verifies the signed application token, its issuer, its audience and its expiry. The audience is unique to the dashboard's Access application, so a valid token proves that the application's policies let this person in. Access alone decides who that is, and the Worker keeps no list of its own. It compares the email address only to tell who the owner is. Until those settings exist it serves only a setup page. The hostname is publicly resolvable and visitors without access can reach the sign-in screen.

The Worker imports transactions from all of your open accounts from the Monzo Developer API. It stores encrypted tokens and imported transaction records in a private, per-owner SQLite Durable Object. The browser gets GBP transactions through a same-origin, non-cacheable response. The build, repository and CI do not receive transaction data. [Worker request routing](https://developers.cloudflare.com/workers/static-assets/binding/), [Cloudflare Access token validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).

Everyone who is allowed in shares one dashboard and can do the same things. The data is stored under the ID that Access gives the person who installed it, so a second instance of the store remembers that ID for everyone else. Only a request verified as that person's can write it.

The dashboard knows which commit it was built from. When `UPDATE_URL` is set, it asks its Worker at most once a day in each browser whether the installer has a newer version, and marks **Settings** when it does. **Check for updates** in Settings asks straight away. The browser never contacts the installer's site itself. [How updates are applied](#how-updates-are-applied) explains what happens next.

## How AI assistants connect

`/mcp` exists only when `ACCESS_MCP_AUD` is set. It has its own Access application, which covers that one address and allows only the owner. Access acts as the OAuth server: assistants register with it, the owner signs in, and Access gives them a token that lasts 15 minutes, renewed for up to 14 days. The Worker never sees the token or stores one. It receives Access's signed proof of who signed in, and checks it like the dashboard's own.

The two applications have different audiences. A token for `/mcp` opens nothing else, including the address that disconnects Monzo, and a dashboard session does not work at `/mcp`. Requests that a web page on another site makes are refused.

The Worker passes each message on to the Durable Object, which has more processing time than the Worker's 10 ms and answers from the same calculations as the pages. Both use `src/derive.ts`, and `worker/mcp/calculations.ts` is the only file through which the Worker uses the dashboard's code. Nothing is kept between messages, and no connection stays open.

The level chosen in Settings is read for every message, and again when an assistant makes a change. Changes go through the same checks as the ones the dashboard makes, and only for budgets, category names, recurring payments, pay, saved or moved payees, and widgets that you made. A new widget goes at the end of a page you already have. The Worker does not run their queries, so a mistake in one shows on the widget. Tools cannot reach the Monzo connection at all. Errors are logged by type only, because their text could contain account data.

## Importing from Monzo

The first import uses Monzo's short full-history window after in-app approval. It runs in the Durable Object, so the guided setup and the dashboard can be used before it finishes. Screens show per-account coverage. If coverage is incomplete and the window has closed, use **Reconnect Monzo** and approve again to continue. The Durable Object syncs daily, on **Refresh**, and when you open or return to the dashboard and the last sync is more than five minutes old. The daily sync and **Refresh** check everything in the recent API window. Opening the dashboard checks only from a week before the last sync. Older imported rows are kept, and only rows that changed are written. Reconnect when Monzo asks for fresh approval. **Disconnect Monzo** stops syncing, deletes the imported data and tokens for the owner, and attempts to revoke Monzo access.

Each sync ends by reading the balance of each account and the names, balances, goals and images of pots. Each pot belongs to one current account and is always shown with it. The total balance on the Overview is everything in your accounts, including pots, less what is owed on Flex. **Available** is the money in the accounts themselves, outside pots and before Flex is deducted. Below the total, each account that holds money shows its own balance. Open one to see what is available in it and what each pot holds. A joint balance is counted in full, not as a share. **Savings goals** on the Overview shows how close each open pot is to the goal set for it in Monzo, and is left out when no pot has one. If Monzo does not return a balance, the last one stays with the time it was read.

## Pages and filters

Each page has its own address, such as `/trends`, and keeps its filters in the query string, such as `/transactions?category=Groceries&sort=-amount`. Back, Forward, reloading and bookmarks restore them. Search text and payee names can therefore appear in browser history.

The account filter applies to every page. When there are several accounts of one kind, they are named after their owners, such as **Personal (Alex)**, or the later ones are numbered, such as **Joint 2**, if the owners are the same. An account added after the first import has only recent history until you use **Reconnect Monzo**.

An account can be excluded in the guided setup, when there are several, or under **Accounts** in Settings. It is then left out of every page, including SQL, and transfers with it count as money in or out. It keeps syncing, so it is up to date when you include it again.

## Widgets and your own pages

The pencil button at the bottom of the sidebar turns editing on and off. On a phone, **Edit pages and menu** is under **More**, and the tick above the bar finishes. While it is on, you can move, resize and remove the widgets on the Overview. Drag one by its handle, or use the arrows. A widget is half or full width, and on a phone each takes the whole width. A half with nothing beside it fills the row. Changes are saved as you make them. **Add widget** brings back what you removed, with a preview of each widget, and **Reset layout** restores the original. **Add subheading** puts a heading, with an optional description, between widgets. A widget with nothing to show, such as **Budgets** before you set one, appears only while you edit.

**New widget**, under **Add widget**, makes one of your own. Choose what it measures (spending, income, money kept or the number of payments), a period, and how to show it: a figure, a bar chart, or a list of categories, merchants or the latest transactions. Spending and payments can be limited to some categories or merchants. A figure can be compared with the period before or the same dates last year. A widget can have a name and description, and be in a card or straight on the page, like the figures for this month on the Overview. Widgets follow the account filter unless you choose their accounts, which they then name. Refunds are taken off, a split payment counts only its share, and money moved between your accounts is left out, as in budgets. **View transactions** opens exactly the ones that count.

**New SQL widget**, beside it, makes a widget from your own queries. [Queries and SQL widgets](#queries-and-sql-widgets) describes them.

**Use an AI assistant**, in the same place, gives a prompt that explains the format of widgets. Paste it into any assistant, and paste the answer back. Atoll checks it, says what is wrong if it does not fit, and opens it in the usual form with a preview, so nothing is added until you press **Add widget**. The prompt has the names of your categories, but no transactions, amounts or accounts. When the dashboard came from an installer, the prompt also links to the format’s JSON schema on that site, which editors can use too. The dashboard never opens that link itself. An assistant that is [connected](#how-ai-assistants-connect) and allowed to edit can add widgets itself.

**Add a page**, which appears in the sidebar or above the bar of a phone while editing, makes an empty page for any of these widgets, with a name and icon that **Name and icon** can change later. It joins the first group of the menu, with the Overview. A widget you made can be on several pages, and editing it changes all of them. Removing it from a page keeps it under **Add widget**, where it can be deleted from every page.

**Edit menu**, beside it, puts pages in order, both the ones that come with Atoll and your own. **Add a group** makes a group with a name, which you can drag pages into and move with its arrows. Removing a group moves its pages to the first one, and **Reset menu** brings back the original order and every hidden page. The eye beside a page hides it from the menu, or shows it again. A hidden page keeps its contents, and links to it from other pages still work. With the Overview hidden, Atoll opens at the first page shown. One page always stays, and Settings keeps its place. On a phone, the first four pages shown are in the bar at the bottom, and the others are under **More**.

Everyone who can open the dashboard shares the same widgets, saved queries, pages and menu.

## Queries and SQL widgets

The SQL page runs one `SELECT` at a time, in your browser. `transactions` has the accounts in view, and follows the account filter. `all_transactions` always has every account that is not excluded. While one account is viewed alone, a transfer with another counts as money in or out of it, so `internal_transfer` and `flex_label` are false in `transactions`. Money saved or moved is not left out, and a split payment has only its main category, so a total can differ from the same one on another page.

**Filters** make a query with values that can change. Write a name such as `$category` in the query, then add a filter for it: a period, a category, a name, a type, a list of your own, a number or some text. A period gives two dates, such as `$period_from` and `$period_to`. A category, name or type set to **All**, and both dates of **All time**, are null, so use `($category IS NULL OR category = $category)`. `$today` is always today. Values never become part of the SQL. To show only the control of a filter, clear **Show label**.

Saved queries, with their filters, are on every device. Choose one to load it, or the bin beside it to delete it. An earlier version saved them in each browser. Those move the first time that browser opens the SQL page.

**Save as widget**, above the results, puts them on a page. A widget can have up to four queries, which share its filters:

- **Figures** show one large figure with the others beside it, like the balance on the Overview. Each row is a figure, named by its first column. A query that returns a single row of numbers has a figure in each column instead. Up to 12 are shown. A column called `note` goes under the figure, and with several columns of figures, `pots_note` goes under `pots_gbp`.
- **A chart** draws every column of numbers against the first column. Queries share the same axes, each with bars or a line.
- **A list** has a line for each row, with its numbers.
- **A table** puts queries side by side, matched on their first column.

Queries can also be in **views**, such as Spending and Income. Those in the same view are shown together, and the widget has buttons to switch between views. A query without a view is in all of them.

With several queries, the first can be a summary, which shows its figures above the others. Columns with names that end in `_gbp` or `_pence` are shown as money, and the ending is left out of their titles. Up to 500 rows of each query are read.

A widget keeps its own copy of its queries, so changing or deleting a saved query does not change it. It follows the account filter unless you choose its accounts. What you pick in its filters is remembered in that browser, and other devices keep the values it starts with. Hiding amounts hides every number in it.

When SQL widgets on a page have a filter in common, it can be at the top of the page instead of in each one. While editing the page, set **Filters in common** to **At the top**. Filters match when they have the same name and kind, and offer the same values. The one at the top starts with the value from the first of those widgets, and changes them all. Its label shows or not as in that widget, unless you change it under **Labels shown**. Filters that only one widget has stay in it, and widgets that are not made from SQL do not change.

## Money in, out and moved

A transfer between two of your accounts is left out of inflow and outflow when the accounts are combined, and counts as money in or out when one is viewed alone. The two sides are matched when they have the same amount and arrive within a minute of each other. Unmatched ones can be chosen under **Saved or moved** in Settings.

Net cash flow and its running total use every signed transaction. Combined inflow and outflow omit matched Flex repayment pairs and entries labelled simply **Flex**. A repayment pair requires one Personal debit and one Flex credit of the same amount on the same UK calendar date, with both entries identified as Flex activity. Refunds and other credits outside the Income and Transfers categories are taken off spending in the month they arrive, so they do not count as inflow. The **Running total** chart on Trends adds up net cash flow from zero at the beginning of the imported history, so it is not your balance.

Money saved or moved to your own accounts is left out of income, spending, net and running total figures, so savings count as money kept. Transfers in Monzo's Savings category and pot transfers are treated this way by default. Change the payees under **Saved or moved** in Settings. The choice applies to every transfer with that payee, and does not change the Transactions totals or SQL results.

Monzo sends only an ID for categories you created. Name them under **Your Monzo categories** in Settings. The names also appear in SQL results. A payment that you split between categories in Monzo counts in each of them, and its details list the parts. SQL has only its main category. Payments that arrive with only a reference are shown as **Payment without a name**, and long numbers are shortened to their last four digits. Entries of £0.00, such as card checks, appear only in SQL.

Raising `rowVersion` in the Monzo store makes the next **Reconnect Monzo** read the whole history again. Monzo's own marks for repeating payments, card checks and branches of one business come from metadata that other apps can edit, so Atoll uses them only as hints and never to match transfers.

## Icons

Wherever transactions are listed, each shows its merchant's logo from Monzo, or the merchant's emoji or first letter when there is no logo. Transfers in or out of a pot show the pot's image, even after the pot is deleted, or a piggy bank when there is none. These images are kept on other servers, so the Worker fetches them and your browser never contacts those servers. They see a request from Cloudflare for that image. Your browser keeps each image for up to 30 days.

When several accounts are in view, a badge on the icon shows which one the transaction is from. It is Monzo's image for that kind of account, or Atoll's own when Monzo sends none. Accounts of one kind share an image, so when several are in view their badges show the owner's initial, or a number if that does not tell them apart.

Pot images appear on all pot transfers after the next sync.

The browser tab's icon follows your theme. An app installed on a phone always has the default colours, from the images in `public/brand` that `public/manifest.webmanifest` lists. The maskable one has no rounded corners, because the phone cuts out its own shape. It comes in one large size, because Chrome would pick a smaller one and Android would then enlarge it on the splash screen. Android also fills the splash screen and the strip below the app with one colour from the manifest, which cannot follow light and dark mode, so it is black.

## Installing it as an app

Once setup is finished, a popup offers to install the dashboard on your computer, phone or tablet. In Chrome, Edge and similar browsers, its **Install** button opens the browser's own prompt. Safari on a Mac and browsers on an iPhone or iPad have no such prompt, so the popup says which menu to use. It does not appear in the demo, in the installed app, or in browsers that cannot install it. Each browser remembers when you dismiss it, and **About** in Settings still offers it until the dashboard is installed.

## Usual figures, trends and estimates

**Usual** figures are the median of up to 12 full months before the month shown, leaving out the first month of the history because it may be incomplete. They need three full months. While a month is in progress, its categories and totals are compared with the same days of those months.

**Trends** charts any period: a preset, chosen days, whole months or a typed period, ending up to 12 months ahead. It compares the period so far with the same dates last year, the period before, or nothing, and starts from the first full month when the earlier history begins partway through. Periods up to 10 weeks are grouped by week and longer ones by month. It opens on this year or, in the first month of a year, last year.

**Year starts** in Settings sets the day and month that your year starts on, such as 6 April for the UK tax year. It is 1 January until you change it. Yearly budgets, **This year** and **Last year** follow it, and a year that spans two calendar years is named like 2026/27, which you can also type as a period. 2026 on its own is still January to December. Months are always calendar months, so a chart of a year that starts partway through one has part of that month at each end. 29 February cannot be chosen, because most years do not have it.

**Estimates** appear as dotted lines for the dates after today: on Trends, for this month's spending, and for the total balance under **Balance ahead**. They add expected pay and recurring payments on their dates to the usual monthly amount of everything else, spread evenly over the month. Usual is the median of up to 12 full months, so estimates need at least three. Recurring payments that stopped or were cancelled are left out of it, and a paused one is expected again only from the date you gave. Pay or a payment up to two weeks late is expected the next day. The balance includes pots, so moving money into one does not change it. It deducts Flex and counts money saved outside Monzo as leaving. Its likely range covers half of past months and widens over time. Estimates cannot foresee one-off costs or changes in pay.

**Due in the next 30 days** lists recurring payments. It leaves out the next Flex payment, because Monzo does not share its amount, and both the number of instalments and the payment date can change. What you owe on Flex is beside the total balance.

**Fixed and flexible costs** on Trends divides each month's spending into payments on the Recurring page, including any that have since stopped, and everything else. The fixed amount in the heading is what current recurring payments come to over a year, divided by 12, so a yearly bill counts a little every month. The chart shows payments in the month they left, and covers at least six months. Flex repayments are left out when the accounts are combined, because the purchases already count as spending. Monzo's own app seems to do the opposite and count the repayments, so its totals can differ.

**Without bills** on the Overview leaves recurring payments out of this month's spending chart, so rent does not hide the rest.

The period on the Transactions page can be a preset, days or a whole month from the calendar, or typed, such as `3 months`, `Mar 2025`, `2024` or `1 Mar to 15 Apr`. Each category you created links from Settings to its transactions.

## Worth a look

**Worth a look** on the Overview lists up to five things that may need attention, for the accounts in view:

- a budget that is over or heading over
- the same amount taken twice within 24 hours by one merchant, for £5 or more, unless it has happened there before or was refunded
- a recurring payment 3 to 14 days late
- a recurring payment more than 14 days late, so that you can say whether it was cancelled, paused or free
- a payment in the last 45 days to something you marked as cancelled
- a recurring payment whose steady price changed in the last 45 days
- a payment in the last 30 days of at least three times what you usually pay a merchant and at least £30 more, after five earlier payments there
- a new recurring payment, once it has repeated
- pay that arrived 3 to 14 days ago with nothing saved since, or earlier this month, if you have a [monthly plan](#monthly-plan)

Transfers to people are left out of the comparisons between payments. Dismissing a suggestion removes it on every device. **Dismiss all** removes the ones listed, so if there were more than five, the others then appear. If a category that was heading over its budget goes over, it is listed again.

## Merchants

**Merchants** shows where the money went in any period: what you spent at each merchant, how often, the average payment, its share, and the change from an earlier period. Payments belong to one merchant when either the name or Monzo's own grouping of branches matches. Refunds and shares of a bill that were paid back come off the total and do not count as visits. Transfers to people are left out.

**By day of the week** divides purchases by how many of each day the period has. It leaves out recurring payments and refunds, which do not fall on a day you chose. **Small purchases** adds up everything under £5.

## Budgets

Set a monthly or yearly budget under **Budgets and savings** in Settings. It can cover one category, several together, or everything except the ones you choose. Leaving nothing out makes a budget for all spending. The amount starts from what you usually spend there, which for a year is the average of up to 12 full months, times 12. **Budgets** on the Overview then shows what is left of each, roughly how much that is for each remaining day (or each month, while more than a month is left), and whether you are over or heading over. A line on each bar marks today, so spending that has passed it is ahead of time. Monthly budgets come before yearly ones, and those over or heading over come first. Choosing one opens the transactions that count. A budget is heading over when its estimate for the end of the month or year is more than 5% above the budget, which needs three full months of history. Refunds are taken off, and a split payment counts only its share.

To leave one transaction out of a budget, choose it in Transactions and press **Leave out** beside the budget. It still counts as spending everywhere else, and towards other budgets. The transactions of a budget list what is left out of it, so that you can count it again.

Daily and monthly amounts are rounded down, to £5 from £20 and to £1 below that, because an exact figure can encourage spending all of it. For the same reason they are not shown in the last three days of a month or year. A budget with at least £5 to spare then suggests saving it.

Unspent money is not kept unless you choose **Carry over what is not spent** when you add or edit a budget. It counts from the month or year in which you turn it on. Going over uses up what was carried, but the next month or year still starts with the full budget. If you change the amount, the categories or the accounts, what was carried so far stays as it is.

A budget counts every account that is not excluded, unless you choose its accounts. Joint spending counts in full, whoever paid. Flex purchases count when they are made, in budgets that cover Flex. Transfers between your own accounts never count, so moving money to Joint does not use up a Personal budget, and neither do Flex repayments.

While one of several accounts is chosen, the Overview shows the budgets that count only that account. Those that also count others are hidden behind one button, which shows or hides them all. Their figures always include all their accounts. Budgets that do not count the chosen account are left out.

Budgets run by calendar month, or for a year from the date it starts in Settings. A budget stays with its Monzo categories when you rename them. A category can count towards more than one budget. A budget for everything except some categories also covers new categories as they appear, but not income, pot transfers, payees that are **Saved or moved**, or transfers between your accounts.

## Monthly plan

A plan sets savings aside before anything is spent, and shows what is left. Choose what to **Save each month** under **Budgets and savings** in Settings, which says what the amount leaves to spend. **This month’s plan** then appears on the Overview. Atoll does not move any money, so set the saving up in Monzo.

Until you choose an amount, Settings suggests one. It is what you usually save, as a median of up to 12 full months. If that is nothing, it is half of what a month usually leaves after all spending, rounded down to £5, so that a month that costs more than usual does not break the plan. Nothing is suggested when you usually spend about what comes in, or more.

**Left to spend** is this month's income, less bills, less the amount to save, less what you have spent on anything else.

- **Income** is what usually comes in, as a median of up to 12 full months, while pay is still to come this month. Once pay has arrived, it is what came in. If no pay is recognised, it is the usual amount or what came in, whichever is more.
- **Bills** are the monthly cost of what is on the Recurring page, so a yearly bill counts a little every month. In a month when more than that share of quarterly and yearly bills leaves, the plan says so, because your balance will be lower than it suggests. What a payment took this month before you cancelled it counts as spending.
- **Savings** is the amount you chose. What has been saved so far is money moved into pots or to payees that are **Saved or moved**, less what came back.

The amount for each day is rounded down, as it is for budgets. In the last three days of a month, the plan suggests saving some of what is left.

A plan always covers every account that is not excluded, because moving money between them is neither income nor spending. While one of several accounts is chosen, the plan and emergency savings are each behind a button on the Overview, with the same figures. A plan needs three full months of history.

## Emergency savings

Choose the pots you keep for emergencies, and which categories are essential, under **Budgets and savings** in Settings. **Emergency savings** on the Overview then shows how many months the pots would pay for those categories. It starts with Bills, Groceries and Transport, and counts what every account pays for them.

The monthly cost is the average of up to 12 full months, not the median used for usual figures, so that a yearly bill or a repair counts. It needs three full months of history. Refunds are taken off, and a split payment counts only its share. The number of months is rounded down. Guides often suggest three to six months, which is a rule of thumb.

Atoll sees only pots in Monzo, so savings kept elsewhere are not counted. A pot that you delete in Monzo is left out. This is not shown while one of several accounts is chosen.

## Recurring payments and pay

Recurring payments are expected on the day of the month they usually leave, and are marked **Not seen yet** once that day has passed. These are found automatically: payments that repeat in the categories chosen under **Recurring payments** in Settings, which start as Bills and Entertainment, payments in any category that Monzo marks as a subscription, Direct Debit or scheduled payment once they repeat at any interval up to a year, and payments in any category that leave monthly at the same price at least three times. Money saved or moved is left out. The expected amount is the average of the last four payments, or the new price after a steady one changes. Choose any payment in **Transactions** to set how often it repeats, from weekly to yearly, or to leave it out. The choice covers every payment to that payee or only payments of the same amount, which separates a subscription from other purchases at the same shop. A payment added this way stays until its choice is reset in Settings or you mark it as cancelled.

Monzo does not say when a subscription is cancelled, paused or free, so Atoll only sees that a payment did not arrive. After 14 days it is marked **Missed**, and the next one is expected a cycle later. Choose any of its payments and set **Status** to say what happened. **Cancelled** takes it out of the totals and estimates at once. **Paused or free** covers a pause and a free month, with the date of the next payment if you know it: with a date it still counts in the monthly and yearly totals, and without one it does not. The next payment that arrives ends either one, and one that arrives after cancelling is listed under **Worth a look**.

A payment that carries on after missed months keeps its history, even on another day or under a new subscription at the same company. One that Monzo does not mark must have been paid at least three times before, and come back at the same price or a whole number of months later. In categories not chosen in Settings, it must be both.

**Next 30 days** on the Recurring page shows expected payments on a timeline or in a calendar. It starts as a timeline, or as a calendar on a phone, where the timeline runs down the page. In a phone's calendar, choose a day to see its payments. Each browser remembers the view you choose, separately for narrow and wide windows.

**What changed** lists recurring payments that started, stopped, resumed or changed price in the last 12 months, with the difference over a year. One counts as stopped after 21 days without a weekly payment, 75 without a monthly one, 150 without a quarterly one or 430 without a yearly one. A price counts as changed only when it was steady before. **Card saved, nothing paid yet** lists merchants that checked your card in the last 35 days and that you have never paid. That can mean a free trial, but Monzo does not say so.

**Pay** is the regular payer with the largest total in the Income category over the last year. In Settings, add other payers, each with its own schedule: weekly, every two or four weeks, monthly or longer. Pay counts in the month it arrives. For monthly pay that arrives before the month it is for, choose to count anything after the 15th in the next month. This moves the income on the Overview, Month and Trends pages, so the running total can differ from the balance at a month's end. Transactions keep their real dates.

## Settings

Category names, payees, pay, recurring choices and categories, budgets, the monthly plan, emergency savings, widgets, saved queries, pages and their layout, the menu, the look and the colours are saved with the imported data in the Durable Object, so every device shows the same ones after loading or a refresh. The browser sends only the choices that changed. **Disconnect Monzo** keeps settings, which can include payee names. Hidden amounts, light or dark, the chart view and what is picked in the filters and views of SQL widgets and pages stay in each browser. The local dashboard keeps settings until its Worker restarts.

**Appearance** in Settings chooses the look: Atoll, the default, Edge, Graphite, Pebble, Glass or Poster. A look changes corners, type, depth, spacing and colours, and works in light and dark. Most have choices of their own, which are kept while another look is in use. Atoll has **Colours**: Lagoon, the default, Coral, Neutral, Green, Blue, Purple or a custom theme built from an accent, a money-in colour and a background tint. Custom colours are lightened or darkened where they would be hard to read. Edge has a **Palette**, Graphite an **Accent**, Pebble a **Flavour** and Poster its **Inks**. Glass has a slider for the colour of the light behind it, and how frosted it is. Each of them also has **Custom**, which sets the colours that the look is made of and money in. Custom colours can start from any of the look's own sets. Black, white and greys add no tint to the background. The icon in the browser's tab follows them.

**Settings** also holds the Monzo connection, with **Refresh**, **Reconnect Monzo** and **Disconnect Monzo**. **Refresh** is also beside the button that hides amounts, on every page. Hiding amounts, and light or dark, can also be changed in Settings. Other pages show a notice when the connection needs attention.

## How updates are applied

Nothing updates by itself. The dashboard only notices that there is a newer version. The owner of the Cloudflare account applies it, by running the installer or by deploying from a terminal.

### Noticing an update

Each copy carries a version, from `package.json`, and a build ID, which is the commit it was built from. The installer publishes both for the copy it holds, in `/install/version.json`. An update is a copy with a higher version. The build ID is only there to read, and is never compared.

A new version can take a day to be noticed, because each browser asks once a day, and about an hour longer because the answer is cached. **Check for updates**, under **About** in Settings, skips both waits.

### What the installer does

**Update** in Settings only opens the installer. Approve access in Cloudflare again, because the installer keeps no access between visits. It then looks for dashboards in the account, whatever they are called. It marks each Worker it uploads with the tag `atoll`, and recognises copies from before that by the name of their storage migration. It lists only those with the dashboard's storage and an Access application for their address. With one dashboard it opens that, and with several it asks which.

It changes only dashboards whose sign-in rules it made. One from Terraform, or another deployment from a terminal, is shown but left alone.

After you press **Update** there, it:

1. Reads the dashboard's settings by name, without the values of secrets, and the last storage migration that was applied. It stops, with nothing changed, if it does not know that migration or if the dashboard's version is higher than its own.
2. Adds sign-in by emailed code if the dashboard has no login method that still exists.
3. Uploads the files that Cloudflare does not already have.
4. Creates the address for [live updates](../README.md#live-updates) if the dashboard is from before they existed.
5. Replaces the Worker's code in one request, with any storage migrations it lacks. Cloudflare copies the existing secrets and other settings across. Only `RELEASE` and `UPDATE_URL` are set again. The new code serves everyone at once.
6. Checks that a signed-out visitor is still asked to sign in, then reads the dashboard's version again and shows it.

The update carries on if you leave the page. Your access approval ends when you press **Finish**, or by itself after 15 minutes without a change.

| | After an update |
| --- | --- |
| Code, files and storage bindings | Replaced |
| Transactions, settings and the Monzo connection | Kept, because they are in the Durable Object |
| Secrets, the address, who can open it and whether AI assistants can connect | Kept, except the retired `ACCESS_OTHER_EMAILS` |
| The Access application | Not changed, so a new default for sign-in reaches only new installations |

### If it goes wrong

- If the upload is refused, the old copy keeps running.
- If the update is interrupted, start the installer again. It shows which version is there.
- The sign-in check does not open the dashboard, because the installer cannot sign in. A build that is private but broken passes it, so open the dashboard afterwards.
- The installer never goes back to the old copy by itself. To do that, open the Worker in Cloudflare, then **Deployments**, and [roll back](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/). This changes the code, not the stored data. Cloudflare refuses to roll back past a storage migration.
- A dashboard that was open during the update keeps running the old code. Reload it, especially if the SQL workspace does not open.

### Deploying from a terminal

`pnpm run deploy` builds the current checkout and replaces the Worker with Wrangler, which keeps the secrets. It does not use the installer or its build. It also does not record `RELEASE`, so the installer cannot tell how old such a copy is. It leaves alone a dashboard with Terraform's sign-in rules, but if you deploy from a terminal over one that it installed, it offers its own build even if that is older. Keep to one method for each dashboard. With Terraform, leave `UPDATE_URL` unset unless you want to hear about the installer's builds.

### Publishing an update

`node installer/deploy.ts` builds the dashboard, puts it inside the installer and deploys both. From then on, every dashboard whose `UPDATE_URL` points there and has a lower version is offered it. It only runs from a commit tagged with the version in `package.json`, such as `v0.2.0`, with no other changes in the folder. Pushing to `main`, or pushing a tag, offers nothing to anyone.

1. Commit everything, then run `pnpm run check`.
2. Run `pnpm version minor -m "chore: release v%s"`, or `patch` or `major`. It raises the version, commits that and makes the tag.
3. Push both with `git push --atomic origin main v0.2.0`, using the new version.
4. Run `node installer/deploy.ts`.
5. Update a test dashboard and open it.

A change to the installer alone also needs a new version, so dashboards are offered an update that changes little.

Never move a tag or use a version twice, because dashboards that already have that version would not be offered the change.

A new storage class needs a new entry at the end of `migrations` in `wrangler.jsonc`. Never change or remove an entry that has been published, because the installer uses its tag to work out what each dashboard lacks. The tables inside the store are not covered by these migrations: the store creates them when it starts, so new code must still read what older code saved.

The installer copies only some of `wrangler.jsonc`: the compatibility date, logging, `run_worker_first`, Durable Objects and migrations. Anything else added there, such as a compatibility flag or a scheduled trigger, also needs adding to `installer/build.ts` and `installer/install.ts`. Otherwise it works from a terminal and is missing from every installed copy.
