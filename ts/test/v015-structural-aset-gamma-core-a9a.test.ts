import { RecursiveLinkIdentityProofReplayError, replayRecursiveLinkIdentityProofAset } from "../src/recursive-link-identity-proof.js";
import { materializeNativeSyntaxGrammar, readSyntaxAsetWithNativeGrammar } from "../src/native-syntax-grammar.js";
import { compileV015DirectFormalSourceAnet } from "../src/v015-direct-formal-source.js";
import { compileV015DirectJsonSourceAnet } from "../src/v015-direct-json-source.js";
import { denoteV015ResolvedSourceAnet, materializeV015SourceAnetProfile } from "../src/v015-source-anet.js";
import { materializeV015ContextualNamePath } from "../src/v015-link-definition.js";
import { materializeV012StringAnum } from "../src/v012-string-anum.js";

import {
  ExactSequenceError,
  materializeExactSequence,
  readExactSequence,
} from "../src/exact-sequence.js";
import {
  Memory,
  ensureRootBasis,
  type LinkHandle,
  type ReadMemory,
} from "../src/memory.js";
import {
  defineContext,
  readContext,
  StateError,
} from "../src/state.js";
import {
  defineStructuralRoleDictionary,
  defineStructuralRule,
  readStructuralRoleDictionary,
  readStructuralRule,
  StructuralRuleError,
  verifyStructuralRuleAdmission,
  type StructuralRoleBinding,
} from "../src/structural-rule.js";
import { unifyStructuralRuleTemplate } from "../src/structural-unification.js";
import { instantiateV013StructuralTemplate } from "../src/v013-structural-execution.js";
import { exportCanonicalTopology } from "../src/canonical-topology.js";
import {
  restoreTopology,
  type StorageTopologyImage,
} from "../src/persistence-topology.js";

// Integration split provenance: core Γ/currentness/publication subset of GREEN #1989 A9; native role-bundle and anti-drift guards are separate clean-main gates.

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`v0.15 A9 structural Aset one-command: ${message}`);
  }
}

function same<T>(actual: T, expected: T, message: string): void {
  assert(Object.is(actual, expected), `${message}: values differ`);
}

function setSame<T>(
  actual: Iterable<T>,
  expected: Iterable<T>,
  message: string,
): void {
  const a = [...new Set(actual)];
  const e = [...new Set(expected)];
  same(a.length, e.length, `${message}: cardinality`);
  for (const value of e) {
    assert(a.includes(value), `${message}: missing expected value`);
  }
}

interface AsetState {
  readonly members: ReadonlySet<LinkHandle>;
}

/**
 * Test-side carrier for semantic Aset membership.
 *
 * The Set is not a second ontology object and not an external current pointer.
 * Conceptually the input to the one command is the complete semantic state M_t.
 */
function aset(members: Iterable<LinkHandle>): AsetState {
  return Object.freeze({ members: new Set(members) });
}

function contextOrUndefined(
  memory: ReadMemory,
  value: LinkHandle,
): { readonly parent: LinkHandle; readonly current: LinkHandle } | undefined {
  try {
    return readContext(memory, value);
  } catch (error) {
    if (error instanceof StateError && error.code === "invalid-context") {
      return undefined;
    }
    throw error;
  }
}

function deriveEndBoundary(memory: ReadMemory): LinkHandle {
  const R = memory.root;
  const found: LinkHandle[] = [];
  for (const candidate of memory.outgoing(R)) {
    if (candidate === R) continue;
    const p = memory.poles(candidate);
    if (p.start === R && p.end === candidate) found.push(candidate);
  }
  same(found.length, 1, "unique direct-gauge END boundary");
  return found[0]!;
}

function rootEnvironmentOf(
  memory: ReadMemory,
  context: LinkHandle,
): LinkHandle {
  const seen = new Set<LinkHandle>();
  let cursor = context;

  while (true) {
    assert(!seen.has(cursor), "Context ancestry cycle");
    seen.add(cursor);
    const state = contextOrUndefined(memory, cursor);
    if (state === undefined) return cursor;
    cursor = state.parent;
  }
}

function readEnvironment(
  memory: ReadMemory,
  environment: LinkHandle,
): { readonly boundary: LinkHandle; readonly theory: LinkHandle } {
  const boundary = deriveEndBoundary(memory);
  const p = memory.poles(environment);
  assert(
    p.start === boundary && p.end !== environment,
    "execution environment must be ordinary C->Theory",
  );
  return Object.freeze({ boundary, theory: p.end });
}

interface ActiveMembership {
  readonly edge: LinkHandle;
  readonly environment: LinkHandle;
  readonly context: LinkHandle;
  readonly truth: LinkHandle;
  readonly theory: LinkHandle;
}

/**
 * Positive currentness:
 *
 *   E = C->Theory       belongs to M_t
 *   E->K                belongs to M_t  [currentness witness]
 *   K                   belongs to M_t
 *   K.current           belongs to M_t
 *
 * No latest-link ordering and no negative no-child/no-END test is used.
 */
function activeMemberships(
  memory: ReadMemory,
  state: AsetState,
): readonly ActiveMembership[] {
  const active: ActiveMembership[] = [];

  for (const edge of state.members) {
    const ep = memory.poles(edge);
    const context = ep.end;
    const contextState = contextOrUndefined(memory, context);
    if (contextState === undefined) continue;

    const environment = ep.start;
    if (rootEnvironmentOf(memory, context) !== environment) continue;

    let theory: LinkHandle;
    try {
      theory = readEnvironment(memory, environment).theory;
    } catch {
      continue;
    }

    if (!state.members.has(environment)) continue;
    if (!state.members.has(context)) continue;
    if (!state.members.has(contextState.current)) continue;

    active.push(Object.freeze({
      edge,
      environment,
      context,
      truth: contextState.current,
      theory,
    }));
  }

  return Object.freeze(active);
}

interface StructuralRuleSnapshot {
  readonly admission: LinkHandle;
  readonly rule: LinkHandle;
  readonly antecedentTemplate: LinkHandle;
  readonly outputTemplates: readonly LinkHandle[];
  readonly roles: readonly LinkHandle[];
}

/**
 * Selected Theory authority comes only from membership of Theory->Rule Links in
 * the reaction-start Aset state. Ambient physical outgoing Links have no
 * authority merely because they exist in the carrier.
 */
function structuralTheorySnapshot(
  memory: ReadMemory,
  state: AsetState,
  theory: LinkHandle,
): readonly StructuralRuleSnapshot[] {
  const rules: StructuralRuleSnapshot[] = [];

  for (const admission of state.members) {
    const ap = memory.poles(admission);
    if (ap.start !== theory || ap.end === admission) continue;

    try {
      const rule = ap.end;
      verifyStructuralRuleAdmission(memory, theory, rule, admission);
      const structural = readStructuralRule(memory, rule);
      const roles = readStructuralRoleDictionary(
        memory,
        structural.roleDictionary,
      ).roles;
      const body = memory.poles(structural.body);
      const outputTemplates = readExactSequence(memory, body.end).values;

      rules.push(Object.freeze({
        admission,
        rule,
        antecedentTemplate: body.start,
        outputTemplates,
        roles,
      }));
    } catch (error) {
      if (
        error instanceof StructuralRuleError ||
        error instanceof ExactSequenceError
      ) {
        continue;
      }
      throw error;
    }
  }

  return Object.freeze(rules);
}

interface PlannedMatch {
  readonly rule: LinkHandle;
  readonly outputTemplates: readonly LinkHandle[];
  readonly bindings: readonly StructuralRoleBinding[];
}

interface PlannedActive {
  readonly active: ActiveMembership;
  readonly matches: readonly PlannedMatch[];
}

/**
 * S1 phase: complete read-only match/bind planning over one immutable M_t.
 *
 * S2 instantiation is deliberately NOT performed here. This prevents fresh
 * constructed outputs from becoming even physically available as a side effect
 * of planning before every current member has been matched against the same
 * reaction-start authority snapshot.
 */
function planStructuralAset(
  memory: ReadMemory,
  state: AsetState,
): readonly PlannedActive[] {
  const current = activeMemberships(memory, state);
  const snapshots = new Map<LinkHandle, readonly StructuralRuleSnapshot[]>();

  for (const item of current) {
    if (!snapshots.has(item.theory)) {
      snapshots.set(
        item.theory,
        structuralTheorySnapshot(memory, state, item.theory),
      );
    }
  }

  const plan: PlannedActive[] = [];
  for (const item of current) {
    const endpoint = memory.poles(item.truth).end;
    const rules = snapshots.get(item.theory);
    assert(rules !== undefined, "Theory snapshot available");

    const matches: PlannedMatch[] = [];
    for (const rule of rules) {
      try {
        const bindings = unifyStructuralRuleTemplate(
          memory,
          rule.antecedentTemplate,
          endpoint,
          rule.roles,
        );
        matches.push(Object.freeze({
          rule: rule.rule,
          outputTemplates: rule.outputTemplates,
          bindings,
        }));
      } catch (error) {
        if (error instanceof StructuralRuleError) continue;
        throw error;
      }
    }

    plan.push(Object.freeze({
      active: item,
      matches: Object.freeze(matches),
    }));
  }

  return Object.freeze(plan);
}

interface StructuralAsetReaction {
  readonly before: AsetState;
  readonly after: AsetState;
  readonly rawRuleMatches: number;
  readonly transitioned: number;
  readonly noMatch: number;
  readonly zero: number;
  readonly positive: number;
  readonly createdChildren: number;
  readonly createdClosures: number;
  readonly quiescent: boolean;
}

/**
 * Candidate single semantic command:
 *
 *   Gamma_structural(M_t) -> M_(t+1)
 *
 * S1 matching is fully planned first. Only after the complete plan exists does
 * S2 instantiate outputs and publication replace positive currentness witnesses.
 *
 * K is not a program role. The reaction preserves truth.start generically.
 */
function gammaStructuralAset(
  memory: Memory,
  before: AsetState,
): StructuralAsetReaction {
  const beforePlanning = memory.linkCount;
  const planned = planStructuralAset(memory, before);
  same(memory.linkCount, beforePlanning, "S1 planning writes zero Links");

  const next = new Set(before.members);
  let rawRuleMatches = 0;
  let transitioned = 0;
  let noMatch = 0;
  let zero = 0;
  let positive = 0;
  let createdChildren = 0;
  let createdClosures = 0;

  for (const item of planned) {
    if (item.matches.length === 0) {
      noMatch += 1;
      continue;
    }

    transitioned += 1;
    rawRuleMatches += item.matches.length;

    // Only currentness is removed. The same Context/truth Link may carry
    // another semantic role and therefore remains a member of the Aset.
    next.delete(item.active.edge);

    const outputs: LinkHandle[] = [];
    for (const match of item.matches) {
      for (const template of match.outputTemplates) {
        const output = instantiateV013StructuralTemplate(
          memory,
          template,
          match.bindings,
        );
        if (!outputs.includes(output)) outputs.push(output);
      }
    }

    if (outputs.length === 0) {
      const closure = memory.ensureEndSelfClosed(item.active.context);
      next.add(closure);
      zero += 1;
      createdClosures += 1;
      continue;
    }

    positive += 1;
    const truth = memory.poles(item.active.truth);

    for (const output of outputs) {
      const nextTruth = memory.ensure(truth.start, output);
      const child = defineContext(memory, item.active.context, nextTruth);
      const activeEdge = memory.ensure(item.active.environment, child);

      next.add(nextTruth);
      next.add(child);
      next.add(activeEdge);
      createdChildren += 1;
    }
  }

  return Object.freeze({
    before,
    after: aset(next),
    rawRuleMatches,
    transitioned,
    noMatch,
    zero,
    positive,
    createdChildren,
    createdClosures,
    quiescent: rawRuleMatches === 0,
  });
}

