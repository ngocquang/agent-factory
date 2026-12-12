import type { NodeId } from "../src/domain/canvas";

export function NodeGlyph({ id }: { id: NodeId }) {
  switch (id) {
    case "tickets":
      return (
        <>
          <path d="M3.5 5.5A2 2 0 0 1 5.5 3.5h13a2 2 0 0 1 2 2v3a2.5 2.5 0 0 0 0 5v3a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-3a2.5 2.5 0 0 0 0-5z" />
        </>
      );
    case "orchestrator":
      return (
        <>
          <circle cx="12" cy="12" r="3.6" />
          <circle cx="5" cy="5.5" r="2.4" />
          <circle cx="19" cy="5.5" r="2.4" />
          <circle cx="12" cy="20" r="2.4" />
          <path d="M6.5 7l3.6 3.4M17.5 7l-3.6 3.4M12 15.6v2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        </>
      );
    case "claude_code":
      return (
        <>
          <path d="M4.2 6.6 5.8 5l7 7-7 7-1.6-1.6L9.6 12z" />
          <rect x="13" y="16" width="7.5" height="2.4" rx="1.2" />
        </>
      );
    case "github_pr":
      return (
        <>
          <circle cx="6" cy="5.5" r="2.6" />
          <circle cx="6" cy="18.5" r="2.6" />
          <rect x="5" y="7" width="2" height="10" />
          <circle cx="18" cy="18.5" r="2.6" />
          <path d="M17 16V9.8a2.3 2.3 0 0 0-2.3-2.3H12.8V10L8.8 6.2l4-3.7V5h2a4.9 4.9 0 0 1 4.9 4.9V16z" opacity="0.9" />
        </>
      );
    case "reviewer":
      return (
        <>
          <path
            fillRule="evenodd"
            d="M12 5c-4.8 0-8.4 4-9.6 6.2a1.5 1.5 0 0 0 0 1.6C3.6 15 7.2 19 12 19s8.4-4 9.6-6.2a1.5 1.5 0 0 0 0-1.6C20.4 9 16.8 5 12 5zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8z"
          />
          <circle cx="12" cy="12" r="2" />
        </>
      );
    case "ci":
      return (
        <path fillRule="evenodd" d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zM10 8l6.5 4-6.5 4z" />
      );
    case "rework":
      return (
        <>
          <path d="M12 4a8 8 0 0 1 7.3 4.7L21.5 7v6h-6l2.2-2.2A5.5 5.5 0 0 0 12 6.5z" />
          <path d="M12 20a8 8 0 0 1-7.3-4.7L2.5 17v-6h6l-2.2 2.2A5.5 5.5 0 0 0 12 17.5z" opacity="0.75" />
        </>
      );
    case "complete":
      return (
        <path
          fillRule="evenodd"
          d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zm4.5 7.2-5.3 5.3a1 1 0 0 1-1.4 0l-2.3-2.3a1 1 0 1 1 1.4-1.4l1.6 1.6 4.6-4.6a1 1 0 1 1 1.4 1.4z"
        />
      );
    case "revert":
      return <path d="M12.5 7.5c-2.6 0-4.9 1-6.6 2.6L2.5 6.7V16h9.3l-3.3-3.3a6.5 6.5 0 0 1 10.4 3.1l2.1-.7C20.2 10.5 16.9 7.5 12.5 7.5z" />;
  }
}
