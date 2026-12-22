// Small style helpers shared by components (kept out of component files so hot reload works)

// cx('a', cond && 'b') → "a b" — join class names, skipping false/empty ones
export const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ')

// Badge colour for each task status / priority
export const STATUS_TONE = { pending: 'slate', in_progress: 'sky', completed: 'emerald' } as const
export const PRIORITY_TONE = { low: 'slate', medium: 'amber', high: 'rose' } as const