function currentTruths(
  memory: ReadMemory,
  state: AsetState,
): readonly LinkHandle[] {
  return Object.freeze(activeMemberships(memory, state).map((x) => x.truth));
}

function defineRule(
  memory: Memory,
  roles: readonly LinkHandle[],
  antecedentTemplate: LinkHandle,
  outputTemplates: readonly LinkHandle[],
): LinkHandle {
  const dictionary = defineStructuralRoleDictionary(memory, roles);
  const image = materializeExactSequence(memory, outputTemplates);
  const body = memory.ensure(antecedentTemplate, image);
  return defineStructuralRule(memory, dictionary, body);
}

interface FrozenAset {
  readonly topology: StorageTopologyImage;
  readonly memberCoordinates: readonly number[];
}

function freeze(memory: Memory, state: AsetState): FrozenAset {
  const canonical = exportCanonicalTopology(memory);
  const memberCoordinates = [...state.members].map((member) => {
    const coordinate = canonical.coordinates.get(member);
    assert(coordinate !== undefined, "member canonical coordinate exists");
    return coordinate;
  }).sort((a, b) => a - b);

  return Object.freeze({
    topology: canonical.topology,
    memberCoordinates: Object.freeze(memberCoordinates),
  });
}

function transfer(image: FrozenAset): FrozenAset {
  return JSON.parse(JSON.stringify(image)) as FrozenAset;
}

function restore(
  image: FrozenAset,
): { readonly memory: Memory; readonly state: AsetState } {
  const memory = restoreTopology(image.topology);
  const canonical = exportCanonicalTopology(memory);
  const byCoordinate = new Map<number, LinkHandle>();

  for (const [handle, coordinate] of canonical.coordinates) {
    byCoordinate.set(coordinate, handle);
  }

  const members = image.memberCoordinates.map((coordinate) => {
    const handle = byCoordinate.get(coordinate);
    assert(handle !== undefined, "member coordinate restored");
    return handle;
  });

  return Object.freeze({ memory, state: aset(members) });
}

function stateSignature(
  memory: Memory,
  state: AsetState,
): { readonly topology: string; readonly members: string } {
  const canonical = exportCanonicalTopology(memory);
  const members = [...state.members].map((member) => {
    const coordinate = canonical.coordinates.get(member);
    assert(coordinate !== undefined, "signature member coordinate exists");
    return coordinate;
  }).sort((a, b) => a - b);

  return Object.freeze({
    topology: JSON.stringify(canonical.topology),
    members: JSON.stringify(members),
  });
}

interface RunResult {
  readonly finalTopology: string;
  readonly finalMembers: string;
  readonly round1Stats: string;
  readonly round2Stats: string;
  readonly round3Stats: string;
}

function run(
  reverseEntryCreation: boolean,
  freezeAfterRound1: boolean,
): RunResult {
  let memory = new Memory();
  const b = ensureRootBasis(memory);

  let seed = memory.ensure(b.U, b.L);
  const fresh: LinkHandle[] = [];
  for (let i = 0; i < 220; i += 1) {
    seed = memory.ensure(seed, i % 2 === 0 ? b.O : b.C);
    fresh.push(seed);
  }
  const at = (index: number): LinkHandle => {
    const value = fresh[index];
    assert(value !== undefined, `fresh anchor ${index}`);
    return value;
  };

  const theory = memory.ensure(at(0), at(1));
  const environment = memory.ensure(b.C, theory);

  const tag = at(10);
  const xRole = at(11);
  const yRole = at(12);

  const A = at(20);
  const B = at(21);
  const AZero = at(22);
  const AMany = at(23);
  const BMany1 = at(24);
  const BMany2 = at(25);
  const BOOT = at(26);

  // Fresh parameteric candidate:
  //   tag -> (X->Y)  ==>  (Y->X)
  // It exists physically but is NOT admitted in M0.
  const pairTemplate = memory.ensure(xRole, yRole);
  const candidateAntecedent = memory.ensure(tag, pairTemplate);
  const candidateOutput = memory.ensure(yRole, xRole);
  const candidateRule = defineRule(
    memory,
    [xRole, yRole],
    candidateAntecedent,
    [candidateOutput],
  );

  // Grounded zero/many rules are represented as zero-role StructuralRules,
  // proving one matcher family covers exact and parameteric cases.
  const zeroRule = defineRule(memory, [], AZero, []);
  const manyRule = defineRule(memory, [], AMany, [BMany1, BMany2]);

  // Bootstrap rule emits the candidate Rule Link itself. Because its active
  // contextual K is Theory, generic K-preservation materializes exactly:
  //
  //   Theory -> candidateRule
  //
  // as nextTruth, so the output becomes a Theory admission by ordinary
  // One-Link role overlap; no special "install rule" command exists.
  const bootstrapRule = defineRule(memory, [], BOOT, [candidateRule]);

  const bootstrapAdmission = memory.ensure(theory, bootstrapRule);
  const zeroAdmission = memory.ensure(theory, zeroRule);
  const manyAdmission = memory.ensure(theory, manyRule);
  same(
    memory.find(theory, candidateRule),
    undefined,
    "candidate Rule is physically present but not admitted before M0",
  );

  const KTarget = at(40);
  const KZero = at(41);
  const KMany = at(42);

  const actual = memory.ensure(tag, memory.ensure(A, B));
  const generatorTruth = memory.ensure(theory, BOOT);
  const targetTruth = memory.ensure(KTarget, actual);
  const zeroTruth = memory.ensure(KZero, AZero);
  const manyTruth = memory.ensure(KMany, AMany);

  const truths = [
    generatorTruth,
    targetTruth,
    zeroTruth,
    manyTruth,
  ] as const;

  const slots: Array<{
    readonly truth: LinkHandle;
    readonly context: LinkHandle;
    readonly edge: LinkHandle;
  } | undefined> = new Array(truths.length);

  const creationOrder = reverseEntryCreation
    ? [3, 2, 1, 0] as const
    : [0, 1, 2, 3] as const;

  for (const index of creationOrder) {
    const truth = truths[index]!;
    const context = defineContext(memory, environment, truth);
    const edge = memory.ensure(environment, context);
    slots[index] = Object.freeze({ truth, context, edge });
  }

  const created = slots.map((item, index) => {
    assert(item !== undefined, `entry semantic slot ${index}`);
    return item;
  });

  const members = new Set<LinkHandle>([
    environment,
    bootstrapAdmission,
    zeroAdmission,
    manyAdmission,
  ]);
  for (const item of created) {
    members.add(item.truth);
    members.add(item.context);
    members.add(item.edge);
  }

  let state = aset(members);
  same(activeMemberships(memory, state).length, 4, "M0 has four active Contexts");

  const round1 = gammaStructuralAset(memory, state);
  same(round1.rawRuleMatches, 3, "M0 bootstrap/zero/many all match");
  same(round1.transitioned, 3, "three M0 Contexts transition");
  same(round1.noMatch, 1, "fresh structural target is NO_MATCH in M0");
  same(round1.zero, 1, "matched-empty closes one Context");
  same(round1.positive, 2, "bootstrap and many are positive");
  same(round1.createdChildren, 3, "bootstrap one + many two children");
  same(round1.createdClosures, 1, "one ZERO closure");

  const candidateAdmission = memory.find(theory, candidateRule);
  assert(candidateAdmission !== undefined, "bootstrap published Theory->candidateRule");
  assert(
    round1.after.members.has(candidateAdmission),
    "new Theory admission belongs to M1",
  );
  assert(
    structuralTheorySnapshot(memory, round1.after, theory).some(
      (rule) => rule.rule === candidateRule,
    ),
    "M1 Theory snapshot recognizes generated candidate admission",
  );
  assert(
    currentTruths(memory, round1.after).includes(targetTruth),
    "candidate admission is not visible to target in the same reaction",
  );
  assert(
    round1.after.members.has(targetTruth),
    "same-reaction target truth remains a member",
  );

  // The generated admission is simultaneously the generator's next current
  // truth and Theory authority. One Link carries both roles.
  assert(
    currentTruths(memory, round1.after).includes(candidateAdmission),
    "generated admission is also the generator continuation truth",
  );

  state = round1.after;

  if (freezeAfterRound1) {
    const restored = restore(transfer(freeze(memory, state)));
    memory = restored.memory;
    state = restored.state;
    same(
      activeMemberships(memory, state).length,
      4,
      "M1 active Contexts reconstruct after freeze/transfer/restore",
    );
  }

  const round2 = gammaStructuralAset(memory, state);
  same(round2.rawRuleMatches, 1, "M1 generated parameteric Rule matches target");
  same(round2.transitioned, 1, "only fresh structural target transitions in M1");
  same(round2.noMatch, 3, "three other M1 Contexts remain unchanged");
  same(round2.zero, 0, "M1 has no matched-empty transition");
  same(round2.positive, 1, "M1 structural target produces one successor");
  same(round2.createdChildren, 1, "M1 creates one structural successor Context");

  state = round2.after;

  // Candidate output (B->A) is intentionally outside the tagged antecedent
  // shape, so the next generation is quiescent.
  const round3 = gammaStructuralAset(memory, state);
  same(round3.rawRuleMatches, 0, "M2 has no remaining matches");
  same(round3.quiescent, true, "M2 is quiescent");
  same(round3.noMatch, 4, "all four active Contexts persist at quiescence");
  setSame(
    currentTruths(memory, round3.after),
    currentTruths(memory, state),
    "quiescent reaction preserves current truths",
  );

  const signature = stateSignature(memory, round3.after);

  return Object.freeze({
    finalTopology: signature.topology,
    finalMembers: signature.members,
    round1Stats: [
      round1.rawRuleMatches,
      round1.transitioned,
      round1.noMatch,
      round1.zero,
      round1.positive,
    ].join(","),
    round2Stats: [
      round2.rawRuleMatches,
      round2.transitioned,
      round2.noMatch,
      round2.zero,
      round2.positive,
    ].join(","),
    round3Stats: [
      round3.rawRuleMatches,
      round3.transitioned,
      round3.noMatch,
      round3.zero,
      round3.positive,
    ].join(","),
  });
}



// #2444 · research fixture only. Lower bounded position equations to the
// existing direct sources. Neither the compiler nor the runner matches data.
type PoleExpr = string | readonly [PoleExpr, PoleExpr];
type PoleTest = readonly [string, string];
type PoleSource = Record<string, string | readonly string[]>;
type PoleInput = { port: "Scan0" | "Make" | "Claim" | "Lookup" | "Resolve" | "Change"; values: string[] };

// F(a,b) has two external poles in every substitution. END(a) and START(b)
// are proper, opposite one-sided shapes. The outer PAIR therefore cannot
// collapse. The subject itself still uses ordinary association.
function frame(a: string, b: string): string {
  return "((" + a + ")♀->♂(" + b + "))";
}
function packet(tag: string, xs: readonly string[]): string {
  return frame(tag, xs.reduceRight((rest, x) => frame(x, rest), "R"));
}
function expression(p: PoleExpr): string {
  return typeof p === "string" ? p : "(" + expression(p[0]) + "->" + expression(p[1]) + ")";
}

