/** Where the Worker passes on the images of merchants and accounts. */
export const logoPath = '/api/logo';

export function logoAddress(logo: string) {
  return `${logoPath}?${new URLSearchParams({ url: logo })}`;
}
