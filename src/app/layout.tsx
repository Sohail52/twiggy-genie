import type { Metadata } from "next";
import { Geist } from "next/font/google";
import Link from "next/link";
import { LogoutButton } from "@/components/logout-button";
import { currentUserId } from "@/lib/session";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Twiggy",
  description: "Order food from any AI assistant.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const userId = await currentUserId();
  return (
    <html lang="en" className={geistSans.variable}>
      <body>
        <header className="border-b border-line bg-card">
          <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 max-sm:text-sm sm:gap-x-5">
            <Link href="/" className="mr-auto text-xl font-bold text-brand">
              Twiggy
            </Link>
            {userId ? (
              <>
                <Link href="/">Genie</Link>
                <Link href="/browse">Browse</Link>
                <Link href="/orders">Orders</Link>
                <Link href="/connect">Connect</Link>
                <Link href="/profile">Profile</Link>
                <LogoutButton />
              </>
            ) : (
              <>
                <Link href="/login">Log in</Link>
                <Link href="/signup">Sign up</Link>
              </>
            )}
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
