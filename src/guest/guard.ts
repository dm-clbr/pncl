// UX only. Neither app holds credentials accepted by the normal APIs.
export function guardControls(other: string) {
  const blocked =
    /^(?:add|assign|invite|edit|remove|delete|save|send|dial(?!er)|buy|call(?! history| queue|s)|connect|disconnect|sign now|upload|import|submit|create|post|mark|update|generate|link account|request|sync|new (?:client|lead|ticket|appointment)|change|pay now|cancel subscription|approve|reject|start call|start dial|place order|revoke|resend|book appointment|reset password|log in as|switch account|start campaign|download csv|export|copy link|copy invite|share|apply now|fund|transfer|purchase|schedule|invite|reply|accept|place call|message agent|activate|enable|start dialing|pause|resume|join call)\b/i;
  function disable() {
    for (const input of document.querySelectorAll<HTMLInputElement>(
      "input:not([readonly]):not([type=search]):not([type=date]):not([type=range])",
    )) {
      if (
        !input.closest("#guest-login") &&
        !/filter|search|look up|find/i.test(input.placeholder)
      ) {
        if (["file", "checkbox", "radio"].includes(input.type))
          input.disabled = true;
        else input.readOnly = true;
      }
    }
    for (const el of document.querySelectorAll<HTMLElement>(
      "button:not(:disabled),a[href],[role=button],input[type=file],textarea,[contenteditable=true]",
    )) {
      if (
        el.closest("#guest-strip,#guest-login") ||
        el.getAttribute("data-guest-disabled")
      )
        continue;
      const text = (
        el.getAttribute("aria-label") ||
        el.getAttribute("title") ||
        el.textContent ||
        ""
      ).trim();
      const href = el.getAttribute("href") || "";
      if (
        !blocked.test(text) &&
        !el.matches("input[type=file],textarea,[contenteditable=true]") &&
        !/^(tel:|sms:|mailto:)|\/(admin|pay|pncl-sso|clients\/new)(?:$|[/?#.])/.test(
          href,
        )
      )
        continue;
      el.setAttribute("data-guest-disabled", "1");
      el.setAttribute("aria-disabled", "true");
      el.style.opacity = ".45";
      el.style.cursor = "not-allowed";
      el.title = "Read-only guest access";
      if (
        el instanceof HTMLButtonElement ||
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement
      )
        el.disabled = true;
      if (el.isContentEditable) el.contentEditable = "false";
    }
  }
  let scheduled = false;
  new MutationObserver(() => {
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        disable();
      });
    }
  }).observe(document.body, { subtree: true, childList: true });
  document.addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  document.addEventListener(
    "click",
    (e) => {
      const element = e.target instanceof Element ? e.target : null;
      if (!element || element.closest("#guest-strip")) return;
      const a = element.closest("a");
      if (
        a &&
        /\/portal\/leadspply|^https:\/\/(www\.)?leadspply.com\/(login|dashboard)?$/.test(
          a.getAttribute("href") || "",
        )
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        window.open(other, "_blank", "noopener,noreferrer");
        return;
      }
      if (element.closest("[data-guest-disabled]")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (a?.origin === location.origin && a.pathname !== "/guest.html") {
        e.preventDefault();
        e.stopImmediatePropagation();
        location.hash = a.pathname + a.search;
      }
    },
    true,
  );
}
