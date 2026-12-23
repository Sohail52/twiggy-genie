import Link from "next/link";
import { areasByCity } from "@/commerce/locations";
import { SignupCards } from "@/components/signup-cards";

export default function SignupPage() {
  return (
    <div className="mx-auto max-w-md">
      <SignupCards areas={areasByCity()} />
      <p className="mt-4 text-muted">
        Already have an account?{" "}
        <Link href="/login" className="text-brand underline">
          Log in
        </Link>
      </p>
    </div>
  );
}
