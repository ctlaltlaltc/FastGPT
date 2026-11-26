import type {
  ContentReplaceEntry,
  DirectoryEntry,
  FileDeleteResult,
  FileInfo,
  FileReadResult,
  FileWriteEntry,
  FileWriteResult,
  MoveEntry,
  PermissionEntry,
  SearchResult
} from '../types';

/**
 * 1-based line window for streaming reads.
 * `offset` is the first line to return (inclusive); `limit` is the maximum number of lines.
 * Providers without native line seeking must slice the stream client-side.
 */
export type FileStreamReadOptions = {
  offset?: number;
  limit?: number;
};

/** Filesystem contract. Batch result order always matches input order. */
export type IFileSystem = {
  readFiles(paths: string[]): Promise<FileReadResult[]>;
  writeFiles(entries: FileWriteEntry[]): Promise<FileWriteResult[]>;
  deleteFiles(paths: string[]): Promise<FileDeleteResult[]>;
  moveFiles(entries: MoveEntry[]): Promise<void>;
  replaceContent(entries: ContentReplaceEntry[]): Promise<void>;

  readFileStream(path: string, options?: FileStreamReadOptions): AsyncIterable<Uint8Array>;
  writeFileStream(path: string, stream: ReadableStream<Uint8Array>): Promise<void>;

  createDirectories(
    paths: string[],
    options?: { mode?: number; owner?: string; group?: string }
  ): Promise<void>;
  deleteDirectories(paths: string[]): Promise<void>;
  listDirectory(path: string): Promise<DirectoryEntry[]>;

  /** Returns metadata for found paths; missing paths are omitted from the map. */
  getFileInfo(paths: string[]): Promise<Map<string, FileInfo>>;
  setPermissions(entries: PermissionEntry[]): Promise<void>;
  search(pattern: string, path?: string): Promise<SearchResult[]>;
};
