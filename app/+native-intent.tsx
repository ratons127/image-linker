export function redirectSystemPath({
  path,
  initial,
}: { path: string; initial: boolean }) {
  void initial;

  if (!path) {
    return "/";
  }

  if (path.startsWith("/")) {
    return path;
  }

  try {
    const url = new URL(path);
    const isWebUrl = url.protocol === "http:" || url.protocol === "https:";
    const customSchemeHostSegment = !isWebUrl && url.host ? `/${url.host}` : "";
    const normalizedPath = `${customSchemeHostSegment}${url.pathname}` || "/";
    return `${normalizedPath}${url.search}${url.hash}` || "/";
  } catch {
    return "/";
  }
}
