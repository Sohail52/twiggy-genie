"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ALLERGENS, DIETS, type Allergen, type Diet } from "@/commerce/types";
import { ApiError, callApi } from "@/lib/client";
import { allergenLabel, DIET_LABEL, rupees } from "@/lib/format";
import { ErrorText } from "./error-text";
import { useAction } from "./use-action";

const STEPS = [
  { title: "Create your account", hint: "A few short questions, then Genie can order for you." },
  { title: "Where should food arrive?", hint: "We only show restaurants in your city." },
  { title: "What do you eat?", hint: "Dishes outside your diet can never be ordered." },
  { title: "Your usual budget?", hint: "For one order. Above it, Genie asks you twice." },
  { title: "Any allergies?", hint: "Dishes that contain these can never be ordered." },
];

const DIET_HINT: Record<Diet, string> = {
  veg: "No meat, fish or egg",
  jain: "Vegetarian, and only Jain-friendly dishes",
  eggetarian: "Vegetarian, and egg is fine",
  nonveg: "Everything",
};

const BUDGETS = [300, 500, 1000];

/** Diet and allergies start as null, so nobody gets a wrong one by clicking through. */
interface Answers {
  name: string;
  email: string;
  password: string;
  addressLine: string;
  city: string;
  area: string;
  diet: Diet | null;
  budget: string;
  allergens: Allergen[] | null;
}

const EMPTY: Answers = {
  name: "",
  email: "",
  password: "",
  addressLine: "",
  city: "",
  area: "",
  diet: null,
  budget: "",
  allergens: null,
};

/** A large tappable answer. The real radio or checkbox stays inside for keyboards and readers. */
function Choice({
  title,
  hint,
  ...input
}: { title: string; hint?: string } & React.ComponentProps<"input">) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-line bg-card px-3 py-2 hover:border-muted has-checked:border-brand has-checked:bg-brand/5 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand">
      <input {...input} className="size-4 shrink-0 accent-brand outline-none" />
      <span>
        <span className="block first-letter:uppercase">{title}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/**
 * Sign-up, one question per card. The account is created with the whole profile
 * after the last card, so nobody can order with half a profile.
 */
