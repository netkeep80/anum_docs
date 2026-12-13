import { materializeNativeSyntaxGrammar } from "../src/native-syntax-grammar.js";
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

// #1912/#2003: исследовательский пример v0.16, не новая норма v0.15.
// Проверяем существующие J0/S1/S2 и объединение образов на совместной форме.
// Построение производной формы здесь выполняет только испытательная оснастка.
// Оно НЕ является реализацией нативного получения формы произвольной DR.
function ruleFormCheckResearch(): void {
  const memory = new Memory();
  const b = ensureRootBasis(memory);
  const F = (x: LinkHandle, y: LinkHandle): LinkHandle =>
    memory.ensure(memory.ensureEndSelfClosed(x), memory.ensureStartSelfClosed(y));
  let seed = memory.ensure(b.U, b.L);
  const anchors: LinkHandle[] = [];
  for (let i = 0; i < 110; i += 1) {
    seed = memory.ensure(seed, i % 2 === 0 ? b.O : b.C);
    anchors.push(seed);
  }
  const at = (i: number): LinkHandle => {
    const value = anchors[i];
    assert(value !== undefined, "research anchor");
    return value;
  };
  const theory = F(at(0), at(1));
  const checkerTheory = F(at(2), at(3));
  const question = at(4);
  const [s, x, y, z, extra] = [60, 61, 62, 63, 64].map(at) as
    [LinkHandle, LinkHandle, LinkHandle, LinkHandle, LinkHandle];
  const roles = [s, x, y, z];
  const cur = (scope: LinkHandle, a: LinkHandle, c: LinkHandle): LinkHandle =>
    F(scope, F(a, c));
  const premise = F(cur(s, x, y), cur(s, y, z));
  const image = cur(s, x, z);
  const side = cur(s, z, x);
  const badImage = cur(s, x, extra);
  const admit = (rule: LinkHandle): LinkHandle => memory.ensure(theory, rule);
  const one = admit(defineRule(memory, roles, premise, [image]));
  const two = admit(defineRule(memory, [...roles].reverse(), premise, [image, side]));
  // Физическое наличие не равно допуску.
  const hidden = admit(defineRule(memory, roles, premise, [image, image, side]));
  const repeated = admit(defineRule(memory, roles, premise, [image, image]));
  const bad = admit(defineRule(memory, [...roles, extra], premise, [badImage]));
  const slot = (j: number): LinkHandle => {
    let v = b.R;
    for (let i = 0; i < j; i += 1) v = memory.ensureStartSelfClosed(v);
    return v;
  };
  const witness = (admission: LinkHandle, j: number, p: LinkHandle, q: LinkHandle): LinkHandle =>
    F(admission, F(slot(j), F(p, q)));

  // Прочитать исходную форму, а не задавать второй предметный закон.
  // Новые обозначения ролей не встречаются в исходном допуске (в этом
  // конечном примере это следует из выбора anchors[90..] после [0..64]).
  // Иначе подстановка могла бы преобразовать само свидетельство допуска.
  const form = (admission: LinkHandle, guard: boolean) => {
    const rule = memory.poles(admission).end;
    verifyStructuralRuleAdmission(memory, theory, rule, admission);
    const r = readStructuralRule(memory, rule);
    const old = readStructuralRoleDictionary(memory, r.roleDictionary).roles;
    const body = memory.poles(r.body);
    if (guard) {
      // Самосопоставление проверяет доступность всех объявленных ролей
      // именно из исходной формы, прежде чем добавить форму результата.
      unifyStructuralRuleTemplate(memory, body.start, body.start, old);
    }
    const fresh = old.map((_, i) => at(90 + i));
    const rename = old.map((role, i) => ({ role, value: fresh[i]! }));
    const p = instantiateV013StructuralTemplate(memory, body.start, rename);
    const images = readExactSequence(memory, body.end).values.map(out =>
      instantiateV013StructuralTemplate(memory, out, rename));
    return { fresh, p, images };
  };
  const derived = (admission: LinkHandle, guard: boolean): readonly LinkHandle[] => {
    const { fresh, p, images } = form(admission, guard);
    return images.map((q, j) => memory.ensure(checkerTheory,
      defineRule(memory, fresh, F(p, q), [witness(admission, j, p, q)])));
  };
  // Одна и та же Γ для прямого преобразования и проверки. Входы и
  // ожидания задаёт тест; выбор совпадений и образование образов — Γ.
  const step = (t: LinkHandle, allowed: readonly LinkHandle[], input: LinkHandle) => {
    const env = memory.ensure(b.C, t);
    const truth = memory.ensure(question, input);
    const ctx = defineContext(memory, env, truth);
    const state = aset([env, truth, ctx, memory.ensure(env, ctx), ...allowed]);
    same(activeMemberships(memory, state).length, 1, "research one active context");
    const result = gammaStructuralAset(memory, state);
    const outputs = result.rawRuleMatches === 0 ? [] :
      currentTruths(memory, result.after).map(v => {
        const p = memory.poles(v);
        same(p.start, question, "research question preserved");
        return p.end;
      });
    if (result.rawRuleMatches === 0)
      setSame(currentTruths(memory, result.after), [truth], "no match preserves question");
    const before = structuralTheorySnapshot(memory, state, t).map(v => v.admission);
    const after = structuralTheorySnapshot(memory, result.after, t).map(v => v.admission);
    setSame(after, before, "research protected admission set preserved");
    return { matches: result.rawRuleMatches, outputs };
  };
  const S = at(10), A = at(11), B = at(12), C = at(13), D = at(14), T = at(15);
  const p = F(cur(S, A, B), cur(S, B, C));
  const q = cur(S, A, C), other = cur(S, C, A), unrelated = cur(S, A, D);
  const direct = step(theory, [one, two], p);
  same(direct.matches, 2, "two different source rules");
  setSame(direct.outputs, [q, other], "same output is deduplicated");
  const check = [...derived(one, true), ...derived(two, true)];
  const verified = step(checkerTheory, check, F(p, q));
  same(verified.matches, 2, "two supports before projection");
  setSame(verified.outputs, [witness(one, 0, p, q), witness(two, 0, p, q)],
    "source admissions remain distinct and unchanged");
  same(step(checkerTheory, [...check, ...check].reverse(), F(p, q)).matches, 2,
    "repeated same admission does not create another support");
  const unique = step(checkerTheory, check, F(p, other));
  same(unique.matches, 1, "one support for second image");
  setSame(unique.outputs, [witness(two, 1, p, other)], "exact image position");
  assert(memory.poles(hidden).start === theory, "unadmitted rule exists physically");
  for (const [label, input] of [
    ["unsupported output", F(p, unrelated)],
    ["wrong result scope", F(p, cur(T, A, C))],
    ["inconsistent shared role", F(F(cur(S, A, B), cur(S, D, C)), q)],
    ["inconsistent scope", F(F(cur(S, A, B), cur(T, B, C)), q)],
    ["reversed premises", F(F(cur(S, B, C), cur(S, A, B)), q)],
  ] as const) {
    same(step(checkerTheory, check, input).matches, 0, label);
  }
  // Позиции различаются только в профиле, где существенен ExactSequence.
  const repeatedDirect = step(theory, [repeated], p);
  setSame(repeatedDirect.outputs, [q], "two equal images give one Link");
  const repeatedCheck = step(checkerTheory, derived(repeated, true), F(p, q));
  setSame(repeatedCheck.outputs, [witness(repeated, 0, p, q), witness(repeated, 1, p, q)],
    "two exact image positions survive if position is observed");

  // Контрпример к безусловному переносу: добавление результата к форме
  // не должно разрешать роль, которую Γ не может определить из P.
  same(step(theory, [bad], p).matches, 0, "source missing-role-binding");
  let blocked = false;
  try {
    derived(bad, true);
  } catch (error) {
    if (!(error instanceof StructuralRuleError) || error.code !== "missing-role-binding") throw error;
    blocked = true;
  }
  assert(blocked, "guard rejects role visible only in output");
  const naive = step(checkerTheory, derived(bad, false), F(p, unrelated));
  same(naive.matches, 1, "falsifier: naive paired form accepts unavailable source binding");
  setSame(naive.outputs, [witness(bad, 0, p, unrelated)], "falsifier exact witness");
  // Второй контрпример: инстанцирование PAIR(x,y) может вернуть START.
  // Совместное структурное сопоставление образа не полно для всех форм.
  const collapse = admit(defineRule(memory, [x, y], F(x, y), [memory.ensure(x, y)]));
  const collapseInput = F(b.O, b.R);
  const collapsed = step(theory, [collapse], collapseInput);
  same(collapsed.matches, 1, "source pair construction is applicable");
  setSame(collapsed.outputs, [b.O], "PAIR instantiation collapses to START");
  same(step(checkerTheory, derived(collapse, true), F(collapseInput, b.O)).matches, 0,
    "falsifier: paired pattern rejects a valid collapsed image");

  // Вместо сопоставления образа — его образование той же Γ и тождество.
  // Все три фазы имеют разные обычные структурные координаты.
  const askTag = at(5), compareTag = at(6), acceptedTag = at(7);
  const claim = at(100), wRole = at(101), eRole = at(102);
  const compareAdmission = memory.ensure(checkerTheory, defineRule(memory,
    [wRole, eRole], F(compareTag, F(wRole, F(eRole, eRole))), [F(acceptedTag, wRole)]));
  const replayDerived = (admission: LinkHandle): readonly LinkHandle[] => {
    const { fresh, p, images } = form(admission, true);
    return images.map((q, j) => memory.ensure(checkerTheory, defineRule(memory,
      [...fresh, claim], F(askTag, F(p, claim)),
      [F(compareTag, F(witness(admission, j, p, q), F(claim, q)))])));
  };
  // Два действительных шага одного состояния Γ; драйвер лишь наблюдает.
  // Неуспешные ветви остаются без совпадения, но не становятся основаниями.
  const replayCheck = (source: readonly LinkHandle[], p: LinkHandle, q: LinkHandle,
    expected: readonly LinkHandle[], planned: number): void => {
    const allowed = [...source.flatMap(replayDerived), compareAdmission];
    const env = memory.ensure(b.C, checkerTheory);
    const truth = memory.ensure(question, F(askTag, F(p, q)));
    const ctx = defineContext(memory, env, truth);
    const start = aset([env, truth, ctx, memory.ensure(env, ctx), ...allowed]);
    same(activeMemberships(memory, start).length, 1, "replay starts at request");
    const first = gammaStructuralAset(memory, start);
    same(first.rawRuleMatches, planned, "all available image positions instantiated");
    const second = gammaStructuralAset(memory, first.after);
    same(second.rawRuleMatches, expected.length, "ordinary equality by shared role");
    const final = gammaStructuralAset(memory, second.after);
    same(final.rawRuleMatches, 0, "bounded replay reaches quiescence");
    const supports = currentTruths(memory, final.after)
      .map(t => memory.poles(t).end)
      .filter(v => memory.poles(memory.poles(v).start).start === acceptedTag)
      .map(v => memory.poles(memory.poles(v).end).end);
    setSame(supports, expected, "exact accepted witnesses after native replay");
    setSame(structuralTheorySnapshot(memory, final.after, checkerTheory).map(v => v.admission),
      allowed, "replay preserves protected admissions");
  };
  replayCheck([one, two], p, q, [witness(one, 0, p, q), witness(two, 0, p, q)], 3);
  replayCheck([one, two], p, other, [witness(two, 1, p, other)], 3);
  replayCheck([one, two], p, unrelated, [], 3);
  replayCheck([one, two], F(cur(S, A, B), cur(S, D, C)), q, [], 0);
  replayCheck([repeated], p, q, [witness(repeated, 0, p, q), witness(repeated, 1, p, q)], 2);
  replayCheck([collapse], collapseInput, b.O, [witness(collapse, 0, collapseInput, b.O)], 1);
  replayCheck([collapse], collapseInput, b.C, [], 1);
  console.log("MTS_R16_RULE_FORM_CHECK=PASS_SCOPED DIRECT_GAMMA=REUSED SUPPORTS=0/1/2 MISSING_ROLE_FALSIFIER=REPRODUCED INCIDENCE_COLLAPSE_FALSIFIER=REPRODUCED REPLAY_EQUALITY=PASS NATIVE_DERIVATION=OPEN");

  // R3: native generation from the original admitted structural Rule.
  // Source coordinates are protected launch data; no per-Rule host builder.
  // This is a finite Grounded profile with regular admission/Rule/body shells,
  // not native enumeration of an arbitrary Theory or transport of arbitrary DR.
  for (let i = 110; i < 120; i += 1) {
    seed = memory.ensure(seed, i % 2 === 0 ? b.O : b.C);
    anchors.push(seed);
  }
  const startClose = (v: LinkHandle) => memory.ensureStartSelfClosed(v);
  const endClose = (v: LinkHandle) => memory.ensureEndSelfClosed(v);
  const pair = (a: LinkHandle, c: LinkHandle) => memory.ensure(a, c);
  const metaTheory = F(at(16), at(17));
  const domainTag = at(18), initTag = at(19), walkTag = at(20), doneTag = at(21);
  const [gd, gp, gs, gpad, gclaim, gpos, gprev, gvalue, gfree] =
    [110, 111, 112, 113, 114, 115, 116, 117, 118].map(at) as
    [LinkHandle, LinkHandle, LinkHandle, LinkHandle, LinkHandle,
      LinkHandle, LinkHandle, LinkHandle, LinkHandle];
  const checkerFor = (admission: LinkHandle) => F(domainTag, admission);
  const relativePosition = (value: LinkHandle, j: number): LinkHandle => {
    let v = value;
    for (let i = 0; i < j; i += 1) v = startClose(v);
    return v;
  };

  // No reserved source-role names. START(admission) and END(admission)
  // are strictly above the finite recursive source closure. They become
  // two opaque roles, not names generated by a second naming operation.
  // Every added template node of request/pending contains one of them.
  // The actual request uses F(p,q) as inert padding: its structural height
  // is above p,q, so both enclosing ordinary pairs remain regular.
  const nativeRequest = (p: LinkHandle, q: LinkHandle) =>
    startClose(pair(p, pair(F(p, q), q)));
  const accepted = (position: LinkHandle) => F(position, position);
  const cp = at(103), cv = at(104);
  const compareRegular = defineRule(memory, [cp, cv],
    endClose(F(cp, pair(cv, cv))), [accepted(cp)]);
  // Equal poles form a regular pair except for ROOT, handled explicitly.
  const compareRoot = defineRule(memory, [cp],
    endClose(F(cp, b.R)), [accepted(cp)]);

  const walk = (d: LinkHandle, p: LinkHandle, seq: LinkHandle,
    pad: LinkHandle, claimed: LinkHandle, pos: LinkHandle) =>
    F(walkTag, F(d, F(p, F(seq, F(pad, F(claimed, pos))))));
  const checkerTemplate = (d: LinkHandle, p: LinkHandle, image: LinkHandle,
    pad: LinkHandle, claimed: LinkHandle, pos: LinkHandle): LinkHandle => {
    const extended = startClose(pair(startClose(pair(d, pad)), claimed));
    const dictionary = startClose(extended);
    const input = startClose(pair(p, pair(pad, claimed)));
    const pending = endClose(F(pos, pair(claimed, image)));
    return pair(dictionary, pair(input, materializeExactSequence(memory, [pending])));
  };
  // The helper above builds ONE symbolic meta-template, not a checker for
  // any actual source Rule. Only Gamma substitutes the bound source fields.
  const sourcePattern = pair(theory, pair(startClose(gd), pair(gp, gs)));
  const metaInit = defineRule(memory, [gd, gp, gs], F(initTag, sourcePattern), [
    compareRegular, compareRoot,
    walk(gd, gp, gs, endClose(sourcePattern), startClose(sourcePattern),
      startClose(sourcePattern)),
  ]);
  const metaDone = defineRule(memory, [gd, gp, gpad, gclaim, gpos],
    walk(gd, gp, b.R, gpad, gclaim, gpos), [F(doneTag, gpos)]);
  // ExactSequence Cell(prev,q)=START(prev->q).
  // Its payload may be ROOT, START, END or a regular PAIR. These are
  // disjoint structural alternatives, not an external sequence decoder.
  const emit = (roles: readonly LinkHandle[], cell: LinkHandle,
    prev: LinkHandle, image: LinkHandle) => defineRule(memory,
    [gd, gp, gpad, gclaim, gpos, ...roles],
    walk(gd, gp, cell, gpad, gclaim, gpos), [
      checkerTemplate(gd, gp, image, gpad, gclaim, gpos),
      walk(gd, gp, prev, gpad, gclaim, startClose(gpos)),
    ]);
  const metaRules = [metaInit, metaDone,
    emit([], startClose(b.R), b.R, b.R),
    emit([gfree], startClose(startClose(gfree)), startClose(gfree), gfree),
    emit([gfree], startClose(endClose(gfree)), gfree, endClose(gfree)),
    emit([gprev, gvalue], startClose(pair(gprev, gvalue)), gprev, gvalue),
  ];
  const metaAdmissions = metaRules.map(rule => pair(metaTheory, rule));
  const metaEnv = pair(b.C, metaTheory);

  // Source Rules are ordinary fixtures. The native generator receives each
  // whole admission as a Link; it never receives host-extracted P/Q/roles.
  const fixed = at(30);
  const empty = admit(defineRule(memory, [], fixed, []));
  const long = admit(defineRule(memory, [], fixed, [b.R, b.R, b.C, b.O, b.R]));
  const rootEnd = admit(defineRule(memory, [], fixed, [b.C]));
  const rootRole = admit(defineRule(memory, [b.R], F(b.R, b.R), [b.R]));
  // A fixed S(Q) wrapper would accidentally contain the original role O.
  const imageWrapperRole = admit(defineRule(memory, [b.O], F(b.O, b.O), [b.R]));
  const literalClaim = admit(defineRule(memory, [], F(claim, A), [B]));
  const oldClaimRole = admit(defineRule(memory, [claim], F(claim, claim), [claim]));
  const badP = F(A, D);
  // A naive F(P,claimed) wrapper could bind the missing role END(P).
  const missingWrapper = admit(defineRule(memory, [endClose(badP)], badP, [D]));
  const topRole = admit(defineRule(memory, [x], x, [x]));
  const sourceSpecs = [
    { admission: one, count: 1 }, { admission: two, count: 2 },
    { admission: repeated, count: 2 }, { admission: collapse, count: 1 },
    { admission: bad, count: 1 }, { admission: empty, count: 0 },
    { admission: long, count: 5 }, { admission: rootEnd, count: 1 },
    { admission: rootRole, count: 1 }, { admission: imageWrapperRole, count: 1 },
    { admission: literalClaim, count: 1 }, { admission: oldClaimRole, count: 1 },
    { admission: missingWrapper, count: 1 }, { admission: topRole, count: 1 },
  ] as const;
  const sources = sourceSpecs.map(v => v.admission);
  const baseMembers = () => new Set<LinkHandle>([...sources, ...metaAdmissions, metaEnv]);
  const activate = (members: Set<LinkHandle>, env: LinkHandle,
    key: LinkHandle, endpoint: LinkHandle): void => {
    const truth = pair(key, endpoint);
    const ctx = defineContext(memory, env, truth);
    members.add(env);
    members.add(truth);
    members.add(ctx);
    members.add(pair(env, ctx));
  };
  const initialMembers = baseMembers();
  for (const admission of sources)
    activate(initialMembers, metaEnv, checkerFor(admission), F(initTag, admission));
  const initial = aset(initialMembers);
  setSame(structuralTheorySnapshot(memory, initial, theory).map(v => v.admission),
    sources, "R3 exact protected source fixture");
  for (const admission of sources)
    same(structuralTheorySnapshot(memory, initial, checkerFor(admission)).length, 0,
      "R3 no prebuilt checker authority");

  const generate = (input: AsetState) => {
    let state = input, rounds = 0, matches = 0;
    for (; rounds < 12; rounds += 1) {
      const result = gammaStructuralAset(memory, state);
      state = result.after;
      matches += result.rawRuleMatches;
      if (result.quiescent) return { state, rounds, matches };
    }
    throw new Error("R3 finite generation did not quiesce");
  };
  const generated = generate(initial);
  same(generated.rounds, 7, "R3 init + five cells + completion");
  same(generated.matches, sourceSpecs.reduce((n, item) => n + item.count + 2, 0),
    "R3 exactly one native step per input/cell/completion");
  const sourceSnapshot = structuralTheorySnapshot(memory, generated.state, theory);
  setSame(sourceSnapshot.map(v => v.admission), sources, "R3 source admissions unchanged");
  setSame(structuralTheorySnapshot(memory, generated.state, metaTheory).map(v => v.admission),
    metaAdmissions, "R3 generator admissions unchanged");
  const generatedCurrent = activeMemberships(memory, generated.state);
  for (const { admission, count } of sourceSpecs) {
    const selected = checkerFor(admission);
    const derivedRules = structuralTheorySnapshot(memory, generated.state, selected);
    same(derivedRules.length, count + 2, "R3 exactly two comparisons and one Rule per image");
    setSame(derivedRules.filter(v => v.rule === compareRegular || v.rule === compareRoot)
      .map(v => v.rule), [compareRegular, compareRoot], "R3 shared comparisons");
    const original = sourceSnapshot.find(v => v.admission === admission);
    assert(original !== undefined, "R3 original fixture Rule");
    const before = memory.linkCount;
    const roles = [...original.roles, endClose(admission), startClose(admission)];
    same(memory.linkCount, before, "R3 role coordinates already formed by Gamma");
    for (const rule of derivedRules.filter(v => v.rule !== compareRegular && v.rule !== compareRoot)) {
      same(rule.roles.length, roles.length, "R3 extended dictionary arity");
      roles.forEach((role, i) => same(rule.roles[i], role, "R3 original dictionary preserved"));
    }
    const done = F(doneTag, relativePosition(startClose(admission), count));
    const active = generatedCurrent.filter(v => memory.poles(v.truth).start === selected)
      .map(v => memory.poles(v.truth).end);
    assert(active.includes(done), "R3 complete traversal witness");
  }
  same(structuralTheorySnapshot(memory, generated.state, checkerFor(hidden)).length, 0,
    "R3 physically present unlaunched Rule has no generated authority");

  // Query key preserves the original admission and exact input/output;
  // generated templates do not substitute that key. Positions count from
  // the end of the exact source sequence, relative to the claimed value.
  let nativeCases = 0;
  const verifyNative = (requested: readonly LinkHandle[], p: LinkHandle, q: LinkHandle,
    expected: readonly (readonly [LinkHandle, number])[], planned: number): void => {
    const members = new Set(generated.state.members);
    const requests = requested.map(admission => {
      const selected = checkerFor(admission), key = F(admission, F(p, q));
      activate(members, pair(b.C, selected), key, nativeRequest(p, q));
      return { admission, selected, key };
    });
    const first = gammaStructuralAset(memory, aset(members));
    same(first.rawRuleMatches, planned, "R3 original domain and image formation");
    const second = gammaStructuralAset(memory, first.after);
    same(second.rawRuleMatches, expected.length, "R3 exact equality, including ROOT");
    const final = gammaStructuralAset(memory, second.after);
    same(final.rawRuleMatches, 0, "R3 no further computation");
    const observed: LinkHandle[] = [];
    const current = activeMemberships(memory, final.after);
    for (const request of requests) {
      for (const active of current.filter(v => v.theory === request.selected)) {
        const truth = memory.poles(active.truth);
        same(truth.start, request.key, "R3 original source and query key preserved");
        const poles = memory.poles(truth.end);
        if (poles.start === truth.end || poles.end === truth.end) continue;
        // Only a regular F(position,position) is the accepted phase.
        const left = memory.poles(poles.start), right = memory.poles(poles.end);
        assert(left.end === poles.start && right.start === poles.end &&
          left.start === right.end, "R3 accepted evidence shape");
        observed.push(F(request.admission, left.start));
      }
      setSame(structuralTheorySnapshot(memory, final.after, request.selected).map(v => v.admission),
        structuralTheorySnapshot(memory, generated.state, request.selected).map(v => v.admission),
        "R3 checking does not change generated theory");
    }
    setSame(observed, expected.map(([admission, j]) => F(admission, relativePosition(q, j))),
      "R3 native exact supports before verdict");
    setSame(structuralTheorySnapshot(memory, final.after, theory).map(v => v.admission),
      sources, "R3 checking leaves source theory unchanged");
    nativeCases += 1;
  };
  verifyNative([one, two], p, q, [[one, 0], [two, 1]], 3);
  verifyNative([one, two], p, other, [[two, 0]], 3);
  verifyNative([one, two], p, unrelated, [], 3);
  verifyNative([one, two], F(cur(S, A, B), cur(S, D, C)), q, [], 0);
  verifyNative([repeated], p, q, [[repeated, 0], [repeated, 1]], 2);
  verifyNative([collapse], collapseInput, b.O, [[collapse, 0]], 1);
  verifyNative([collapse], collapseInput, b.C, [], 1);
  verifyNative([bad], p, unrelated, [], 0);
  verifyNative([empty], fixed, b.R, [], 0);
  verifyNative([long], fixed, b.R, [[long, 0], [long, 3], [long, 4]], 5);
  verifyNative([long, rootEnd], fixed, b.C, [[long, 2], [rootEnd, 0]], 6);
  verifyNative([long, rootEnd], fixed, b.O, [[long, 1]], 6);
  verifyNative([rootRole, oldClaimRole], F(A, A), A, [[rootRole, 0], [oldClaimRole, 0]], 2);
  verifyNative([imageWrapperRole], F(A, A), b.R, [[imageWrapperRole, 0]], 1);
  verifyNative([literalClaim], F(claim, A), B, [[literalClaim, 0]], 1);
  verifyNative([literalClaim], F(B, A), B, [], 0);
  same(step(theory, [missingWrapper], badP).matches, 0, "R3 original wrapper-only role missing");
  verifyNative([missingWrapper], badP, D, [], 0);
  verifyNative([topRole], b.R, b.R, [[topRole, 0]], 1);
  verifyNative([topRole], b.O, b.O, [[topRole, 0]], 1);
  verifyNative([topRole], b.R, b.C, [], 1);
  verifyNative([hidden], p, q, [], 0); // no authority; not complete proof search
  same(nativeCases, 21, "R3 all native checking cases");

  // Explicit trust boundary: the generator sees the admitted Rule as data.
  // It rejects another Theory coordinate, but an unauthorized launch with
  // a physically existing same-Theory Rule can still generate checkers.
  // Hence launch authority cannot be inferred merely from structural form.
  const foreign = pair(F(at(22), at(23)), memory.poles(one).end);
  const foreignMembers = baseMembers();
  activate(foreignMembers, metaEnv, checkerFor(foreign), F(initTag, foreign));
  const foreignResult = generate(aset(foreignMembers));
  same(foreignResult.matches, 0, "R3 foreign source coordinate rejected");
  same(structuralTheorySnapshot(memory, foreignResult.state, checkerFor(foreign)).length,
    0, "R3 no foreign checker publication");
  const rogueMembers = baseMembers();
  activate(rogueMembers, metaEnv, checkerFor(hidden), F(initTag, hidden));
  const rogue = generate(aset(rogueMembers));
  assert(!rogue.state.members.has(hidden), "R3 rogue source still not admitted");
  same(structuralTheorySnapshot(memory, rogue.state, checkerFor(hidden)).length,
    5, "R3 falsifier: untrusted launch can generate three checkers and two comparisons");
  console.log([
    "MTS_R16_NATIVE_RULE_GENERATION=PASS_SCOPED",
    "GENERATOR_RULES=6", "COMPARISON_RULES=2",
    "SOURCE_RULES=" + sources.length, "GENERATION_MATCHES=" + generated.matches,
    "GENERATION_ROUNDS=" + generated.rounds, "CHECK_CASES=" + nativeCases,
    "SOURCE_ROLE_RENAMING=0", "HOST_PER_RULE_BUILDER=0",
    "ROOT_START_END_PAIR_CELLS=PASS", "WRAPPER_ROLE_CAPTURE=AVOIDED",
    "UNTRUSTED_LAUNCH_FALSIFIER=REPRODUCED", "THEORY_ENUMERATION=OPEN",
  ].join(" "));


  // R4: one protected finite source bundle, two derived views. The source
  // admits no separately supplied per-rule list. This is a static bundle
  // construction experiment, not a membership reader for an arbitrary M_t.
  for (let i = 120; i < 160; i += 1) {
    seed = pair(seed, i % 2 === 0 ? b.O : b.C);
    anchors.push(seed);
  }
  const r4Meta = F(at(24), at(25)), r4Checker = F(at(26), at(27));
  const r4Env = pair(b.C, r4Meta);
  const srcInit = at(28), srcWalk = at(29), chkInit = at(31), chkWalk = at(32),
    imgWalk = at(33), decodeTag = at(34), resultTag = at(35);
  const [bd, rem, ix, dp, dc, dd, pp, ss, ip, rr, vv, ff] =
    [140,141,142,143,144,145,146,147,148,149,150,151].map(at) as
    [LinkHandle,LinkHandle,LinkHandle,LinkHandle,LinkHandle,LinkHandle,
      LinkHandle,LinkHandle,LinkHandle,LinkHandle,LinkHandle,LinkHandle];
  const [ci, cj, cb, cq, cr, ca] =
    [120,121,122,123,124,125].map(at) as
    [LinkHandle,LinkHandle,LinkHandle,LinkHandle,LinkHandle,LinkHandle];
  const source4 = pair(theory, pair(startClose(dd), pair(pp, ss)));
  const cell4 = (prev: LinkHandle, value: LinkHandle) => startClose(pair(prev,value));
  const bundleWalk = (seq: LinkHandle, pad: LinkHandle, claimed: LinkHandle, index: LinkHandle) =>
    F(chkWalk,F(seq,F(pad,F(claimed,index))));
  const imageWalk = (d: LinkHandle, p: LinkHandle, seq: LinkHandle, pad: LinkHandle,
    claimed: LinkHandle, index: LinkHandle, pos: LinkHandle) =>
    F(imgWalk,F(d,F(p,F(seq,F(pad,F(claimed,F(index,pos)))))));
  const decode = (base: LinkHandle, index: LinkHandle, pos: LinkHandle, seq: LinkHandle) =>
    F(decodeTag,F(base,F(index,F(pos,seq))));
  const result4 = (admission: LinkHandle, pos: LinkHandle) =>
    F(resultTag,F(admission,pos));
  // All source-specific rule templates below are generated by Gamma.
  // The index is a form S^i(pad) where pad is bound to the regular F(p,q).
  // Hence the decoder's stop and step alternatives are disjoint.
  const checker4 = (d: LinkHandle, p: LinkHandle, image: LinkHandle,
    pad: LinkHandle, claimed: LinkHandle, index: LinkHandle, pos: LinkHandle) => {
    const extended = startClose(pair(startClose(pair(d,pad)),claimed));
    const input = startClose(pair(p,pair(pad,claimed)));
    const pending = endClose(F(F(index,pos),F(pad,pair(claimed,image))));
    return pair(startClose(extended),pair(input,materializeExactSequence(memory,[pending])));
  };
  // The selected bundle is embedded as data in the comparisons generated
  // from the one protected launch; a submitted query supplies no bundle.
  const regular4 = defineRule(memory,[ci,cj,cb,cq],
    endClose(F(F(ci,cj),F(cb,pair(cq,cq)))),[decode(cb,ci,cj,bd)]);
  const root4 = defineRule(memory,[ci,cj,cb],
    endClose(F(F(ci,cj),F(cb,b.R))),[decode(cb,ci,cj,bd)]);
  const decodeStep = defineRule(memory,[cb,ci,cj,cr,ca],
    decode(cb,startClose(ci),cj,cell4(cr,ca)),[decode(cb,ci,cj,cr)]);
  const decodeStop = defineRule(memory,[cb,cj,cr,ca],
    decode(cb,cb,cj,cell4(cr,ca)),[result4(ca,cj)]);
  const emit4 = (roles: readonly LinkHandle[], cell: LinkHandle,
    prev: LinkHandle, image: LinkHandle) => defineRule(memory,
    [dd,pp,dp,dc,ix,ip,...roles], imageWalk(dd,pp,cell,dp,dc,ix,ip),[
      checker4(dd,pp,image,dp,dc,ix,ip),
      imageWalk(dd,pp,prev,dp,dc,ix,startClose(ip)),
    ]);
  const r4Rules = [
    defineRule(memory,[bd],F(srcInit,bd),[F(srcWalk,bd)]),
    defineRule(memory,[rem,dd,pp,ss],F(srcWalk,cell4(rem,source4)),
      [memory.poles(source4).end,F(srcWalk,rem)]),
    defineRule(memory,[],F(srcWalk,b.R),[]),
    defineRule(memory,[bd],F(chkInit,bd),[
      regular4,root4,decodeStep,decodeStop,
      bundleWalk(bd,endClose(bd),startClose(bd),endClose(bd)),
    ]),
    defineRule(memory,[rem,dd,pp,ss,dp,dc,ix],bundleWalk(cell4(rem,source4),dp,dc,ix),[
      bundleWalk(rem,dp,dc,startClose(ix)),imageWalk(dd,pp,ss,dp,dc,ix,dc),
    ]),
    defineRule(memory,[dp,dc,ix],bundleWalk(b.R,dp,dc,ix),[]),
    defineRule(memory,[dd,pp,dp,dc,ix,ip],imageWalk(dd,pp,b.R,dp,dc,ix,ip),[]),
    emit4([],startClose(b.R),b.R,b.R),
    emit4([ff],startClose(startClose(ff)),startClose(ff),ff),
    emit4([ff],startClose(endClose(ff)),ff,endClose(ff)),
    emit4([rr,vv],cell4(rr,vv),rr,vv),
  ];
  const r4Admissions = r4Rules.map(rule => pair(r4Meta,rule));
  const exhaust = (input: AsetState) => {
    let state = input;
    for(let n=0;n<100;n+=1) {
      const next = gammaStructuralAset(memory,state);
      state=next.after;
      if(next.quiescent)return state;
    }
    throw new Error("R4 finite traversal failed to quiesce");
  };
  // The fixture selects one bundle value, not two authorities. Both
  // initial contexts refer to precisely that value. No source admissions
  // or checking rules are present in the starting semantic membership.
  const loadBundle = (bundle: LinkHandle) => {
    const members = new Set<LinkHandle>([...r4Admissions,r4Env,bundle]);
    activate(members,r4Env,theory,F(srcInit,bundle));
    activate(members,r4Env,r4Checker,F(chkInit,bundle));
    const initial = aset(members);
    same(structuralTheorySnapshot(memory,initial,theory).length,0,"R4 no independent source list");
    same(structuralTheorySnapshot(memory,initial,r4Checker).length,0,"R4 no prebuilt checker");
    return exhaust(initial);
  };
  // Observers below compare the actual native result against expected
  // fixtures. The runtime does not extract fields or select proof supports.
  const observe4 = (state: AsetState,bundle: LinkHandle,p: LinkHandle,q: LinkHandle) => {
    const members = new Set(state.members);
    const key = F(bundle,F(p,q));
    activate(members,pair(b.C,r4Checker),key,nativeRequest(p,q));
    const final = exhaust(aset(members));
    const out: LinkHandle[]=[];
    for(const item of activeMemberships(memory,final).filter(v=>v.theory===r4Checker)){
      const t=memory.poles(item.truth);
      same(t.start,key,"R4 selected bundle and request preserved");
      const x=memory.poles(t.end);
      const l=memory.poles(x.start),h=memory.poles(x.end);
      if(l.end!==x.start||l.start!==resultTag||h.start!==x.end)continue;
      out.push(h.end);
    }
    setSame(structuralTheorySnapshot(memory,final,theory).map(v=>v.admission),
      structuralTheorySnapshot(memory,state,theory).map(v=>v.admission),"R4 source remains fixed");
    return out;
  };
  let r4Cases=0;
  const checkBundle=(list: readonly LinkHandle[],input: LinkHandle,output: LinkHandle,
    expected: readonly (readonly [LinkHandle,number])[])=>{
    const bundle=materializeExactSequence(memory,list), state=loadBundle(bundle);
    setSame(structuralTheorySnapshot(memory,state,theory).map(v=>v.admission),list,
      "R4 all and only bundle source admissions");
    const actual=observe4(state,bundle,input,output);
    setSame(actual,expected.map(([a,j])=>F(a,relativePosition(output,j))),
      "R4 exact source witnesses, duplicate admission quotient");
    r4Cases+=1;
    return {bundle,state,actual};
  };
  checkBundle([],p,q,[]);
  checkBundle([one],p,q,[[one,0]]);
  const complete4=checkBundle([one,two],p,q,[[one,0],[two,1]]);
  checkBundle([two,one],p,q,[[one,0],[two,1]]);
  checkBundle([one,two,one],p,q,[[one,0],[two,1]]);
  checkBundle([one,two],p,other,[[two,0]]);
  checkBundle([one,two],p,unrelated,[]);
  checkBundle([one,two],F(cur(S,A,B),cur(T,B,C)),q,[]);
  checkBundle([repeated],p,q,[[repeated,0],[repeated,1]]);
  checkBundle([collapse],collapseInput,b.O,[[collapse,0]]);
  checkBundle([collapse],collapseInput,b.C,[]);
  checkBundle([bad,missingWrapper],p,unrelated,[]);
  checkBundle([bad,missingWrapper],badP,D,[]);
  checkBundle([empty,long,rootEnd],fixed,b.R,[[long,0],[long,3],[long,4]]);
  checkBundle([empty,long,rootEnd],fixed,b.C,[[long,2],[rootEnd,0]]);
  checkBundle([rootRole,oldClaimRole],F(A,A),A,[[rootRole,0],[oldClaimRole,0]]);
  checkBundle([imageWrapperRole],F(A,A),b.R,[[imageWrapperRole,0]]);
  checkBundle([topRole],b.R,b.R,[[topRole,0]]);
  checkBundle([literalClaim],F(claim,A),B,[[literalClaim,0]]);
  checkBundle([literalClaim],F(B,A),B,[]);
  checkBundle([one,hidden],p,q,[[one,0],[hidden,1],[hidden,2]]);
  same(r4Cases,21,"R4 all cases executed");
  assert(!complete4.state.members.has(hidden),"R4 physically existing hidden source excluded");
  // Falsifier: editing one derived membership view without rebuilding
  // from the selected bundle breaks the correspondence. This is not a
  // native rejection claim, but a precise integrity obligation.
  const injected=aset([...complete4.state.members,hidden]);
  const observed=observe4(injected,complete4.bundle,p,q);
  setSame(observed,complete4.actual,"R4 stale checker does not see injected source");
  assert(structuralTheorySnapshot(memory,injected,theory).some(v=>v.admission===hidden),
    "R4 unauthorized independent view mutation reproduced");
  const omitted=aset([...complete4.state.members].filter(v=>v!==two));
  setSame(observe4(omitted,complete4.bundle,p,q),complete4.actual,
    "R4 stale checker still reports omitted admission");
  assert(!structuralTheorySnapshot(memory,omitted,theory).some(v=>v.admission===two),
    "R4 omitted source counterexample reproduced");
  // Another input-phase attack remains possible if the protected boundary
  // is bypassed. Do not confuse a native decoder with authority enforcement.
  const forged=new Set(complete4.state.members);
  const forgedKey=F(complete4.bundle,F(p,q));
  const forgedBase=F(p,q);
  activate(forged,pair(b.C,r4Checker),forgedKey,
    decode(forgedBase,forgedBase,q,materializeExactSequence(memory,[hidden])));
  const forgedResult=exhaust(aset(forged));
  assert(currentTruths(memory,forgedResult).includes(pair(forgedKey,result4(hidden,q))),
    "R4 forged decoder start remains a falsifier");
  console.log("MTS_R16_PROTECTED_BUNDLE=PASS_SCOPED CASES="+r4Cases+
    " SOURCE_AND_CHECKER_FROM_ONE_BUNDLE=PASS NATIVE_SUPPORT_DECODE=PASS"+
    " DUPLICATE_ADMISSION_QUOTIENT=PASS PERMUTATION=PASS"+
    " INDEPENDENT_VIEW_MUTATION_FALSIFIER=REPRODUCED"+
    " FORGED_START_FALSIFIER=REPRODUCED DYNAMIC_MEMBERSHIP=OPEN");


  // R5: all comparison/decoder roles derived by Gamma from the selected
  // bundle. A common base also contains the fixed structural coordinates
  // of the comparison/decoder, to exclude capture of those constants.
  // This does not generate names or add a primitive to MTS.
  const r5Meta = F(at(36),at(37)), r5Env = pair(b.C,r5Meta);
  const basis5 = (bundle: LinkHandle) => F(bundle,F(decodeTag,resultTag));
  const roles5 = (bundle: LinkHandle) => {
    // Equal-rank antichain: using consecutive S^i(base) instead would
    // let a constructed START(role) coincide with another declared role.
    const base=basis5(bundle);
    return [b.R,b.O,b.C,b.L,b.U,startClose(b.O)].map(marker=>F(base,marker)) as
      [LinkHandle,LinkHandle,LinkHandle,LinkHandle,LinkHandle,LinkHandle];
  };
  const [i5,j5,b5,q5,r5,a5]=roles5(bd);
  const common5 = [
    defineRule(memory,[i5,j5,b5,q5],
      endClose(F(F(i5,j5),F(b5,pair(q5,q5)))),[decode(b5,i5,j5,bd)]),
    defineRule(memory,[i5,j5,b5],
      endClose(F(F(i5,j5),F(b5,b.R))),[decode(b5,i5,j5,bd)]),
    defineRule(memory,[b5,i5,j5,r5,a5],
      decode(b5,startClose(i5),j5,cell4(r5,a5)),[decode(b5,i5,j5,r5)]),
    defineRule(memory,[b5,j5,r5,a5],
      decode(b5,b5,j5,cell4(r5,a5)),[result4(a5,j5)]),
  ];
  const init5 = defineRule(memory,[bd],F(chkInit,bd),[
    ...common5,bundleWalk(bd,endClose(bd),startClose(bd),endClose(bd)),
  ]);
  const r5Rules=r4Rules.map((rule,i)=>i===3?init5:rule);
  const r5Admissions=r5Rules.map(rule=>pair(r5Meta,rule));
  // Separate immutable selections share one ordinary Link carrier. The
  // actual source admission is transported to a bundle-qualified theory;
  // the checker still returns the exact ORIGINAL admission as evidence.
  const selectedSource5=(bundle:LinkHandle)=>F(theory,bundle);
  const selectedChecker5=(bundle:LinkHandle)=>F(r4Checker,bundle);
  const initial5=aset([...r5Admissions,r5Env]);
  const publish5=(state:AsetState,bundle:LinkHandle)=>{
    const members=new Set(state.members);
    assert(structuralTheorySnapshot(memory,state,selectedSource5(bundle)).length===0,
      "R5 new selected source has no earlier admissions");
    same(structuralTheorySnapshot(memory,state,selectedChecker5(bundle)).length,0,
      "R5 new selected checker has no earlier admissions");
    members.add(bundle);
    activate(members,r5Env,selectedSource5(bundle),F(srcInit,bundle));
    activate(members,r5Env,selectedChecker5(bundle),F(chkInit,bundle));
    return exhaust(aset(members));
  };
  const assertViews5=(state:AsetState,bundle:LinkHandle,source:readonly LinkHandle[])=>{
    setSame(structuralTheorySnapshot(memory,state,selectedSource5(bundle)).map(v=>v.rule),
      source.map(a=>memory.poles(a).end),"R5 exact source rule projection");
    const checks=structuralTheorySnapshot(memory,state,selectedChecker5(bundle));
    const before=memory.linkCount;
    const [ii,jj,bb,qq,rrr,aa]=roles5(bundle);
    same(memory.linkCount,before,"R5 fresh role coordinates were formed by Gamma");
    const expectedRoles=[
      [ii,jj,bb,qq],[ii,jj,bb],[bb,ii,jj,rrr,aa],[bb,jj,rrr,aa],
    ];
    for(const wanted of expectedRoles){
      same(checks.filter(c=>c.roles.length===wanted.length&&
        c.roles.every((v,i)=>v===wanted[i])).length,1,"R5 exact generated common dictionary");
    }
    const imageCount=source.reduce((n,a)=>{
      const rule=readStructuralRule(memory,memory.poles(a).end);
      return n+readExactSequence(memory,memory.poles(rule.body).end).values.length;
    },0);
    same(checks.length,4+imageCount,"R5 exact generated checker count");
  };
  const query5=(state:AsetState,bundle:LinkHandle,input:LinkHandle,output:LinkHandle,
    request:LinkHandle=nativeRequest(input,output))=>{
    const members=new Set(state.members);
    const key=F(bundle,F(input,output));
    activate(members,pair(b.C,selectedChecker5(bundle)),key,request);
    const final=exhaust(aset(members));
    const out:LinkHandle[]=[];
    for(const item of activeMemberships(memory,final).filter(v=>v.theory===selectedChecker5(bundle))){
      const t=memory.poles(item.truth);
      if(t.start!==key)continue;
      const x=memory.poles(t.end),l=memory.poles(x.start),h=memory.poles(x.end);
      if(l.end!==x.start||l.start!==resultTag||h.start!==x.end)continue;
      out.push(h.end);
    }
    return {final,out};
  };
  const want5=(output:LinkHandle,expected:readonly (readonly [LinkHandle,number])[])=>
    expected.map(([a,j])=>F(a,relativePosition(output,j)));
  // A real R4 capture: one of its fixed comparator roles occurs as a
  // constant in the selected bundle. Substitution can corrupt the source
  // sequence that its decoder receives. R5 must preserve the exact Link.
  const capture5=admit(defineRule(memory,[],ci,[B]));
  const captureBundle=materializeExactSequence(memory,[capture5]);
  const oldCapture=observe4(loadBundle(captureBundle),captureBundle,ci,B);
  assert(!oldCapture.includes(F(capture5,B)),"R5 R4 fixed-role capture falsifier");
  let cases5=0;
  const case5=(list:readonly LinkHandle[],input:LinkHandle,output:LinkHandle,
    expected:readonly (readonly [LinkHandle,number])[])=>{
    const bundle=materializeExactSequence(memory,list);
    const state=publish5(initial5,bundle);
    assertViews5(state,bundle,list);
    setSame(query5(state,bundle,input,output).out,want5(output,expected),
      "R5 native exact support");
    cases5+=1;
  };
  case5([],p,q,[]);
  case5([capture5],ci,B,[[capture5,0]]);
  // Each previous fixed role may be ordinary source data.
  for(const value of [ci,cj,cb,cq,cr,ca]){
    const a=admit(defineRule(memory,[],value,[B]));
    case5([a],value,B,[[a,0]]);
    case5([a],value,C,[]);
  }
  // All previous fixed role coordinates as source data in one bundle.
  const allFixed=[ci,cj,cb,cq,cr,ca].map(v=>admit(defineRule(memory,[],v,[B])));
  case5(allFixed,ci,B,[[allFixed[0]!,0]]);
  case5([one,two],p,q,[[one,0],[two,1]]);
  case5([two,one],p,q,[[one,0],[two,1]]);
  case5([repeated],p,q,[[repeated,0],[repeated,1]]);
  case5([collapse],collapseInput,b.O,[[collapse,0]]);
  case5([topRole],b.R,b.R,[[topRole,0]]);
  case5([bad,missingWrapper],p,unrelated,[]);
  case5([rootRole],F(A,A),A,[[rootRole,0]]);
  case5([imageWrapperRole],F(A,A),b.R,[[imageWrapperRole,0]]);
  case5([empty,long,rootEnd],fixed,b.C,[[long,2],[rootEnd,0]]);
  same(cases5,24,"R5 cases executed");

  // Coexistence/selection experiment, not an atomic mutable alias.
  // Publish a second immutable source/checker pair without erasing or
  // mutating the first one; then query both selected theories.
  const oldBundle=materializeExactSequence(memory,[one,two]);
  const newBundle=materializeExactSequence(memory,[one,repeated]);
  const oldState=publish5(initial5,oldBundle);
  const oldQuery=query5(oldState,oldBundle,p,q);
  setSame(oldQuery.out,want5(q,[[one,0],[two,1]]),"R5 old selection");
  const both=publish5(oldQuery.final,newBundle);
  assertViews5(both,oldBundle,[one,two]);
  assertViews5(both,newBundle,[one,repeated]);
  const newQuery=query5(both,newBundle,p,q);
  setSame(newQuery.out,want5(q,[[one,0],[repeated,0],[repeated,1]]),"R5 new selection");
  setSame(query5(newQuery.final,oldBundle,p,q).out,oldQuery.out,
    "R5 retained old selection is still coherent");
  setSame(query5(newQuery.final,newBundle,p,other).out,[],
    "R5 removed source cannot justify result in new selection");
  setSame(query5(newQuery.final,oldBundle,p,other).out,want5(other,[[two,0]]),
    "R5 removed source still justifies historical result");

  // A native scope selection is still part of the protected start:
  // a forged key naming B2 in the execution environment for B1 must not
  // be confused with an authorized B2 proof, even if an output exists.
  const wrongMembers=new Set(both.members);
  const wrongKey=F(newBundle,F(p,other));
  activate(wrongMembers,pair(b.C,selectedChecker5(oldBundle)),wrongKey,nativeRequest(p,other));
  const wrong=exhaust(aset(wrongMembers));
  assert(currentTruths(memory,wrong).includes(pair(wrongKey,result4(two,other))),
    "R5 falsifier: mismatched query key and execution context");
  console.log("MTS_R16_BUNDLE_SELECTION=PASS_SCOPED CASES="+cases5+
    " R4_FIXED_ROLE_CAPTURE=REPRODUCED NATIVE_FRESH_COMPARISON_ROLES=6"+
    " OLD_NEW_SELECTION_COEXIST=PASS EXACT_SCOPE_KEY_FALSIFIER=REPRODUCED"+
    " MUTABLE_SELECTION_PUBLICATION=OPEN");


  // R6a: one small actual FORMAL/JSON specimen feeds the accepted R5
  // research profile. No host reconstruction of its source Rule or query.
  // This represents an admitted A16-shaped local transformation, not an
  // unconditional proof of A16 nor the complete FND-07 theorem.
  const formal6 = `{
    O : ♂∞,
    C : ∞♀,
    L : O->C,
    U : C->O,
    Base : (U->L)->O,
    T : Base♀->♂(Base->C),
    V : [K,A,B],
    D : ♂V,
    P : (K->A)♀->♂(A->B),
    Q : K->B,
    I : [Q],
    Rule : D->(P->I),
    Admission : T->Rule,
    Bundle : [Admission],
    From : (O->C)♀->♂(C->L),
    To : O->L,
    Wrong : L->O,
    Request : ♂(From->((From♀->♂To)->To)),
    BadRequest : ♂(From->((From♀->♂Wrong)->Wrong)),
    Witness : Admission♀->♂To
  }`;
  const json6 = {
    O:"♂∞",C:"∞♀",L:"O->C",U:"C->O",Base:"(U->L)->O",
    T:"Base♀->♂(Base->C)",V:["K","A","B"],D:"♂V",
    P:"(K->A)♀->♂(A->B)",Q:"K->B",I:["Q"],Rule:"D->(P->I)",
    Admission:"T->Rule",Bundle:["Admission"],From:"(O->C)♀->♂(C->L)",
    To:"O->L",Wrong:"L->O",Request:"♂(From->((From♀->♂To)->To))",
    BadRequest:"♂(From->((From♀->♂Wrong)->Wrong))",Witness:"Admission♀->♂To",
  };
  // Generic source profile as in the existing F1 production witness.
  let cursor=F(at(157),at(158));
  const fresh6=()=>{cursor=startClose(cursor);return cursor;};
  const profile6={
    blockForm:fresh6(),bareForm:fresh6(),bindingForm:fresh6(),bundleForm:fresh6(),
    itemRole:fresh6(),bareValueRole:fresh6(),bindingNameRole:fresh6(),bindingValueRole:fresh6(),
    bundleAnchorRole:fresh6(),bundleBodyRole:fresh6(),
  };
  const grammar6=materializeNativeSyntaxGrammar(memory,b,{
    syntaxTag:fresh6(),markerSeed:fresh6(),rules:[
      {form:profile6.blockForm,fields:[{role:profile6.itemRole,target:"child",min:0,max:null}]},
      {form:profile6.bareForm,fields:[{role:profile6.bareValueRole,target:"carrier",min:1,max:1}]},
      {form:profile6.bindingForm,fields:[
        {role:profile6.bindingNameRole,target:"carrier",min:1,max:1},
        {role:profile6.bindingValueRole,target:"carrier",min:1,max:1}]},
      {form:profile6.bundleForm,fields:[
        {role:profile6.bundleAnchorRole,target:"carrier",min:1,max:1},
        {role:profile6.bundleBodyRole,target:"child",min:1,max:1}]},
    ],
  });
  const profileRoot6=materializeV015SourceAnetProfile(memory,profile6);
  const bytes6=new TextEncoder();
  const f6=compileV015DirectFormalSourceAnet(memory,b,grammar6,profileRoot6,bytes6.encode(formal6));
  const j6=compileV015DirectJsonSourceAnet(memory,b,grammar6,profileRoot6,bytes6.encode(JSON.stringify(json6)));
  same(f6.sourceAset,j6.sourceAset,"R6 actual FORMAL and JSON source identity");
  const den6=denoteV015ResolvedSourceAnet(memory,b,grammar6,profileRoot6,f6.sourceAset);
  same(den6.members.size,0,"R6 definitions alone do not authorize execution");
  const get6=(name:string):LinkHandle=>{
    const carrier=materializeV012StringAnum(memory,b,bytes6.encode(name)).anumLink;
    const key=materializeV015ContextualNamePath(memory,b,b.R,[carrier],true);
    const matches=den6.bindings.filter(item=>item.coordinate===null&&item.name===key);
    same(matches.length,1,"R6 exact selected source definition "+name);
    return matches[0]!.value;
  };
  same(get6("T"),theory,"R6 selected fixture theory coordinate");
  const bundle6=get6("Bundle"), admission6=get6("Admission");
  const from6=get6("From"), to6=get6("To"), wrong6=get6("Wrong");
  same(get6("Request"),nativeRequest(from6,to6),"R6 native request notation");
  same(get6("BadRequest"),nativeRequest(from6,wrong6),"R6 negative request notation");
  same(get6("Witness"),F(admission6,to6),"R6 exact witness notation");
  // Protected selection supplies the source-denoted bundle as one value.
  // R5 Gamma alone builds source and checking rules from it.
  const state6=publish5(initial5,bundle6);
  assertViews5(state6,bundle6,[admission6]);
  const direct6=step(selectedSource5(bundle6),
    structuralTheorySnapshot(memory,state6,selectedSource5(bundle6)).map(v=>v.admission),from6);
  same(direct6.matches,1,"R6 source transformation admitted");
  setSame(direct6.outputs,[to6],"R6 source Gamma result");
  const good6=query5(state6,bundle6,from6,to6,get6("Request"));
  setSame(good6.out,[get6("Witness")],"R6 native checker exact FORMAL witness");
  setSame(query5(state6,bundle6,from6,wrong6,get6("BadRequest")).out,[],
    "R6 false transformation has no support");
  console.log("MTS_R16_FORMAL_SPECIMEN=PASS_SCOPED FORMAL_JSON_SOURCE_IDENTITY=PASS"+
    " DEFINITION_IS_NOT_ADMISSION=PASS DIRECT_GAMMA=PASS NATIVE_CHECKER=PASS"+
    " WRONG_RESULT_NO_SUPPORT=PASS FULL_GENERATOR_FORMAL=OPEN FND07_FULL=OPEN");

}

ruleFormCheckResearch();
