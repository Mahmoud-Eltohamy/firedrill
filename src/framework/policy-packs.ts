// Policy authoring: let a user define their own policy packs as portable JSON,
// validate them, discover them from a local catalog, and apply them to a run.
//
// A policy pack is a data file. The catalog is a local directory listing. There is
// no account, publishing, or third-party hosting, so this stays single-organization.

import { readdir, readFile, stat } from "node:fs/promises";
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
  /** Optional id of a base pack in the same directory that this pack overlays. */
  extends?: string;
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

/** The result of validating a pack file or a pack directory. */
export interface PolicyValidationReport {
  target: string;
  kind: "file" | "directory";
  entries: PolicyCatalogEntry[];
  /** Cross-pack problems found while resolving `extends` overlays. */
  compositionIssues: string[];
  valid: boolean;
}

/** Options accepted by {@link scaffoldPolicyPack}. */
export interface PolicyScaffoldOptions {
  id: string;
  author?: string;
  label?: string;
  summary?: string;
  phase?: AuditPhase;
  scenarioId?: string;
  extends?: string;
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

  if (candidate.extends !== undefined) {
    if (typeof candidate.extends !== "string" || candidate.extends.trim().length === 0) {
      issues.push('"extends" must be a non-empty string when present.');
    } else if (candidate.extends === candidate.id) {
      issues.push('"extends" must not reference the pack itself.');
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

/**
 * Build a valid starter pack so an author edits a scaffold instead of a blank file.
 *
 * The example check is intentionally generic; the author replaces the title,
 * requirement, recommendation, and check id with their own policy.
 */
export function scaffoldPolicyPack(options: PolicyScaffoldOptions): PolicyPack {
  const id = options.id.trim();
  const phase = options.phase ?? "phase-1-site-drill";
  const scenarioId = options.scenarioId ?? "S1";
  const stem =
    id
      .replace(/[^a-zA-Z0-9]/g, "")
      .toUpperCase()
      .slice(0, 6) || "POLICY";

  return {
    id,
    label: options.label ?? `${id} policy pack`,
    summary: options.summary ?? `Authored policy checks for ${id}.`,
    version: "0.1.0",
    author: options.author?.trim() || "unassigned",
    ...(options.extends ? { extends: options.extends } : {}),
    policyChecks: [
      {
        id: `${stem}1`,
        title: "Describe the requirement",
        phase,
        scenarioId,
        requirement: `${scenarioId} must satisfy the authored policy.`,
        recommendation: "Record the remediation steps for this policy check.",
      },
    ],
  };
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

interface DirectoryScan {
  entries: PolicyCatalogEntry[];
  packs: PolicyPack[];
}

/** Read every pack file in a directory, keeping entries for all and valid packs for composition. */
async function scanDirectory(directory: string): Promise<DirectoryScan> {
  const files = await listPackFiles(directory);
  const entries: PolicyCatalogEntry[] = [];
  const packs: PolicyPack[] = [];

  for (const file of files) {
    const raw = await readFile(path.join(directory, file), "utf8");
    const value = JSON.parse(raw) as unknown;
    const result = validatePolicyPack(value);

    if (result.valid && result.pack) {
      packs.push(result.pack);
    }

    entries.push(toCatalogEntry(path.basename(file, ".json"), value));
  }

  return { entries, packs };
}

/** List every JSON pack in a directory with its validation state. */
export async function loadPolicyCatalog(directory: string): Promise<PolicyCatalogEntry[]> {
  const { entries } = await scanDirectory(directory);
  return entries;
}

/** Merge an `extends` chain base-first, using the overlay pack for the metadata. */
function mergePackChain(chain: PolicyPack[]): PolicyPack {
  const overlay = chain[chain.length - 1];
  const checks = new Map<string, SectorPolicyCheck>();

  for (const pack of chain) {
    for (const check of pack.policyChecks) {
      checks.set(check.id, check);
    }
  }

  return {
    id: overlay.id,
    label: overlay.label,
    summary: overlay.summary,
    version: overlay.version,
    author: overlay.author,
    ...(overlay.extends ? { extends: overlay.extends } : {}),
    policyChecks: [...checks.values()],
  };
}

/**
 * Resolve `extends` overlays so each pack carries its full merged check list.
 *
 * Chains are merged base-first and an overlay overrides a base check by check id.
 * Missing bases and circular chains are returned as issues rather than thrown, so a
 * caller can report every problem at once.
 */
export function resolvePolicyPacks(packs: PolicyPack[]): { packs: PolicyPack[]; issues: string[] } {
  const byId = new Map(packs.map((pack) => [pack.id, pack]));
  const resolved: PolicyPack[] = [];
  const issues: string[] = [];

  for (const pack of packs) {
    const chain: PolicyPack[] = [];
    const seen = new Set<string>();
    let current: PolicyPack | undefined = pack;

    while (current) {
      if (seen.has(current.id)) {
        issues.push(`Policy pack "${pack.id}" has a circular "extends" chain through "${current.id}".`);
        chain.length = 0;
        break;
      }

      seen.add(current.id);
      chain.unshift(current);

      if (!current.extends) {
        break;
      }

      const parent = byId.get(current.extends);

      if (!parent) {
        issues.push(`Policy pack "${pack.id}" extends unknown pack "${current.extends}".`);
        chain.length = 0;
        break;
      }

      current = parent;
    }

    if (chain.length > 0) {
      resolved.push(mergePackChain(chain));
    }
  }

  return { packs: resolved, issues };
}

/** Load every valid pack in a directory, resolving overlays and failing on any problem. */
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

  const resolution = resolvePolicyPacks(packs);

  if (resolution.issues.length > 0) {
    throw new Error(`Policy pack composition failed: ${resolution.issues.join("; ")}`);
  }

  return resolution.packs;
}

/** Validate a single pack file or every pack in a directory for the CLI. */
export async function validatePolicyTarget(target: string): Promise<PolicyValidationReport> {
  const info = await stat(target).catch(() => null);

  if (!info) {
    return {
      target,
      kind: "file",
      entries: [],
      compositionIssues: [`Path not found: ${target}`],
      valid: false,
    };
  }

  if (!info.isDirectory()) {
    const raw = await readFile(target, "utf8");
    const entry = toCatalogEntry(path.basename(target, ".json"), JSON.parse(raw) as unknown);
    return { target, kind: "file", entries: [entry], compositionIssues: [], valid: entry.valid };
  }

  const { entries, packs } = await scanDirectory(target);
  const { issues } = resolvePolicyPacks(packs);
  const valid = issues.length === 0 && entries.every((entry) => entry.valid);

  return { target, kind: "directory", entries, compositionIssues: issues, valid };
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