// Variables use a private, finite source vocabulary. A role is local to
// its Rule dictionary. Every role in an image must occur in the premise.
function variables(term: string): string[] {
  return [...new Set(term.match(/\bv[A-Z0-9]+\b/gu) ?? [])];
}
function shapes(b: string, e: string) {
  return [
    { term: "R", begin: "R", end: "R", children: [] },
    { term: "♂" + e, begin: "♂" + e, end: e, children: [e] },
    { term: b + "♀", begin: b, end: b + "♀", children: [b] },
    { term: "(" + b + "->" + e + ")", begin: b, end: e, children: [b, e] },
  ];
}

class PoleProgram {
  readonly source: PoleSource = { O: "♂∞", C: "∞♀", L: "O->C", U: "C->O", T: "L->U" };
  readonly admissions: string[] = [];
  empty = false;
  private differenceInstalled = false;

  rule(p: string, ...out: string[]): void {
    const roles = variables(p);
    for (const q of out) {
      if (variables(q).some(v => !roles.includes(v))) throw new Error("unbound result");
    }
    const i = this.admissions.length;
    this.source["V" + i] = roles;
    this.source["I" + i] = out;
    this.source["P" + i] = p;
    this.source["A" + i] = "T->(♂V" + i + "->(P" + i + "->I" + i + "))";
    this.admissions.push("A" + i);
  }

  // A positive finite witness of recursive difference. Compare classes first.
  // Descend only through corresponding external poles. Success returns the
  // saved continuation. Multiple paths may prove the same answer.
  distinct(a: string, b: string, next: string): string {
    const test = (x: string, y: string, k: string) => packet("Diff", [x, y, k]);
    if (!this.differenceInstalled) {
      this.differenceInstalled = true;
      const left = shapes("vB", "vE"), right = shapes("vF", "vG");
      left.forEach((s, i) => right.forEach((t, j) => {
        if (i === 0 && j === 0) return; // identical roots, no witness
        const outputs = i !== j ? ["vK"] :
          s.children.map((c, n) => test(c, t.children[n]!, "vK"));
        this.rule(test(s.term, t.term, "vK"), ...outputs);
      }));
    }
    return test(a, b, next);
  }

  // A branch for each constructor at each requested position, not a
  // Cartesian enumeration of possible assignments. Retain the whole Link
  // and all visited poles; aliased positions share one final Rule role.
  select(tree: PoleExpr, unequal: readonly PoleTest[] = [], project = "vZ", lookup = false): void {
    const slots: PoleExpr[] = [tree];
    const fields = ["vZ"];
    if (lookup) { slots.push("v1"); fields.push("v1"); }
    let phase = 0;
    for (let i = 0; i < slots.length; ++i) {
      const term = slots[i]!;
      if (typeof term === "string") continue;
      const row = fields.map((_, n) => "vN" + n);
      for (const branch of shapes("vB", "vE")) {
        row[i] = branch.term;
        this.rule(packet(lookup && phase === 0 ? "Lookup" : "Scan" + phase, row),
          packet("Scan" + (phase + 1), [...row, branch.begin, branch.end]));
      }
      ++phase;
      for (const child of term) {
        fields.push(typeof child === "string" ? child : "vJ" + slots.length);
        slots.push(child);
      }
    }
    assert(phase > 0, "a selection must expose at least one pair");
    const result = unequal.reduceRight((k, [a, b]) => this.distinct(a, b, k),
      frame("Hit", project));
    this.rule(packet("Scan" + phase, fields), result);
  }

  // Forward substitution and checking a proposed value use the same tree.
  // Check equality AFTER construction, including e.g. O->R collapsing to O.
  instantiate(tree: PoleExpr, args: readonly string[]): void {
    const image = expression(tree);
    this.rule(packet("Make", args), frame("Hit", image));
    this.rule(packet("Claim", [...args, "vZ"]), packet("Equal", ["vZ", image]));
    this.rule(packet("Equal", ["vX", "vX"]), frame("Hit", "vX"));
  }
}

// Experimental input front end, never installed in the v0.15 parser.
// The only implicit assignments are one slot repeated, or direct order.
// Local v1, v2, ... denote head positions before any values are known.
function lowerPolePattern(raw: string, exact = true): PoleProgram {
  const text = raw.replace(/\s*(?:→|⟼|->)\s*/gu, "->").trim();
  const p = new PoleProgram();
  const parts = text.split(":").map(s => s.trim());
  const head = parts[0]!, body = parts[1] ?? "";
  if (parts.length === 2 && head === "form(a)" && body === "a{}") {
    p.select(["v1", "v2"], [], "vZ", true);
    return p;
  }
  if (parts.length === 2 && head === "form(a)(b)" && body === "a->b") {
    const form: PoleExpr = ["v1", "v2"];
    p.select(form);
    p.instantiate(form, ["v1", "v2"]);
    return p;
  }
  if (parts.length === 2 && head === "A" && body === "{}") {
    p.empty = true;
    return p;
  }
  const literal = /^[ROCLUab]$/u;
  if (parts.length === 2 && /^([ROCLUab])\{\}$/u.test(head) &&
      body === "{" + head[0] + "(),...}") {
    p.select([head[0]!, "v1"]);
    return p;
  }
  if (parts.length === 1 && /^[ROCLUab]\([ROCLUab]?\)$/u.test(head)) {
    p.select([head[0]!, head.slice(2, -1) || "v1"]);
    return p;
  }
  if (parts.length !== 2 || !/^(?:[A-Za-z]|\(\)|\^[0-9]*)+$/u.test(head)) {
    throw new Error("unsupported-head");
  }
  const slots = Array.from(head.matchAll(/\(\)/gu), (_, i) => "v" + (i + 1));
  const terms = body.split("->");
  if (terms.length < 2) throw new Error("expected-poles");
  const holes = terms.filter(t => t === "()").length;
  if (holes && (terms.some(t => t.startsWith("(@")) ||
      (slots.length !== 1 && holes !== slots.length))) throw new Error("ambiguous-position");
  let next = 0;
  const tokens = terms.map(term => {
    if (term === "()") return slots[slots.length === 1 ? 0 : next++]!;
    const index = /^\(@([1-9][0-9]*)\)$/u.exec(term);
    if (index) {
      const slot = slots[Number(index[1]) - 1];
      if (!slot) throw new Error("foreign-position");
      return slot;
    }
    if (term === head && !slots.length) return "vZ";
    if (!literal.test(term)) throw new Error("unsupported-term");
    return term;
  });
  const tree = tokens.slice(1).reduce<PoleExpr>((b, e) => [b, e], tokens[0]!);
  const own = tokens.includes("vZ");
  if (own && terms.length !== 2) throw new Error("nested-recursion");
  // Only an explicit self occurrence enables this exact-form convention.
  // X:O->R is still ordinary construction, even when its value is O.
  const tests: PoleTest[] = [];
  if (own && exact) for (const token of tokens) {
    if (token !== "vZ") tests.push(["vZ", token]);
  }
  p.select(tree, tests);
  if (!own) p.instantiate(tree, slots);
  return p;
}

// Compare (whole,begin), (whole,end), (begin,end) in that order.
// Equality merges pattern roles before lowering, never the subject values.
// Maintain vZ as the representative if a class contains the whole Link.
type PoleRelation = "*" | "=" | "≠";
function lowerPoleConditions(ops: readonly [PoleRelation, PoleRelation, PoleRelation]): PoleProgram {
  const edges = [[0, 1], [0, 2], [1, 2]] as const;
  let slots = ["vZ", "vB", "vE"];
  edges.forEach(([a, b], i) => {
    if (ops[i] !== "=") return;
    const x = slots[a]!, y = slots[b]!, keep = y === "vZ" ? y : x;
    slots = slots.map(k => k === x || k === y ? keep : k);
  });
  const unequal: PoleTest[] = [];
  edges.forEach(([a, b], i) => {
    if (ops[i] === "≠") unequal.push([slots[a]!, slots[b]!]);
  });
  const p = new PoleProgram();
  p.select([slots[1]!, slots[2]!], unequal);
  return p;
}

// A finite fragment of the table example. Each field is a tagged Link.
// Repeated labels across positions share a role; field order is structural.
// The anchor refers to the contextual name itself, not the folded row.
type PoleField = "x" | "y" | "z";
function poleRow(h: string, entries: readonly (readonly [PoleField, string])[]): string {
  return packet(h, entries.map(([role, v]) => frame("Field"+role.toUpperCase(),v)));
}

function lowerPoleTable(raw: string, data: readonly string[], ints: readonly string[],
    bind: Partial<Record<PoleField, string>> = {}, project?: PoleField): PoleProgram {
  const parsed = /^some_table\s*:\s*(some_table)?((?:\{\{\}[xyz]\(int\)\}){1,3})$/u.exec(raw.trim());
  if (!parsed) throw new Error("unsupported-table");
  const roles = Array.from(parsed[2]!.matchAll(/\{\{\}([xyz])\(int\)\}/gu), m => m[1] as PoleField);
  if ((project && !roles.includes(project)) || Object.keys(bind).some(k => !roles.includes(k as PoleField))) {
    throw new Error("foreign-field");
  }
  const value = (k: PoleField) => bind[k] ?? "v" + k.toUpperCase();
  const shape = poleRow(parsed[1] ?? "vH", roles.map(k => [k, value(k)] as const));
  let next = frame("Hit", project ? value(project) : shape);
  for (const k of [...roles].reverse()) next = packet("CheckInt", [value(k), next]);
  const p = new PoleProgram();
  p.rule(packet("Scan0", [shape]), next);
  for (const v of new Set(ints)) p.rule(packet("CheckInt", [v, "vK"]), "vK");
  data.forEach((v, i) => { p.source["Row"+i] = v; });
  return p;
}

