export function browserSessionRequest(
  page,
  path,
  { domain = "", method = "GET", body } = {},
) {
  return page.evaluate(
    async ({ path, domain, method, body }) => {
      const name = "X-CampusHub-Session";
      const identity = await fetch(`/api/v1${domain}/me`, {
        headers: { [name]: "cookie" },
        cache: "no-store",
      });
      const headers = { [name]: identity.headers.get(name) || "cookie" };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const response = await fetch(`/api/v1${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
      return { status: response.status, ...(await response.json()) };
    },
    { path, domain, method, body },
  );
}
