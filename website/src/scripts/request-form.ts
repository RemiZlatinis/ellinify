import {
  buildIssueTemplateUrl,
  buildIssueText,
  buildIssueUrl,
  validateRequestForm,
} from "./requests";

const STATUS_READY =
  "Το αίτημα ετοιμάστηκε. Πάτα «Άνοιγμα αιτήματος στο GitHub» για να το στείλεις.";
const STATUS_INVALID = "Έλεγξε τα πεδία που επισημάνθηκαν.";
const STATUS_SUBMITTED =
  "Αν δεν άνοιξε νέα καρτέλα, πάτα «Άνοιγμα αιτήματος στο GitHub».";
const STATUS_OPEN_FAILED = "Δεν άνοιξε το GitHub. Δοκίμασε ξανά.";
const STATUS_COPY_OK = "Το κείμενο αντιγράφηκε. Επικόλλησέ το στο GitHub.";
const STATUS_COPY_FAIL = "Δεν έγινε αντιγραφή. Το κείμενο είναι διαθέσιμο στην προεπισκόπηση.";

interface ClipboardWriter {
  writeText(text: string): Promise<void>;
}

export interface RequestFormRuntime {
  readonly clipboard?: ClipboardWriter | null;
  readonly copyFallback?: (preview: HTMLTextAreaElement) => boolean;
  readonly openIssue?: (url: string) => void;
}

export function enhanceRequestForm(
  form: HTMLFormElement | null,
  runtime: RequestFormRuntime = {},
): void {
  if (!form || form.dataset.requestReady === "true") return;

  const enhancedContent = form.querySelector<HTMLElement>("[data-request-enhanced]");
  const gameTitle = form.querySelector<HTMLInputElement>('input[name="gameTitle"]');
  const steamUrl = form.querySelector<HTMLInputElement>('input[name="steamUrl"]');
  const notes = form.querySelector<HTMLTextAreaElement>('textarea[name="notes"]');
  const preview = form.querySelector<HTMLTextAreaElement>("[data-request-preview]");
  const status = form.querySelector<HTMLElement>("[data-request-status]");
  const openLink = form.querySelector<HTMLAnchorElement>("#request-open-github");
  const copyButton = form.querySelector<HTMLButtonElement>("#request-copy");

  if (
    !enhancedContent ||
    !gameTitle ||
    !steamUrl ||
    !notes ||
    !preview ||
    !status ||
    !openLink ||
    !copyButton
  ) {
    return;
  }

  const githubUrl = form.dataset.githubUrl ?? "";
  const fallbackUrl =
    form.dataset.templateUrl || buildIssueTemplateUrl({ githubUrl: githubUrl || undefined });
  const view = form.ownerDocument.defaultView;
  const clipboard =
    runtime.clipboard !== undefined ? runtime.clipboard : view?.navigator.clipboard;
  const copyFallback: (preview: HTMLTextAreaElement) => boolean =
    runtime.copyFallback ??
    ((_preview) => {
      const document = form.ownerDocument;
      const execCommand = Reflect.get(document, "execCommand");
      return (
        typeof execCommand === "function" &&
        Reflect.apply(execCommand, document, ["copy"]) === true
      );
    });
  const openIssue =
    runtime.openIssue ??
    ((url: string) => {
      if (!view) throw new Error("Browser window is unavailable");
      const opened = view.open(url, "_blank", "noopener,noreferrer");
      if (!opened) throw new Error("Popup blocked");
    });
  let submitted = false;

  const readInput = () => ({
    gameTitle: gameTitle.value,
    steamUrl: steamUrl.value,
    notes: notes.value,
  });

  const fields = [
    { name: "gameTitle", element: gameTitle },
    { name: "steamUrl", element: steamUrl },
    { name: "notes", element: notes },
  ] as const;

  const setStatus = (message: string, state: "error" | "success" | "" = "") => {
    status.textContent = message;
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  };

  const setFieldError = (name: string, message: string | undefined, show: boolean) => {
    const errorEl = form.querySelector<HTMLElement>(`[data-error-for="${name}"]`);
    const inputEl = form.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[data-field="${name}"]`,
    );
    const visible = Boolean(message) && show;
    if (errorEl) {
      const nextText = visible ? (message ?? "") : "";
      if (errorEl.textContent !== nextText) errorEl.textContent = nextText;
      errorEl.hidden = !visible;
    }
    if (inputEl) {
      if (visible) inputEl.setAttribute("aria-invalid", "true");
      else inputEl.removeAttribute("aria-invalid");
    }
  };

  const render = (showErrors: boolean): boolean => {
    const input = readInput();
    const result = validateRequestForm(input);

    for (const field of fields) {
      const show = showErrors || input[field.name].trim().length > 0;
      setFieldError(field.name, result.errors[field.name], show);
    }

    const hasAnyContent =
      input.gameTitle.trim().length > 0 ||
      input.steamUrl.trim().length > 0 ||
      input.notes.trim().length > 0;
    preview.value = hasAnyContent ? buildIssueText(input) : "";

    if (result.ok) {
      openLink.href = buildIssueUrl(input, { githubUrl: githubUrl || undefined });
      setStatus(STATUS_READY, "success");
    } else {
      openLink.href = fallbackUrl;
      setStatus(showErrors ? STATUS_INVALID : "", showErrors ? "error" : "");
    }

    return result.ok;
  };

  const focusFirstInvalid = () => {
    const result = validateRequestForm(readInput());
    const first = fields.find((field) => Boolean(result.errors[field.name]));
    first?.element.focus();
  };

  const copyText = async (text: string): Promise<boolean> => {
    if (clipboard?.writeText) {
      try {
        await clipboard.writeText(text);
        return true;
      } catch {
        // Continue with the selection fallback when browser clipboard permission is unavailable.
      }
    }

    try {
      preview.focus();
      preview.select();
      return copyFallback(preview);
    } catch {
      return false;
    }
  };

  form.addEventListener("input", () => {
    render(submitted);
  });

  for (const field of fields) {
    field.element.addEventListener("blur", () => {
      const result = validateRequestForm(readInput());
      setFieldError(
        field.name,
        result.errors[field.name],
        submitted || field.element.value.trim().length > 0,
      );
    });
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submitted = true;
    if (!render(true)) {
      focusFirstInvalid();
      return;
    }

    try {
      openIssue(buildIssueUrl(readInput(), { githubUrl: githubUrl || undefined }));
      setStatus(STATUS_SUBMITTED, "success");
    } catch {
      setStatus(STATUS_OPEN_FAILED, "error");
    }
  });

  openLink.addEventListener("click", (event) => {
    submitted = true;
    if (!render(true)) {
      event.preventDefault();
      focusFirstInvalid();
    }
  });

  copyButton.addEventListener("click", async () => {
    submitted = true;
    if (!render(true)) {
      focusFirstInvalid();
      return;
    }

    try {
      const copied = await copyText(buildIssueText(readInput()));
      setStatus(copied ? STATUS_COPY_OK : STATUS_COPY_FAIL, copied ? "success" : "error");
    } catch {
      setStatus(STATUS_COPY_FAIL, "error");
    }
  });

  form.noValidate = true;
  enhancedContent.hidden = false;
  form.dataset.requestReady = "true";
}
