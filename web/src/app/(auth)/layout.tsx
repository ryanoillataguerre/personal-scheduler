/**
 * The pages someone sees signed out. No tabs, no + button and no state
 * provider: there is nobody to load state for yet.
 */
export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <main>{children}</main>;
}
