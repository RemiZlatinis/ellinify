import { Component, isValidElement, type ErrorInfo, type ReactNode } from "react";
import { Alert, Button } from "@/components/ui";
import { el } from "@/i18n/el";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

// React recreates child elements on every parent render, so identity would
// reset (and re-throw) on any rerender. Compare page type + key instead:
// navigation changes those, unrelated rerenders do not.
function childSignature(node: ReactNode): { type: unknown; key: string | null } {
  if (isValidElement(node)) return { type: node.type, key: node.key };
  if (Array.isArray(node)) {
    for (const child of node) {
      if (isValidElement(child)) return { type: child.type, key: child.key };
    }
  }
  return { type: typeof node, key: "" };
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Ellinify UI error", error, info);
  }

  componentDidUpdate(previousProps: ErrorBoundaryProps): void {
    // Let navigation recover without forcing the user to retry the same page.
    if (!this.state.hasError) return;
    const current = childSignature(this.props.children);
    const previous = childSignature(previousProps.children);
    if (current.type !== previous.type || current.key !== previous.key) {
      this.setState({ hasError: false });
    }
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="app-fallback">
          <Alert
            tone="danger"
            title={el.app.fallbackErrorTitle}
            actions={
              <Button variant="secondary" onClick={this.handleRetry}>
                {el.common.retry}
              </Button>
            }
          >
            {el.app.fallbackErrorMessage}
          </Alert>
        </div>
      );
    }
    return this.props.children;
  }
}
