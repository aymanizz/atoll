# Landing site and demo

Both are static files, so Cloudflare serves them without running a Worker.

| Command | Output |
| --- | --- |
| `pnpm run build:site` | `dist-site/`, the landing page in this directory. Takes the pictures first |
| `pnpm run build:demo` | `dist-demo/`, the dashboard with made-up data, started by `demo/main.tsx` |
| `pnpm run screenshots` | `site/images/`, the landing page's pictures, and `docs/images/`, the main README's picture, taken from the demo. Run it and commit `docs/images/` when the Overview or Month page looks different, because building the site leaves that picture alone |

The landing page is made of React components in `site/page.tsx`, with the dashboard's shadcn components from `src/components/ui`. The build turns it into plain HTML, so visitors download no React. Components that need React in the browser, such as `Select`, do not work there.

The demo starts with a **Food** page, which shows what custom widgets can do. It is in `demo/food-page.ts`. Someone who has changed the demo before keeps what their browser saved, so new examples do not reach them.

The build also writes the JSON schema of widgets to `/schemas/widget/v1.json`, from `shared/widget-schema.ts`. The prompt under **Use an AI assistant** links to it, on the address of the installer, or of `DEMO_SITE_URL` in the demo. Dashboards of different ages use it, so `v1` only gains optional fields. Anything that would refuse a widget it accepts now needs a `v2`, beside `v1`. While the site is private, nobody else can open the link.

These environment variables are read when building. All are optional, and each address must start with `https://`.

| Variable | Effect |
| --- | --- |
| `DEMO_SITE_URL` | The landing site's address, linked from the bar at the top of the demo |
| `SITE_DEMO_URL` | The demo's address. Without it, the page has no links to a demo |
| `SITE_REPO_URL` | The public repository. Without it, the page has no GitHub link |
| `SITE_INSTALL_URL` | The installer's address. Without it, the page links to `/install` on its own address |
| `SITE_SUPPORT_URL` | Where people can tip the author, such as `https://ko-fi.com/example`. Without it, the page does not mention tips |
| `SITE_PUBLIC` | `true` lets search engines list the landing site |

To look at the page with example addresses:

```sh
SITE_DEMO_URL=https://demo.example.com \
SITE_REPO_URL=https://github.com/example/atoll \
SITE_SUPPORT_URL=https://ko-fi.com/example \
pnpm run build:site
npx wrangler dev --config wrangler.site.jsonc
```

The landing page's pictures are not in Git, because every build of the site takes them again. Only `site/images/sizes.json` is, so the page can be checked without them: commit it if it changes. The main README's pictures in `docs/images` are in Git too, so commit those when they change. The script uses an installed Chrome with a new profile. Set `CHROME` to the path of another Chromium browser.
