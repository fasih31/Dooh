// Where the "Try the demo" links go. The live website sets VITE_DEMO_URL to the address of the
// sample-data demo (a separate sandbox build). The sandbox build itself sets VITE_REFERENCE_SANDBOX=true
// and links to its own sign-in. With neither, the demo links fall back to booking a demo.
const demoOrigin = String(import.meta.env.VITE_DEMO_URL ?? "").trim().replace(/\/$/, "");
/** True in the self-serve demo itself, where everything is sample data. */
export const isSandboxBuild = import.meta.env.VITE_REFERENCE_SANDBOX === "true";

export const demoAvailable = isSandboxBuild || /^https:\/\//.test(demoOrigin);

export function demoSignInHref(role: string, homePath: string) {
  const path = `/sign-in?demo=${encodeURIComponent(role)}&returnTo=${encodeURIComponent(homePath)}&tour=1`;
  return isSandboxBuild || !demoOrigin ? path : `${demoOrigin}${path}`;
}

export const demoIsExternal = !isSandboxBuild && demoAvailable;
