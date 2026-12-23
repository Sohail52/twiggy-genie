import Link from "next/link";
import type { getProfile } from "@/commerce/accounts";
import { allergenLabel, DIET_LABEL, rupees } from "@/lib/format";

/** The rules Genie follows for this user, in one quiet line. */
export function ProfileSummary({ profile }: { profile: Awaited<ReturnType<typeof getProfile>> }) {
  const { allergens } = profile;
  const facts = [
    `${profile.area}, ${profile.city}`,
    DIET_LABEL[profile.diet],
    allergens.length > 0 ? `No ${allergens.map(allergenLabel).join(", ")}` : "No allergies",
    `Budget ${rupees(profile.budget)}`,
  ];
  return (
    <p className="text-center text-sm text-muted">
      {facts.join(" · ")}{" "}
      <Link href="/profile" className="ml-1 text-brand underline">
        Change
      </Link>
    </p>
  );
}
