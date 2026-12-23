"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";

const LINKS: { href: string; label: string; icon: IconName; also?: string }[] = [
  { href: "/", label: "Genie", icon: "chat" },
  { href: "/browse", label: "Browse", icon: "browse", also: "/restaurants" },
  { href: "/orders", label: "Orders", icon: "orders" },
  { href: "/connect", label: "Connect", icon: "connect" },
  { href: "/profile", label: "Profile", icon: "profile" },
];

/** The main menu: in the header on a computer, along the bottom of the screen on a phone. */
export function NavLinks() {
  const path = usePathname();
  const isHere = (href: string) => path === href || (href !== "/" && path.startsWith(`${href}/`));
  return (
    <div className="flex gap-1 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-10 max-md:border-t max-md:border-line max-md:bg-card max-md:px-1 max-md:pb-[env(safe-area-inset-bottom)]">
      {LINKS.map(({ href, label, icon, also }) => (
        <Link
          key={href}
          href={href}
          aria-current={isHere(href) || (also && isHere(also)) ? "page" : undefined}
          className="flex items-center gap-2 rounded-xl px-3 py-2 text-muted hover:text-ink aria-[current=page]:text-brand max-md:flex-1 max-md:flex-col max-md:gap-0.5 max-md:px-0 max-md:text-xs md:aria-[current=page]:bg-brand-soft md:aria-[current=page]:font-medium"
        >
          <Icon name={icon} />
          {label}
        </Link>
      ))}
    </div>
  );
}
