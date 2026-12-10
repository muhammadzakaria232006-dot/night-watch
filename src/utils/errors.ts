export type ApiErrorCode =
  | 'MALFORMED_JSON'
  | 'MISSING_FIELD'
  | 'INVALID_FIELD'
  | 'UNKNOWN_TYPE'
  | 'UNKNOWN_SESSION'
  | 'UNKNOWN_ACCOUNT'
  | 'PAYLOAD_MISMATCH'
  | 'STALE_SEQ'
  | 'COMPILATION_FAILED';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: ApiErrorCode;

  constructor(statusCode: number, errorCode: ApiErrorCode, message?: string) {
    super(message ?? errorCode);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

export class RuleCompilationError extends Error {
  public readonly ruleId?: string;

  constructor(message: string, ruleId?: string) {
    super(message);
    this.name = 'RuleCompilationError';
    this.ruleId = ruleId;
  }
}
