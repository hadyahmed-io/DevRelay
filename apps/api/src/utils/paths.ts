import fs from 'node:fs';
import path from 'node:path';
import { AppError } from './errors';

const WINDOWS_DRIVE_REGEX = /^[a-zA-Z]:/;
const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;

const RESTRICTED_WINDOWS_PREFIXES = [
  'c:\\windows',
  'c:\\program files',
  'c:\\program files (x86)',
  'c:\\programdata\\microsoft',
  'c:\\system volume information',
];

const RESTRICTED_POSIX_PREFIXES = [
  '/etc',
  '/bin',
  '/sbin',
  '/usr',
  '/proc',
  '/sys',
  '/dev',
  '/boot',
];

/**
 * Normalizes a relative project file path into canonical forward-slash form
 * and rejects path traversal attempts, absolute paths, and invalid characters.
 */
export function normalizeProjectFilePath(rawInput: string): string {
  if (typeof rawInput !== 'string') {
    throw new AppError(400, 'INVALID_PATH', 'File path must be a string.');
  }

  const trimmed = rawInput.trim();

  if (!trimmed) {
    throw new AppError(400, 'INVALID_PATH', 'File path cannot be empty.');
  }

  if (trimmed.length > 512) {
    throw new AppError(400, 'INVALID_PATH', 'File path exceeds maximum length of 512 characters.');
  }

  if (CONTROL_CHAR_REGEX.test(trimmed)) {
    throw new AppError(400, 'INVALID_PATH', 'File path contains invalid control characters.');
  }

  if (WINDOWS_DRIVE_REGEX.test(trimmed) || trimmed.startsWith('\\\\') || trimmed.startsWith('/')) {
    throw new AppError(400, 'INVALID_PATH', 'File path must be relative to the project root, not an absolute path.');
  }

  // Convert backslashes to forward slashes
  const unified = trimmed.replace(/\\/g, '/');

  // Split into segments and process '.' while strictly rejecting '..'
  const rawSegments = unified.split('/');
  const resolvedSegments: string[] = [];

  for (const segment of rawSegments) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      throw new AppError(400, 'INVALID_PATH', 'Path traversal ("..") is not permitted in file claims.');
    }
    if (segment.includes(':')) {
      throw new AppError(400, 'INVALID_PATH', 'File path segment contains invalid character ":".');
    }
    resolvedSegments.push(segment);
  }

  if (resolvedSegments.length === 0) {
    throw new AppError(400, 'INVALID_PATH', 'File path must point to a valid file inside the project.');
  }

  return resolvedSegments.join('/');
}

/**
 * Validates and canonicalizes a local project workspace directory path.
 * Resolves symlinks/junctions and blocks root drives and OS system directories.
 */
export function validateWorkspaceDirectory(rawInput: string): string {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    throw new AppError(400, 'INVALID_WORKSPACE_PATH', 'Workspace directory path cannot be empty.');
  }

  const trimmed = rawInput.trim();
  if (trimmed.length > 1024 || CONTROL_CHAR_REGEX.test(trimmed)) {
    throw new AppError(400, 'INVALID_WORKSPACE_PATH', 'Workspace directory path contains invalid characters.');
  }

  const resolved = path.resolve(trimmed);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new AppError(
      400,
      'INVALID_WORKSPACE_PATH',
      `Workspace directory does not exist: ${resolved}`
    );
  }

  if (!stat.isDirectory()) {
    throw new AppError(
      400,
      'INVALID_WORKSPACE_PATH',
      `Workspace path is not a directory: ${resolved}`
    );
  }

  let canonical: string;
  try {
    canonical = fs.realpathSync(resolved);
  } catch {
    canonical = resolved;
  }

  const parsed = path.parse(canonical);
  if (canonical === parsed.root || canonical.replace(/[\\/]+$/, '') === parsed.root.replace(/[\\/]+$/, '')) {
    throw new AppError(
      400,
      'RESTRICTED_WORKSPACE_PATH',
      'Filesystem root directory cannot be used directly as a project workspace.'
    );
  }

  const lowerCanonical = canonical.toLowerCase();
  if (process.platform === 'win32') {
    for (const prefix of RESTRICTED_WINDOWS_PREFIXES) {
      if (lowerCanonical === prefix || lowerCanonical.startsWith(`${prefix}\\`)) {
        throw new AppError(
          400,
          'RESTRICTED_WORKSPACE_PATH',
          'Operating system directories cannot be used as a project workspace.'
        );
      }
    }
  } else {
    for (const prefix of RESTRICTED_POSIX_PREFIXES) {
      if (lowerCanonical === prefix || lowerCanonical.startsWith(`${prefix}/`)) {
        throw new AppError(
          400,
          'RESTRICTED_WORKSPACE_PATH',
          'Operating system directories cannot be used as a project workspace.'
        );
      }
    }
  }

  return canonical;
}

/**
 * Checks whether an incoming request IP address is a local loopback address.
 */
export function isLoopbackAddress(ip: string | undefined): boolean {
  if (!ip) return false;
  const normalized = ip.trim().toLowerCase();
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1' ||
    normalized === 'localhost'
  );
}

