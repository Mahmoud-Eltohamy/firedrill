// Policy authoring: let a user define their own policy packs as portable JSON,
// validate them, discover them from a local catalog, and apply them to a run.
//
// A policy pack is a data file. The catalog is a local directory listing. There is
// no account, publishing, or third-party hosting, so this stays single-organization.

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { evaluatePolicyChecks, type SectorApplication } from "./sectors";
import type { AuditPhase, PhaseRun, SectorPolicyCheck } from "./types";

const AUDIT_PHASES: AuditPhase[] = [
  "phase-1-site-drill",
  "phase-2-standards",
  "phase-3-firefox-extension",
  "phase-4-webmcp",
  "phase-5-ai-safety-fairness",
];

export interface PolicyPack {
  id: string;
  label: string;
  summary: string;
  version: string;
  author: string;
  policyChecks: SectorPolicyCheck[];
}

export interface PolicyPackValidation {
  valid: boolean;
  issues: string[];
  pack?: PolicyPack;
}

/** A catalog row describing one local pack and whether it is well formed. */
export interface PolicyCatalogEntry {
  id: string;
  label: string;
  summary: string;
  version: string;
  author: string;
  checks: number;
  valid: boolean;
  issues: string[];
}

const PACK_STRING_FIELDS = ["id", "label", "summary", "version", "author"] as const;
const CHECK_STRING_FIELDS = ["id", "title", "requirement", "recommendation", "scenarioId"] as const;

/** Validate an authored policy pack and report every issue that blocks it. */
export function validatePolicyPack(value: unknown): PolicyPackValidation {
  if (!value || typeof value !== "object") {
    return { valid: false, issues: ["Policy pack must be a JSON object."] };
  }

  const candidate = value as Record<string, unknown>;
  const issues: string[] = [];

  for (const field of PACK_STRING_FIELDS) {
    if (typeof candidate[field] !== "string" || (candidate[field] as string).trim().length === 0) {
      issues.push(`"${field}" must be a non-empty string.`);
    }
  }

  const checks = candidate.policyChecks;

  if (!Array.isArray(checks) || checks.length === 0) {
    issues.push('"policyChecks" must be a non-empty array.');
  } else {
    checks.forEach((check, index) => {
      if (!check || typeof check !== "object") {
        issues.push(`policyChecks[${index}] must be an object.`);
        return;
      }

      const entry = check as Record<string, unknown>;

      for (const field of CHECK_STRING_FIELDS) {
        if (typeof entry[field] !== "string" || (entry[field] as string).trim().length === 0) {
          issues.push(`policyChecks[${index}].${field} must be a non-empty string.`);
        }
      }

      if (typeof entry.phase !== "string" || !AUDIT_PHASES.includes(entry.phase as AuditPhase)) {
        issues.push(`policyChecks[${index}].phase "${String(entry.phase)}" is not a known audit phase.`);
      }
    });
  }

  if (issues.length > 0) {
    return { valid: false, issues };
  }

  return { valid: true, issues: [], pack: candidate as unknown as PolicyPack };
}

/** Reduce a raw pack value to a catalog entry, keeping readability for invalid files. */
function toCatalogEntry(fallbackId: string, value: unknown): PolicyCatalogEntry {
  const result = validatePolicyPack(value);
  const candidate = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;

  const text = (field: string, fallback: string): string => {
    const candidateField = candidate[field];
    return typeof candidateField === "string" && candidateField.trim().length > 0 ? candidateField : fallback;
  };

  return {
    id: text("id", fallbackId),
    label: text("label", fallbackId),
    summary: text("summary", ""),
    version: text("version", ""),
    author: text("author", ""),
    checks: Array.isArray(candidate.policyChecks) ? candidate.policyChecks.length : 0,
    valid: result.valid,
    issues: result.issues,
  };
}

async function listPackFiles(directory: string): Promise<string[]> {
  const files = await readdir(directory);
  return files.filter((file) => file.endsWith(".json")).sort((left, right) => left.localeCompare(right));
}

/** List every JSON pack in a directory with its validation state. */
export async function loadPolicyCatalog(directory: string): Promise<PolicyCatalogEntry[]> {
  const files = await listPackFiles(directory);
  const entries: PolicyCatalogEntry[] = [];

  for (const file of files) {
    const raw = await readFile(path.join(directory, file), "utf8");
    entries.push(toCatalogEntry(path.basename(file, ".json"), JSON.parse(raw) as unknown));
  }

  return entries;
}

/** Load every valid pack in a directory, failing on the first invalid file. */
export async function loadPolicyPacks(directory: string): Promise<PolicyPack[]> {
  const files = await listPackFiles(directory);
  const packs: PolicyPack[] = [];

  for (const file of files) {
    const absolutePath = path.join(directory, file);
    const raw = await readFile(absolutePath, "utf8");
    const result = validatePolicyPack(JSON.parse(raw) as unknown);

    if (!result.valid || !result.pack) {
      throw new Error(`Policy pack is invalid: ${absolutePath} (${result.issues.join("; ")})`);
    }

    packs.push(result.pack);
  }

  return packs;
}

/**
 * Apply authored packs to a run, appending their policy findings to the matching phases.
 *
 * The result has the same shape as a sector-pack application, so it flows through the
 * existing readiness scoring, roadmap, and reporting unchanged.
 */
export function applyPolicyPacks(packs: PolicyPack[], phases: PhaseRun[]): SectorApplication {
  const checks = packs.flatMap((pack) => pack.policyChecks);
  const policyFindings = evaluatePolicyChecks(phases, checks);
  const augmentedPhases = phases.map((phase) => ({
    ...phase,
    findings: [...phase.findings, ...policyFindings.filter((finding) => finding.phase === phase.id)],
  }));

  return { phases: augmentedPhases, policyFindings };
}
