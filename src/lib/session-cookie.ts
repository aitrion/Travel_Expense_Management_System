export function makeSessionCookieSessionOnly(
  cookieHeader: string,
  sessionCookieName: string,
): string {
  const separatorIndex = cookieHeader.indexOf(";");
  const cookiePair =
    separatorIndex === -1
      ? cookieHeader
      : cookieHeader.slice(0, separatorIndex);
  const equalsIndex = cookiePair.indexOf("=");
  const cookieName =
    equalsIndex === -1 ? cookiePair : cookiePair.slice(0, equalsIndex);
  const cookieValue = equalsIndex === -1 ? "" : cookiePair.slice(equalsIndex + 1);

  if (
    !cookieValue ||
    (cookieName !== sessionCookieName &&
      !cookieName.startsWith(`${sessionCookieName}.`))
  ) {
    return cookieHeader;
  }

  const attributes =
    separatorIndex === -1
      ? []
      : cookieHeader
          .slice(separatorIndex + 1)
          .split(";")
          .map((attribute) => attribute.trim())
          .filter((attribute) => !/^(?:expires|max-age)\s*=/i.test(attribute));

  return [cookiePair, ...attributes].join("; ");
}
