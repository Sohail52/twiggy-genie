import Link from "next/link";
import type { getProfile } from "@/commerce/accounts";
import { allergenLabel, DIET_LABEL, rupees } from "@/lib/format";
import { Icon, type IconName } from "./icons";

/** The rules Genie follows for this user, each with a link to change it. */
export function ProfileSummary({ profile }: { profile: Awaited<ReturnType<typeof getProfile>> }) {
  const { allergens } = profile;
  const facts: [IconName, string][] = [
    ["pin", `${profile.area}, ${profile.city}`],
    ["leaf", DIET_LABEL[profile.diet]],
    [
      "shield",
      allergens.length > 0 ? `No ${allergens.map(allergenLabel).join(", ")}` : "No allergies",
    ],
    ["wallet", `Budget ${rupees(profile.budget)}`],
  ];
  return (
    <ul aria-label="Your profile" className="flex flex-wrap gap-2 max-md:hidden">
      {facts.map(([icon, text]) => (
        <li key={icon}>
          <Link href="/profile" className="chip hover:border-brand">
            <Icon name={icon} className="size-4 text-brand" />
            {text}
          </Link>
        </li>
      ))}
    </ul>
  );
}
