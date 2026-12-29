import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'destructive-confirm' | 'plain';

const VARIANT: Record<ButtonVariant, string> = {
    primary: 'bg-accent text-on-accent active:opacity-70',
    secondary: 'bg-surface-2 text-accent-text active:opacity-70',
    destructive: 'bg-surface-2 text-danger active:opacity-70',
    'destructive-confirm': 'bg-danger text-on-danger active:opacity-70',
    plain: 'bg-transparent text-accent-text active:opacity-70',
};

const BASE =
    'press rounded-btn font-semibold text-body disabled:opacity-40 disabled:cursor-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text';

export function buttonClass(variant: ButtonVariant, opts: { full?: boolean; small?: boolean } = {}): string {
    const size = opts.full ? 'w-full min-h-[50px] px-4' : opts.small ? 'min-h-[44px] px-4' : 'min-h-[44px] px-5';
    return `${BASE} ${VARIANT[variant]} ${size}`;
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; full?: boolean; small?: boolean };

export function Button({ variant = 'primary', full, small, type = 'button', className, ...rest }: Props) {
    const cls = buttonClass(variant, { full, small });
    return <button type={type} className={className ? `${cls} ${className}` : cls} {...rest} />;
}

type IconButtonProps = {
    label: string;
    onClick?: () => void;
    children: ReactNode;
    variant?: 'sheet' | 'map';
    pressed?: boolean;
    testId?: string;
    disabled?: boolean;
};

export function IconButton({ label, onClick, children, variant = 'sheet', pressed, testId, disabled }: IconButtonProps) {
    const colour = pressed ? 'text-accent-text' : variant === 'map' ? 'text-ink' : 'text-ink-2';
    const look =
        variant === 'sheet'
            ? 'rounded-full bg-surface-2 active:opacity-70'
            : 'rounded-btn bg-transparent active:bg-surface-2';
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={pressed}
            data-testid={testId}
            onClick={onClick}
            disabled={disabled}
            className={`press w-11 h-11 shrink-0 disabled:opacity-40 flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${look} ${colour}`}
        >
            {children}
        </button>
    );
}
