import type { Metadata } from "next";
import { Baloo_2, Geist } from "next/font/google";
import Link from "next/link";
import { Lamp } from "@/components/icons";
import { LogoutButton } from "@/components/logout-button";
import { NavLinks } from "@/components/nav-links";
import { currentUserId } from "@/lib/session";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const baloo = Baloo_2({ variable: "--font-baloo", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Twiggy",
  description: "Order food from any AI assistant.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const userId = await currentUserId();
  // The homepage reads best narrow. Genie, the cart and the menus use the room there is.
  const width = userId ? "max-w-384 sm:px-6" : "max-w-6xl";
  return (
    <html lang="en" className={`${geistSans.variable} ${baloo.variable}`}>
      <body className={userId ? "max-md:pb-16" : undefined}>
        <header className="border-b border-line bg-card">
          <nav className={`mx-auto flex h-16 items-center gap-2 px-4 ${width}`}>
            <Link
              href="/"
              className="mr-auto flex items-center gap-2 font-display text-2xl font-bold text-brand"
            >
              <Lamp />
              Twiggy
            </Link>
            {userId ? (
              <>
                <NavLinks />
                <LogoutButton />
              </>
            ) : (
              <>
                <Link href="/login" className="px-3 py-2 font-medium hover:text-brand">
                  Log in
                </Link>
                <Link href="/signup" className="button">
                  Sign up
                </Link>
              </>
            )}
          </nav>
        </header>
        {/* The homepage has bands of colour that reach the edges of the screen. */}
        <main className={`mx-auto px-4 py-6 has-[.landing]:max-w-none has-[.landing]:p-0 ${width}`}>
          {children}
        </main>
      </body>
    </html>
  );
}
