export interface SessionState {
  id: string;
  nightStart: Date;
  nightEnd: Date;
  holdCapacityPerHour: number;
  gapTimeoutMs: number;
  nextSeq: number;
  ended: boolean;
  activeRulesetId: string | null;
}
