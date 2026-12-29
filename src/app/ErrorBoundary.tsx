import { Component, type ErrorInfo, type ReactNode } from "react";
import { Alert, Button } from "@/components/ui";
import { el } from "@/i18n/el";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Ellinify UI error", error, info);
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
