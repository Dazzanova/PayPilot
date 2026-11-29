import React from 'react';
import { cn } from '../../lib/utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  className,
  variant = 'primary',
  size = 'md',
  icon,
  disabled,
  ...props
}) => {
  const baseStyles =
    'inline-flex min-h-9 items-center justify-center font-medium rounded-lg transition-[background-color,border-color,color,transform] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-app disabled:opacity-45 disabled:cursor-not-allowed select-none active:translate-y-px';

  const sizeStyles = {
    sm: 'min-h-8 text-xs px-3 py-1.5 gap-1.5',
    md: 'min-h-9 text-sm px-3.5 py-2 gap-2',
    lg: 'min-h-11 text-sm px-4 py-2.5 gap-2.5',
  };

  const variantStyles = {
    primary:
      'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800 border border-transparent',
    secondary:
      'bg-slate-100 text-slate-800 hover:bg-slate-200 active:bg-slate-300 border border-transparent',
    outline:
      'bg-surface text-slate-700 hover:bg-surface-raised active:bg-slate-100 border border-slate-300',
    ghost:
      'bg-transparent text-slate-600 hover:bg-slate-100 active:bg-slate-200',
    danger:
      'bg-rose-600 text-white hover:bg-rose-700 active:bg-rose-800 border border-transparent',
  };

  return (
    <button
      className={cn(baseStyles, sizeStyles[size], variantStyles[variant], className)}
      disabled={disabled}
      {...props}
    >
      {icon && <span className="shrink-0" aria-hidden="true">{icon}</span>}
      {children}
    </button>
  );
};
