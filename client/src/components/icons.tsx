// Small inline icons (no icon library needed). Stroke icons on a 24×24 grid.
import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

function Icon({ d, ...props }: IconProps & { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-5" {...props}>
      <path d={d} />
    </svg>
  )
}

export const HomeIcon = (p: IconProps) => <Icon {...p} d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
export const TasksIcon = (p: IconProps) => <Icon {...p} d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" />
export const UsersIcon = (p: IconProps) => <Icon {...p} d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm13 9v-1a4 4 0 0 0-3-3.87M16 3.13a3.5 3.5 0 0 1 0 6.75" />
export const ClockIcon = (p: IconProps) => <Icon {...p} d="M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
export const ChartIcon = (p: IconProps) => <Icon {...p} d="M4 20V10m6 10V4m6 16v-7m4 7H2" />
export const BellIcon = (p: IconProps) => <Icon {...p} d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9m-4.27 13a2 2 0 0 1-3.46 0" />
export const LogoutIcon = (p: IconProps) => <Icon {...p} d="M15 17l5-5-5-5m5 5H9m3 9H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7" />
export const MenuIcon = (p: IconProps) => <Icon {...p} d="M4 6h16M4 12h16M4 18h16" />
export const CloseIcon = (p: IconProps) => <Icon {...p} d="M18 6 6 18M6 6l12 12" />
export const AlertIcon = (p: IconProps) => <Icon {...p} d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
export const CheckIcon = (p: IconProps) => <Icon {...p} d="M20 6 9 17l-5-5" />
export const CalendarIcon = (p: IconProps) => <Icon {...p} d="M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
export const PencilIcon = (p: IconProps) => <Icon {...p} d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" />
export const UserMinusIcon = (p: IconProps) => <Icon {...p} d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm13 0h-6" />
export const KeyIcon = (p: IconProps) => <Icon {...p} d="M15.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM12 11v10m0-4h3m-3 2.5h2" />
