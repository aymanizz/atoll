export interface ClientProblems {
  id?: string;
  secret?: string;
}

/** Catches the likely mistakes when copying a client from Monzo. */
export function clientProblems({ id, secret }: { id: string; secret: string }): ClientProblems {
  const problems: ClientProblems = {};
  if (!id) problems.id = 'Paste the client ID from Monzo.';
  else if (/^mnz/i.test(id)) problems.id = 'This looks like the client secret. The client ID starts with oauth2client.';
  else if (/\s/.test(id)) problems.id = 'The client ID has no spaces. Copy it again.';
  if (!secret) problems.secret = 'Paste the client secret from Monzo.';
  else if (/^oauth2client/i.test(secret))
    problems.secret = 'This looks like the client ID. Paste the client secret here.';
  else if (/\s/.test(secret)) problems.secret = 'The client secret has no spaces. Copy it again.';
  return problems;
}
