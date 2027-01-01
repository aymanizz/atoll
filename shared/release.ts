/** Which copy of the dashboard this is. */
export interface Release {
  /** From package.json, such as 0.1.0. It decides which of two copies is newer. */
  version: string;
  /** The full ID of the commit it was built from, only for people to read. Empty when it is not known. */
  build: string;
}

/** Reads a release that came from elsewhere. Null when it is not one. */
export function parseRelease(value: unknown): Release | null {
  const { version, build } = (value ?? {}) as Partial<Record<keyof Release, unknown>>;
  return typeof version === 'string' &&
    /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version) &&
    typeof build === 'string' &&
    /^[0-9a-f]{40}$/.test(build)
    ? { version, build }
    : null;
}

/** Whether one release should replace another. Only the versions count. */
export function isNewer(release: Release, than: Release) {
  const [major, minor, patch] = release.version.split('.').map(Number);
  const [thanMajor, thanMinor, thanPatch] = than.version.split('.').map(Number);
  return (major - thanMajor || minor - thanMinor || patch - thanPatch) > 0;
}

/** The build as people see it, such as 1eda6df. */
export const shortBuild = ({ build }: Release) => build.slice(0, 7);