// Public input boundary of this experiment: ordinary FORMAL and direct JSON.
// Both are re-read by the production decoders. No read of Memory.allLinks()
// or lookup of an admission through the global outgoing index.
function poleFixture(noise: number) {
  const memory = new Memory(), basis = ensureRootBasis(memory);
  let seed = memory.ensure(basis.U, basis.L);
  const fresh = () => (seed = memory.ensureStartSelfClosed(seed));
  for (let i = 0; i < noise; ++i) fresh();
  const p = {
    blockForm: fresh(), bareForm: fresh(), bindingForm: fresh(), bundleForm: fresh(),
    itemRole: fresh(), bareValueRole: fresh(), bindingNameRole: fresh(), bindingValueRole: fresh(),
    bundleAnchorRole: fresh(), bundleBodyRole: fresh(),
  };
  const syntaxTag = fresh();
  const grammar = materializeNativeSyntaxGrammar(memory, basis, {
    syntaxTag, markerSeed: fresh(), rules: [
      {form: p.blockForm, fields: [{role: p.itemRole, target: "child", min: 0, max: null}]},
      {form: p.bareForm, fields: [{role: p.bareValueRole, target: "carrier", min: 1, max: 1}]},
      {form: p.bindingForm, fields: [
        {role: p.bindingNameRole, target: "carrier", min: 1, max: 1},
        {role: p.bindingValueRole, target: "carrier", min: 1, max: 1}]},
      {form: p.bundleForm, fields: [
        {role: p.bundleAnchorRole, target: "carrier", min: 1, max: 1},
        {role: p.bundleBodyRole, target: "child", min: 1, max: 1}]},
    ],
  });
  const profile = materializeV015SourceAnetProfile(memory, p);
  const enc = new TextEncoder();
  const keyIn = (m: Memory, b: typeof basis, name: string) => materializeV015ContextualNamePath(m, b, b.R,
    [materializeV012StringAnum(m, b, enc.encode(name)).anumLink], true);
  const key = (name: string) => keyIn(memory,basis,name);

  function source(src: PoleSource, empty = false) {
    const text = "{" + (empty ? "A:{}," : "") + Object.entries(src).map(([k, v]) =>
      k + ":" + (typeof v === "string" ? v : "[" + v.join(",") + "]")).join(",") + "}";
    const json = JSON.stringify(empty ? {A:{}, ...src} : src);
    const doc = documents(text,json);
    same(doc.read().members.size, 0, "source definitions confer no admission");
    return doc;
  }

  function documents(text: string, json: string) {
    const f = compileV015DirectFormalSourceAnet(memory, basis, grammar, profile, enc.encode(text));
    const j = compileV015DirectJsonSourceAnet(memory, basis, grammar, profile, enc.encode(json));
    same(f.sourceAset, j.sourceAset, "one source ANet");
    const read = () => denoteV015ResolvedSourceAnet(memory, basis, grammar, profile, f.sourceAset);
    const den = read();
    const get = (name: string) => {
      const n = key(name);
      const hits = den.bindings.filter(item => item.coordinate === null && item.name === n);
      same(hits.length, 1, "selected binding " + name);
      return hits[0]!.value;
    };
    return {get, read, text, json, sourceAset: f.sourceAset};
  }

  // Inspect Γ's actual endpoint/currentness and closure evidence before
  // projecting Hit values. A stalled Check is distinct from a closed Walk.
  function observe(memory: Memory, env: LinkHandle, allowed: readonly LinkHandle[], question: LinkHandle,
      marker: LinkHandle, selected: readonly LinkHandle[], fuel = 32, firstMatches?: number) {
    const members = new Set<LinkHandle>([env, ...allowed]);
    for (const input of selected) {
      const truth = memory.ensure(question, input);
      const context = defineContext(memory, env, truth);
      members.add(truth);
      members.add(context);
      members.add(memory.ensure(env, context));
    }
    const initial = aset(members);
    let state = initial;
    same(activeMemberships(memory, state).length, new Set(selected).size, "selected inputs only");
    let closures = 0;
    for (let i = 0; i < fuel; ++i) {
      const reaction = gammaStructuralAset(memory, state);
      if (i === 0 && firstMatches !== undefined) {
        same(reaction.rawRuleMatches, firstMatches, "first transition match count");
      }
      closures += reaction.createdClosures;
      state = reaction.after;
      if (!reaction.quiescent) continue;
      const answers = new Set<LinkHandle>(), pending = new Set<LinkHandle>();
      for (const truth of currentTruths(memory, state)) {
        const t = memory.poles(truth);
        same(t.start, question, "question provenance");
        const end = memory.poles(t.end);
        if (end.start !== marker) {
          pending.add(t.end);
          continue;
        }
        const payload = memory.poles(end.end);
        same(payload.start, end.end, "answer envelope");
        assert(payload.end !== end.end, "answer has proper START wrapper");
        answers.add(payload.end);
      }
      return {answers, pending, closures, initial, final: state};
    }
    throw new Error("inconclusive: reaction budget exhausted");
  }

  function compile(program: PoleProgram, inputs: readonly PoleInput[]) {
    const src = source({ ...program.source, Selected: inputs.map(item => packet(item.port, item.values)),
      Allowed: program.admissions, Marker: "Hit♀", Question: "U->L" }, program.empty);
    const selected = readExactSequence(memory, src.get("Selected")).values;
    const allowed = readExactSequence(memory, src.get("Allowed")).values;
    const env = memory.ensure(basis.C, src.get("T"));
    const question = src.get("Question"), marker = src.get("Marker");
    function run(admit = true, fuel = 32, firstMatches?: number): Set<LinkHandle> {
      // Current B12 boundary; preserve the read failure as a failure.
      src.read();
      return observe(memory, env, admit ? allowed : [], question, marker, selected, fuel, firstMatches).answers;
    }
    return {...src, run};
  }

  // Trusted preparation. Entry is one ordinary Link template with a single
  // bound occurrence. Its fixed part and the admitted Links are denoted
  // BEFORE a separate source supplying Submitted is read.
  function prepareClaim(program: PoleProgram, expected: string, admit = true) {
    const launch = source({...program.source, Expected: expected, Slot: "vInput",
      Entry: packet("Claim", ["Expected", "Slot"]), Environment: "C->T",
      Allowed: [...program.admissions], Marker: "Hit♀", Question: "U->L"});
    const allowed = Object.freeze([...readExactSequence(memory, launch.get("Allowed")).values]);
    const entry = launch.get("Entry"), role = launch.get("Slot");
    const env = launch.get("Environment"), question = launch.get("Question"), marker = launch.get("Marker");
    function run(value: LinkHandle, fuel = 32, firstMatches?: number) {
      // One generic substitution into the already bound template; no
      // comparison with Expected, parsing of phases or authority from value.
      launch.read();
      const input = instantiateV013StructuralTemplate(memory, entry, [{role, value}]);
      return observe(memory, env, admit ? allowed : [], question, marker, [input], fuel, firstMatches);
    }
    return {run, launch, env, question, allowed, entry, role};
  }

  function submission(value: string, other: PoleSource = {}) {
    return source({...new PoleProgram().source, ...other, Submitted: value});
  }
  // Reference experiment: retain the complete finite carrier at selection,
  // including every SyntaxTag edge visible at that time. The existing
  // topology codec and accepted reader remain unchanged. No post-selection
  // filtering by tag, kind, name, or validity of a competing source.
  function freezeSource(sourceAset: LinkHandle) {
    const frozen = exportCanonicalTopology(memory);
    const coordinate = (h: LinkHandle) => {
      const c = frozen.coordinates.get(h);
      assert(c !== undefined, "selected source coordinate");
      return c;
    };
    const roots = [sourceAset, grammar, profile].map(coordinate);
    function open() {
      const restored = restoreTopology(frozen.topology);
      const canonical = exportCanonicalTopology(restored);
      same(JSON.stringify(canonical.topology),JSON.stringify(frozen.topology),
        "complete frozen topology restored");
      const byCoordinate = new Map([...canonical.coordinates].map(([h,c]) => [c,h]));
      const lookup = (c: number) => {
        const h = byCoordinate.get(c);
        assert(h !== undefined, "restored source coordinate");
        return h;
      };
      const [sourceRoot, grammarRoot, profileRoot] = roots.map(lookup) as
        [LinkHandle, LinkHandle, LinkHandle];
      const b = ensureRootBasis(restored);
      const syntax = () => readSyntaxAsetWithNativeGrammar(restored,b,grammarRoot,sourceRoot);
      const den = () => denoteV015ResolvedSourceAnet(restored,b,grammarRoot,profileRoot,sourceRoot);
      return {restored, b, syntax, den, map: (h: LinkHandle) => lookup(coordinate(h))};
    }
    // Validate before a snapshot is allowed to be selected. Reopen reads
    // the actual restored source, not a cached denotation.
    open().den();
    function run() {
      const selected = open(), den = selected.den();
      const get = (name: string) => {
        const n = keyIn(selected.restored,selected.b,name);
        const hits = den.bindings.filter(item => item.coordinate === null && item.name === n);
        same(hits.length,1,"frozen source binding");
        return hits[0]!.value;
      };
      const observation = observe(selected.restored,selected.restored.ensure(selected.b.C,get("T")),
        readExactSequence(selected.restored,get("Allowed")).values,get("Question"),get("Marker"),
        readExactSequence(selected.restored,get("Selected")).values);
      return {...selected, observation, denotation: den};
    }
    return {open,run};
  }
  return {memory, basis, compile, syntaxTag, key, prepareClaim, submission,
    freezeSource, grammar, forms: p, source, documents};
}

