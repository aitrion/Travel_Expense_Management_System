export function isAuthSessionVersionCurrent(
  tokenVersion: number | undefined,
  currentVersion: number | undefined,
): boolean {
  return (tokenVersion ?? 0) === (currentVersion ?? 0);
}
