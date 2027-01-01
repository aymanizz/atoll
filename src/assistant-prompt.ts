import { productName } from '../shared/brand.ts';

/**
 * Asks an assistant to connect itself. Those that run commands can, and the others can say where to add the address.
 * It names no assistant, because each knows its own way. It holds no secret, because the owner signs in afterwards.
 */
export const connectPrompt = (address: string) =>
  `Connect yourself to my ${productName} dashboard, which is a remote MCP server.

- Name: atoll
- Address: ${address}
- Transport: streamable HTTP
- Sign-in: OAuth, in my browser. You register yourself, so there is no client ID or secret to enter.

Add it for all my projects, the way your own documentation describes, then start the sign-in. If you cannot add it yourself, tell me where in your settings to paste the address.

Never ask me for a password, code or token. Tell me if I need to restart you before you can use it.`;
