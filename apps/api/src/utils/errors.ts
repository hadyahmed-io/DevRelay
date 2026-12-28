export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'INVALID_INPUT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'FILE_CLAIM_CONFLICT'
  | 'FILE_ALREADY_CLAIMED'
  | 'TASK_ALREADY_CLAIMED'
  | 'INVALID_STATUS_TRANSITION'
  | 'INVALID_PATH'
  | 'INVALID_WORKSPACE_PATH'
  | 'RESTRICTED_WORKSPACE_PATH'
  | 'TOO_MANY_EXECUTIONS'
  | 'EXECUTION_ALREADY_RUNNING'
  | 'AGENT_BUSY'
  | 'PROVIDER_NOT_INSTALLED'
  | 'PROVIDER_NOT_READY'
  | 'WORKSPACE_ARCHIVED'
  | 'DEPENDENCIES_INCOMPLETE'
  | 'DEPENDENCY_CYCLE'
  | 'PROVIDER_LAUNCH_ERROR'
  | 'SPAWN_FAILED'
  | 'MCP_NO_WORKSPACE'
  | 'UNKNOWN_MCP_TOOL'
  | 'MCP_REGISTER_FAILED'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}
