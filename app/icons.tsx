import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function Svg({ children, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="1em" height="1em" {...props}>
      {children}
    </svg>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="5" />
      <g opacity="0.6">
        <rect x="11" y="1.5" width="2" height="3.5" rx="1" />
        <rect x="11" y="19" width="2" height="3.5" rx="1" />
        <rect x="1.5" y="11" width="3.5" height="2" rx="1" />
        <rect x="19" y="11" width="3.5" height="2" rx="1" />
        <rect x="4.2" y="3.9" width="2" height="3.5" rx="1" transform="rotate(-45 5.2 5.65)" />
        <rect x="17.8" y="16.6" width="2" height="3.5" rx="1" transform="rotate(-45 18.8 18.35)" />
        <rect x="16.6" y="4.2" width="3.5" height="2" rx="1" transform="rotate(-45 18.35 5.2)" />
        <rect x="3.9" y="17.8" width="3.5" height="2" rx="1" transform="rotate(-45 5.65 18.8)" />
      </g>
    </Svg>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20.6 14.5A9 9 0 0 1 9.5 3.4a9 9 0 1 0 11.1 11.1z" />
      <circle cx="17.5" cy="6.5" r="1.4" opacity="0.6" />
      <circle cx="20.2" cy="10" r="0.9" opacity="0.6" />
    </Svg>
  );
}

export function SidebarIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2.5" y="4" width="19" height="16" rx="3" opacity="0.6" />
      <rect x="4.5" y="6" width="6" height="12" rx="1.5" />
    </Svg>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="10.5" y="4" width="3" height="16" rx="1.5" />
      <rect x="4" y="10.5" width="16" height="3" rx="1.5" />
    </Svg>
  );
}

export function PencilIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 17.3V21h3.7L18 9.7 14.3 6 3 17.3z" />
      <path d="M20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8L19 8.8 20.7 7z" opacity="0.6" />
    </Svg>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 3h6a1 1 0 0 1 1 1v1h4a1 1 0 1 1 0 2H4a1 1 0 0 1 0-2h4V4a1 1 0 0 1 1-1z" />
      <path d="M5.5 9h13l-.8 10.2A2 2 0 0 1 15.7 21H8.3a2 2 0 0 1-2-1.8L5.5 9z" opacity="0.6" />
    </Svg>
  );
}

export function ReopenIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 4V1.5L7.5 5.2 12 9V6.4A5.8 5.8 0 1 1 6.2 12H3.7A8.3 8.3 0 1 0 12 4z" />
    </Svg>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        fillRule="evenodd"
        d="M10.3 3.9a2 2 0 0 1 3.4 0l8 13.8A2 2 0 0 1 20 20.7H4a2 2 0 0 1-1.7-3zM11 9v5h2V9zm0 7v2h2v-2z"
      />
    </Svg>
  );
}

export function CheckCircleIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        fillRule="evenodd"
        d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.7 7.3-5.6 5.6a1 1 0 0 1-1.4 0l-2.4-2.4a1 1 0 1 1 1.4-1.4l1.7 1.7 4.9-4.9a1 1 0 1 1 1.4 1.4z"
      />
    </Svg>
  );
}

export function CrossCircleIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        fillRule="evenodd"
        d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm3.7 12.3a1 1 0 1 1-1.4 1.4L12 13.4l-2.3 2.3a1 1 0 0 1-1.4-1.4l2.3-2.3-2.3-2.3a1 1 0 0 1 1.4-1.4l2.3 2.3 2.3-2.3a1 1 0 0 1 1.4 1.4L13.4 12z"
      />
    </Svg>
  );
}

export function InboxIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.5 4h15a1.5 1.5 0 0 1 1.4 1l2 6.4V19a2 2 0 0 1-2 2h-16a2 2 0 0 1-2-2v-7.6L3.1 5a1.5 1.5 0 0 1 1.4-1z" opacity="0.6" />
      <path d="M1.6 12h6.4a1 1 0 0 1 1 .8 3.1 3.1 0 0 0 6 0 1 1 0 0 1 1-.8h6.4V19a2 2 0 0 1-2 2h-16a2 2 0 0 1-2-2z" />
    </Svg>
  );
}

export function TicketsKpiIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" width="1em" height="1em" {...props}>
      <rect x="4" y="8" width="24" height="16" rx="3" stroke="rgba(255,255,255,0.45)" strokeWidth="2" />
      <path d="M12 8v16" stroke="rgba(255,255,255,0.3)" strokeWidth="2" strokeDasharray="2 3" />
      <circle cx="20" cy="16" r="3" stroke="white" strokeWidth="2" />
    </svg>
  );
}

export function RunKpiIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" width="1em" height="1em" {...props}>
      <circle cx="16" cy="16" r="11" stroke="rgba(255,255,255,0.45)" strokeWidth="2" />
      <path d="M13 11.5v9l7.5-4.5-7.5-4.5z" fill="rgba(255,255,255,0.35)" stroke="white" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

export function DoneKpiIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" width="1em" height="1em" {...props}>
      <circle cx="16" cy="16" r="11" stroke="rgba(255,255,255,0.45)" strokeWidth="2" />
      <path d="M10.5 16.5l4 4 7-8" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function FailKpiIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" width="1em" height="1em" {...props}>
      <path d="M16 5l12 21H4L16 5z" stroke="rgba(255,255,255,0.45)" strokeWidth="2" strokeLinejoin="round" />
      <path d="M16 13v6" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="16" cy="22.5" r="1.3" fill="white" />
    </svg>
  );
}
