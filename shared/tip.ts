/** How to describe the page where people can tip the author. */
export function tipWording(address: string) {
  const isKofi = new URL(address).hostname === 'ko-fi.com';
  return {
    label: isKofi ? 'Tip on Ko-fi' : 'Leave a tip',
    note: `Opens ${isKofi ? 'Ko-fi' : 'another site'} in a new tab.`,
  };
}