function poleChecks(noise: number): void {
  const { memory, basis: {R, O, C, L, U}, compile, syntaxTag, key } = poleFixture(noise);
  const domain = ["R", "O", "C", "L", "U"];
  const values = [R, O, C, L, U];
  const pairs = domain.flatMap(a => domain.map(b => a + "->" + b));
  const all = values.flatMap(a => values.map(b => memory.ensure(a, b)));
  same(new Set(all).size, 25, "distinct pair subjects");
  const scan = (s: string): PoleInput => ({port: "Scan0", values: [s]});
  const inputs = pairs.map(scan);
  const find = (spec: string, exact = true) => compile(lowerPolePattern(spec, exact), inputs);
  const reject = (reason: string, action: () => unknown) => {
    try { action(); } catch (e) {
      if (e instanceof Error && e.message === reason) return;
      throw e;
    }
    throw new Error("accepted " + reason);
  };

  const weak = find("O:O->R", false);
  setSame(weak.run(), [R,O], "weak start");
  setSame(weak.run(false), [], "unadmitted definition");
  setSame(find("R:R→R").run(), [R], "ROOT");
  setSame(find("O:O->R").run(), [O], "proper START");
  setSame(find("C:R->C",false).run(), [R,C], "weak end");
  setSame(find("C:R->C").run(), [C], "proper END");
  setSame(find("X:O->R").run(), [O], "alias remains ordinary");
  setSame(find("L:O->C").run(), [L], "ordered poles");
  setSame(find("U:C->O").run(), [U], "reverse");
  const open = "()a():()->()";
  setSame(find(open).run(), all, "independent slots admit identical values");
  const external = new PoleProgram();
  external.select(["vX","vY"], [["vZ","vX"],["vZ","vY"]]);
  setSame(compile(external, inputs).run(), all.filter(z => z !== R && z !== O && z !== C),
    "PAIR includes all four non-root loops");
  // Independent expected sets from Memory.poles, for every conjunction.
  // Includes inconsistent and transitively implied constraints.
  const rels = ["*", "=", "≠"] as const;
  for (const a of rels) for (const b of rels) for (const c of rels) {
    const ops = [a, b, c] as const;
    const expected = all.filter(z => {
      const {start, end} = memory.poles(z);
      const eq = [z === start, z === end, start === end];
      return ops.every((op, i) => op === "*" || (op === "=") === eq[i]);
    });
    setSame(compile(lowerPoleConditions(ops), inputs).run(), expected, "pole conditions " + ops.join(","));
  }

  const squares = values.map(x => memory.ensure(x,x));
  setSame(find("()^:()->()").run(), squares, "one slot used twice");
  const different = new PoleProgram();
  different.select(["vX","vY"], [["vX","vY"]]);
  const checkDiff = compile(different, inputs);
  setSame(checkDiff.run(), all.filter(x => !squares.includes(x)), "difference including L vs U");
  reject("inconclusive: reaction budget exhausted", () => checkDiff.run(true,1));

  // Compose independent constraints in one valuation and prove separation
  // below equal local classes. The second pair differs only deep on the right.
  const sep = new PoleProgram();
  sep.select(["vX","vY"], [["vZ","vX"],["vZ","vY"],["vX","vY"]]);
  same(compile(sep,inputs).run().size,18,"three pairwise different positions");
  const deeper = compile(different, [
    scan("(L->(C->L))->(L->(C->L))"),scan("(L->(C->L))->(L->(C->U))"),
  ]);
  const deep = (x: LinkHandle) => memory.ensure(L,memory.ensure(C,x));
  setSame(deeper.run(), [memory.ensure(deep(L),deep(U))], "positive recursive difference");

  const project = new PoleProgram();
  project.select(["vX","vX"], [], "vX");
  setSame(compile(project,inputs).run(),values,"inverse substitution recovers loop arguments");
  const cube = lowerPolePattern("()^3:()->()->()");
  const cubes = squares.map((x,i) => memory.ensure(x,values[i]!));
  setSame(compile(cube,domain.map(a => ({port: "Make" as const, values: [a]}))).run(),cubes,"build cubes");
  const candidates = [...domain.map(a => a+"->"+a+"->"+a), ...pairs, "C->(C->C)"];
  setSame(compile(cube,candidates.map(scan)).run(),cubes,"left group only");
  const check = (args: string[], claim: string) => ({port: "Claim" as const, values: [...args,claim]});
  setSame(compile(cube,[check(["R"],"R"),check(["C"],"C->(C->C)")]).run(),
    [R],"verify against a submitted claim");
  setSame(compile(lowerPolePattern(open),[check(["O","R"],"O"),check(["C","O"],"L")]).run(),
    [O],"verification after incidence collapse");
  for (const [body, first, last] of [
    ["()->a->()", O, C], ["(@2)->a->(@1)", C, O], ["(@1)->a->(@1)", O, O],
  ] as const) {
    const infix = lowerPolePattern("()a():" + body);
    infix.source.a = "L";
    setSame(compile(infix,[{port: "Make", values: ["O","C"]}]).run(),
      [memory.ensure(memory.ensure(first,L),last)],"infix " + body);
  }
  reject("ambiguous-position", () => lowerPolePattern("()a():()->()->()"));
  reject("foreign-position", () => lowerPolePattern("()a():(@3)->a"));
  reject("expected-poles", () => lowerPolePattern("A:B"));
  reject("unsupported-head", () => lowerPolePattern("a:b:O->C"));
  reject("ambiguous-position", () => lowerPolePattern("()a():()->(@1)"));
  reject("unsupported-term", () => lowerPolePattern("()^:()->vZ"));
  reject("foreign-position", () => lowerPolePattern("()^:(@1)->(@2)"));
  reject("unbound result", () => new PoleProgram().select(["vX","O"], [], "vY"));

  const empty = compile(lowerPolePattern("A:{}"),inputs);
  setSame(empty.run(),[],"explicit empty bundle");
  assert(empty.text.includes("A:{}"),"empty name preserved before denotation");
  const from = lowerPolePattern("a{} : {a(),...}");
  from.source.a = "O";
  const bundle = (items: string[]) => compile(from,items.map(scan)).run();
  setSame(bundle([]), [], "empty selection");
  setSame(bundle(["U"]), [], "unrelated");
  setSame(bundle(["L","L","U"]),[L],"same member twice");
  setSame(bundle(["L","U","O"]),[L,O],"arbitrary end includes R");
  setSame(compile(lowerPolePattern("O(R)"),inputs).run(),[O],"fixed R");
  setSame(compile(lowerPolePattern("O()"),inputs).run(),
    values.map(x => memory.ensure(O,x)),"open end");
  const fixed = compile(from,["L","U"].map(scan));
  memory.ensure(O,memory.ensure(U,U));
  setSame(fixed.run(),[L],"outside links have no membership");

  const partial = lowerPolePattern("form(a) : a{}");
  const lookup = (a: string) => compile(partial,
    pairs.map(z => ({port: "Lookup", values: [z, a]}))).run();
  const total = lowerPolePattern("form(a)(b):a->b");
  for (const [i,a] of domain.entries()) {
    const targets = values.map(x => memory.ensure(values[i]!, x));
    setSame(lookup(a), targets, "restricted form " + a);
    setSame(compile(total,domain.map(b => ({port:"Make",values:[a,b]}))).run(),
      targets, "substitution agrees with restriction on the complete example");
  }

  // Finite family of tagged rows. The name is one structural anchor.
  // The chosen test Links for Int do not supply a theory of integers.
  const row = (h: string, x: string, y: string, z: string) =>
    poleRow(h, [["x",x],["y",y],["z",z]]);
  const t = "some_table", first = row(t,"O","C","L"), second = row(t,"C","L","O");
  const mixed = row(t,"O","L","L"), switched = row(t,"C","C","O");
  const foreign = row("Other","O","C","L"), repeat = row(t,"O","C","O");
  const rows = [first,second,foreign,row(t,"O","U","L"),
    poleRow(t,[["y","O"],["x","C"],["z","L"]])];
  const general = "some_table : {{}x(int)}{{}y(int)}{{}z(int)}";
  const anchored = "some_table : some_table{{}x(int)}{{}y(int)}{{}z(int)}";
  const ints = ["O","C","L"];
  const table = (spec: string, data: string[], bind: Partial<Record<PoleField,string>> = {},
      project?: PoleField, domainInt = ints) => {
    const p = lowerPoleTable(spec, data, domainInt, bind, project);
    return compile(p,data.map((_,i) => scan("Row"+i)));
  };
  const any = table(general,rows);
  const a = any.get("Row0"), b = any.get("Row1");
  setSame(any.run(),[a,b,any.get("Row2")],"general head, labels and finite domain");
  setSame(table(anchored,rows).run(),[a,b],"anchored intersection");
  setSame(table(anchored,rows,{x:"O"}).run(),[a],"restriction");
  setSame(table(anchored,rows,{z:"O"}).run(),[b],"reverse restriction");
  setSame(table(anchored,rows,{x:"O",y:"L"}).run(),[],"no unselected mix");
  const other = table(anchored,[mixed,switched],{x:"O",y:"L"});
  setSame(other.run(),[other.get("Row0")],"same columns, different relation");
  const eq = table(anchored,[first,repeat],{z:"vX"});
  setSame(eq.run(),[eq.get("Row1")],"one binding for x and z");
  setSame(table(anchored,rows,{},"y").run(),[C,L],"projection");
  setSame(table(anchored,rows,{},undefined,[]).run(),[],"empty Int");
  setSame(table(anchored,[]).run(),[],"empty relation");
  const twice = "some_table : some_table{{}x(int)}{{}x(int)}";
  const duplicates = table(twice,[poleRow(t,[["x","O"],["x","C"]]),poleRow(t,[["x","C"],["x","C"]])]);
  setSame(duplicates.run(),[duplicates.get("Row1")],"repeated field uses a single value");
  reject("foreign-field", () => lowerPoleTable(twice,[],ints,{},"y"));
  reject("unsupported-table", () => lowerPoleTable(anchored.replace("int","unknown"),[],ints));


  // Finite algebra over a selected relation. Union has two positive paths.
  // Intersection reuses a single argument; composition binds the intermediate
  // position once. The second relation is supplied as finite ground facts.
  const union = new PoleProgram();
  for (const tag of ["First","Second"]) {
    union.rule(packet("Scan0",[frame(tag,"vX")]),frame("Hit","vX"));
  }
  setSame(compile(union,[frame("First","L"),frame("First","C"),
    frame("Second","C"),frame("Second","O")].map(scan)).run(),[O,C,L],"union");
  const intersection = new PoleProgram();
  for (const right of ["O","C"]) {
    intersection.rule(packet("Scan0",[right]),frame("Hit",right));
  }
  setSame(compile(intersection,["C","L"].map(scan)).run(),[C],"intersection");
  const composition = new PoleProgram();
  for (const [middle, end] of [["O","C"],["O","L"],["L","R"]] as const) {
    composition.rule(packet("Scan0",[frame("vX",middle)]),frame("Hit","(vX->"+end+")"));
  }
  setSame(compile(composition,[frame("U","O"),frame("C","L"),frame("O","U")].map(scan)).run(),
    [memory.ensure(U,C),memory.ensure(U,L),memory.ensure(C,R)],"join then project");

  // Test identity of a protected selection after unrelated physical growth.
  // Known carrier collision invalidates the unchanged source (fail closed).
  memory.ensure(syntaxTag,key("O"));
  reject("invalid-source", () => fixed.run());
  console.log("MTS_R16_POLE_PATTERNS=PASS_SCOPED NOISE="+noise+
    " FORMAL_JSON=ONE_SOURCE MATCHER=GAMMA PAIRS=25 CONDITION_SYSTEMS=27 LOOPS=5 DISTINCT_POLES=20"+
    " SHARED_BINDINGS=PASS CLAIM=PASS SCOPE=PASS ANCHOR=PASS FINITE_ALGEBRA=PASS B12_COLLISION=REJECTED");
}
// #2444. One trusted launch, one untrusted value. Both source documents
// are ordinary FORMAL/JSON. The fixture still controls selection of the
// trusted launch; replacing that authority is a separate T10 problem.
function scopeChecks(noise: number): void {
  const {memory, basis: {R,O,C,L,U}, compile, syntaxTag, key, prepareClaim, submission} = poleFixture(noise);
  const p = new PoleProgram();
  const slot = (k: string, h: string, i: string) => frame(k, frame(h, i));
  const first = slot("L","C","O"), second = slot("L","C","C");
  const head = (a: string, b: string) => frame(frame(first,a), frame(second,b));
  const request = (h: string, r: string, s: string) => packet("Request",[h,r,s]);
  const check = (a: string, s: string, t: string) => packet("Check",[a,s,t]);
  const walk = (a: string, s: string) => packet("Walk",[a,s]);
  for (const [position, value] of [[first,"vA"],[second,"vB"]] as const) {
    const q = request(head("vA","vB"), position, "vS");
    p.rule(packet("Claim",[q,q]), check(value,"vS","vS"));
  }
  // Validate the entire list natively before any Lookup can emit a Hit.
  p.rule(check("vA","vS",frame("vX","vT")), check("vA","vS","vT"));
  p.rule(check("vA","vS","R"), walk("vA","vS"));
  p.rule(walk("vA",frame("vX","vT")), packet("Lookup",["vX","vA"]), walk("vA","vT"));
  p.rule(walk("vA","R"));
  p.select(["v1","v2"], [], "vZ", true);

  const list = (...xs: string[]) => xs.reduceRight((t,x) => frame(x,t), "R");
  const h = head("O","C"), s = list("L","U","O");
  const start = request(h,first,s);
  const fixed = prepareClaim(p,start);
  const submit = (value: string) => submission(value).get("Submitted");
  const good = submit(start);
  const run = (withFuel = 32) => fixed.run(good,withFuel,1);
  const trial = (expected: string) => prepareClaim(p,expected).run(submit(expected),32,1);

  const uu = memory.ensure(U,U);
  same(memory.find(O,uu),undefined,"new subject initially absent");
  setSame(run().answers,[L,O],"selected at start");
  const z = memory.ensure(O,uu);
  setSame(run().answers,[L,O],"physical growth");
  const wider = request(h,first,list("L","U","O","O->(U->U)"));
  const other = request(h,second,s);
  setSame(trial(wider).answers,[L,O,z],"explicit extension");
  setSame(run().answers,[L,O],"previous selection unchanged");
  setSame(trial(other).answers,[U],"second occurrence");
  setSame(trial(request(head("O","O"),second,s)).answers,[L,O],"same value");
  setSame(trial(request(h,first,list("O","L","L","U"))).answers,[L,O],"set projection");
  const empty = trial(request(h,first,"R"));
  setSame(empty.answers,[],"accepted empty list");
  same(empty.pending.size,0,"empty completed");
  same(empty.closures,1,"empty has a Walk closure");
  const withheld = prepareClaim(p,start,false).run(good,32,0);
  same(withheld.answers.size,0,"admission withheld");
  same(withheld.pending.size,1,"withheld leaves Claim current");
  same(withheld.closures,0,"withheld not completed");

  // A torn tail initially produced L, before validating the entire list.
  // Even with a trusted but malformed Expected, Γ now stops at Check.
  const tornList = frame("L","C"), torn = request(h,first,tornList);
  const malformed = trial(torn);
  same(malformed.answers.size,0,"malformed list publishes no partial answer");
  same(malformed.closures,0,"malformed list not completed");
  setSame(malformed.pending,[submit(check("O",tornList,"C"))],"malformed Check remains current");
  let exhausted = "";
  try { run(1); } catch (e) { if (e instanceof Error) exhausted = e.message; }
  same(exhausted,"inconclusive: reaction budget exhausted","budget not success");

  // Raw internal starts and replacing both Claim fields are real bypasses
  // if the caller gets to replace the trusted launch. Keep positive controls.
  const forged = ["O->(U->U)","O"];
  const inner = packet("Lookup",forged);
  setSame(compile(p,[{port:"Lookup",values:forged}]).run(),[z],"unprotected phase");
  setSame(compile(p,[{port:"Claim",values:[wider,wider]}]).run(),[L,O,z],"unprotected both fields");
  for (const bad of [packet("Claim",[wider,wider]), inner, check("O",s,"R"),
    walk("O",s), frame("Hit","O"), wider, other, torn,
    request(h,slot("U","C","O"),s), request(h,slot("L","O","O"),s),
    request(h,slot("L","C","U"),s), request(head("C","O"),first,s)]) {
    const refused = fixed.run(submit(bad),32,0);
    same(refused.answers.size,0,"submitted value rejected before traversal");
    same(refused.closures,0,"rejection not completed");
    same(refused.pending.size,1,"rejected Claim remains current");
  }
  for (const bad of [inner, request(h,slot("U","C","O"),s)]) {
    const invalid = prepareClaim(p,bad).run(submit(bad),32,0);
    same(invalid.answers.size,0,"equal fields alone are insufficient");
  }

  // Separate source tries to supply a second current member and an admission.
  // A syntactically valid rule under the same Theory would emit Z if admitted.
  const hostile = new PoleProgram();
  hostile.rule(packet("Claim",["vX","vY"]),frame("Hit","O->(U->U)"));
  setSame(compile(hostile,[{port:"Claim",values:[start,start]}]).run(),[z],"forged admission control");
  const data = submission(start,{...hostile.source, Allowed: hostile.admissions,
    Expected: wider, Entry: inner, Environment: "C->T", Selected: [inner]});
  const injected = data.get("A0");
  assert(!fixed.allowed.includes(injected),"independent rule");
  const fakeTruth = memory.ensure(fixed.question,readExactSequence(memory,data.get("Selected")).values[0]!);
  const fakeContext = defineContext(memory,fixed.env,fakeTruth);
  const fakeEdge = memory.ensure(fixed.env,fakeContext);
  const observed = fixed.run(data.get("Submitted"),32,1);
  setSame(observed.answers,[L,O],"other source cannot choose authority");
  for (const member of [injected,fakeTruth,fakeContext,fakeEdge]) {
    assert(!observed.initial.members.has(member),"physical existence is not initial admission");
  }
  same(activeMemberships(memory,observed.initial).length,1,"one authorized initial Context");
  assert(observed.initial.members.has(fixed.env),"environment witness");
  for (const admission of fixed.allowed) assert(observed.initial.members.has(admission),"fixed admissions");
  same(memory.poles(R).start,R,"root unchanged");

  // The trusted read boundary is still B12; do not silently use cached meaning.
  memory.ensure(syntaxTag,key("O"));
  let failure = "";
  try { run(); } catch (e) { if (e instanceof Error) failure = e.message; }
  same(failure,"invalid-source","B12 collision remains a read error");
  console.log("MTS_R16_SCOPE=PASS_SCOPED NOISE="+noise+
    " ENTRY=ONE_CLAIM RAW_INNER_START=REPRODUCED SUBMITTED_INNER=REJECTED"+
    " ADDED_OUTSIDE=STABLE EXPLICIT_EXTENSION=PASS B12=INVALID_SOURCE BOOTSTRAP=OPEN");
  console.log("MTS_R16_LAUNCH=PASS_SCOPED NOISE="+noise+
    " PREPARED_BEFORE_SUBMISSION=PASS RAW_BOTH_FIELDS=REPRODUCED BOTH_FIELDS=REJECTED"+
    " EXTRA_CONTEXT=EXCLUDED EXTRA_ADMISSION=EXCLUDED TORN=STALLED_CHECK EMPTY=CLOSED"+
    " BUDGET=INCONCLUSIVE AUTHORITY_SELECTION=EXTERNAL");
}
scopeChecks(0);
scopeChecks(37);

