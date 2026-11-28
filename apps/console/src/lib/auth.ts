import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/** Better Auth's client, on the same origin as the console, with the owner's two-factor. */
export const authClient = createAuthClient({ basePath: "/api/auth", plugins: [twoFactorClient()] });
