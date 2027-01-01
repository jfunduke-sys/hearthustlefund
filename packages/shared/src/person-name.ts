import { cleanPassText, splitPassName } from "./event-passes";

export type PersonName = {
  firstName: string;
  lastName: string;
  fullName: string;
};

export type PersonNameInput = {
  firstName?: string | null;
  lastName?: string | null;
  fullName?: string | null;
};

export function joinPersonName(firstName: string, lastName: string): string {
  return `${cleanPassText(firstName)} ${cleanPassText(lastName)}`.trim();
}

export function personNameFromParts(input: PersonNameInput): PersonName {
  const firstName = cleanPassText(input.firstName);
  const lastName = cleanPassText(input.lastName);
  if (firstName || lastName) {
    return {
      firstName,
      lastName,
      fullName: joinPersonName(firstName, lastName),
    };
  }
  const split = splitPassName(input.fullName);
  return {
    firstName: split.firstName,
    lastName: split.lastName,
    fullName:
      joinPersonName(split.firstName, split.lastName) ||
      cleanPassText(input.fullName),
  };
}

export function parsePersonName(
  input: PersonNameInput,
  who: string
): { ok: true; value: PersonName } | { ok: false; error: string } {
  const value = personNameFromParts(input);
  if (!value.firstName || !value.lastName) {
    return { ok: false, error: `Enter the ${who} first and last name.` };
  }
  if (value.firstName.length > 60 || value.lastName.length > 60) {
    return { ok: false, error: `The ${who} name is too long.` };
  }
  return { ok: true, value };
}

export function nameMatchesQuery(
  query: string,
  ...parts: Array<string | null | undefined>
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return parts.some((part) => (part ?? "").toLowerCase().includes(needle));
}

export function comparePersonName(a: PersonName, b: PersonName): number {
  const last = a.lastName.localeCompare(b.lastName, undefined, {
    sensitivity: "base",
  });
  if (last !== 0) return last;
  const first = a.firstName.localeCompare(b.firstName, undefined, {
    sensitivity: "base",
  });
  if (first !== 0) return first;
  return a.fullName.localeCompare(b.fullName, undefined, { sensitivity: "base" });
}
