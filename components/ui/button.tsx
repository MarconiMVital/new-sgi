import type { ComponentProps } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex min-h-touch min-w-touch shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md type-control whitespace-nowrap transition-colors disabled:pointer-events-none disabled:bg-muted disabled:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:size-5',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-deep active:bg-foreground',
        soft: 'bg-accent text-primary hover:bg-deep hover:text-white',
        outline: 'border border-input bg-card text-primary hover:bg-accent active:bg-secondary',
        ghost: 'text-primary hover:bg-accent active:bg-secondary',
      },
      size: { default: 'px-4 py-2', icon: 'size-touch' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export function Button({ asChild = false, className, variant, size, type, ...props }: ButtonProps) {
  const Component = asChild ? Slot : 'button'
  return (
    <Component
      data-slot="button"
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}
