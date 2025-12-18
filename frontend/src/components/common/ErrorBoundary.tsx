import React from "react";

type Props = { children: React.ReactNode };
type State = { hasError: boolean; message?: string };

export class RootErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: undefined };
  }

  static getDerivedStateFromError(error: any): State {
    return { hasError: true, message: error?.message || "Something went wrong" };
  }

  componentDidCatch(error: any, info: any) {
    console.error("[RootErrorBoundary] caught error", error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="p-4 text-sm text-white bg-red-800 min-h-screen">
        <h1 className="font-semibold text-lg mb-2">Something went wrong</h1>
        <p className="mb-4">{this.state.message}</p>
        <button
          type="button"
          className="px-3 py-2 bg-slate-700 rounded"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </div>
    );
  }
}
