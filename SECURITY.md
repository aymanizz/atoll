# Security policy

Atoll holds people's bank transactions, so please report security problems privately.

## Report a problem

On Atoll's GitHub page, open the **Security** tab and choose **Report a vulnerability**. Only the maintainers can see the report. Do not open a public issue or pull request.

Include:

- what someone could do with the problem
- the steps to repeat it, on the demo or your own copy
- the version shown in **Settings**, and whether you used the installer or Terraform

Do not include real transactions, tokens, keys or Monzo client details.

Atoll is looked after in spare time, so there is no guaranteed response time and no paid reward. Please give us a chance to publish a fix before you share the details.

## Supported versions

Only the newest version gets security fixes. [Update a deployment](README.md#update-a-deployment) explains how to get it.

## What to report

Examples of what we want to hear about:

- a way to read data or change anything without being allowed in
- a way to get hold of Monzo tokens, the Monzo client secret or the encryption key
- data that reaches a site other than Monzo, your Cloudflare account, your browser and AI assistants that you connected
- an AI assistant doing more than its level in **Settings** allows, seeing a hidden account, or using its sign-in for anything but `/mcp`
- the installer using a Cloudflare account for more than it says, or for longer
- the secret address for Monzo's live updates revealing data, or changing anything other than by reading a transaction from Monzo again

Some things are meant to work as they do:

- Everyone your Cloudflare Access policies allow in can see and do everything, including disconnecting Monzo. The dashboard has no second list.
- Anyone who can change the Worker or the sign-in rules in your Cloudflare account can reach the data.
- An AI assistant that the owner connected can read the dashboard, and what it reads goes to the company that runs it. Text in a payment's name or notes may influence an assistant, which Atoll cannot prevent. It limits what an assistant could then do.
- The sign-in page can be reached by anyone who knows the address.

Report problems in Monzo, Cloudflare or an AI assistant themselves to those companies.

## If an assistant does something you did not ask for

Choose **Off** under **AI assistants** in Settings, which stops all of them at once. Then sign them out or remove their address, as in [Stop them](README.md#stop-them), and check your budgets and the other choices in Settings.

## Test safely

Test only on the demo or on a copy in your own Cloudflare account, with your own Monzo account. Do not try to reach anyone else's dashboard or data.

## If your own copy is at risk

1. In the dashboard's **Settings**, choose **Disconnect Monzo**. This deletes the imported data and asks Monzo to revoke access.
2. Remove anyone you do not recognise from the dashboard's Access policy in Cloudflare, then revoke the application's existing tokens there to end their session.
3. Change your Cloudflare password, turn on two-factor authentication and delete API tokens you do not use.
4. Update to the newest version before you connect Monzo again.
