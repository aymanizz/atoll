// Checks the names and addresses that people type.

export const defaultName = 'atoll';

/** A Worker's name is also the first part of its workers.dev address, so it follows the rules for one. */
export const isName = (text: string) => /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/.test(text);

/** The first free name: atoll, then atoll-2 and so on. */
export function freeName(taken: string[]) {
  for (let number = 1; ; number++) {
    const name = number === 1 ? defaultName : `${defaultName}-${number}`;
    if (!taken.includes(name)) return name;
  }
}

/** The hostname in what someone typed or pasted, or null when it is not one that can be used. */
export function parseDomain(text: string) {
  const hostname = text
    .trim()
    .toLowerCase()
    .replace(/^https:\/\//, '')
    .replace(/\/$/, '');
  const isHostname = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(hostname);
  return isHostname && hostname.length <= 253 && !/(?:^|\.)workers\.dev$/.test(hostname) ? hostname : null;
}
