import type { User } from "@supabase/supabase-js";
// Keep drafts, carts and preferences separate from any existing account in this browser.
for (const name of ["localStorage", "sessionStorage"]) {
  const values = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    key: (i: number) => Array.from(values.keys())[i] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, String(value));
    },
  };
  Object.defineProperty(window, name, { value: storage });
}
const endpoint =
  "https://dpnajpojbxgsckwrmvnm.supabase.co/functions/v1/guest-view";
const send = window.fetch.bind(window);
const form = document.querySelector<HTMLFormElement>("#guest-form")!;
const banner = document.getElementById("guest-strip")!;
const button = form.querySelector("button")!;
const error = form.querySelector("p[role=alert]")!;
const signOut = () => {
  document.body.replaceChildren();
  history.replaceState(null, "", "/guest.html");
  location.reload();
};
async function call(body: object) {
  return send(endpoint, {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(40000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
form.onsubmit = async (e) => {
  e.preventDefault();
  if (button.disabled) return;
  const fields = new FormData(form);
  error.textContent = "";
  button.disabled = true;
  button.textContent = "Signing in…";
  try {
    const login = await call({
      username: String(fields.get("username")).trim(),
      password: fields.get("password"),
    });
    form.querySelector<HTMLInputElement>('[name="password"]')!.value = "";
    if (!login.ok) {
      error.textContent =
        login.status === 401
          ? "Check your username and password."
          : login.status === 429
            ? "Please wait a minute before trying again."
            : "Guest access is unavailable. Please try again later.";
      return;
    }
    const {
      ticket,
      expires,
      user,
    }: { ticket: string; expires: number; user: User } = await login.json();
    const read = async (resource: string) => {
      const res = await call({ ticket, resource });
      if (res.status === 401) signOut();
      return res;
    };
    const { mount } = await import("./Workspace");
    await mount(user, read, signOut);
    document.getElementById("guest-login")!.remove();
    banner.hidden = false;
    banner.querySelector("strong")!.textContent =
      "Read only · " + user.user_metadata.full_name;
    banner.querySelector("button")!.onclick = signOut;
    setTimeout(signOut, Math.max(0, expires - Date.now()));
    window.addEventListener("pagehide", () => document.body.replaceChildren());
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) signOut();
    });
    document.addEventListener("visibilitychange", () => {
      if (Date.now() >= expires) signOut();
    });
  } catch {
    error.textContent = "Could not load this guest view. Please try again.";
  } finally {
    button.disabled = false;
    button.textContent = "Sign in";
  }
};
