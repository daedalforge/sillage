export const RELEASES_API_URL =
  "https://api.github.com/repos/daedalforge/sillage/releases/latest";

const RELEASE_PAGE_PREFIX = "https://github.com/daedalforge/sillage/releases/";

export interface ReleaseInfo {
  tag: string;
  version: string;
  title: string;
  url: string;
  publishedAt: string;
}

export function normalizeVersion(value: string): string {
  return value.trim().replace(/^v/i, "");
}

export function compareVersions(left: string, right: string): number {
  const parse = (value: string): number[] =>
    normalizeVersion(value)
      .split(".")
      .map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0;
}

export function parseRelease(payload: unknown): ReleaseInfo {
  if (!payload || typeof payload !== "object") {
    throw new Error("Réponse de mise à jour invalide.");
  }
  const data = payload as Record<string, unknown>;
  const tag = typeof data.tag_name === "string" ? data.tag_name.trim() : "";
  const url = typeof data.html_url === "string" ? data.html_url.trim() : "";
  if (!tag || !url.startsWith(RELEASE_PAGE_PREFIX)) {
    throw new Error("Réponse de mise à jour invalide.");
  }
  const version = normalizeVersion(tag);
  return {
    tag,
    version,
    title:
      typeof data.name === "string" && data.name.trim()
        ? data.name.trim()
        : `Sillage ${version}`,
    url,
    publishedAt: typeof data.published_at === "string" ? data.published_at : "",
  };
}

export async function fetchLatestRelease(): Promise<ReleaseInfo> {
  let response: Response;
  try {
    response = await fetch(RELEASES_API_URL, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error("Impossible de contacter GitHub Releases.");
  }
  if (!response.ok) {
    throw new Error(`GitHub Releases a répondu ${response.status}.`);
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Réponse de mise à jour invalide.");
  }
  return parseRelease(payload);
}
