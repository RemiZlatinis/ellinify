export interface HeaderEnhancementOptions {
  readonly matchMedia?: (query: string) => MediaQueryList | null;
}

export function enhanceSiteHeader(
  header: HTMLElement | null,
  options: HeaderEnhancementOptions = {},
): void {
  if (!header || header.dataset.menuReady === "true") return;

  const toggle = header.querySelector<HTMLButtonElement>("[data-nav-toggle]");
  const nav = header.querySelector<HTMLElement>("[data-site-nav]");
  if (!toggle || !nav) return;

  const openLabel = toggle.dataset.labelOpen ?? toggle.getAttribute("aria-label") ?? "";
  const closeLabel = toggle.dataset.labelClose ?? openLabel;
  const document = header.ownerDocument;
  let isOpen = false;

  const setOpen = (open: boolean) => {
    isOpen = open;
    header.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? closeLabel : openLabel);
  };

  toggle.addEventListener("click", () => {
    setOpen(!isOpen);
  });

  document.addEventListener("keydown", (event) => {
    if (!isOpen || (event as KeyboardEvent).key !== "Escape") return;
    setOpen(false);
    toggle.focus();
  });

  header.addEventListener("focusout", (event) => {
    if (!isOpen) return;
    const next = (event as FocusEvent).relatedTarget;
    if (next instanceof Node && !header.contains(next)) setOpen(false);
  });

  document.addEventListener("click", (event) => {
    if (isOpen && event.target && !header.contains(event.target as Node)) setOpen(false);
  });

  nav.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest?.("a");
    if (link && nav.contains(link)) setOpen(false);
  });

  try {
    const matchMedia = options.matchMedia ?? document.defaultView?.matchMedia.bind(document.defaultView);
    const desktop = matchMedia?.("(min-width: 860px)");
    desktop?.addEventListener("change", (event) => {
      if (event.matches) setOpen(false);
    });
  } catch {
    // The menu still works when matchMedia is unavailable.
  }

  setOpen(false);
  header.dataset.menuReady = "true";
}
