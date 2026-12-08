/* Dünne Hülle um die REST-API des Servers (server.py). Die API bleibt unverändert. */

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${options?.method ?? "GET"} ${url}: HTTP ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

const putJson = (url, body) =>
  request(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export const api = {
  projects: () => request("api/projects"),
  schedule: () => request("api/schedule"),
  calculation: () => request("api/calculation"),
  startstop: () => request("api/startstop"),
  saveStartstop: (value) => putJson("api/startstop", value),
  update: (entry) => putJson("api/update", entry),
  remove: (id) => request(`api/delete/${encodeURIComponent(id)}`),
};
