// Text fields: 16 px at least so iOS does not zoom, growing with the text scale, 44 px tall, focus ring as on buttons.
export const fieldClass =
    'w-full min-h-[44px] px-3 text-[length:max(16px,calc(var(--ts)*16px))] border border-field-border rounded-btn bg-surface text-ink placeholder:text-ink-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text';
