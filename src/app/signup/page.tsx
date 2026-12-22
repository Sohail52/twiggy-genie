import { areasByCity } from "@/commerce/locations";
import { AuthForm } from "@/components/auth-form";

export default function SignupPage() {
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-1 text-2xl font-bold">Create your account</h1>
      <p className="mb-4 text-muted">
        We use your diet and allergens to block dishes you should not get.
      </p>
      <AuthForm areas={areasByCity()} />
    </div>
  );
}
