/**
 * Where the landing site has the JSON schema of widgets. Dashboards of different ages use it, so a version only ever
 * gains optional fields. A change that would refuse a widget it accepts now needs a new version.
 */
export const widgetSchemaPath = '/schemas/widget/v1.json';

/** The schema's whole address, from any address on the landing site, such as the installer's. Null without one. */
export function widgetSchemaAddress(site: string | null | undefined) {
  const url = site && URL.canParse(site) ? new URL(site) : null;
  return url?.protocol === 'https:' ? url.origin + widgetSchemaPath : null;
}
