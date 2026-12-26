import type { NameSuggestion } from "./types";

/**
 * Plain, zero-dependency name normalizer and fuzzy suggestion helper.
 * Helps reduce duplicate crowdsourced faculty and department entries
 * (for example, typing "comp sci" suggests "Computer Science").
 */

const TOKEN_ALIASES: Record<string, string[]> = {
  acct: ["accounting", "accountancy"],
  acc: ["accounting", "accountancy"],
  admin: ["administration"],
  agri: ["agriculture", "agricultural"],
  agric: ["agriculture", "agricultural"],
  arch: ["architecture"],
  bio: ["biology", "biological"],
  biochem: ["biochemistry"],
  bus: ["business"],
  chem: ["chemistry", "chemical"],
  civ: ["civil"],
  comm: ["communication", "communications"],
  comp: ["computer", "computing"],
  cs: ["computer", "science"],
  csc: ["computer", "science"],
  econ: ["economics"],
  edu: ["education", "educational"],
  elect: ["electrical", "electronic", "electronics"],
  eng: ["engineering", "english"],
  engr: ["engineering"],
  env: ["environmental"],
  fin: ["finance", "banking"],
  geo: ["geography", "geology"],
  gov: ["government"],
  hist: ["history"],
  info: ["information"],
  intl: ["international"],
  jour: ["journalism"],
  lit: ["literature"],
  math: ["mathematics"],
  maths: ["mathematics"],
  mech: ["mechanical"],
  med: ["medicine", "medical"],
  mgt: ["management"],
  mgmt: ["management"],
  microbio: ["microbiology"],
  mcb: ["microbiology"],
  pharm: ["pharmacy", "pharmacology"],
  phil: ["philosophy"],
  phy: ["physics"],
  pol: ["political"],
  psy: ["psychology"],
  psych: ["psychology"],
  pub: ["public"],
  sci: ["science", "sciences"],
  soc: ["sociology", "social"],
  stat: ["statistics"],
  stats: ["statistics"],
  tech: ["technology"],
};

const STOP_WORDS = new Set(["of", "and", "the", "in", "for", "&"]);

/**
 * Mirrors SQL public.profiles_normalize_name(text).
 */
export function normalizeName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getTokens(normalized: string): string[] {
  return normalized
    .split(" ")
    .filter((token) => token.length > 0 && !STOP_WORDS.has(token));
}

function getBigrams(value: string): Set<string> {
  const compact = value.replace(/\s+/g, "");
  const bigrams = new Set<string>();
  for (let i = 0; i < compact.length - 1; i += 1) {
    bigrams.add(compact.slice(i, i + 2));
  }
  return bigrams;
}

function diceCoefficient(a: string, b: string): number {
  const bigramsA = getBigrams(a);
  const bigramsB = getBigrams(b);
  if (bigramsA.size === 0 || bigramsB.size === 0) return 0;

  let overlap = 0;
  for (const bg of bigramsA) {
    if (bigramsB.has(bg)) overlap += 1;
  }
  return (2 * overlap) / (bigramsA.size + bigramsB.size);
}

function tokenMatches(queryToken: string, candidateToken: string): "direct" | "alias" | null {
  if (candidateToken.startsWith(queryToken) || queryToken.startsWith(candidateToken)) {
    return "direct";
  }
  const aliases = TOKEN_ALIASES[queryToken];
  if (aliases && aliases.some((alias) => candidateToken.startsWith(alias))) {
    return "alias";
  }
  return null;
}

/**
 * Suggests close existing faculty/department records as a student types.
 * Returns up to `limit` matches sorted best-first.
 */
export function suggestMatchingNames<
  T extends { id: string; name: string; normalizedName: string }
>(query: string, records: readonly T[], limit = 6): NameSuggestion<T>[] {
  const normQuery = normalizeName(query);
  if (normQuery.length < 2) return [];

  const queryTokens = getTokens(normQuery);
  if (queryTokens.length === 0) return [];

  const suggestions: NameSuggestion<T>[] = [];

  for (const record of records) {
    const normCandidate = record.normalizedName || normalizeName(record.name);
    if (!normCandidate) continue;

    if (normCandidate === normQuery) {
      suggestions.push({ record, score: 1, reason: "exact" });
      continue;
    }

    if (normCandidate.startsWith(normQuery)) {
      suggestions.push({ record, score: 0.92, reason: "prefix" });
      continue;
    }

    const candidateTokens = getTokens(normCandidate);

    // Special acronym match (e.g., "csc" -> ["computer", "science"])
    if (queryTokens.length === 1 && queryTokens[0] === "csc") {
      if (
        candidateTokens.includes("computer") &&
        candidateTokens.includes("science")
      ) {
        suggestions.push({ record, score: 0.9, reason: "alias" });
        continue;
      }
    }

    // Check if every query token matches a candidate token directly or via alias.
    let directHits = 0;
    let aliasHits = 0;
    for (const qToken of queryTokens) {
      let best: "direct" | "alias" | null = null;
      for (const cToken of candidateTokens) {
        const hit = tokenMatches(qToken, cToken);
        if (hit === "direct") {
          best = "direct";
          break;
        }
        if (hit === "alias") best = "alias";
      }
      if (best === "direct") directHits += 1;
      else if (best === "alias") aliasHits += 1;
    }

    const totalHits = directHits + aliasHits;
    if (totalHits === queryTokens.length) {
      const bonus = aliasHits > 0 ? 0.85 : 0.88;
      suggestions.push({
        record,
        score: bonus,
        reason: aliasHits > 0 ? "alias" : "prefix",
      });
      continue;
    }

    if (normCandidate.includes(normQuery)) {
      suggestions.push({ record, score: 0.78, reason: "similar" });
      continue;
    }

    const similarity = diceCoefficient(normQuery, normCandidate);
    const tokenRatio = totalHits / queryTokens.length;
    const blended = Math.max(similarity, tokenRatio * 0.7);
    if (blended >= 0.42) {
      suggestions.push({ record, score: blended, reason: "similar" });
    }
  }

  return suggestions
    .sort((a, b) => b.score - a.score || a.record.name.localeCompare(b.record.name))
    .slice(0, limit);
}

/**
 * Finds an exact normalized duplicate if one already exists.
 */
export function findExactDuplicate<
  T extends { id: string; name: string; normalizedName: string }
>(rawName: string, records: readonly T[]): T | null {
  const norm = normalizeName(rawName);
  if (!norm) return null;
  return (
    records.find((r) => (r.normalizedName || normalizeName(r.name)) === norm) ??
    null
  );
}
