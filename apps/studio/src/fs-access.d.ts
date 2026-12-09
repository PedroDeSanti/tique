/** The parts of the File System Access API (Chromium) that TypeScript's DOM library lacks. */
declare global {
  interface Window {
    showDirectoryPicker?: (options?: {
      mode?: 'read' | 'readwrite';
    }) => Promise<FileSystemDirectoryHandle>;
  }

  interface DataTransferItem {
    getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
  }
}

/** The picker's signature. */
export type DirectoryPicker = NonNullable<Window['showDirectoryPicker']>;
