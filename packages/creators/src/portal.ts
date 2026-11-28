/**
 * The creators' portal's addresses: a host of the program's
 * is reached over HTTPS, except a loopback host on the Mac, which has no
 * certificate and is reached over plain HTTP. One rule, so every link
 * Piggy makes to the portal (an invitation, a sign-in, a statement) and
 * the portal's own sign-in agree.
 */
const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)(?::\d+)?$/;

/** The origin of a portal host: `https://creators.example.com`, or `http://127.0.0.1:4541`. */
export const portalOrigin = (host: string): string =>
  `${loopback.test(host) ? "http" : "https"}://${host}`;

/** A page of the portal at a host: `https://creators.example.com/statements/<id>`. */
export const portalUrl = (host: string, path: string): string =>
  new URL(path, portalOrigin(host)).toString();

/** The owner a creator's invitation is signed for: one project's, never another's. */
export const invitationOwner = (projectId: string): string => `${projectId}/invitation`;

/** The invitation's path on the creators' host, from its signed reference. */
export const invitationPath = (token: string): string => `/i/${token}`;