// #2444 1v: read B12 in the selected finite carrier and the current carrier.
// A full selected-carrier snapshot is a reference model, not a proposed
// runtime storage strategy. Test the same existing validator and Γ.
function snapshotChecks(noise: number): void {
  const {memory, basis: {R,O,C,L,U}, compile, syntaxTag, key, freezeSource, grammar,
    forms} = poleFixture(noise);
  const p = new PoleProgram();
  p.rule(packet("Scan0",["O"]),frame("Hit","L"));
  const doc = compile(p,[{port:"Scan0",values:["O"]}]);
  const empty = compile(p,[]);
  const frozen = freezeSource(doc.sourceAset), frozenEmpty = freezeSource(empty.sourceAset);
  const expected = doc.run(), originalDen = doc.read();
  const originalSyntax = readSyntaxAsetWithNativeGrammar(memory,{R,O,C,L,U},grammar,doc.sourceAset);
  setSame(expected,[L],"selected document before growth");
  const checkSelected = () => {
    const reopened = frozen.run();
    setSame(reopened.observation.answers,[reopened.map(L)],"frozen result");
    same(reopened.observation.pending.size,0,"frozen result complete");
    const syntax = reopened.syntax();
    same(syntax.root,reopened.map(originalSyntax.root),"same selected syntax root");
    same(syntax.occurrences.length,originalSyntax.occurrences.length,"same occurrence count");
    syntax.occurrences.forEach((o,i) => {
      const expected = originalSyntax.occurrences[i]!;
      same(o.occurrence,reopened.map(expected.occurrence),"same occurrence");
      same(o.kind,reopened.map(expected.kind),"same occurrence kind");
      same(o.fields.length,expected.fields.length,"same field count");
      o.fields.forEach((f,j) => {
        same(f.role,reopened.map(expected.fields[j]!.role),"same field role");
        same(f.value,reopened.map(expected.fields[j]!.value),"same field value");
      });
    });
    setSame(reopened.denotation.members,[...originalDen.members].map(reopened.map),"same denoted members");
    same(reopened.denotation.bindings.length,originalDen.bindings.length,"same binding count");
    reopened.denotation.bindings.forEach((b,i) => {
      const expected = originalDen.bindings[i]!;
      same(b.coordinate,expected.coordinate === null ? null : reopened.map(expected.coordinate),"same coordinate");
      same(b.name,reopened.map(expected.name),"same binding name");
      same(b.value,reopened.map(expected.value),"same binding value");
    });
    const again = frozenEmpty.run();
    same(again.observation.answers.size,0,"selected empty source");
    same(again.observation.pending.size,0,"empty source complete");
    same(again.observation.initial.members.size,again.observation.final.members.size,"empty source stable");
  };
  checkSelected();
  memory.ensure(L,L);
  setSame(doc.run(),[L],"ordinary physical growth");
  checkSelected();

  // An ordinary structural rule forms a pair. It knows nothing of source
  // syntax. The exact same reader must see that new fact in the live carrier.
  const carrier = key("O");
  same(memory.find(syntaxTag,carrier),undefined,"pair absent at selection");
  const wrap = (a: LinkHandle, b: LinkHandle) =>
    memory.ensure(memory.ensureEndSelfClosed(a),memory.ensureStartSelfClosed(b));
  const x = memory.ensureStartSelfClosed(memory.ensure(U,L));
  const y = memory.ensureEndSelfClosed(memory.ensure(L,U));
  const rule = defineRule(memory,[x,y],wrap(x,y),[memory.ensure(x,y)]);
  const theory = memory.ensure(U,U), env = memory.ensure(C,theory), admission = memory.ensure(theory,rule);
  const truth = memory.ensure(O,wrap(syntaxTag,carrier));
  const k = defineContext(memory,env,truth), edge = memory.ensure(env,k);
  const initial = aset([env,admission,truth,k,edge]);
  same(memory.find(syntaxTag,carrier),undefined,"pair absent before Γ");
  const reacted = gammaStructuralAset(memory,initial);
  same(reacted.rawRuleMatches,1,"one ordinary rule");
  const formed = memory.find(syntaxTag,carrier);
  assert(formed !== undefined,"Γ formed pair");
  setSame(currentTruths(memory,reacted.after).map(t => memory.poles(t).end),[formed],
    "Γ produced pair as ordinary image");
  const reject = (reason: string, action: () => unknown) => {
    try { action(); } catch (e) {
      if (e instanceof Error && e.message === reason) return;
      throw e;
    }
    throw new Error("accepted " + reason);
  };
  reject("invalid-source",() => doc.run());
  reject("invalid-source",() => empty.run());
  reject("invalid-source",() => freezeSource(doc.sourceAset));
  reject("invalid-source",() => freezeSource(empty.sourceAset));
  checkSelected();

  // Malformed source controls use fresh ordinary Link carriers and the real
  // grammar. No change to syntax validation. In particular, a real occurrence
  // of a different (well-formed) document remains disallowed as a carrier.
  const read = (root: LinkHandle) => readSyntaxAsetWithNativeGrammar(memory,
    {R,O,C,L,U},grammar,root);
  const field = (role: LinkHandle, prior: LinkHandle, v: LinkHandle) =>
    memory.ensure(role,memory.ensure(prior,v));
  const occurrence = (kind: LinkHandle, prior: LinkHandle, fs: LinkHandle) =>
    memory.ensure(kind,memory.ensure(prior,fs));
  const sourceRoot = (o: LinkHandle) => memory.ensure(syntaxTag,o);
  const bare = (v: LinkHandle) => occurrence(forms.bareForm,R,field(forms.bareValueRole,R,v));
  const block = (prior: LinkHandle, children: readonly LinkHandle[]) =>
    occurrence(forms.blockForm,prior,children.reduce((f,v)=>field(forms.itemRole,f,v),R));
  const binding = (prior: LinkHandle, name: LinkHandle, value: LinkHandle) =>
    occurrence(forms.bindingForm,prior,field(forms.bindingValueRole,
      field(forms.bindingNameRole,R,name),value));

  const owned = bare(U), owner = sourceRoot(block(owned,[owned]));
  same(read(owner).occurrences.length,2,"genuine foreign syntax owner");
  freezeSource(owner).open().syntax();
  const foreignAlias = binding(R,owned,L);
  const foreignAliasRoot = sourceRoot(block(foreignAlias,[foreignAlias]));
  reject("invalid-carrier-target",()=>read(foreignAliasRoot));
  reject("invalid-source",()=>freezeSource(foreignAliasRoot));
  const repeated = bare(L), internalAlias = binding(repeated,repeated,U);
  const internalAliasRoot = sourceRoot(block(internalAlias,[repeated,internalAlias]));
  reject("invalid-carrier-target",()=>read(internalAliasRoot));
  reject("invalid-source",()=>freezeSource(internalAliasRoot));
  const foreignChild = sourceRoot(block(R,[owned]));
  reject("invalid-child-occurrence",()=>read(foreignChild));
  reject("invalid-source",()=>freezeSource(foreignChild));
  const brokenChain = sourceRoot(block(L,[]));
  reject("unknown-kind",()=>read(brokenChain));
  reject("invalid-source",()=>freezeSource(brokenChain));
  checkSelected();
  console.log("MTS_R16_B12_SNAPSHOT=PASS_SCOPED NOISE="+noise+
    " COMPLETE_CARRIER_REPLAY=PASS GAMMA_FORMATION=PASS LIVE_READ=INVALID_SOURCE"+
    " POST_SELECTION=STABLE NEW_SELECTION=REJECTED EMPTY_ERROR_DISTINCT=PASS"+
    " FOREIGN_CARRIER=REJECTED INTERNAL_CARRIER=REJECTED FOREIGN_CHILD=REJECTED"+
    " BROKEN_CHAIN=REJECTED SELECTION_AUTHORITY=EXTERNAL");
}
snapshotChecks(0);
snapshotChecks(37);

