interface Window {
  desktop: {
    aiProfiles(p: unknown): Promise<any>;
    mcp(p: {
      op: string;
      libraryId: string;
      port?: number;
      write?: boolean;
    }): Promise<{
      enabled: boolean;
      port: number;
      url: string;
      write: boolean;
    }>;
    mcpCommit(p: {
      id: string;
      libraryId: string;
      allowed: boolean;
    }): import("./model").Data | undefined;
    onMcpWrite(fn: (id: string) => void): () => void;
    researchThinking(v?: boolean): boolean;
    onAnalysisProgress(
      fn: (p: { id: string; text: string }) => void,
    ): () => void;
    researchOnline(v?: {
      web?: boolean;
      deepseek?: boolean;
      enabled?: boolean;
    }): boolean;
    aiPrompts(
      value?: import("./research").Prompts,
    ): import("./research").Prompts | null;
    state(): any;
    save(d: any): boolean;
    recent(ids: string[]): boolean;
    resetExample(sample: any): boolean;
    ocrDefault(mode?: "local" | "cloud"): "local" | "cloud";
    mineru(p: { op: "get" }): Promise<{ file: string; auto: string }>;
    mineru(p: { op: "pick" }): Promise<string | null>;
    mineru(p: { op: "save"; file: string }): Promise<boolean>;
    recognition(p: { op: "edit"; id: string }): Promise<string>;
    recognition(
      p: any,
    ): Promise<{ id: string; name: string; expiry: string }[]>;
    viewOptions(value?: { libraryId: string; views: unknown }): unknown;
    zoteroKey(value?: string): Promise<boolean>;
    revealZoteroKey(): Promise<string>;
    nameRules(rules?: import("./names").NameRules): import("./names").NameRules;
    roleFormats(
      rules?: import("./model").RoleFormats,
    ): import("./model").RoleFormats;
    rssRules(
      value?: import("./feeds").FeedRules,
    ): import("./feeds").FeedRules | null;
    editionFormats(
      rules?: import("./model").EditionFormats,
    ): import("./model").EditionFormats;
    citationRules(
      rules?: import("./citations").CitationRules,
    ): import("./citations").CitationRules;
    exportBackup(id: string): Promise<boolean>;
    cloudBackup(params: {
      op: string;
      libraryId: string;
      provider?: string;
      server?: string;
      account?: string;
      password?: string;
      enabled?: boolean;
      id?: string;
    }): Promise<{
      provider: string;
      last: number;
      filename: string;
      automatic: boolean;
      error: string;
      files?: { name: string; id: string }[];
      data?: import("./model").Data;
    }>;
    backupSchedule(rules?: { interval: number; retention: number | "month" }): {
      interval: number;
      retention: number | "month";
    };
    subfolders(): Promise<string[]>;
    fileOptions(v?: {
      namingDefaults?: import("./model").NamingGroup[];
      naming?: import("./model").NamingGroup[];
      extensions: string;
      recursive?: boolean;
      subfolders?: string[];
    }): {
      recursive: boolean;
      subfolders: string[];
      namingDefaults: import("./model").NamingGroup[];
      naming: import("./model").NamingGroup[];
      extensions: string;
    };
    fontList(): Promise<string[]>;
    fontSettings(v?: { serif: string; sans: string }): {
      serif: string;
      sans: string;
    };
    matchMinimum(n?: number): number;
    smart(): Promise<{
      suggestions: { id: string; match: string }[];
      skipped: Record<string, string[]>;
    }>;
    results(p: any): Promise<any>;
    libraries(): { id: string; name: string; filename: string }[];
    deleteLibrary(row: { id: string; filename: string }): Promise<{
      active: boolean;
      rows: ReturnType<Window["desktop"]["libraries"]>;
    }>;
    swap(id: string): boolean;
    openLibrary(value: { name?: string }): Promise<boolean>;
    directory(which: string): Promise<string>;
    exportFile(
      value: { name: string } & ({ text: string } | { png: ArrayBuffer }),
    ): Promise<boolean>;
    books(op: string): Promise<any>;
    match(row: any): Promise<void>;
    rename(rows: any[]): Promise<any>;
    open(id: any): Promise<void>;
    pickBook(p: { source: string; query: string }): Promise<any>;
    service(value: any): Promise<any>;
  };
}
