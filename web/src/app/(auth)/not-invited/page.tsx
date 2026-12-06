import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Not on the invite list" };

/**
 * Shown when a Google or Microsoft account that is not on the invite list
 * tries to sign in. It names the address, so the person can ask for exactly
 * that one to be added. This is the only place an address is shown to
 * someone signed out.
 */
export default async function NotInvitedPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string | string[] }>;
}) {
  const { email } = await searchParams;
  const address = typeof email === "string" ? email.slice(0, 254) : "";
  return (
    <div className="empty">
      <h1>Not on the invite list</h1>
      <p>
        {address ? (
          <>
            <strong>{address}</strong>
            {" is not on the invite list for this Dayloop."}
          </>
        ) : (
          "That account is not on the invite list for this Dayloop."
        )}
      </p>
      <p>
        Ask the person who runs it to add that address, then sign in again.
        Nothing was saved, and Dayloop kept none of the access it was just
        given.
      </p>
      <Link className="btn linkbtn ghost wide" href="/signin">
        Back to sign-in
      </Link>
    </div>
  );
}
