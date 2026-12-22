"use client";

import { useState } from "react";
import type { Profile, ProfileInput } from "@/commerce/accounts";
import { ALLERGENS, DIETS } from "@/commerce/types";
import { allergenLabel, DIET_LABEL } from "@/lib/format";

/** The profile part of the sign-up and profile forms. */
export function ProfileFields({
  areas,
  profile,
}: {
  areas: Record<string, string[]>;
  profile?: Profile;
}) {
  const [city, setCity] = useState(profile?.city ?? Object.keys(areas)[0]);
  return (
    <>
      <label className="block">
        Name
        <input name="name" required maxLength={80} defaultValue={profile?.name} className="field" />
      </label>
      <label className="block">
        Delivery address
        <input
          name="addressLine"
          required
          minLength={3}
          maxLength={200}
          defaultValue={profile?.addressLine}
          placeholder="Flat, building and street"
          className="field"
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          City
          <select
            name="city"
            value={city}
            onChange={(event) => setCity(event.target.value)}
            className="field"
          >
            {Object.keys(areas).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label className="block">
          Area
          <select key={city} name="area" defaultValue={profile?.area} className="field">
            {areas[city].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label className="block">
          Diet
          <select name="diet" defaultValue={profile?.diet ?? "veg"} className="field">
            {DIETS.map((diet) => (
              <option key={diet} value={diet}>
                {DIET_LABEL[diet]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          Usual budget per order (₹)
          <input
            name="budget"
            type="number"
            required
            min={50}
            max={100000}
            defaultValue={profile?.budget ?? 500}
            className="field"
          />
        </label>
      </div>
      <fieldset>
        <legend>Allergens to avoid</legend>
        <div className="mt-1 flex flex-wrap gap-x-5 gap-y-2">
          {ALLERGENS.map((allergen) => (
            <label key={allergen} className="flex items-center gap-2">
              <input
                type="checkbox"
                name="allergens"
                value={allergen}
                defaultChecked={profile?.allergens.includes(allergen)}
              />
              {allergenLabel(allergen)}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export function readProfileForm(form: FormData): ProfileInput {
  return {
    name: String(form.get("name")),
    addressLine: String(form.get("addressLine")),
    city: String(form.get("city")),
    area: String(form.get("area")),
    diet: form.get("diet") as ProfileInput["diet"],
    allergens: form.getAll("allergens").map(String),
    budget: Number(form.get("budget")),
  };
}