// #2444 2a: first distinguish the resolved value from the reference, then
// operate on explicit finite definition bundles with ordinary Rules.
// The selected data are provided in FORMAL/JSON; no Rule per binding, no
// new source grammar, and no host-side matching or definition update.
function definitionChecks(noise: number): void {
  const {memory, basis: {R,O,C,L,U}, compile, source, documents, key} = poleFixture(noise);
  const base = new PoleProgram().source;
  const a = source({...base, Root:"∞", Alias:"O->R"});
  setSame([a.get("Root"),a.get("O"),a.get("C"),a.get("L"),a.get("U")],[R,O,C,L,U],"basis");
  same(memory.poles(R).start,R,"root start");
  same(memory.poles(R).end,R,"root end");
  same(memory.poles(O).start,O,"O self");
  same(memory.poles(O).end,R,"O external end");
  same(memory.poles(C).start,R,"C external start");
  same(memory.poles(C).end,C,"C self");
  same(memory.ensure(O,C),L,"L formation");
  same(memory.ensure(C,O),U,"U formation");
  same(a.get("Alias"),O,"ordinary alias value");
  assert(key("Alias") !== O,"alias name is not its value");
  assert(new Set([R,O,C,L,U]).size===5,"five distinct basis Links");

  const resolved = (x: string, body: string) => source({...base,X:x,F:body});
  const firstO = resolved("O","X"), secondO = resolved("O","X->R");
  same(firstO.sourceAset,secondO.sourceAset,"resolved source loses expression difference at O");
  same(firstO.get("F"),O,"X at O");
  same(secondO.get("F"),O,"X->R at O");
  const firstC = resolved("C","X"), secondC = resolved("C","X->R");
  same(firstC.get("F"),C,"X at C");
  same(secondC.get("F"),memory.ensure(C,R),"X->R at C");
  assert(firstC.sourceAset!==secondC.sourceAset,"after substitution distinction is visible");

  // Save a role as an ordinary head-position Link independently of its
  // current value. The same template is evaluated at both O and C.
  const role = frame(":Head",":First"), otherRole = frame(":Head",":Second");
  const v = (body: string) => {
    const p = new PoleProgram();
    p.source.vX = role;
    p.rule(packet("Make",["vX"]),frame("Hit",body));
    return p;
  };
  const make = (p: PoleProgram, ...values: string[]) =>
    compile(p,[{port:"Make",values}]);
  const identity = v("vX"), closing = v("vX->R");
  const io = make(identity,"O"), co = make(closing,"O");
  const ic = make(identity,"C"), cc = make(closing,"C");
  assert(io.get("I0") !== co.get("I0"),"distinct unevaluated images");
  same(io.get("I0"),ic.get("I0"),"identity image stable");
  same(co.get("I0"),cc.get("I0"),"closing image stable");
  setSame(io.run(),[O],"identity at O");
  setSame(co.run(),[O],"closing at O");
  setSame(ic.run(),[C],"identity at C");
  setSame(cc.run(),[memory.ensure(C,R)],"closing at C");

  const protectedConstant = v(frame("vX",":X"));
  const pair = new PoleProgram();
  pair.source.vX = role; pair.source.vY = otherRole;
  pair.rule(packet("Make",["vX","vY"]),frame("Hit",frame("vY","vX")));
  const eq = make(pair,"O","O"), neq = make(pair,"O","C");
  assert(eq.get("vX") !== eq.get("vY"),"head roles survive equal arguments");
  const packed = (x: LinkHandle,y: LinkHandle) =>
    memory.ensure(memory.ensureEndSelfClosed(x),memory.ensureStartSelfClosed(y));
  setSame(eq.run(),[packed(O,O)],"equal arguments");
  setSame(neq.run(),[packed(C,O)],"permuted independent roles");
  setSame(make(pair,"O").run(),[],"missing argument");
  setSame(make(protectedConstant,"C").run(),[packed(C,key("X"))],"constant reference is protected");
  const repeated = new PoleProgram(); repeated.source.vX = role;
  repeated.rule(packet("Make",["vX","vX"]),frame("Hit","vX"));
  setSame(make(repeated,"O","O").run(),[O],"one repeated position");
  setSame(make(repeated,"O","C").run(),[],"inconsistent repeated position");

  // Original direct source resolves a bundle head to its value. Explicit
  // contextual-name heads retain the distinctions with the same parser.
  const nested = (left: string,right?: string) => {
    const entries = {...base,P:"O",Q:"O"};
    const children = right===undefined ? {[left]:{x:"L"}} :
      {[left]:{x:"L"},[right]:{x:"U"}};
    const body = Object.entries(children).map(([k,v])=>k+":{x:"+v.x+"}").join(",");
    return documents("{"+Object.entries(entries).map(([k,v])=>k+":"+v).join(",")+
      ",A:{"+body+"}}",JSON.stringify({...entries,A:children}));
  };
  const collapsed = nested("P","Q"), swapped = nested("Q","P");
  same(collapsed.sourceAset,swapped.sourceAset,"resolved anchor collapse");
  const explicit = nested(":P",":Q"), exchanged = nested(":Q",":P");
  assert(explicit.sourceAset!==exchanged.sourceAset,"reference anchors survive");
  const A = key("A"), P = key("P"), Q = key("Q"), x = key("x");
  const px = memory.ensure(memory.ensure(A,P),x), qx = memory.ensure(memory.ensure(A,Q),x);
  const zx = memory.ensure(memory.ensure(A,O),x);
  const observeAt = (doc: ReturnType<typeof nested>, coordinate: LinkHandle) =>
    doc.read().bindings.filter(b=>b.coordinate===coordinate).map(b=>b.value);
  setSame(observeAt(collapsed,zx),[L,U],"collapsed continuation");
  setSame(observeAt(explicit,px),[L],"P continuation");
  setSame(observeAt(explicit,qx),[U],"Q continuation");
  setSame(observeAt(exchanged,px),[U],"P after exchange");
  setSame(observeAt(exchanged,qx),[L],"Q after exchange");
  const absent = nested(":P");
  setSame(observeAt(absent,qx),[],"absent continuation stays absent");
  const path = source({...base,Path:":A:P:x",Coordinate:"(:A)->(:P)->(:x)"});
  same(path.get("Coordinate"),px,"explicit nested coordinate");
  assert(path.get("Path")!==px,"qualified path codec is a distinct representation");

  // D is an explicit finite list of ordinary defining Links r->v.
  // Frame only encodes list positions; the data element is the Link itself.
  const list = (...values: string[]) => values.reduceRight((t,v)=>frame(v,t),"R");
  const PRef = ":P", QRef = ":Q";
  const PPath = "((:A)->(:P))->(:x)", QPath = "((:A)->(:Q))->(:x)";
  const def = (r: string,v: string) => "("+r+")->("+v+")";
  const d0 = [def(PRef,"O"),def(QRef,"O"),def(PPath,"L"),def(QPath,"U"),def(PRef,"O")];
  const d1 = [def(PRef,"C"),def(QRef,"O"),def(PPath,"L"),def(QPath,"U"),def(PRef,"C")];
  const p = new PoleProgram();
  const resolve = (r: string,t: string) => packet("Resolve",[r,t]);
  const checkD = (r: string,s: string,t: string) => packet("CheckD",[r,s,t]);
  const walkD = (r: string,t: string) => packet("WalkD",[r,t]);
  p.rule(resolve("vK","vS"),checkD("vK","vS","vS"));
  p.rule(checkD("vK","vS",frame("vD","vT")),checkD("vK","vS","vT"));
  p.rule(checkD("vK","vS","R"),walkD("vK","vS"));
  p.rule(walkD("vK",frame("vD","vT")),packet("Lookup",["vD","vK"]),walkD("vK","vT"));
  p.rule(walkD("vK","R"));
  p.select(["v1","v2"],[],"vZ",true);

  // The change is a candidate operation on one selected coordinate.
  // All supplied contributions must agree, every selected definition of
  // that coordinate must have the stated old value, and it must occur.
  // Rebuild retains every unrelated record; only a complete list emits Hit.
  const change = (...x: string[]) => packet("Change",x);
  const agree = (...x: string[]) => packet("Agree",x);
  const rebuild = (...x: string[]) => packet("Rebuild",x);
  const handle = (...x: string[]) => packet("OnDefinition",x);
  const reverse = (...x: string[]) => packet("ReverseD",x);
  p.rule(change("vK","vOLD","vNEW","vS",frame(frame("vK","vNEW"),"vT")),
    agree("vK","vOLD","vNEW","vS","vT"));
  p.rule(agree("vK","vOLD","vNEW","vS",frame(frame("vK","vNEW"),"vT")),
    agree("vK","vOLD","vNEW","vS","vT"));
  p.rule(agree("vK","vOLD","vNEW","vS","R"),rebuild("vK","vOLD","vNEW","vS","R","NotFound"));
  for (const shape of shapes("vB","vE")) {
    p.rule(rebuild("vK","vOLD","vNEW",frame(shape.term,"vT"),"vACC","vSEEN"),
      handle("vK","vOLD","vNEW",shape.term,shape.begin,shape.end,"vT","vACC","vSEEN"));
  }
  p.rule(handle("vK","vOLD","vNEW","vD","vK","vOLD","vT","vACC","vSEEN"),
    rebuild("vK","vOLD","vNEW","vT",frame("vK->vNEW","vACC"),"Found"));
  p.rule(handle("vK","vOLD","vNEW","vD","vREF","vVAL","vT","vACC","vSEEN"),
    p.distinct("vK","vREF",rebuild("vK","vOLD","vNEW","vT",frame("vD","vACC"),"vSEEN")));
  p.rule(rebuild("vK","vOLD","vNEW","R","vACC","Found"),reverse("vACC","R"));
  p.rule(reverse(frame("vD","vT"),"vACC"),reverse("vT",frame("vD","vACC")));
  p.rule(reverse("R","vACC"),frame("Hit","vACC"));

  const query = (records: readonly string[], ref: string) => {
    p.source.D = list(...records); p.source.Target = ref;
    return compile(p,[{port:"Resolve",values:["Target","D"]}]).run(true,128);
  };
  const expectDef = (records: readonly string[],ref: string,name: LinkHandle,values: LinkHandle[]) =>
    setSame(query(records,ref),values.map(v=>memory.ensure(name,v)),"definition lookup "+ref);
  for (const [records,pv] of [[d0,O],[d1,C]] as const) {
    expectDef(records,PRef,P,[pv]); expectDef(records,QRef,Q,[O]);
    expectDef(records,PPath,px,[L]); expectDef(records,QPath,qx,[U]);
  }
  expectDef(d0.filter(d=>d!==def(QPath,"U")),QPath,qx,[]);
  expectDef([],PRef,P,[]);
  expectDef([...d0,def(PRef,"C")],PRef,P,[O,C]);

  const modify = (records: readonly string[], proposals: readonly string[], ref=PRef,
      old="O", next="C", tail="R") => {
    p.source.Target=ref; p.source.Old=old; p.source.Next=next;
    p.source.D=records.reduceRight((t,v)=>frame(v,t),tail);
    p.source.Proposals=list(...proposals);
    p.source.Expected=list(...d1);
    const doc=compile(p,[{port:"Change",values:["Target","Old","Next","D","Proposals"]}]);
    return {answers:doc.run(true,512),expected:doc.get("Expected")};
  };
  const proposal = frame(PRef,"C");
  const one=modify(d0,[proposal]);
  setSame(one.answers,[one.expected],"complete native replacement");
  const agreed=modify(d0,[proposal,proposal]);
  setSame(agreed.answers,[one.expected],"all repeated contributions agree");
  same(modify(d0,[]).answers.size,0,"no contribution");
  same(modify(d0,[proposal,frame(PRef,"L")]).answers.size,0,"conflicting contribution");
  same(modify(d0,[proposal,frame(QRef,"C")]).answers.size,0,"foreign contribution");
  same(modify([...d0,def(PRef,"C")],[proposal]).answers.size,0,"conflicting old value");
  same(modify(d0,[proposal],PRef,"C").answers.size,0,"incorrect prior value");
  same(modify(d0.filter(d=>d!==def(PRef,"O")),[proposal]).answers.size,0,"absent definition");
  same(modify(d0,[proposal],PRef,"O","C","C").answers.size,0,"malformed tail");
  setSame(modify(d0,[proposal,proposal]).answers,[one.expected],"prior selection remains reusable");

  console.log("MTS_R16_DEFINITIONS=PASS_SCOPED NOISE="+noise+
    " BASIS=PASS EARLY_COLLAPSE=REPRODUCED ROLE_SUBSTITUTION=PASS CONSTANT=PASS"+
    " ANCHOR_COLLAPSE=REPRODUCED EXPLICIT_REFERENCE=PASS ABSENCE=PASS"+
    " LOOKUP=COMPLETE AGREEMENT=PASS REPLACEMENT=PASS CONFLICT=NO_RESULT"+
    " PATH_COORDINATE_DISTINCT=PASS AUTHORITY_SELECTION=EXTERNAL");
}
definitionChecks(0);
definitionChecks(37);

