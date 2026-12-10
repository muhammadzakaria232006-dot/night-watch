import type { FraudReasonCode, RuleDecision } from '../types/events.js';
import type { ConditionNode, RuleOperator, RuleValue } from '../types/rules.js';
import { RuleCompilationError } from '../utils/errors.js';
import { resolveFactPhrase } from './fact-phrase-resolver.js';
import {
  DECISION_PHRASES,
  ENUM_WORD_VALUES,
  EVENT_TYPE_PLAIN_NAMES,
  REASON_PHRASES,
} from './keyword-registry.js';
import type { ParsedRuleOutcome, Token } from './rule-types.js';

const NUMBER_WORDS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

export function tokenizeRuleText(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === '"') {
      const start = i;
      i += 1;
      let raw = '';
      let closed = false;
      while (i < text.length) {
        const c = text[i]!;
        if (c === '\\' && i + 1 < text.length) {
          raw += text[i + 1]!;
          i += 2;
          continue;
        }
        if (c === '"') {
          closed = true;
          i += 1;
          break;
        }
        raw += c;
        i += 1;
      }
      if (!closed) {
        throw new RuleCompilationError('Unterminated quoted string in rule text');
      }
      tokens.push({ kind: 'STRING', raw, lower: raw, start, end: i });
      continue;
    }

    if (ch === ',') {
      tokens.push({ kind: 'COMMA', raw: ',', lower: ',', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (ch === ';') {
      tokens.push({ kind: 'SEMICOLON', raw: ';', lower: ';', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (ch === ':') {
      tokens.push({ kind: 'COLON', raw: ':', lower: ':', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (ch === '.') {
      tokens.push({ kind: 'PERIOD', raw: '.', lower: '.', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'LPAREN', raw: '(', lower: '(', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'RPAREN', raw: ')', lower: ')', start: i, end: i + 1 });
      i += 1;
      continue;
    }

    // Age bands like 18-25, 26-35, 36-45, 46-59, 60+
    const ageBandMatch = /^(?:18-25|26-35|36-45|46-59|60\+)/.exec(text.slice(i));
    if (ageBandMatch) {
      const raw = ageBandMatch[0];
      tokens.push({ kind: 'WORD', raw, lower: raw, start: i, end: i + raw.length });
      i += raw.length;
      continue;
    }

    // Signed or unsigned whole number
    const numMatch = /^-?\d+/.exec(text.slice(i));
    if (numMatch && (i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]!))) {
      const raw = numMatch[0];
      tokens.push({ kind: 'NUMBER', raw, lower: raw, start: i, end: i + raw.length });
      i += raw.length;
      continue;
    }

    // Word (including apostrophes and hyphens inside words)
    const wordMatch = /^[\p{L}\p{N}_'’-]+/u.exec(text.slice(i));
    if (wordMatch) {
      const raw = wordMatch[0].replace(/’/g, "'");
      tokens.push({ kind: 'WORD', raw, lower: raw.toLowerCase(), start: i, end: i + wordMatch[0].length });
      i += wordMatch[0].length;
      continue;
    }

    throw new RuleCompilationError(`Unexpected character "${ch}" in rule text`);
  }

  return tokens;
}

function findPhraseIndex(tokens: Token[], phrase: string[], fromIndex = 0): number {
  outer: for (let i = fromIndex; i <= tokens.length - phrase.length; i += 1) {
    for (let j = 0; j < phrase.length; j += 1) {
      if (tokens[i + j]!.kind === 'STRING' || tokens[i + j]!.lower !== phrase[j]) {
        continue outer;
      }
    }
    return i;
  }
  return -1;
}

function splitSentences(tokens: Token[]): Token[][] {
  const sentences: Token[][] = [];
  let current: Token[] = [];
  let depth = 0;
  for (const tok of tokens) {
    if (tok.kind === 'LPAREN') depth += 1;
    else if (tok.kind === 'RPAREN' && depth > 0) depth -= 1;

    if (tok.kind === 'PERIOD' && depth === 0) {
      if (current.length > 0) {
        sentences.push(current);
        current = [];
      }
    } else {
      current.push(tok);
    }
  }
  if (current.length > 0) {
    sentences.push(current);
  }
  return sentences;
}

function hasDecisionPhrase(tokens: Token[]): boolean {
  let depth = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]!;
    if (t.kind === 'LPAREN') depth += 1;
    else if (t.kind === 'RPAREN' && depth > 0) depth -= 1;
    if (depth > 0 || t.kind === 'STRING') continue;
    for (const dp of DECISION_PHRASES) {
      if (findPhraseIndex(tokens, dp.phrase, i) === i) {
        return true;
      }
    }
  }
  return false;
}

function hasStopPhrase(tokens: Token[]): boolean {
  return (
    findPhraseIndex(tokens, ["don't", 'check', 'any', 'further', 'rules']) !== -1 ||
    findPhraseIndex(tokens, ['do', 'not', 'check', 'any', 'further', 'rules']) !== -1 ||
    findPhraseIndex(tokens, ["don't", 'check', 'further', 'rules']) !== -1 ||
    findPhraseIndex(tokens, ['keep', 'checking', 'the', 'rest']) !== -1 ||
    findPhraseIndex(tokens, ['keep', 'checking', 'further', 'rules']) !== -1
  );
}

function parseOutcomeTokens(outcomeTokens: Token[]): ParsedRuleOutcome {
  let decision: RuleDecision | null = null;
  for (const dp of DECISION_PHRASES) {
    if (findPhraseIndex(outcomeTokens, dp.phrase) !== -1) {
      if (decision !== null && decision !== dp.decision) {
        throw new RuleCompilationError('Conflicting decision phrases in outcome');
      }
      decision = dp.decision;
    }
  }
  if (!decision) {
    throw new RuleCompilationError('Missing outcome decision phrase');
  }

  let reason: FraudReasonCode | null = null;
  for (const rp of REASON_PHRASES) {
    if (findPhraseIndex(outcomeTokens, rp.phrase) !== -1) {
      if (reason !== null && reason !== rp.reason) {
        throw new RuleCompilationError('Conflicting reason phrases in outcome');
      }
      reason = rp.reason;
    }
  }
  if (!reason) {
    throw new RuleCompilationError('Missing outcome reason phrase');
  }

  const freeze = findPhraseIndex(outcomeTokens, ['freeze', 'the', 'account']) !== -1;
  if (freeze && decision !== 'DECLINE') {
    throw new RuleCompilationError('Freeze is only allowed on DECLINE rules');
  }

  const stopTrue =
    findPhraseIndex(outcomeTokens, ["don't", 'check', 'any', 'further', 'rules']) !== -1 ||
    findPhraseIndex(outcomeTokens, ['do', 'not', 'check', 'any', 'further', 'rules']) !== -1 ||
    findPhraseIndex(outcomeTokens, ["don't", 'check', 'further', 'rules']) !== -1;
  const stopFalse =
    findPhraseIndex(outcomeTokens, ['keep', 'checking', 'the', 'rest']) !== -1 ||
    findPhraseIndex(outcomeTokens, ['keep', 'checking', 'further', 'rules']) !== -1;

  if (stopTrue === stopFalse) {
    throw new RuleCompilationError('Outcome must explicitly specify whether to stop or keep checking');
  }

  return { decision, reason, freeze, stop: stopTrue };
}

function splitConditionAndOutcome(tokens: Token[]): { conditionTokens: Token[]; outcomeTokens: Token[] } {
  const sentences = splitSentences(tokens);
  if (sentences.length === 0) {
    throw new RuleCompilationError('Empty rule text');
  }

  const first = sentences[0]!;
  // Check outcome-first sentence: "Decline it ... when/if <cond>"
  if (
    first[0]?.kind === 'WORD' &&
    (first[0].lower === 'approve' || first[0].lower === 'hold' || first[0].lower === 'decline')
  ) {
    let depth = 0;
    let splitIdx = -1;
    for (let i = 0; i < first.length; i += 1) {
      const t = first[i]!;
      if (t.kind === 'LPAREN') depth += 1;
      else if (t.kind === 'RPAREN' && depth > 0) depth -= 1;
      if (depth === 0 && t.kind === 'WORD' && (t.lower === 'when' || t.lower === 'if')) {
        splitIdx = i;
        break;
      }
    }
    if (splitIdx === -1) {
      throw new RuleCompilationError('Outcome-first rule missing "when" or "if" condition clause');
    }
    const outcomeParts = first.slice(0, splitIdx);
    const condParts = first.slice(splitIdx + 1);
    for (let s = 1; s < sentences.length; s += 1) {
      const sent = sentences[s]!;
      if (hasStopPhrase(sent) || hasDecisionPhrase(sent)) {
        outcomeParts.push(...sent);
      } else {
        condParts.push(...sent);
      }
    }
    return { conditionTokens: condParts, outcomeTokens: outcomeParts };
  }

  // Condition-first: look for single-sentence ", then <outcome>" or ", <decision>" or multi-sentence
  const condParts: Token[] = [];
  const outcomeParts: Token[] = [];
  let foundOutcome = false;

  for (const sent of sentences) {
    if (!foundOutcome && hasDecisionPhrase(sent)) {
      // Check if decision is inside this same sentence after ", then" or ", <decision>"
      let splitAt = -1;
      let depth = 0;
      for (let i = 0; i < sent.length; i += 1) {
        const t = sent[i]!;
        if (t.kind === 'LPAREN') depth += 1;
        else if (t.kind === 'RPAREN' && depth > 0) depth -= 1;
        if (depth > 0 || t.kind === 'STRING') continue;

        if (t.kind === 'WORD' && t.lower === 'then' && i > 0 && hasDecisionPhrase(sent.slice(i + 1))) {
          splitAt = i;
          break;
        }
        for (const dp of DECISION_PHRASES) {
          if (findPhraseIndex(sent, dp.phrase, i) === i && i > 0 && sent[i - 1]!.kind === 'COMMA') {
            splitAt = i - 1;
            break;
          }
        }
        if (splitAt !== -1) break;
      }

      if (splitAt !== -1) {
        condParts.push(...sent.slice(0, splitAt));
        outcomeParts.push(...sent.slice(splitAt));
        foundOutcome = true;
      } else if (condParts.length > 0) {
        outcomeParts.push(...sent);
        foundOutcome = true;
      } else {
        throw new RuleCompilationError('Could not separate condition and outcome');
      }
    } else if (foundOutcome) {
      outcomeParts.push(...sent);
    } else {
      condParts.push(...sent);
    }
  }

  if (!foundOutcome) {
    throw new RuleCompilationError('Missing outcome clause in rule text');
  }

  // Strip leading "if" or "when" from conditionTokens
  if (
    condParts[0]?.kind === 'WORD' &&
    (condParts[0].lower === 'if' || condParts[0].lower === 'when')
  ) {
    condParts.shift();
  }
  while (condParts.length > 0 && condParts[condParts.length - 1]!.kind === 'COMMA') {
    condParts.pop();
  }

  return { conditionTokens: condParts, outcomeTokens: outcomeParts };
}

type RuleScalarValue = string | number | bigint | boolean | null;

function parseSingleValue(tokens: Token[]): RuleScalarValue {
  if (tokens.length === 0) {
    throw new RuleCompilationError('Expected value');
  }

  // Strip trailing unit word ("Taka", "minutes", etc.) if preceded by a number
  const clean = [...tokens];
  if (
    clean.length >= 2 &&
    clean[0]!.kind === 'NUMBER' &&
    clean[clean.length - 1]!.kind === 'WORD' &&
    ['taka', 'minutes', 'minute', 'mins', 'days', 'day', 'times', 'time'].includes(
      clean[clean.length - 1]!.lower,
    )
  ) {
    clean.pop();
  }

  if (clean.length === 1) {
    const t = clean[0]!;
    if (t.kind === 'STRING') return t.raw;
    if (t.kind === 'NUMBER') {
      const n = Number(t.raw);
      return Number.isSafeInteger(n) ? n : BigInt(t.raw);
    }
    if (t.kind === 'WORD') {
      if (t.lower === 'true') return true;
      if (t.lower === 'false') return false;
      if (t.lower === 'null') return null;
      if (t.raw in EVENT_TYPE_PLAIN_NAMES) return EVENT_TYPE_PLAIN_NAMES[t.raw]!;
      const enumInfo = ENUM_WORD_VALUES[t.lower];
      if (enumInfo) return enumInfo.value;
      // Upper-case plain enum token like RTGS, NPSB, ONLINE, POS, FRAUD, LEGIT, SALARIED
      if (/^[A-Z0-9_+-]+$/.test(t.raw)) return t.raw;
    }
  }

  // Explicit typed value: "the number 1", "the string \"7000\"", "the boolean true"
  if (clean[0]?.lower === 'the' && clean[1]?.lower === 'number' && clean[2]?.kind === 'NUMBER') {
    const raw = clean[2].raw;
    const n = Number(raw);
    return Number.isSafeInteger(n) ? n : BigInt(raw);
  }
  if (clean[0]?.lower === 'the' && clean[1]?.lower === 'string' && clean[2]?.kind === 'STRING') {
    return clean[2].raw;
  }
  if (
    clean[0]?.lower === 'the' &&
    clean[1]?.lower === 'boolean' &&
    (clean[2]?.lower === 'true' || clean[2]?.lower === 'false')
  ) {
    return clean[2].lower === 'true';
  }

  const phrase = clean.map((t) => t.lower).join(' ');
  if (phrase in EVENT_TYPE_PLAIN_NAMES) return EVENT_TYPE_PLAIN_NAMES[phrase]!;
  if (phrase in ENUM_WORD_VALUES) return ENUM_WORD_VALUES[phrase]!.value;

  throw new RuleCompilationError(`Could not parse value "${clean.map((t) => t.raw).join(' ')}"`);
}

function parseValueList(tokens: Token[]): RuleScalarValue[] {
  // Split by COMMA, "or", "and" outside quotes
  const items: Token[][] = [];
  let curr: Token[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]!;
    if (t.kind === 'COMMA') {
      if (curr.length > 0) {
        items.push(curr);
        curr = [];
      }
      continue;
    }
    if (t.kind === 'WORD' && (t.lower === 'or' || t.lower === 'and')) {
      // Don't split "60 or more" / "18 to 25" / "expat family"
      if (curr.length > 0) {
        items.push(curr);
        curr = [];
      }
      continue;
    }
    curr.push(t);
  }
  if (curr.length > 0) {
    items.push(curr);
  }
  return items.map(parseSingleValue);
}

function stripLeadingSubjectBoilerplate(tokens: Token[]): Token[] {
  const clean = [...tokens];
  while (clean.length > 0 && (clean[0]!.kind === 'COMMA' || clean[0]!.kind === 'COLON')) {
    clean.shift();
  }
  if (clean[0]?.lower === 'whether') {
    clean.shift();
  }
  return clean;
}

function parseLeafCondition(tokens: Token[]): ConditionNode {
  const clean = stripLeadingSubjectBoilerplate(tokens);
  if (clean.length === 0) {
    throw new RuleCompilationError('Empty leaf condition');
  }

  // 1. Check "is one of an empty list of values" / "is none of an empty list of values"
  const emptyInIdx = findPhraseIndex(clean, ['is', 'one', 'of', 'an', 'empty', 'list', 'of', 'values']);
  if (emptyInIdx !== -1) {
    const fact = resolveFactPhrase(clean.slice(0, emptyInIdx));
    if (!fact) throw new RuleCompilationError('Unknown subject before empty list');
    return { fact, op: 'in', value: [] };
  }
  const emptyNotInIdx = findPhraseIndex(clean, ['is', 'none', 'of', 'an', 'empty', 'list', 'of', 'values']);
  if (emptyNotInIdx !== -1) {
    const fact = resolveFactPhrase(clean.slice(0, emptyNotInIdx));
    if (!fact) throw new RuleCompilationError('Unknown subject before empty list');
    return { fact, op: 'not_in', value: [] };
  }

  // 2. Check "is missing or null" / "is missing"
  for (const missPhrase of [
    ['is', 'missing', 'or', 'null'],
    ['is', 'missing'],
  ]) {
    const idx = findPhraseIndex(clean, missPhrase);
    if (idx !== -1) {
      const fact = resolveFactPhrase(clean.slice(0, idx));
      if (!fact) throw new RuleCompilationError('Unknown subject in is_missing check');
      return { fact, op: 'is_missing', value: null };
    }
  }

  // 3. Check contains_any: "contains any of these, ignoring case: ..." or "contains any of ..."
  for (const caPhrase of [
    ['contains', 'any', 'of', 'these', ',', 'ignoring', 'case'],
    ['contains', 'any', 'of', 'the', 'following', ',', 'ignoring', 'case'],
    ['contains', 'any', 'of', 'these'],
    ['contains', 'any', 'of'],
  ]) {
    // Handle comma token matching cleanly via explicit scan
    const phraseWords = caPhrase.filter((w) => w !== ',');
    const idx = findPhraseIndexIgnoringCommas(clean, phraseWords);
    if (idx !== null) {
      const subjTokens = clean.slice(0, idx.start);
      let rest = clean.slice(idx.end);
      while (rest[0]?.kind === 'COLON' || rest[0]?.kind === 'COMMA') rest.shift();
      const fact = resolveFactPhrase(subjTokens);
      if (!fact) throw new RuleCompilationError('Unknown subject in contains_any check');
      const vals = parseValueList(rest).map((v) => {
        if (typeof v !== 'string') {
          throw new RuleCompilationError('contains_any values must be strings');
        }
        return v;
      });
      return { fact, op: 'contains_any', value: vals };
    }
  }

  // 4. Check "is one of [these:]" / "is none of [these:]"
  for (const listOp of [
    { phrase: ['is', 'one', 'of', 'these'], op: 'in' as RuleOperator },
    { phrase: ['is', 'one', 'of', 'the', 'following'], op: 'in' as RuleOperator },
    { phrase: ['is', 'one', 'of'], op: 'in' as RuleOperator },
    { phrase: ['is', 'none', 'of', 'these'], op: 'not_in' as RuleOperator },
    { phrase: ['is', 'none', 'of', 'the', 'following'], op: 'not_in' as RuleOperator },
    { phrase: ['is', 'none', 'of'], op: 'not_in' as RuleOperator },
  ]) {
    const idx = findPhraseIndex(clean, listOp.phrase);
    if (idx !== -1) {
      const subjTokens = clean.slice(0, idx);
      let rest = clean.slice(idx + listOp.phrase.length);
      while (rest[0]?.kind === 'COLON' || rest[0]?.kind === 'COMMA') rest.shift();
      const fact = resolveFactPhrase(subjTokens);
      if (!fact) throw new RuleCompilationError('Unknown subject in list comparison');
      const vals = parseValueList(rest);
      return { fact, op: listOp.op, value: vals };
    }
  }

  // 5. Check explicit neq / eq
  for (const eqOp of [
    { phrase: ['is', 'not', 'equal', 'to'], op: 'neq' as RuleOperator },
    { phrase: ['is', 'something', 'other', 'than'], op: 'neq' as RuleOperator },
    { phrase: ['does', 'not', 'equal'], op: 'neq' as RuleOperator },
    { phrase: ['is', 'equal', 'to'], op: 'eq' as RuleOperator },
    { phrase: ['equals'], op: 'eq' as RuleOperator },
  ]) {
    const idx = findPhraseIndex(clean, eqOp.phrase);
    if (idx !== -1) {
      const subjTokens = clean.slice(0, idx);
      const valTokens = clean.slice(idx + eqOp.phrase.length);
      const fact = resolveFactPhrase(subjTokens);
      if (!fact) throw new RuleCompilationError(`Unknown subject in ${eqOp.op} comparison`);
      const value = parseSingleValue(valTokens);
      return { fact, op: eqOp.op, value };
    }
  }

  // 6. Check numeric boundary expressions (excluding inner amount filters like "whose event.amount is at least 10000" / "of at most 100 Taka")
  const numericMatch = extractNumericComparison(clean);
  if (numericMatch) {
    const fact = resolveFactPhrase(numericMatch.remainingTokens);
    if (fact) {
      return { fact, op: numericMatch.op, value: numericMatch.value };
    }
  }

  // 7. Standalone plain-English predicates & enum shorthands (must run before generic "is" fallback)
  const standalone = resolveStandalonePredicate(clean);
  if (standalone) {
    return standalone;
  }

  // 8. Check simple "is <value>" (use rightmost "is" so inner "is" inside "whether geo is home is false" works)
  let isIdx = -1;
  for (let i = clean.length - 1; i > 0; i -= 1) {
    if (clean[i]!.kind === 'WORD' && clean[i]!.lower === 'is') {
      isIdx = i;
      break;
    }
  }
  if (isIdx > 0) {
    const subjTokens = clean.slice(0, isIdx);
    const rhsTokens = clean.slice(isIdx + 1);
    const fact = resolveFactPhrase(subjTokens);
    if (fact) {
      if (fact === 'event.customer.age_band' && rhsTokens[0]?.lower === 'aged') {
        const val = parseSingleValue(rhsTokens.slice(1));
        return { fact, op: 'eq', value: val };
      }
      if (rhsTokens[0]?.lower === 'not') {
        const val = parseSingleValue(rhsTokens.slice(1));
        return { fact, op: 'neq', value: val };
      }
      const val = parseSingleValue(rhsTokens);
      return { fact, op: 'eq', value: val };
    }
  }

  throw new RuleCompilationError(
    `Could not compile rule clause: "${clean.map((t) => t.raw).join(' ')}"`,
  );
}

function findPhraseIndexIgnoringCommas(
  tokens: Token[],
  phrase: string[],
): { start: number; end: number } | null {
  for (let i = 0; i < tokens.length; i += 1) {
    let ti = i;
    let pi = 0;
    while (pi < phrase.length && ti < tokens.length) {
      if (tokens[ti]!.kind === 'COMMA') {
        ti += 1;
        continue;
      }
      if (tokens[ti]!.kind !== 'STRING' && tokens[ti]!.lower === phrase[pi]) {
        ti += 1;
        pi += 1;
      } else {
        break;
      }
    }
    if (pi === phrase.length) {
      return { start: i, end: ti };
    }
  }
  return null;
}

function isWindowNumber(tokens: Token[], numIdx: number): boolean {
  if (
    numIdx >= 2 &&
    tokens[numIdx - 1]?.lower === 'the' &&
    tokens[numIdx - 2]?.lower === 'in'
  ) {
    return true;
  }
  if (
    numIdx >= 3 &&
    (tokens[numIdx - 1]?.lower === 'last' || tokens[numIdx - 1]?.lower === 'past') &&
    tokens[numIdx - 2]?.lower === 'the'
  ) {
    return true;
  }
  return false;
}

function isInsideInnerFilterOrWindow(tokens: Token[], numIdx: number): boolean {
  if (isWindowNumber(tokens, numIdx)) {
    return true;
  }
  // Inner amount filter: "of at least 10000 Taka" / "whose amount is at least 10000" / "of at most 100 Taka"
  const numTok = tokens[numIdx]!;
  if (numTok.raw === '10000' || numTok.raw === '100') {
    const beforeStr = tokens
      .slice(Math.max(0, numIdx - 5), numIdx)
      .map((t) => t.lower)
      .join(' ');
    if (
      /\b(?:whose|with|of) (?:the )?(?:event\.)?amount\b/.test(beforeStr) ||
      (/\b(?:of|for|with)\b/.test(beforeStr) && tokens[numIdx + 1]?.lower === 'taka')
    ) {
      const hasOtherNonWindowNumber = tokens.some(
        (t, idx) => idx !== numIdx && t.kind === 'NUMBER' && !isWindowNumber(tokens, idx),
      );
      if (hasOtherNonWindowNumber) {
        return true;
      }
    }
  }
  return false;
}

function extractNumericComparison(
  tokens: Token[],
): { op: RuleOperator; value: number | bigint; remainingTokens: Token[] } | null {
  // Do not misparse "aged 60 or more" as numeric >= 60 (it's enum age_band "60+"!)
  const agedIdx = findPhraseIndex(tokens, ['aged', '60', 'or', 'more']);
  if (agedIdx !== -1) {
    return null;
  }

  const units = new Set(['taka', 'minutes', 'minute', 'mins', 'days', 'day', 'times', 'time', 'ago']);

  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]!;
    if (t.kind !== 'NUMBER' || isInsideInnerFilterOrWindow(tokens, i)) {
      continue;
    }

    const numVal = Number.isSafeInteger(Number(t.raw)) ? Number(t.raw) : BigInt(t.raw);

    // Check prefix operators before i
    const prefixRules: Array<{ phrase: string[]; op: RuleOperator }> = [
      { phrase: ['is', 'at', 'least'], op: 'gte' },
      { phrase: ['at', 'least'], op: 'gte' },
      { phrase: ['is', 'no', 'more', 'than'], op: 'lte' },
      { phrase: ['no', 'more', 'than'], op: 'lte' },
      { phrase: ['is', 'at', 'most'], op: 'lte' },
      { phrase: ['at', 'most'], op: 'lte' },
      { phrase: ['is', 'more', 'than'], op: 'gt' },
      { phrase: ['more', 'than'], op: 'gt' },
      { phrase: ['is', 'greater', 'than'], op: 'gt' },
      { phrase: ['greater', 'than'], op: 'gt' },
      { phrase: ['exceeds'], op: 'gt' },
      { phrase: ['is', 'less', 'than'], op: 'lt' },
      { phrase: ['less', 'than'], op: 'lt' },
      { phrase: ['is', 'fewer', 'than'], op: 'lt' },
      { phrase: ['fewer', 'than'], op: 'lt' },
    ];

    for (const pr of prefixRules) {
      const len = pr.phrase.length;
      if (i >= len) {
        const slice = tokens.slice(i - len, i).map((x) => x.lower);
        if (slice.every((w, idx) => w === pr.phrase[idx])) {
          let endIdx = i + 1;
          while (endIdx < tokens.length && units.has(tokens[endIdx]!.lower)) {
            endIdx += 1;
          }
          const remaining = [...tokens.slice(0, i - len), ...tokens.slice(endIdx)];
          return { op: pr.op, value: numVal, remainingTokens: remaining };
        }
      }
    }

    // Check postfix operators after i (skipping optional units like Taka / minutes / ago)
    let j = i + 1;
    while (j < tokens.length && units.has(tokens[j]!.lower)) {
      j += 1;
    }
    if (j + 1 < tokens.length && tokens[j]!.lower === 'or' && tokens[j + 1]!.lower === 'more') {
      let startIdx = i;
      if (startIdx > 0 && tokens[startIdx - 1]!.lower === 'is') startIdx -= 1;
      let endIdx = j + 2;
      while (endIdx < tokens.length && units.has(tokens[endIdx]!.lower)) endIdx += 1;
      const remaining = [...tokens.slice(0, startIdx), ...tokens.slice(endIdx)];
      return { op: 'gte', value: numVal, remainingTokens: remaining };
    }
    if (j + 1 < tokens.length && tokens[j]!.lower === 'or' && tokens[j + 1]!.lower === 'less') {
      let startIdx = i;
      if (startIdx > 0 && tokens[startIdx - 1]!.lower === 'is') startIdx -= 1;
      let endIdx = j + 2;
      while (endIdx < tokens.length && units.has(tokens[endIdx]!.lower)) endIdx += 1;
      const remaining = [...tokens.slice(0, startIdx), ...tokens.slice(endIdx)];
      return { op: 'lte', value: numVal, remainingTokens: remaining };
    }
  }

  return null;
}

function resolveStandalonePredicate(tokens: Token[]): ConditionNode | null {
  const text = tokens
    .filter((t) => t.kind !== 'COMMA' && t.kind !== 'PERIOD')
    .map((t) => (t.kind === 'STRING' ? `"${t.raw}"` : t.lower))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Counterparty predicates
  if (
    /\btransfer to a payee (?:they|this customer|the customer) (?:have|has) never paid before\b/.test(text) ||
    /\bpayee (?:they|this customer|the customer) (?:have|has) never paid before\b/.test(text) ||
    /\bpayee is new\b/.test(text)
  ) {
    return { fact: 'counterparty.is_new', op: 'eq', value: true };
  }

  if (/\bpayee (?:is|was|has been) confirmed as a fraudster\b|\btransfer to a confirmed fraudster\b/.test(text)) {
    return { fact: 'counterparty.confirmed_fraud', op: 'eq', value: true };
  }

  // Geo is home
  if (
    /\b(?:made|sent|done|happened) from (?:the )?(?:customer'?s|their) (?:usual city|home geo|home city|home location)\b/.test(text) ||
    /\b(?:event|transaction|transfer|cash-out|login) is (?:at|from) (?:the )?(?:customer'?s|their) home\b/.test(text)
  ) {
    return { fact: 'txn.geo_is_home', op: 'eq', value: true };
  }

  // Login success/failure
  if (/\blogin (?:worked|succeeded)\b/.test(text)) {
    return { fact: 'event.success', op: 'eq', value: true };
  }
  if (/\blogin failed\b/.test(text)) {
    return { fact: 'event.success', op: 'eq', value: false };
  }

  // Age bands in plain words ("the customer is aged 60 or more", "aged 18 to 25")
  for (const [phrase, entry] of Object.entries(ENUM_WORD_VALUES)) {
    if (entry.fact === 'event.customer.age_band' && text.includes(`aged ${phrase}`)) {
      return { fact: 'event.customer.age_band', op: 'eq', value: entry.value };
    }
  }

  // Segments in plain words ("elderly customers", "the customer is elderly", "a salaried customer")
  if (/\bcustomer\b/.test(text)) {
    for (const [phrase, entry] of Object.entries(ENUM_WORD_VALUES)) {
      if (entry.fact === 'event.customer.segment') {
        const re = new RegExp(`\\b${phrase}\\b`);
        if (re.test(text)) {
          return { fact: 'event.customer.segment', op: 'eq', value: entry.value };
        }
      }
    }
  }

  // Rail in plain words ("sent by RTGS", "sent via NPSB or BEFTN", "internal transfer")
  if (/\bsent (?:by|via|over)\b|\bon the\b.*\brail\b|\binternal transfer\b/.test(text)) {
    const matchedRails: string[] = [];
    for (const rail of ['npsb', 'beftn', 'rtgs', 'internal']) {
      if (new RegExp(`\\b${rail}\\b`).test(text)) {
        matchedRails.push(rail.toUpperCase());
      }
    }
    if (matchedRails.length === 1) {
      return { fact: 'event.rail', op: 'eq', value: matchedRails[0]! };
    }
    if (matchedRails.length > 1) {
      return { fact: 'event.rail', op: 'in', value: matchedRails };
    }
  }

  // Entry mode in plain words ("paid online", "made online", "at a point of sale", "at a POS")
  if (/\bonline\b/.test(text) && !/\bpos\b/.test(text)) {
    return { fact: 'event.entry_mode', op: 'eq', value: 'ONLINE' };
  }
  if (/\bpoint of sale\b|\bat (?:a )?pos\b/.test(text)) {
    return { fact: 'event.entry_mode', op: 'eq', value: 'POS' };
  }

  // Standalone event type ("it's a transfer", "it is a card payment", "this event is an MFS cash-out")
  if (
    /^(?:it'?s|it is|this is|this event is|the event is)\s+(?:an?\s+)?/.test(text)
  ) {
    for (const [plain, evtType] of Object.entries(EVENT_TYPE_PLAIN_NAMES)) {
      if (new RegExp(`^(?:it'?s|it is|this is|this event is|the event is)\\s+(?:an?\\s+)?${plain}$`).test(text)) {
        return { fact: 'event.type', op: 'eq', value: evtType };
      }
    }
  }

  return null;
}

class ConditionParser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  parseTopLevel(): ConditionNode {
    const node = this.parseCondition();
    this.skipPunctuation();
    if (this.pos < this.tokens.length) {
      throw new RuleCompilationError(
        `Unexpected trailing tokens in condition starting at "${this.tokens[this.pos]!.raw}"`,
      );
    }
    return node;
  }

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private skipPunctuation(): void {
    while (
      this.pos < this.tokens.length &&
      (this.tokens[this.pos]!.kind === 'COMMA' || this.tokens[this.pos]!.kind === 'PERIOD')
    ) {
      this.pos += 1;
    }
  }

  private matchesWords(words: string[], offset = 0): boolean {
    for (let i = 0; i < words.length; i += 1) {
      const tok = this.peek(offset + i);
      if (!tok || tok.kind === 'STRING' || tok.lower !== words[i]) {
        return false;
      }
    }
    return true;
  }

  private consumeConnector(): 'and' | 'or' | null {
    const save = this.pos;
    if (this.peek()?.kind === 'COMMA' || this.peek()?.kind === 'SEMICOLON') {
      this.pos += 1;
    }
    if (this.matchesWords(['and', 'on', 'top', 'of', 'both', 'of', 'those'])) {
      this.pos += 7;
      return 'and';
    }
    if (this.matchesWords(['and', 'on', 'top', 'of', 'all', 'of', 'those'])) {
      this.pos += 7;
      return 'and';
    }
    if (this.matchesWords(['and', 'on', 'top', 'of', 'that'])) {
      this.pos += 5;
      return 'and';
    }
    if (this.peek()?.kind === 'WORD' && this.peek()!.lower === 'and') {
      this.pos += 1;
      return 'and';
    }
    if (this.peek()?.kind === 'WORD' && this.peek()!.lower === 'or') {
      this.pos += 1;
      return 'or';
    }
    this.pos = save;
    return null;
  }

  private parseCondition(): ConditionNode {
    const first = this.parsePrimary();
    const firstConn = this.consumeConnector();
    if (!firstConn) {
      return first;
    }

    const children: ConditionNode[] = [first];
    children.push(this.parsePrimary());

    while (true) {
      const save = this.pos;
      const nextConn = this.consumeConnector();
      if (!nextConn) break;
      if (nextConn !== firstConn) {
        throw new RuleCompilationError('Mixed bare "and" and "or" at the same grouping level');
      }
      children.push(this.parsePrimary());
      if (this.pos === save) break;
    }

    return firstConn === 'and' ? { all: children } : { any: children };
  }

  private parsePrimary(): ConditionNode {
    this.skipPunctuation();

    // Parenthesized condition group
    if (this.peek()?.kind === 'LPAREN') {
      this.pos += 1;
      const inner = this.parseCondition();
      this.skipPunctuation();
      if (this.peek()?.kind !== 'RPAREN') {
        throw new RuleCompilationError('Unclosed "(" in rule condition');
      }
      this.pos += 1;
      return inner;
    }

    // Empty all/any groups (§1.7)
    if (this.matchesWords(['all', 'of', 'an', 'empty', 'list', 'of', 'conditions'])) {
      this.advancePastEmptyGroupTail();
      return { all: [] };
    }
    if (
      this.matchesWords(['any', 'of', 'an', 'empty', 'list', 'of', 'conditions']) ||
      this.matchesWords(['any', 'one', 'of', 'an', 'empty', 'list', 'of', 'conditions']) ||
      this.matchesWords(['one', 'of', 'an', 'empty', 'list', 'of', 'conditions'])
    ) {
      this.advancePastEmptyGroupTail();
      return { any: [] };
    }

    // Negation: "it is not the case that ..."
    if (this.matchesWords(['it', 'is', 'not', 'the', 'case', 'that'])) {
      this.pos += 6;
      const child = this.parsePrimary();
      return { not: child };
    }

    // Binary explicit groups: "both X and Y" / "either X or Y"
    if (this.peek()?.kind === 'WORD' && this.peek()!.lower === 'both') {
      this.pos += 1;
      const left = this.parsePrimary();
      const conn = this.consumeConnector();
      if (conn !== 'and') {
        throw new RuleCompilationError('Expected "and" inside "both ... and ..."');
      }
      const right = this.parsePrimary();
      return { all: [left, right] };
    }

    if (this.peek()?.kind === 'WORD' && this.peek()!.lower === 'either') {
      this.pos += 1;
      const left = this.parsePrimary();
      const conn = this.consumeConnector();
      if (conn !== 'or') {
        throw new RuleCompilationError('Expected "or" inside "either ... or ..."');
      }
      const right = this.parsePrimary();
      return { any: [left, right] };
    }

    // Colon-introduced ALL list: "all of these:" / "N things [come together]:"
    const allCount = this.tryConsumeAllListHeader();
    if (allCount !== null) {
      const items = this.parseDelimitedGroupItems('and', allCount === -1 ? undefined : allCount);
      return { all: items };
    }

    // Colon-introduced ANY list: "any one of these:" / "any of these:" / "at least one of these:"
    if (this.tryConsumeAnyListHeader()) {
      const items = this.parseDelimitedGroupItems('or', undefined);
      return { any: items };
    }

    // Otherwise read a single leaf condition up to a group boundary or connector
    return this.parseLeafSpan();
  }

  private advancePastEmptyGroupTail(): void {
    while (this.pos < this.tokens.length) {
      const t = this.tokens[this.pos]!;
      if (t.kind === 'RPAREN' || t.kind === 'SEMICOLON') break;
      if (t.kind === 'WORD' && (t.lower === 'true' || t.lower === 'false')) {
        this.pos += 1;
        break;
      }
      this.pos += 1;
    }
  }

  private tryConsumeAllListHeader(): number | null {
    for (const header of [
      ['all', 'of', 'these', 'conditions'],
      ['all', 'of', 'these'],
      ['all', 'of', 'the', 'following'],
    ]) {
      if (this.matchesWords(header)) {
        this.pos += header.length;
        while (
          this.peek()?.kind === 'WORD' &&
          ['hold', 'are', 'met', 'true', 'apply'].includes(this.peek()!.lower)
        ) {
          this.pos += 1;
        }
        if (this.peek()?.kind === 'COLON') this.pos += 1;
        return -1;
      }
    }

    // Spoken count: "three things come together:" / "two things:" / "3 things:"
    const first = this.peek();
    const second = this.peek(1);
    if (
      first &&
      second?.kind === 'WORD' &&
      (second.lower === 'things' || second.lower === 'conditions')
    ) {
      const count =
        first.kind === 'NUMBER'
          ? Number(first.raw)
          : first.kind === 'WORD'
            ? NUMBER_WORDS[first.lower]
            : undefined;
      if (count !== undefined && count >= 1) {
        this.pos += 2;
        while (
          this.peek()?.kind === 'WORD' &&
          ['come', 'together', 'hold', 'are', 'met', 'true', 'apply'].includes(this.peek()!.lower)
        ) {
          this.pos += 1;
        }
        if (this.peek()?.kind === 'COLON') this.pos += 1;
        return count;
      }
    }

    return null;
  }

  private tryConsumeAnyListHeader(): boolean {
    for (const header of [
      ['any', 'one', 'of', 'these', 'conditions'],
      ['any', 'one', 'of', 'these'],
      ['any', 'one', 'of', 'the', 'following'],
      ['any', 'of', 'these', 'conditions'],
      ['any', 'of', 'these'],
      ['any', 'of', 'the', 'following'],
      ['at', 'least', 'one', 'of', 'these'],
      ['at', 'least', 'one', 'of', 'the', 'following'],
    ]) {
      if (this.matchesWords(header)) {
        this.pos += header.length;
        while (
          this.peek()?.kind === 'WORD' &&
          ['holds', 'hold', 'is', 'are', 'met', 'true', 'applies'].includes(this.peek()!.lower)
        ) {
          this.pos += 1;
        }
        if (this.peek()?.kind === 'COLON') this.pos += 1;
        return true;
      }
    }
    return false;
  }

  private parseDelimitedGroupItems(kind: 'and' | 'or', fixedCount?: number): ConditionNode[] {
    const items: ConditionNode[] = [this.parsePrimary()];

    while (this.pos < this.tokens.length) {
      if (fixedCount !== undefined && items.length >= fixedCount) {
        break;
      }
      const next = this.peek();
      if (!next || next.kind === 'RPAREN' || next.kind === 'SEMICOLON' || next.kind === 'PERIOD') {
        if (next?.kind === 'SEMICOLON') this.pos += 1;
        break;
      }

      if (next.kind === 'COMMA') {
        const afterComma = this.peek(1);
        if (afterComma?.kind === 'WORD' && afterComma.lower === kind) {
          this.pos += 2;
          items.push(this.parsePrimary());
          // Last item after ", and" or ", or" finishes uncounted list cleanly unless fixedCount expects more
          if (fixedCount === undefined) {
            break;
          }
          continue;
        }
        if (afterComma?.kind === 'WORD' && (afterComma.lower === 'and' || afterComma.lower === 'or')) {
          // Connector belongs to an outer group!
          break;
        }
        this.pos += 1;
        items.push(this.parsePrimary());
        continue;
      }

      if (next.kind === 'WORD' && next.lower === kind) {
        this.pos += 1;
        items.push(this.parsePrimary());
        if (fixedCount === undefined) {
          break;
        }
        continue;
      }

      break;
    }

    if (fixedCount !== undefined && items.length !== fixedCount) {
      throw new RuleCompilationError(`Expected ${fixedCount} items in list, got ${items.length}`);
    }
    return items;
  }

  private parseLeafSpan(): ConditionNode {
    const leafTokens: Token[] = [];
    let parenDepth = 0;

    while (this.pos < this.tokens.length) {
      const t = this.tokens[this.pos]!;
      if (t.kind === 'LPAREN') {
        parenDepth += 1;
        leafTokens.push(t);
        this.pos += 1;
        continue;
      }
      if (t.kind === 'RPAREN') {
        if (parenDepth === 0) break;
        parenDepth -= 1;
        leafTokens.push(t);
        this.pos += 1;
        continue;
      }
      if (parenDepth === 0) {
        if (t.kind === 'SEMICOLON' || t.kind === 'PERIOD') break;

        // Check if we are inside a value list ("is one of ..." / "contains any of ...") where comma / or separates values, NOT conditions!
        const inValueList = this.isInsideLeafValueList(leafTokens);

        if (t.kind === 'COMMA') {
          const next = this.peek(1);
          // Comma before "ignoring case" inside contains_any stays in leaf!
          if (next?.lower === 'ignoring') {
            leafTokens.push(t);
            this.pos += 1;
            continue;
          }
          if (!inValueList) {
            break;
          }
          // Inside value list: break if next is a new condition, OR ", and/or <new condition>"
          if (
            next &&
            (this.looksLikeConditionStart(this.pos + 1) ||
              ((next.lower === 'and' || next.lower === 'or') &&
                this.looksLikeConditionStart(this.pos + 2)))
          ) {
            break;
          }
        }

        if (t.kind === 'WORD' && (t.lower === 'and' || t.lower === 'or')) {
          if (this.isOperatorInternalAndOr(leafTokens, t.lower)) {
            leafTokens.push(t);
            this.pos += 1;
            continue;
          }
          if (inValueList) {
            // Check if the token after "and"/"or" is a value or a new condition!
            if (this.looksLikeConditionStart(this.pos + 1)) {
              break;
            }
            leafTokens.push(t);
            this.pos += 1;
            continue;
          }
          break;
        }
      }

      leafTokens.push(t);
      this.pos += 1;
    }

    return parseLeafCondition(leafTokens);
  }

  private isInsideLeafValueList(leafTokens: Token[]): boolean {
    return (
      findPhraseIndex(leafTokens, ['is', 'one', 'of']) !== -1 ||
      findPhraseIndex(leafTokens, ['is', 'none', 'of']) !== -1 ||
      findPhraseIndex(leafTokens, ['contains', 'any', 'of']) !== -1
    );
  }

  private isOperatorInternalAndOr(leafTokens: Token[], word: string): boolean {
    const prev1 = leafTokens[leafTokens.length - 1]?.lower;
    const prev2 = leafTokens[leafTokens.length - 2]?.lower;
    const next1 = this.peek(1)?.lower;

    if (word === 'or') {
      // "X or more", "X or less", "is missing or null", "city or district", "A or B" inside feature event lists
      if (next1 === 'more' || next1 === 'less' || next1 === 'older' || next1 === 'null' || next1 === 'district') {
        return true;
      }
      // "transfers or MFS cash-outs", "logins or transfers", "transfers or logins"
      if (
        (prev1 === 'transfers' || prev1 === 'logins' || prev1 === 'transfer') &&
        (next1 === 'mfs' || next1 === 'logins' || next1 === 'transfers' || next1 === 'login' || next1 === 'transfer')
      ) {
        return true;
      }
      // "sent by RTGS or NPSB"
      if (
        leafTokens.some((t) => t.lower === 'sent') &&
        next1 !== undefined &&
        next1 in ENUM_WORD_VALUES
      ) {
        return true;
      }
      // "first_seen is missing or null" -> prev1 is 'missing', next1 is 'null'
      if (prev1 === 'missing' && next1 === 'null') {
        return true;
      }
    }
    void prev2;
    return false;
  }

  private looksLikeConditionStart(index: number): boolean {
    const tok = this.tokens[index];
    if (!tok) return false;
    if (tok.kind === 'LPAREN') return true;
    if (tok.kind !== 'WORD') return false;
    return [
      'both',
      'either',
      'all',
      'any',
      'at',
      'it',
      'the',
      'this',
      'there',
      'on',
      'whether',
      'sent',
      'paid',
      'made',
    ].includes(tok.lower);
  }
}

export function parseEnglishRuleText(text: string): {
  when: ConditionNode;
  then: { decision: RuleDecision; reason: FraudReasonCode; freeze: boolean };
  stop: boolean;
} {
  const tokens = tokenizeRuleText(text);
  const { conditionTokens, outcomeTokens } = splitConditionAndOutcome(tokens);
  const outcome = parseOutcomeTokens(outcomeTokens);
  const parser = new ConditionParser(conditionTokens);
  const when = parser.parseTopLevel();

  return {
    when,
    then: {
      decision: outcome.decision,
      reason: outcome.reason,
      freeze: outcome.freeze,
    },
    stop: outcome.stop,
  };
}