export function SignupCards({ areas }: { areas: Record<string, string[]> }) {
  const router = useRouter();
  const { busy, error, run, clearError } = useAction();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState(EMPTY);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // The button that was pressed is gone or changed, so take the reader to the new card.
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);

  function set(change: Partial<Answers>) {
    clearError();
    setAnswers((before) => ({ ...before, ...change }));
  }
  const field = (name: "name" | "email" | "password" | "addressLine" | "budget") => ({
    name,
    required: true,
    value: answers[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => set({ [name]: event.target.value }),
    className: "field",
  });

  function goTo(next: number) {
    moved.current = true;
    setStep(next);
  }

  function toggleAllergen(allergen: Allergen) {
    const chosen = answers.allergens ?? [];
    const next = chosen.includes(allergen)
      ? chosen.filter((other) => other !== allergen)
      : [...chosen, allergen];
    // Taking the last one off is not the same as saying "no allergies".
    set({ allergens: next.length > 0 ? next : null });
  }

  async function createAccount() {
    const { email, password, budget, ...profile } = answers;
    if (profile.allergens === null) {
      throw new Error('Choose what to avoid, or "No allergies".');
    }
    try {
      await callApi("POST", "/api/auth/signup", {
        email,
        password,
        profile: { ...profile, budget: Number(budget) },
      });
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "EMAIL_TAKEN") goTo(0);
      throw cause;
    }
    router.push("/");
    router.refresh();
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step === STEPS.length - 1) return void run(createAccount);
    clearError();
    goTo(step + 1);
  }

  const last = step === STEPS.length - 1;
  const { title, hint } = STEPS[step];
  return (
    <form onSubmit={submit} className="card space-y-4 p-5">
      <div>
        <p className="text-sm text-muted">
          Step {step + 1} of {STEPS.length}
        </p>
        <div aria-hidden className="mt-2 flex gap-1.5">
          {STEPS.map(({ title }, index) => (
            <span
              key={title}
              className={`h-1.5 flex-1 rounded-full ${index <= step ? "bg-brand" : "bg-line"}`}
            />
          ))}
        </div>
      </div>
      <div>
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold outline-none">
          {title}
        </h1>
        <p className="mt-1 text-muted">{hint}</p>
      </div>

      {step === 0 && (
        <>
          <label className="block">
            Name
            <input
              {...field("name")}
              maxLength={80}
              pattern=".*\S.*"
              title="Enter your name"
              autoComplete="name"
            />
          </label>
          <label className="block">
            Email
            <input
              {...field("email")}
              type="email"
              pattern="[^@\s]+@[^@\s]+\.[^@\s]+"
              title="Like name@example.com"
              autoComplete="email"
            />
          </label>
          <label className="block">
            Password
            <input
              {...field("password")}
              type="password"
              minLength={8}
              maxLength={200}
              autoComplete="new-password"
              aria-describedby="password-hint"
            />
            <span id="password-hint" className="text-sm text-muted">
              At least 8 characters
            </span>
          </label>
        </>
      )}

      {step === 1 && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              City
              <select
                name="city"
                required
                value={answers.city}
                onChange={(event) => set({ city: event.target.value, area: "" })}
                className="field"
              >
                <option value="" disabled>
                  Choose a city
                </option>
                {Object.keys(areas).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              Area
              <select
                name="area"
                required
                disabled={!answers.city}
                value={answers.area}
                onChange={(event) => set({ area: event.target.value })}
                className="field disabled:opacity-50"
              >
                <option value="" disabled>
                  Choose an area
                </option>
                {(areas[answers.city] ?? []).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            Address
            <input
              {...field("addressLine")}
              maxLength={200}
              pattern=".*\S.+\S.*"
              title="At least 3 characters"
              placeholder="Flat, building and street"
              autoComplete="street-address"
            />
          </label>
        </>
      )}

      {step === 2 && (
        <fieldset className="grid gap-2">
          <legend className="sr-only">Diet</legend>
          {DIETS.map((diet) => (
            <Choice
              key={diet}
              type="radio"
              name="diet"
              required
              checked={answers.diet === diet}
              onChange={() => set({ diet })}
              title={DIET_LABEL[diet]}
              hint={DIET_HINT[diet]}
            />
          ))}
        </fieldset>
      )}

      {step === 3 && (
        <>
          <div className="grid grid-cols-3 gap-2">
            {BUDGETS.map((amount) => (
              <button
                key={amount}
                type="button"
                aria-pressed={answers.budget === String(amount)}
                onClick={() => set({ budget: String(amount) })}
                className="button-quiet aria-pressed:border-brand aria-pressed:bg-brand/5"
              >
                {rupees(amount)}
              </button>
            ))}
          </div>
          <label className="block">
            Or your own amount, in ₹
            <input {...field("budget")} type="number" inputMode="numeric" min={50} max={100000} />
          </label>
        </>
      )}

      {step === 4 && (
        <fieldset className="grid grid-cols-2 gap-2">
          <legend className="sr-only">Allergies</legend>
          {ALLERGENS.map((allergen) => (
            <Choice
              key={allergen}
              type="checkbox"
              name="allergens"
              checked={answers.allergens?.includes(allergen) ?? false}
              onChange={() => toggleAllergen(allergen)}
              title={allergenLabel(allergen)}
            />
          ))}
          <div className="col-span-2">
            <Choice
              type="checkbox"
              name="no-allergies"
              checked={answers.allergens?.length === 0}
              onChange={(event) => set({ allergens: event.target.checked ? [] : null })}
              title="No allergies"
            />
          </div>
        </fieldset>
      )}

      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        {step > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              clearError();
              goTo(step - 1);
            }}
            className="button-quiet"
          >
            Back
          </button>
        )}
        <button disabled={busy} className="button flex-1">
          {last ? (busy ? "Creating your account…" : "Create account") : "Next"}
        </button>
      </div>
    </form>
  );
}