// #1912 2b: direct FORMAL/JSON certificate specimens for the accepted
// recursive identity reader. This is kernel realization, not a proof of
// the independent A1 or FND-13 premises.
function foundationCertificates(noise: number): void {
  const {memory, basis: {R,O,C,L,U}, source} = poleFixture(noise);
  const a = source({...new PoleProgram().source,
    Empty: [], WR: "(R->R)->Empty", One: ["WR"],
    WO: "(O->O)->One", WC: "(C->C)->One",
    LR: ["WO","WC"], RL: ["WC","WO"],
    WL: "(L->L)->LR", WU: "(U->U)->RL",
    Missing: "(L->L)->One", Swapped: "(L->L)->RL",
    WrongShape: "(O->C)->One", WrongRoot: "(R->R)->One",
  });
  same(a.get("WR"),R,"full-self certificate");
  const count = memory.linkCount;
  for (const [name, x] of [["WR",R],["WO",O],["WC",C],["WL",L],["WU",U]] as const) {
    const result = replayRecursiveLinkIdentityProofAset(memory,a.get(name));
    same(result.left,x,"certificate subject "+name);
    same(result.right,x,"certificate object "+name);
  }
  for (const [name, code] of [
    ["Missing","child-arity-mismatch"],["Swapped","child-claim-mismatch"],
    ["WrongShape","closure-shape-mismatch"],["WrongRoot","invalid-root-base"],
  ] as const) {
    let rejected = false;
    try { replayRecursiveLinkIdentityProofAset(memory,a.get(name)); }
    catch (e) { rejected = e instanceof RecursiveLinkIdentityProofReplayError && e.code===code; }
    assert(rejected,"certificate must reject "+name+" with "+code);
  }
  same(memory.linkCount,count,"certificate replay is read-only");
  console.log("MTS_R16_FOUNDATION_CERTIFICATES=PASS_SCOPED NOISE="+noise+
    " FORMAL_JSON=ONE_SOURCE R_O_C_L_U=PASS MISSING=REJECT SWAPPED=REJECT SHAPE=REJECT ROOT=REJECT"+
    " REPLAY=READ_ONLY A1_FND13=EXTERNAL_PREMISES KERNEL=NOT_INDEPENDENT");
}
foundationCertificates(0);
foundationCertificates(37);

// #1912. For S(x) with S(x) = p(S(x),x), W = p(S(x),y) is
// start-self exactly when x=y. This tests that observation in the
// accepted Memory, separately from any claim about Foundation alone.
function differenceProbe(noise: number): void {
  const {memory, basis: {R,O,C,L,U}, compile, key} = poleFixture(noise);
  const domain = ["R","O","C","L","U"], values = [R,O,C,L,U];
  const qs: PoleInput[] = [];
  const eq: LinkHandle[] = [], neq: LinkHandle[] = [];
  function add(a: string, b: string, x: LinkHandle, y: LinkHandle): void {
    const id = "Trial" + qs.length;
    qs.push({port:"Make", values:[a,b,":"+id]});
    (x===y ? eq : neq).push(key(id));
  }
  domain.forEach((a,i)=>domain.forEach((b,j)=>add(a,b,values[i]!,values[j]!)));
  const deep = (x: LinkHandle) => memory.ensure(L,memory.ensure(C,x));
  add("L->(C->L)","L->(C->L)",deep(L),deep(L));
  add("L->(C->L)","L->(C->U)",deep(L),deep(U));
  add("R","O♀",R,memory.ensureEndSelfClosed(O)); // W is END, not a regular pair
  add("O->R","O",memory.ensure(O,R),O); // equal after formation
  const byRole = new PoleProgram(), byDiff = new PoleProgram();
  const ask = (a: string,b: string) => packet("Make",[a,b,"vK"]);
  const hit = frame("Hit","vK");
  byRole.rule(ask("vX","vX"),hit);
  byDiff.rule(ask("vX","vY"),byDiff.distinct("vX","vY",hit));
  const inspect = (z: string) => packet("Inspect",[z,"vK"]);
  function probe(term: string, side: "start" | "end") {
    const p = new PoleProgram();
    p.rule(ask("vX","vY"),inspect(term));
    // The four existing shapes are R, START, END and PAIR, in that order.
    for (const [i,shape] of shapes("vB","vE").entries()) {
      const self = i===0 || i===(side==="start" ? 1 : 2);
      p.rule(inspect(shape.term),frame("Hit",frame(self?"L":"U","vK")));
    }
    return p;
  }
  const byProbe = probe("(♂vX->vY)","start");
  const emit = (tag: LinkHandle,z: LinkHandle) =>
    memory.ensure(memory.ensureEndSelfClosed(tag),memory.ensureStartSelfClosed(z));
  const e=compile(byRole,qs), d=compile(byDiff,qs), w=compile(byProbe,qs);
  same(eq.length,7,"equal trials");
  same(neq.length,22,"distinct trials");
  setSame(e.run(),eq,"repeated role");
  setSame(d.run(),neq,"recursive difference");
  const expected = [...eq.map(z=>emit(L,z)),...neq.map(z=>emit(U,z))];
  setSame(w.run(),expected,"positive answers for both cases");
  setSame(compile(probe("(vY->vX♀)","end"),qs).run(),expected,"mirror");
  const bare = compile(probe("(vX->vY)","start"),qs).run();
  same(bare.size,qs.length,"one answer per unwrapped trial");
  same(expected.filter(x=>!bare.has(x)).length,7,"removing the self closure changes seven answers");
  setSame(w.run(false),[],"no conclusion without admission");
  let unknown=false;
  try { w.run(true,1); } catch (e) {
    if (e instanceof Error && e.message==="inconclusive: reaction budget exhausted") unknown=true;
    else throw e;
  }
  assert(unknown,"truncated execution is inconclusive");
  console.log("MTS_R16_DIFFERENCE=PASS_SCOPED NOISE="+noise+" TRIALS="+qs.length+
    " EQUAL="+eq.length+" DISTINCT="+neq.length+" ROLE_RULES="+byRole.admissions.length+
    " DIFF_RULES="+byDiff.admissions.length+" PROBE_RULES="+byProbe.admissions.length+
    " MIRROR=PASS UNWRAPPED_ERRORS=7 NO_ADMISSION=EMPTY BUDGET=UNKNOWN");
}
differenceProbe(0);
differenceProbe(37);

poleChecks(0);
poleChecks(37);

function main(): void {
  const forward = run(false, false);
  const reverse = run(true, false);
  const transferred = run(false, true);

  same(forward.round1Stats, "3,3,1,1,2", "M0 reaction statistics");
  same(forward.round2Stats, "1,1,3,0,1", "M1 reaction statistics");
  same(forward.round3Stats, "0,0,4,0,0", "M2 reaction statistics");
  same(reverse.round1Stats, forward.round1Stats, "entry creation order does not change M0 reaction");
  same(reverse.round2Stats, forward.round2Stats, "entry creation order does not change M1 reaction");
  same(reverse.finalTopology, forward.finalTopology, "entry creation order does not change final canonical carrier");
  same(reverse.finalMembers, forward.finalMembers, "entry creation order does not change final Aset membership");
  same(transferred.round1Stats, forward.round1Stats, "freeze path preserves M0 reaction");
  same(transferred.round2Stats, forward.round2Stats, "freeze path preserves M1 reaction");
  same(transferred.round3Stats, forward.round3Stats, "freeze path preserves quiescence");
  same(transferred.finalTopology, forward.finalTopology, "freeze between causal generations preserves final canonical carrier");
  same(transferred.finalMembers, forward.finalMembers, "freeze between causal generations preserves final Aset membership");

  console.log([
    "MTS_V015_A9_CORE=GREEN",
    "COMMAND=GAMMA_STRUCTURAL_ASET_OF_M",
    "EXTERNAL_CURRENT_POINTER=0",
    "EXTERNAL_SCOPE_POINTER=0",
    "EXTERNAL_SELECTED_THEORY_POINTER=0",
    "PRE_GROUNDER_COMMAND=0_FOR_TESTED_VECTOR",
    "MATCH_POWER=STRUCTURAL_TEMPLATE_WITH_ROLES",
    "JOINT_ANTECEDENT_ARITY=ONE_CURRENT_ENDPOINT",
    "IMAGE_ARITY=ZERO_ONE_MANY",
    "CURRENTNESS=POSITIVE_ASET_MEMBERSHIP_WITNESS",
    "THEORY_AUTHORITY=REACTION_START_ASET_MEMBERSHIP_SNAPSHOT",
    "S1_MATCH_BIND=READ_ONLY_COMPLETE_PLAN",
    "S2_INSTANTIATION=AFTER_COMPLETE_PLAN",
    "PUBLICATION=ATOMIC_SEMANTIC_MEMBERSHIP_REWRITE",
    "K_PRESERVATION=GENERIC_REACTION_LAW",
    "DYNAMIC_SELF_ADMISSION=ORDINARY_K_PRESERVING_OUTPUT",
    "SAME_REACTION_NEW_ADMISSION_EXECUTABLE=FALSE",
    "NEXT_REACTION_NEW_ADMISSION_EXECUTABLE=TRUE",
    "ONE_LINK_ADMISSION_AND_CURRENT_TRUTH_OVERLAP=GREEN",
    "FREEZE_RESUME_BETWEEN_GENERATIONS=CANONICAL_SAME",
    "ENTRY_CREATION_ORDER=CANONICAL_SAME",
    "CROSS_MEMBER_JOIN=0",
  ].join(" "));
}

main();