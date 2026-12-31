import {
  zFreshnessSchema,
  zResourceStatusSchema,
  zResourceTypeSchema,
  zVerificationSchema,
} from "@karakeep/shared/types/bookmarkMetadata";

export const ANY = "any";
export const AGE_OPTIONS = ["<7d", "<30d", "<1y", ">30d", ">1y"] as const;

// Qualifiers picked from a fixed set of values.
export const METADATA_FILTERS = {
  "status:": zResourceStatusSchema.options,
  "type:": zResourceTypeSchema.options,
  "freshness:": zFreshnessSchema.options,
  "verification:": zVerificationSchema.options,
} as const;
export type MetadataFilter = keyof typeof METADATA_FILTERS;
const METADATA_PREFIXES = Object.keys(METADATA_FILTERS) as MetadataFilter[];

// Splits a query into its space separated terms, keeping quoted values whole.
export const tokenize = (query: string): string[] =>
  query.match(/(?:[^\s"]+|"[^"]*"|")+/g) ?? [];

export const isNegated = (token: string) => /^[-!]/.test(token);

export const withoutNegation = (token: string) => token.replace(/^[-!]/, "");

export const unquote = (value: string) => value.replace(/^"|"$/g, "");

// Qualifiers the builder shows as a list of picked names. "#" is short for "tag:".
const NAMED = ["tag:", "list:", "#"];
// Qualifiers the builder shows as a single field with any value.
const TEXT = ["title:", "url:", "subject:"];

/**
 * Whether a query uses "or", "and" or brackets. Controls that rewrite single
 * terms would change what the ones around them mean.
 */
export const isGroupedQuery = (query: string) =>
  tokenize(query).some(
    (tok) =>
      /^(or|and)$/i.test(tok) || /[()]/.test(tok.replace(/"[^"]*"/g, "")),
  );

/** The value of the first plain (not negated) term for a qualifier. */
export function getTermValue(query: string, prefix: string): string | null {
  const token = tokenize(query).find(
    (tok) => tok.startsWith(prefix) && tok.length > prefix.length,
  );
  return token ? unquote(token.slice(prefix.length)) : null;
}

/** Replaces the plain terms for a qualifier. Null only removes them. */
export const setTermValue = (
  query: string,
  prefix: string,
  value: string | null,
) =>
  [
    ...tokenize(query).filter((tok) => !tok.startsWith(prefix)),
    ...(value === null ? [] : [`${prefix}${value}`]),
  ].join(" ");

/** Whether a term such as "is:fav" is required, negated or absent. */
export function getTermState(query: string, term: string) {
  const token = tokenize(query).find((tok) => withoutNegation(tok) === term);
  if (!token) {
    return ANY;
  }
  return isNegated(token) ? "no" : "yes";
}

export const setTermState = (query: string, term: string, state: string) =>
  [
    ...tokenize(query).filter((tok) => withoutNegation(tok) !== term),
    ...(state === ANY ? [] : [state === "no" ? `-${term}` : term]),
  ].join(" ");

/**
 * Whether the builder's controls can show all of a query. Anything else, such as
 * free text, grouping or a second value for one control, needs the raw query.
 */
export function isQueryRepresentableInBuilder(query: string) {
  const seen = new Set<string>();
  // An unclosed quote is part of the value for the parser
  if ((query.match(/"/g) ?? []).length % 2 === 1) {
    return false;
  }
  return tokenize(query).every((token) => {
    const term = withoutNegation(token);
    const named = NAMED.find((prefix) => term.startsWith(prefix));
    if (named) {
      return unquote(term.slice(named.length)).length > 0;
    }
    const text = TEXT.find((prefix) => term.startsWith(prefix));
    if (text) {
      if (isNegated(token) || seen.has(text)) {
        return false;
      }
      seen.add(text);
      return unquote(term.slice(text.length)).trim().length > 0;
    }
    if (term.startsWith("age:")) {
      if (isNegated(token) || seen.has("age")) {
        return false;
      }
      seen.add("age");
      return term.length > "age:".length;
    }
    const metadata = METADATA_PREFIXES.find((prefix) =>
      term.startsWith(prefix),
    );
    if (metadata) {
      if (isNegated(token) || seen.has(metadata)) {
        return false;
      }
      seen.add(metadata);
      const values: readonly string[] = METADATA_FILTERS[metadata];
      return values.includes(term.slice(metadata.length));
    }
    if (["is:fav", "is:archived", "is:reviewdue"].includes(term)) {
      if (seen.has(term)) {
        return false;
      }
      seen.add(term);
      return true;
    }
    return false;
  });
}
