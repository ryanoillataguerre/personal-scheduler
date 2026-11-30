import type { Metadata } from "next";

export const metadata: Metadata = { title: "Sign in to Dayloop" };

/** Why the last try did not work. Kept general: nothing here says who tried. */
const ERRORS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in took too long or was started somewhere else. Try again.",
  busy: "Too many tries. Wait a few minutes, then try again.",
  unreachable: "The Dayloop server isn't answering. Try again in a moment.",
  failed: "Sign-in did not work. Try again.",
};

/** Where a signed-out visitor lands. One button. */
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const { error } = await searchParams;
  const message = typeof error === "string" ? (ERRORS[error] ?? ERRORS.failed) : null;
  return (
    <div className="empty">
      <h1>Dayloop</h1>
      <p>
        Plans your tasks into your working hours and writes them to your Google
        Calendar.
      </p>
      {message && (
        <p className="notice" role="alert">
          {message}
        </p>
      )}
      {/* A plain link, not next/link: /oauth/start is not a page. It answers
          with a redirect to Google, which needs a full navigation. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a className="btn linkbtn wide" href="/oauth/start">
        Continue with Google
      </a>
      <p className="hint" style={{ marginTop: "1rem" }}>
        One step signs you in and connects your calendar. Dayloop can see when
        you are busy, not what your events are, and it writes only to a
        calendar of its own. Accounts are by invitation.
      </p>
    </div>
  );
}
