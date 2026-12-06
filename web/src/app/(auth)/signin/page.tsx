import type { Metadata } from "next";
import { serverRequest } from "@/lib/api-server";
import { NAMES, PROVIDERS, startPath, type Provider } from "@/lib/providers";

export const metadata: Metadata = { title: "Sign in to Dayloop" };

/** Why the last try did not work. Kept general: nothing here says who tried. */
const ERRORS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in took too long or was started somewhere else. Try again.",
  busy: "Too many tries. Wait a few minutes, then try again.",
  unreachable: "The Dayloop server isn't answering. Try again in a moment.",
  failed: "Sign-in did not work. Try again.",
  "use-google": "That address signs in with Google. Use Continue with Google.",
  "use-microsoft":
    "That address signs in with Microsoft. Use Continue with Microsoft.",
};

/** Which ways in the server offers. Google alone if it cannot be asked. */
async function offered(): Promise<Provider[]> {
  try {
    const set = await serverRequest<Partial<Record<Provider, boolean>>>({
      path: "/auth/providers",
    });
    const on = PROVIDERS.filter((p) => set[p]);
    return on.length ? on : ["google"];
  } catch {
    return ["google"];
  }
}

/** Where a signed-out visitor lands. A button for each way in. */
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const { error } = await searchParams;
  const message = typeof error === "string" ? (ERRORS[error] ?? ERRORS.failed) : null;
  const providers = await offered();
  return (
    <div className="empty">
      <h1>Dayloop</h1>
      <p>
        Plans your tasks into your working hours and writes them to your
        calendar.
      </p>
      {message && (
        <p className="notice" role="alert">
          {message}
        </p>
      )}
      {providers.map((p, i) => (
        // A plain link, not next/link: /oauth/start is not a page. It answers
        // with a redirect to the provider, which needs a full navigation.
        <a
          key={p}
          className="btn linkbtn wide"
          style={i ? { marginTop: ".5rem" } : undefined}
          href={startPath(p)}
        >
          {`Continue with ${NAMES[p].account}`}
        </a>
      ))}
      <p className="hint" style={{ marginTop: "1rem" }}>
        One step signs you in and connects your calendar: Google Calendar or
        Outlook. Dayloop looks only at when you are busy, never at what your
        events are, and it writes only to a calendar of its own. Accounts are
        by invitation.
      </p>
    </div>
  );
}
